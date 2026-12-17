import { RoomHistoryManager } from './RoomHistoryManager';
import { sdk } from './SDKClient';
import { onClientMessageReceived } from './onClientMessageReceived';
import { getUserId } from './user';
import { Messages, PublicSettings } from '../stores';

jest.mock('./SDKClient', () => ({
	sdk: {
		rest: {
			get: jest.fn(),
		},
	},
}));

jest.mock('./getUserPreference', () => ({
	getUserPreference: jest.fn(() => false),
}));

jest.mock('./onClientMessageReceived', () => ({
	onClientMessageReceived: jest.fn((message) => message),
}));

jest.mock('./toast', () => ({
	dispatchToastMessage: jest.fn(),
}));

jest.mock('./user', () => ({
	getUserId: jest.fn(() => 'user-id'),
}));

jest.mock('./utils/getConfig', () => ({
	getConfig: jest.fn(() => undefined),
}));

jest.mock('../stores', () => ({
	Messages: {
		state: {
			has: jest.fn(),
			store: jest.fn(),
			storeMany: jest.fn(),
			findFirst: jest.fn(),
			remove: jest.fn(),
			some: jest.fn(),
		},
	},
	PublicSettings: {
		state: {
			get: jest.fn(),
		},
	},
	Subscriptions: {
		state: {
			find: jest.fn(),
		},
	},
}));

const mockedGet = jest.mocked(sdk.rest.get);
const mockedGetUserId = jest.mocked(getUserId);
const mockedGetSetting = jest.mocked(PublicSettings.state.get);

const createMessage = (rid: string, _id: string) => ({
	_id,
	rid,
	msg: 'hello',
	ts: '2026-01-01T00:00:00.000Z',
	_updatedAt: '2026-01-01T00:00:00.000Z',
	u: { _id: 'user-id', username: 'user' },
});

describe('RoomHistoryManager', () => {
	const originalRandomUUID = globalThis.crypto.randomUUID;

	beforeEach(() => {
		Object.defineProperty(globalThis.crypto, 'randomUUID', { configurable: true, value: undefined });
		mockedGet.mockImplementation((async (_endpoint: string, { roomId }: { roomId: string }) => ({
			messages: [createMessage(roomId, `${roomId}-message`)],
			cursor: { previous: null },
			unreadNotLoaded: 0,
		})) as never);
	});

	afterEach(() => {
		Object.defineProperty(globalThis.crypto, 'randomUUID', { configurable: true, value: originalRandomUUID });
		RoomHistoryManager.close('room-a');
		RoomHistoryManager.close('room-b');
		jest.clearAllMocks();
	});

	describe('notification delivery', () => {
		const recover = () => RoomHistoryManager.recoverNotifiedMessage('room-a', 'msg');
		const response = { message: createMessage('room-a', 'msg'), success: true };

		beforeEach(() => {
			jest.useFakeTimers();
			RoomHistoryManager.getRoom('room-a');
			jest.mocked(Messages.state.has).mockReturnValue(false);
		});

		afterEach(() => {
			jest.useRealTimers();
		});

		it('recovers the exact missing message in an open room', async () => {
			mockedGet.mockResolvedValueOnce(response as never);
			const pending = recover();
			await jest.runAllTimersAsync();
			expect(await pending).toMatchObject({ _id: 'msg', rid: 'room-a', ts: expect.any(Date) });
			expect(mockedGet).toHaveBeenCalledWith('/v1/chat.getMessage', { msgId: 'msg' });
			expect(Messages.state.store).toHaveBeenCalledTimes(1);
		});

		it('skips closed rooms and messages that arrive on the stream during the grace period', async () => {
			await RoomHistoryManager.recoverNotifiedMessage('room-b', 'other');
			const pending = recover();
			jest.mocked(Messages.state.has).mockReturnValue(true);
			await jest.runAllTimersAsync();
			await pending;
			expect(mockedGet).not.toHaveBeenCalled();
		});

		it.each(['stream', 'close', 'delete', 'different room'])('discards a stale or unrelated response: %s', async (scenario) => {
			mockedGet.mockImplementationOnce(async () => {
				if (scenario === 'stream') {
					jest.mocked(Messages.state.has).mockReturnValue(true);
				}
				if (scenario === 'delete') {
					RoomHistoryManager.invalidateRecovery('room-a', (message) => message._id === 'msg');
				}
				if (scenario === 'close') {
					RoomHistoryManager.close('room-a');
				}
				return (scenario === 'different room' ? { message: createMessage('room-b', 'msg') } : response) as never;
			});
			const pending = recover();
			await jest.runAllTimersAsync();
			expect(await pending).toBeUndefined();
			expect(mockedGet).toHaveBeenCalledTimes(1);
			expect(Messages.state.store).not.toHaveBeenCalled();
		});
	});

	it('discards a page when its room closed during message processing', async () => {
		jest.mocked(onClientMessageReceived).mockImplementationOnce(async (message) => {
			RoomHistoryManager.close('room-a');
			return message;
		});
		await RoomHistoryManager.getMore('room-a');
		expect(Messages.state.storeMany).not.toHaveBeenCalled();
	});

	it('loads history when crypto.randomUUID is unavailable', async () => {
		await expect(RoomHistoryManager.getMore('room-a')).resolves.toBeUndefined();

		expect(mockedGet).toHaveBeenCalledWith('/v1/rooms.history', { roomId: 'room-a', count: 50, showThreadMessages: false });
		expect(Messages.state.storeMany).toHaveBeenCalledWith([expect.objectContaining({ _id: 'room-a-message', rid: 'room-a' })]);
		expect(RoomHistoryManager.isLoading('room-a')).toBe(false);
	});

	it('completes concurrent requests when crypto.randomUUID is unavailable', async () => {
		await expect(Promise.all([RoomHistoryManager.getMore('room-a'), RoomHistoryManager.getMore('room-b')])).resolves.toEqual([
			undefined,
			undefined,
		]);

		expect(mockedGet).toHaveBeenCalledTimes(2);
		expect(Messages.state.storeMany).toHaveBeenCalledWith([expect.objectContaining({ _id: 'room-b-message', rid: 'room-b' })]);
		expect(RoomHistoryManager.isLoading('room-a')).toBe(false);
		expect(RoomHistoryManager.isLoading('room-b')).toBe(false);
	});

	it('does not request history once the session ended', async () => {
		mockedGetUserId.mockReturnValue(undefined);

		await expect(RoomHistoryManager.getMore('room-a')).resolves.toBeUndefined();
		await expect(RoomHistoryManager.getSurroundingMessages({ _id: 'message-id', rid: 'room-a' })).resolves.toBeUndefined();

		expect(mockedGet).not.toHaveBeenCalled();
	});

	it('requests history without a user when anonymous read is enabled', async () => {
		mockedGetUserId.mockReturnValue(undefined);
		mockedGetSetting.mockReturnValue({ value: true } as never);

		await expect(RoomHistoryManager.getMore('room-a')).resolves.toBeUndefined();

		expect(mockedGet).toHaveBeenCalledWith('/v1/rooms.history', { roomId: 'room-a', count: 50, showThreadMessages: false });
	});
});
