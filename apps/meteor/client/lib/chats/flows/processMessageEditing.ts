import type { IMessage } from '@rocket.chat/core-typings';
import { MessageTypes } from '@rocket.chat/message-types';

import { dispatchToastMessage } from '../../toast';
import type { ChatAPI } from '../ChatAPI';

export const processMessageEditing = async (
	chat: ChatAPI,
	message: Pick<IMessage, '_id' | 't'> & Partial<Omit<IMessage, '_id' | 't'>>,
	previewUrls?: string[],
	edit?: { mid: string | undefined },
): Promise<boolean> => {
	const mid = edit ? edit.mid : chat.currentEditingMessage.getMID();
	if (!mid) {
		return false;
	}

	if (MessageTypes.isSystemMessage(message)) {
		return false;
	}

	if (!message.msg && !message.attachments?.length && !message.content) {
		return false;
	}

	try {
		if (chat.currentEditingMessage.getMID() === mid) {
			chat.composer?.clear();
			await chat.currentEditingMessage.stop();
		}
		await chat.data.updateMessage({ ...message, _id: mid }, previewUrls);
	} catch (error) {
		dispatchToastMessage({ type: 'error', message: error });
	}

	return true;
};
