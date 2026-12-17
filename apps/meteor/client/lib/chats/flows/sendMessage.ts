import type { IMessage } from '@rocket.chat/core-typings';

import { t } from '../../../../lib/i18n';
import { closeUnclosedCodeBlock } from '../../../../lib/utils/closeUnclosedCodeBlock';
import { Messages, Rooms } from '../../../stores';
import { onClientBeforeSendMessage } from '../../onClientBeforeSendMessage';
import { dispatchToastMessage } from '../../toast';
import type { ChatAPI } from '../ChatAPI';
import { afterSendMessageCallback } from './afterSendMessageCallback';
import { processMessageEditing } from './processMessageEditing';
import { processMessageUploads } from './processMessageUploads';
import { processSetReaction } from './processSetReaction';
import { processSlashCommand } from './processSlashCommand';
import { processTooLongMessage } from './processTooLongMessage';
import { trim } from '../../../../lib/utils/stringUtils';
import { sdk } from '../../SDKClient';
import { onClientMessageReceived } from '../../onClientMessageReceived';
import { settings } from '../../settings';
import { getUserId, getUser } from '../../user';
import { mapMessageFromApi } from '../../utils/mapMessageFromApi';
import { confirmThreadMessage, upsertThreadMessageInCache } from '../../utils/threadMessageUtils';

const runOptimisticSendMessage = async (message: Partial<IMessage> & { rid: IMessage['rid']; msg: IMessage['msg'] }): Promise<void> => {
	const uid = getUserId();
	if (!uid || trim(message.msg) === '') {
		return;
	}
	const messageAlreadyExists = message._id && Messages.state.get(message._id);
	if (messageAlreadyExists) {
		dispatchToastMessage({ type: 'error', message: t('Message_Already_Sent') });
		return;
	}
	const user = getUser();
	if (!user?.username) {
		return;
	}

	const room = Rooms.state.get(message.rid);
	if (room?.federated) {
		return;
	}

	const optimistic: IMessage = {
		...(message as IMessage),
		ts: new Date(),
		u: {
			_id: uid,
			username: user.username,
			name: user.name || '',
		},
		temp: true,
		...(settings.peek('Message_Read_Receipt_Enabled') ? { unread: true } : {}),
	};

	const processed = await onClientMessageReceived(optimistic);
	Messages.state.store(processed);

	if (processed.tmid) {
		upsertThreadMessageInCache(processed, processed.rid, processed.tmid);
	}
};

// A lost response doesn't mean the server rejected the message. Check the original ID without resending it.
const wasDelivered = async ({ _id, rid, tmid }: IMessage): Promise<boolean> => {
	const current = Messages.state.get(_id);
	if (!current || current.rid !== rid || current.u._id !== getUserId()) {
		return false;
	}

	if (!current.temp) {
		return true;
	}

	const result = await sdk.rest.get('/v1/chat.getMessage', { msgId: _id }).catch(() => undefined);
	const confirmed = result?.message;
	if (confirmed?._id === _id && confirmed.rid === rid && confirmed.tmid === tmid && confirmed.u._id === current.u._id && !confirmed.temp) {
		const processed = await onClientMessageReceived(mapMessageFromApi(confirmed));
		if (Messages.state.get(_id)?.temp) {
			Messages.state.store(processed);
		}
		if (tmid) {
			confirmThreadMessage(rid, tmid, _id, processed);
		}
		return true;
	}
	const echo = Messages.state.get(_id);
	return !!echo && !echo.temp && echo.rid === rid && echo.u._id === current.u._id;
};

const isRejection = (error: unknown) => !!error && typeof error === 'object' && 'success' in error && error.success === false;

const process = async (
	chat: ChatAPI,
	message: IMessage,
	mid: string | undefined,
	previewUrls?: string[],
	isSlashCommandAllowed?: boolean,
): Promise<void | 'cancelled'> => {
	const { composer } = chat;
	const originalText = composer?.text ?? message.msg;
	if (await processSetReaction(chat, message)) {
		return;
	}

	if (await processTooLongMessage(chat, message)) {
		return;
	}

	if (isSlashCommandAllowed && (await processSlashCommand(chat, message))) {
		return;
	}

	const upload = await processMessageUploads(chat, message);
	if (upload) {
		return upload === 'cancelled' ? 'cancelled' : undefined;
	}

	message = (await onClientBeforeSendMessage({ ...message, isEditing: !!mid })) as IMessage & { isEditing?: boolean };

	// e2e should be a client property only
	delete message.e2e;
	delete (message as IMessage & { isEditing?: boolean }).isEditing;

	if (await processMessageEditing(chat, message, previewUrls, { mid })) {
		return;
	}

	if (composer === chat.composer && !chat.currentEditingMessage.getMID() && (composer?.text ?? message.msg) === originalText) {
		composer?.clear();
	}
	await runOptimisticSendMessage(message);

	const request = sdk.rest.post('/v1/chat.sendMessage', { message, previewUrls });
	let timer: ReturnType<typeof setTimeout> | undefined;
	const confirmation = new Promise<void>((resolve) => {
		timer = setTimeout(async () => {
			if (await wasDelivered(message).catch(() => false)) {
				resolve();
			}
		}, 5000);
	});
	try {
		await Promise.race([request, confirmation]).finally(() => clearTimeout(timer));
	} catch (error) {
		if (!(await wasDelivered(message).catch(() => false))) {
			if (isRejection(error)) {
				if (Messages.state.get(message._id)?.temp) {
					Messages.state.delete(message._id);
				}
				if (message.tmid) {
					confirmThreadMessage(message.rid, message.tmid, message._id, 'rejected');
				}
				if (composer && composer === chat.composer && !composer.text && !chat.currentEditingMessage.getMID()) {
					composer.setText(originalText);
				}
			}
			throw error;
		}
	}

	// Preserve any newer stream data, including decrypted text and read receipts.
	const current = Messages.state.get(message._id);
	if (current?.temp) {
		const { temp: _, ...confirmed } = current;
		Messages.state.store(confirmed);
	}
	if (message.tmid) {
		confirmThreadMessage(message.rid, message.tmid, message._id);
	}
};

export const sendMessage = async (
	chat: ChatAPI,
	{
		text,
		tshow,
		previewUrls,
		isSlashCommandAllowed,
	}: { text: string; tshow?: boolean; previewUrls?: string[]; isSlashCommandAllowed?: boolean; tmid?: IMessage['tmid'] },
): Promise<boolean> => {
	const mid = chat.currentEditingMessage.getMID();
	if (!(await chat.data.isSubscribedToRoom())) {
		try {
			await chat.data.joinRoom();
		} catch (error) {
			dispatchToastMessage({ type: 'error', message: error });
			return false;
		}
	}

	chat.readStateManager.clearUnreadMark();

	const uploadsStore = chat.composer?.uploads;

	text = text.trim();
	text = closeUnclosedCodeBlock(text);

	const hasFiles = uploadsStore && uploadsStore.get().length > 0;
	if (!text && !mid && !hasFiles) {
		// Nothing to do
		return false;
	}

	if (text || hasFiles) {
		const originalMessage = mid ? await chat.data.findMessageByID(mid) : null;
		if (mid && !originalMessage) {
			dispatchToastMessage({ type: 'warning', message: t('Message_not_found') });
			return false;
		}
		const message = await chat.data.composeMessage(text, {
			sendToChannel: tshow,
			quotedMessages: chat.composer?.quotedMessages.get() ?? [],
			originalMessage,
		});

		// When editing an encrypted message with files, preserve the original attachments/files
		// This ensures they're included in the re-encryption process
		if (originalMessage?.t === 'e2e' && originalMessage.attachments?.length) {
			message.attachments = originalMessage.attachments;
			message.file = originalMessage.file;
		}

		try {
			// Dismiss quoted messages optimistically — they are already baked into
			// `message` by composeMessage above, so the composer preview must unmount
			// regardless of whether the send request resolves. Keeping it coupled to a
			// resolved request leaves the quote stuck in the composer when the REST call
			// rejects even though the message was already broadcast over the stream.
			if (mid === chat.currentEditingMessage.getMID()) {
				chat.composer?.dismissAllQuotedMessages();
			}
			if ((await process(chat, message, mid, previewUrls, isSlashCommandAllowed)) === 'cancelled') {
				return false;
			}
			await afterSendMessageCallback(message, message.rid);
		} catch (error) {
			dispatchToastMessage({ type: 'error', message: error });
			return false;
		}
		return true;
	}

	if (mid) {
		const originalMessage = await chat.data.findMessageByID(mid);

		if (!originalMessage) {
			dispatchToastMessage({ type: 'warning', message: t('Message_not_found') });
			return false;
		}

		try {
			if (mid !== chat.currentEditingMessage.getMID()) {
				return false;
			}
			if (await chat.flows.processMessageEditing({ ...originalMessage, msg: '' }, previewUrls)) {
				return false;
			}

			if (mid !== chat.currentEditingMessage.getMID()) {
				return false;
			}
			await chat.currentEditingMessage.reset();
			await chat.flows.requestMessageDeletion(originalMessage);
			return false;
		} catch (error) {
			dispatchToastMessage({ type: 'error', message: error });
		}
	}

	return false;
};
