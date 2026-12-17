import type { IMessage, IRoom } from '@rocket.chat/core-typings';
import { Emitter } from '@rocket.chat/emitter';
import { createPredicateFromFilter } from '@rocket.chat/mongo-adapter';
import { clientCallbacks } from '@rocket.chat/ui-client';
import type { Filter } from 'mongodb';

import { RoomManager } from './RoomManager';
import { Messages, Subscriptions } from '../stores';
import { upsertMessage, RoomHistoryManager } from './RoomHistoryManager';
import { sdk } from './SDKClient';
import { roomCoordinator } from './rooms/roomCoordinator';
import { fireGlobalEvent } from './utils/fireGlobalEvent';
import { getConfig } from './utils/getConfig';
import { modifyMessageOnFilesDelete } from './utils/modifyMessageOnFilesDelete';

const maxRoomsOpen = parseInt(getConfig('maxRoomsOpen') ?? '5') || 5;

type ListenRoomPropsByRidProps = keyof OpenedRoom;
type ListenRoomPropsByRidPropsEvent = `${string}/${ListenRoomPropsByRidProps}`;

const listener = new Emitter<{
	[key in ListenRoomPropsByRidPropsEvent]: undefined;
}>();

type OpenedRoom = {
	typeName: string;
	rid: IRoom['_id'];
	ready: boolean;
	dom?: Node;
	streamActive?: boolean;
	unreadSince: Date | undefined;
	lastSeen: Date;
	unreadFirstId?: string;
	stream?: {
		stop: () => void;
	};
};

const openedRooms: Record<string, OpenedRoom> = {};

function close(typeName: string) {
	if (openedRooms[typeName]) {
		openedRooms[typeName].stream?.stop();

		openedRooms[typeName].ready = false;

		delete openedRooms[typeName].dom;

		const { rid } = openedRooms[typeName];
		delete openedRooms[typeName];

		if (rid) {
			RoomManager.close(rid);
			return RoomHistoryManager.close(rid);
		}
	}
}

// Rooms on screen in panes keep their message stream however many other rooms were opened since. Nothing opens a
// room again while it stays on screen, so closing one would leave its pane blank.
const retained = new Map<IRoom['_id'], number>();

function retain(rid: IRoom['_id']) {
	retained.set(rid, (retained.get(rid) ?? 0) + 1);
	return () => {
		const count = (retained.get(rid) ?? 1) - 1;
		if (count > 0) {
			retained.set(rid, count);
		} else {
			retained.delete(rid);
		}
	};
}

function closeOlderRooms() {
	const closable = Object.values(openedRooms).filter((room) => !retained.has(room.rid));
	if (closable.length <= maxRoomsOpen) {
		return;
	}
	const roomsToClose = closable.sort((a, b) => b.lastSeen.getTime() - a.lastSeen.getTime()).slice(maxRoomsOpen);
	return roomsToClose.map((roomToClose) => close(roomToClose.typeName));
}

async function closeAllRooms() {
	for await (const openedRoom of Object.values(openedRooms)) {
		await close(openedRoom.typeName);
	}
}

function listenRoomPropsByRid<T extends ListenRoomPropsByRidProps>(
	rid: IRoom['_id'],
	prop: T,
): {
	subscribe: (cb: () => void) => () => void;
	getSnapshotValue: () => OpenedRoom[T];
} {
	return {
		subscribe: (cb: () => void) => {
			return listener.on(`${rid}/${prop}`, cb);
		},
		getSnapshotValue: (): OpenedRoom[T] => {
			return getOpenedRoomByRid(rid)?.[prop] as OpenedRoom[T];
		},
	};
}

function setPropertyByRid<T extends ListenRoomPropsByRidProps>(room: OpenedRoom, prop: T, value: OpenedRoom[T]): OpenedRoom[T] | undefined;
function setPropertyByRid<T extends ListenRoomPropsByRidProps>(rid: IRoom['_id'], prop: T, value: OpenedRoom[T]): OpenedRoom[T] | undefined;
function setPropertyByRid<T extends ListenRoomPropsByRidProps>(
	ridOrRoom: IRoom['_id'] | OpenedRoom,
	prop: T,
	value: OpenedRoom[T],
): OpenedRoom[T] | undefined {
	const room = typeof ridOrRoom === 'string' ? getOpenedRoomByRid(ridOrRoom) : ridOrRoom;
	const rid = typeof ridOrRoom === 'string' ? ridOrRoom : room?.rid;
	if (!room) {
		return;
	}
	room[prop] = value;
	listener.emit(`${rid}/${prop}`);
}

function getOpenedRoomByRid(rid: IRoom['_id']) {
	return Object.keys(openedRooms)
		.map((typeName) => openedRooms[typeName])
		.find((openedRoom) => openedRoom.rid === rid);
}

function createDeleteQuery({
	excludePinned,
	ignoreDiscussion,
	rid,
	ts,
	users,
	ids,
}: {
	rid: IMessage['rid'];
	excludePinned: boolean;
	ignoreDiscussion: boolean;
	ts: Record<string, Date>;
	users: string[];
	ids?: string[];
}) {
	const query: Filter<IMessage> = { rid };

	if (ids) {
		query._id = { $in: ids };
	} else {
		query.ts = ts;
	}
	if (excludePinned) {
		query.pinned = { $ne: true };
	}
	if (ignoreDiscussion) {
		query.drid = { $exists: false };
	}
	if (users?.length) {
		query['u.username'] = { $in: users };
	}

	return query;
}

const openRoom = (typeName: string, record: OpenedRoom) => {
	// The route and pane can open the same room before its subscription is acknowledged.
	if (record.ready) {
		return;
	}

	const type = typeName.slice(0, 1);
	const name = typeName.slice(1);

	const room = roomCoordinator.getRoomDirectives(type).findRoom(name);

	if (!room) {
		return;
	}

	const streams: ReturnType<typeof sdk.stream>[] = [];

	streams.push(
		...[
			sdk.stream('room-messages', [record.rid], async (msg) => {
				// Should not send message to room if room has not loaded all the current messages
				// if (RoomHistoryManager.hasMoreNext(record.rid) !== false) {
				// 	return;
				// }
				// Do not load command messages into channel
				if (msg.t !== 'command') {
					const subscription = Subscriptions.state.find(({ rid }) => rid === record.rid);
					const isNew = !Messages.state.find((record) => record._id === msg._id && record.temp !== true);

					// Reactions and thread updates keep the original message timestamp.
					if (isNew && msg._updatedAt) {
						const age = Date.now() - new Date(msg._updatedAt).getTime();
						if (age > 2000) {
							console.warn(`[Message Delivery] First received ${age}ms after the last server update.`);
						}
					}

					await upsertMessage({ msg, subscription });
					if (isNew) {
						await clientCallbacks.run('streamNewMessage', msg);
					}
				}

				await clientCallbacks.run('streamMessage', { ...msg, name: room.name || '' });

				fireGlobalEvent('new-message', {
					...msg,
					name: room.name || '',
					room: {
						type,
						name,
					},
				});
			}),

			// when we receive a messages imported event we just clear the room history and fetch it again
			sdk.stream('notify-room', [`${record.rid}/messagesImported`], async () => {
				await RoomHistoryManager.clear(record.rid);
				await RoomHistoryManager.getMore(record.rid);
			}),
			sdk.stream('notify-room', [`${record.rid}/deleteMessage`], (msg) => {
				RoomHistoryManager.invalidateRecovery(record.rid, (message) => message._id === msg._id);
				Messages.state.delete(msg._id);

				// remove thread refenrece from deleted message
				Messages.state.update(
					(record) => record.tmid === msg._id,
					({ tmid: _, ...record }) => record,
				);
			}),
			sdk.stream('notify-room', [`${record.rid}/deleteMessageBulk`], async (params) => {
				const query = createDeleteQuery(params);
				const predicate = createPredicateFromFilter(query);
				RoomHistoryManager.invalidateRecovery(record.rid, predicate);

				if (params.filesOnly) {
					return Messages.state.update(predicate, (record) => modifyMessageOnFilesDelete(record, params.replaceFileAttachmentsWith));
				}

				if (params.showDeletedStatus) {
					return Messages.state.update(predicate, (record) => ({
						...record,
						t: 'rm',
						msg: '',
						urls: [],
						mentions: [],
						attachments: [],
						reactions: {},
					}));
				}

				return Messages.state.remove(predicate);
			}),

			sdk.stream('notify-room', [`${record.rid}/messagesRead`], ({ tmid, until }) => {
				if (tmid) {
					Messages.state.update(
						(record) => record.tmid === tmid && record.unread === true,
						({ unread: _, ...record }) => record,
					);
					return;
				}
				Messages.state.update(
					(r) =>
						r.rid === record.rid && r.unread === true && r.ts.getTime() < until.getTime() && (r.tmid === undefined || r.tshow === true),
					({ unread: _, ...r }) => r,
				);
			}),
		],
	);

	const [streamRoomMessages] = streams;

	void streamRoomMessages.ready().then(
		() => {
			if (record.ready) {
				setPropertyByRid(record, 'streamActive', true);
			}
		},
		(error: unknown) => {
			record.stream?.stop();
			record.ready = false;
			console.error('Failed to subscribe to room messages', error);
		},
	);

	record.stream = {
		stop: () => {
			streams.forEach((stream) => stream.stop());
		},
	};

	record.ready = true;
};

function open({ typeName, rid }: { typeName: string; rid: IRoom['_id'] }) {
	if (!openedRooms[typeName]) {
		openedRooms[typeName] = {
			typeName,
			rid,
			ready: false,
			unreadSince: undefined,
			lastSeen: new Date(),
		};
	}

	openedRooms[typeName].lastSeen = new Date();

	if (openedRooms[typeName].ready) {
		closeOlderRooms();
	}

	openRoom(typeName, openedRooms[typeName]);
}

let openedRoom: string | undefined = undefined;

export const LegacyRoomManager = {
	get openedRoom() {
		return openedRoom;
	},

	set openedRoom(rid) {
		openedRoom = rid;
	},

	get openedRooms() {
		return openedRooms;
	},
	listenRoomPropsByRid,
	setPropertyByRid,
	getOpenedRoomByRid,

	close,

	closeAllRooms,

	retain,

	open,
};
