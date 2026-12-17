import type { AtLeast, INotificationDesktop, ISubscription, IUser } from '@rocket.chat/core-typings';
import { useStableCallback } from '@rocket.chat/fuselage-hooks';
import { clientCallbacks, useEmbeddedLayout } from '@rocket.chat/ui-client';
import { useCustomSound, useRouter, useStream, useUserPreference } from '@rocket.chat/ui-contexts';
import { useEffect } from 'react';

import { useDesktopNotification } from './useDesktopNotification';
import { useNewMessageNotification } from './useNewMessageNotification';
import { RoomHistoryManager } from '../../../../lib/RoomHistoryManager';
import { RoomManager } from '../../../../lib/RoomManager';
import { queryClient } from '../../../../lib/queryClient';
import { roomsQueryKeys } from '../../../../lib/queryKeys';
import { fireGlobalEvent } from '../../../../lib/utils/fireGlobalEvent';
import { upsertThreadMessageInCache } from '../../../../lib/utils/threadMessageUtils';
import { usePaneSummary } from '../../../room/panes/bus';
import { parseView } from '../../../room/panes/views';

export const useNotifyUser = (user: IUser) => {
	const router = useRouter();
	const { focused } = usePaneSummary();
	const isLayoutEmbedded = useEmbeddedLayout();
	const notifyUserStream = useStream('notify-user');
	const muteFocusedConversations = useUserPreference('muteFocusedConversations');
	const { notificationSounds } = useCustomSound();
	const newMessageNotification = useNewMessageNotification();
	const showDesktopNotification = useDesktopNotification();

	const notifyNewRoom = useStableCallback(async (sub: AtLeast<ISubscription, 'rid'>): Promise<void> => {
		if (user.status === 'busy') {
			return;
		}

		if ((!router.getRouteParameters().name || router.getRouteParameters().name !== sub.name) && !sub.ls && sub.alert === true) {
			notificationSounds.playNewRoom();
		}
	});

	const notifyNewMessageAudioAndDesktop = useStableCallback((notification: INotificationDesktop) => {
		const hasFocus = document.hasFocus();

		const openedRoomId = ['channel', 'group', 'direct'].includes(router.getRouteName() || '') ? RoomManager.opened : undefined;

		const { rid, _id, conferenceId } = notification.payload;
		if (!conferenceId) {
			void RoomHistoryManager.recoverNotifiedMessage(rid, _id)
				.then((message) => {
					if (!message) {
						return;
					}
					if (message.tmid && queryClient.getQueryData(roomsQueryKeys.threadMessages(rid, message.tmid))) {
						upsertThreadMessageInCache(message, rid, message.tmid);
					}
					return clientCallbacks.run('streamNewMessage', message);
				})
				.catch((error) => console.warn('Failed to retrieve notified message', error));
		}
		const active = focused ? parseView(focused) : { rid: openedRoomId, tmid: undefined };
		const messageIsInOpenedRoom = active.rid === rid && (!active.tmid || active.tmid === notification.payload.tmid);

		fireGlobalEvent('notification', {
			notification,
			fromOpenedRoom: messageIsInOpenedRoom,
			hasFocus,
		});

		if (isLayoutEmbedded) {
			if (!hasFocus && messageIsInOpenedRoom) {
				// Play a notification sound
				newMessageNotification(notification.payload);
				showDesktopNotification(notification);
			}
		} else if (!hasFocus || !messageIsInOpenedRoom || !muteFocusedConversations) {
			// Play a notification sound
			newMessageNotification(notification.payload);
			showDesktopNotification(notification);
		}
	});

	useEffect(() => {
		const unsubNotification = notifyUserStream(`${user._id}/notification`, notifyNewMessageAudioAndDesktop);

		const unsubSubs = notifyUserStream(`${user._id}/subscriptions-changed`, (action, sub) => {
			if (action !== 'inserted') {
				return;
			}

			void notifyNewRoom(sub);
		});

		return () => {
			unsubNotification();
			unsubSubs();
		};
	}, [notifyNewMessageAudioAndDesktop, notifyNewRoom, notifyUserStream, router, user._id]);

	useEffect(() => () => notificationSounds.stopNewRoom(), [notificationSounds]);
};
