import type { IUser } from '@rocket.chat/core-typings';

import { processMessageEditing } from './processMessageEditing';
import { processMessageUploads } from './processMessageUploads';
import { processSetReaction } from './processSetReaction';
import { processSlashCommand } from './processSlashCommand';
import { processTooLongMessage } from './processTooLongMessage';
import { sendMessage } from './sendMessage';
import { createFakeMessage } from '../../../../tests/mocks/data';
import { createDeferredPromise } from '../../../../tests/mocks/utils/createDeferredMockFn';
import { Messages, Rooms } from '../../../stores';
import { sdk } from '../../SDKClient';
import { onClientBeforeSendMessage } from '../../onClientBeforeSendMessage';
import { onClientMessageReceived } from '../../onClientMessageReceived';
import { dispatchToastMessage } from '../../toast';
import { getUser, getUserId } from '../../user';
import { confirmThreadMessage } from '../../utils/threadMessageUtils';
import type { ChatAPI } from '../ChatAPI';

jest.mock('../../SDKClient', () => ({ sdk: { rest: { post: jest.fn(), get: jest.fn() } } }));
jest.mock('../../onClientBeforeSendMessage', () => ({ onClientBeforeSendMessage: jest.fn() }));
jest.mock('../../onClientMessageReceived', () => ({ onClientMessageReceived: jest.fn() }));
jest.mock('../../toast', () => ({ dispatchToastMessage: jest.fn() }));
jest.mock('../../user', () => ({ getUser: jest.fn(), getUserId: jest.fn() }));
jest.mock('../../settings', () => ({ settings: { peek: jest.fn() } }));
jest.mock('../../utils/threadMessageUtils', () => ({ upsertThreadMessageInCache: jest.fn(), confirmThreadMessage: jest.fn() }));
jest.mock('../../../stores', () => ({
	Messages: { state: { get: jest.fn(), store: jest.fn(), update: jest.fn(), delete: jest.fn() } },
	Rooms: { state: { get: jest.fn() } },
}));
jest.mock('./afterSendMessageCallback', () => ({ afterSendMessageCallback: jest.fn() }));
jest.mock('./processMessageEditing', () => ({ processMessageEditing: jest.fn() }));
jest.mock('./processMessageUploads', () => ({ processMessageUploads: jest.fn() }));
jest.mock('./processSetReaction', () => ({ processSetReaction: jest.fn() }));
jest.mock('./processSlashCommand', () => ({ processSlashCommand: jest.fn() }));
jest.mock('./processTooLongMessage', () => ({ processTooLongMessage: jest.fn() }));

const mockedPost = jest.mocked(sdk.rest.post);
const mockedGet = jest.mocked(sdk.rest.get);
const mockedOnClientBeforeSendMessage = jest.mocked(onClientBeforeSendMessage);
const mockedOnClientMessageReceived = jest.mocked(onClientMessageReceived);
const mockedDispatchToastMessage = jest.mocked(dispatchToastMessage);
const mockedGetUser = jest.mocked(getUser);
const mockedGetUserId = jest.mocked(getUserId);
const mockedStoreMessage = jest.mocked(Messages.state.store);
const mockedGetMessage = jest.mocked(Messages.state.get);
const mockedGetRoom = jest.mocked(Rooms.state.get);
const mockedProcessSetReaction = jest.mocked(processSetReaction);
const mockedProcessTooLongMessage = jest.mocked(processTooLongMessage);
const mockedProcessSlashCommand = jest.mocked(processSlashCommand);
const mockedProcessMessageUploads = jest.mocked(processMessageUploads);
const mockedProcessMessageEditing = jest.mocked(processMessageEditing);

const createChat = () => {
	const clear = jest.fn();

	const chat = {
		composer: {
			clear,
			setText: jest.fn(),
			dismissAllQuotedMessages: jest.fn(),
			uploads: { get: () => [] },
			quotedMessages: { get: () => [] },
		},
		currentEditingMessage: { getMID: () => undefined },
		readStateManager: { clearUnreadMark: jest.fn() },
		data: {
			isSubscribedToRoom: jest.fn().mockResolvedValue(true),
			joinRoom: jest.fn(),
			composeMessage: jest.fn().mockResolvedValue(createFakeMessage({ msg: 'hello' })),
			findMessageByID: jest.fn(),
		},
	} as unknown as ChatAPI;

	return { chat, clear };
};

beforeEach(() => {
	mockedProcessSetReaction.mockResolvedValue(false);
	mockedProcessTooLongMessage.mockResolvedValue(false);
	mockedProcessSlashCommand.mockResolvedValue(false);
	mockedProcessMessageUploads.mockResolvedValue(false);
	mockedProcessMessageEditing.mockResolvedValue(false);
	mockedOnClientBeforeSendMessage.mockImplementation(async (message) => message);
	mockedOnClientMessageReceived.mockImplementation(async (message) => message);
	mockedGetUserId.mockReturnValue('john.doe');
	mockedGetUser.mockReturnValue({ _id: 'john.doe', username: 'john.doe', name: 'John Doe' } as IUser);
	mockedGetMessage.mockReturnValue(undefined);
	mockedGetRoom.mockReturnValue(undefined);
});

afterEach(() => {
	jest.useRealTimers();
	mockedStoreMessage.mockReset();
	jest.clearAllMocks();
});

// The realtime composer relies on the flows owning the clear: it reads the text and hands it to
// `onSend` without emptying the box itself, so a send that fails before committing must leave the
// composer untouched for the user to retry.
describe('sendMessage', () => {
	it('should clear the composer once the message is committed, before the optimistic insert and the request', async () => {
		const { chat, clear } = createChat();

		await sendMessage(chat, { text: 'hello' });

		expect(clear).toHaveBeenCalledTimes(1);

		const [clearOrder] = clear.mock.invocationCallOrder;
		const [optimisticOrder] = mockedStoreMessage.mock.invocationCallOrder;
		const [postOrder] = mockedPost.mock.invocationCallOrder;

		expect(clearOrder).toBeLessThan(optimisticOrder);
		expect(optimisticOrder).toBeLessThan(postOrder);
	});

	it.each(['lost', 'delayed'])('confirms a %s response by ID without resending the message', async (scenario) => {
		jest.useFakeTimers();
		const { chat } = createChat();
		const message = createFakeMessage({ u: { _id: 'john.doe', username: 'john.doe' }, tmid: 'thread' });
		jest.mocked(chat.data.composeMessage).mockResolvedValueOnce(message);
		mockedStoreMessage.mockImplementation((record) => mockedGetMessage.mockReturnValue(record));
		if (scenario === 'lost') {
			mockedPost.mockRejectedValueOnce(new Error('connection reset'));
		} else {
			mockedPost.mockReturnValueOnce(createDeferredPromise<never>().promise);
		}
		mockedGet.mockResolvedValueOnce({ message: { ...message, msg: 'normalized' } } as never);

		const sending = sendMessage(chat, { text: 'hello' });
		await jest.advanceTimersByTimeAsync(5000);
		await sending;

		expect(mockedPost).toHaveBeenCalledTimes(1);
		expect(mockedGet).toHaveBeenCalledTimes(1);
		expect(mockedGet).toHaveBeenCalledWith('/v1/chat.getMessage', { msgId: message._id });
		expect(mockedStoreMessage).toHaveBeenCalledTimes(2);
		expect(mockedStoreMessage.mock.calls[1][0].temp).toBeUndefined();
		expect(mockedStoreMessage.mock.calls[1][0].msg).toBe('normalized');
		expect(confirmThreadMessage).toHaveBeenCalledWith(
			message.rid,
			message.tmid,
			message._id,
			expect.objectContaining({ msg: 'normalized' }),
		);
		expect(mockedDispatchToastMessage).not.toHaveBeenCalled();
	});

	it('preserves the original error when the server cannot confirm delivery', async () => {
		const { chat } = createChat();
		const error = new Error('send rejected');
		mockedStoreMessage.mockImplementationOnce((record) => mockedGetMessage.mockReturnValue(record));
		mockedPost.mockRejectedValueOnce(error);
		mockedGet.mockRejectedValueOnce(new Error('not found'));

		await sendMessage(chat, { text: 'hello' });

		expect(mockedPost).toHaveBeenCalledTimes(1);
		expect(mockedStoreMessage).toHaveBeenCalledTimes(1);
		expect(mockedDispatchToastMessage).toHaveBeenCalledWith({ type: 'error', message: error });
	});

	it('keeps the stream version when the response is lost after the echo', async () => {
		const { chat } = createChat();
		mockedStoreMessage.mockImplementationOnce((record) => mockedGetMessage.mockReturnValue({ ...record, temp: false, unread: false }));
		mockedPost.mockRejectedValueOnce(new Error('connection reset'));

		await sendMessage(chat, { text: 'hello' });

		expect(mockedGet).not.toHaveBeenCalled();
		expect(mockedStoreMessage).toHaveBeenCalledTimes(1);
		expect(mockedDispatchToastMessage).not.toHaveBeenCalled();
	});

	it('removes a rejected optimistic message and restores its text', async () => {
		const { chat } = createChat();
		mockedStoreMessage.mockImplementationOnce((record) => mockedGetMessage.mockReturnValue(record));
		mockedPost.mockRejectedValueOnce({ success: false, error: 'Forbidden' });
		mockedGet.mockRejectedValueOnce(new Error('not found'));
		await expect(sendMessage(chat, { text: 'hello' })).resolves.toBe(false);
		expect(Messages.state.delete).toHaveBeenCalledWith(mockedStoreMessage.mock.calls[0][0]._id);
		expect(chat.composer?.setText).toHaveBeenCalledWith('hello');
	});

	it('leaves clearing the caption to the upload that consumed it', async () => {
		const { chat, clear } = createChat();
		mockedProcessMessageUploads.mockResolvedValue(true);

		await sendMessage(chat, { text: 'hello' });

		expect(clear).not.toHaveBeenCalled();
		expect(mockedPost).not.toHaveBeenCalled();
	});

	it('should leave the composer intact when the flow fails before committing', async () => {
		const { chat, clear } = createChat();
		mockedOnClientBeforeSendMessage.mockRejectedValue(new Error('encryption failed'));

		await sendMessage(chat, { text: 'hello' });

		expect(clear).not.toHaveBeenCalled();
		expect(mockedPost).not.toHaveBeenCalled();
		expect(mockedDispatchToastMessage).toHaveBeenCalledWith({ type: 'error', message: expect.any(Error) });
	});

	it('should leave the composer to the sub-flow that owns it', async () => {
		const { chat, clear } = createChat();
		mockedProcessSlashCommand.mockResolvedValue(true);

		await sendMessage(chat, { text: '/help', isSlashCommandAllowed: true });

		expect(clear).not.toHaveBeenCalled();
		expect(mockedPost).not.toHaveBeenCalled();
	});
});
