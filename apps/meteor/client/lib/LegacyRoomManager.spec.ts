import type { IMessage } from '@rocket.chat/core-typings';

import { LegacyRoomManager } from './LegacyRoomManager';
import { upsertMessage } from './RoomHistoryManager';
import { sdk } from './SDKClient';
import { Messages } from '../stores';

jest.mock('@rocket.chat/ui-client', () => ({ clientCallbacks: { run: jest.fn() } }));
jest.mock('./RoomManager', () => ({ RoomManager: { close: jest.fn() } }));
jest.mock('./RoomHistoryManager', () => ({ RoomHistoryManager: { close: jest.fn() }, upsertMessage: jest.fn() }));
jest.mock('./rooms/roomCoordinator', () => ({ roomCoordinator: { getRoomDirectives: () => ({ findRoom: () => ({ name: 'room' }) }) } }));
jest.mock('./utils/fireGlobalEvent', () => ({ fireGlobalEvent: jest.fn() }));
jest.mock('./utils/getConfig', () => ({ getConfig: jest.fn() }));
jest.mock('../stores', () => ({ Messages: { state: { find: jest.fn() } }, Subscriptions: { state: { find: jest.fn() } } }));
jest.mock('./SDKClient', () => ({ sdk: { stream: jest.fn(() => ({ ready: () => Promise.resolve(), stop: jest.fn() })) } }));

const room = { typeName: 'croom', rid: 'room-id' };
const message: IMessage = {
	_id: 'message-id',
	rid: room.rid,
	msg: 'hello',
	u: { _id: 'user-id', username: 'user' },
	ts: new Date(0),
	_updatedAt: new Date(0),
};
const listeners = () => jest.mocked(sdk.stream).mock.calls.filter(([name]) => name === 'room-messages');
const receive = (msg: IMessage) => (listeners()[0][2] as (msg: IMessage) => void | Promise<void>)(msg);

describe('room message delivery', () => {
	beforeEach(() => {
		jest.spyOn(console, 'warn').mockImplementation(() => undefined);
	});

	afterEach(() => {
		LegacyRoomManager.close(room.typeName);
		jest.restoreAllMocks();
		jest.clearAllMocks();
	});

	it('registers a single listener when the route and pane open before the stream is ready', async () => {
		LegacyRoomManager.open(room);
		LegacyRoomManager.open(room);
		expect(listeners()).toHaveLength(1);
		await Promise.resolve();
		expect(LegacyRoomManager.getOpenedRoomByRid(room.rid)?.streamActive).toBe(true);
		LegacyRoomManager.close(room.typeName);
		expect(jest.mocked(sdk.stream).mock.results[0].value.stop).toHaveBeenCalledTimes(1);
	});

	it('does not report the age of an old message as delivery time for a fresh update', async () => {
		LegacyRoomManager.open(room);
		await receive({ ...message, _updatedAt: new Date() });
		expect(console.warn).not.toHaveBeenCalled();
		expect(upsertMessage).toHaveBeenCalledTimes(1);
	});

	it('warns for a late first delivery but not a replay of a known message', async () => {
		LegacyRoomManager.open(room);
		await receive(message);
		jest.mocked(Messages.state.find).mockReturnValueOnce(message);
		await receive(message);
		expect(console.warn).toHaveBeenCalledTimes(1);
		expect(upsertMessage).toHaveBeenCalledTimes(2);
	});
});
