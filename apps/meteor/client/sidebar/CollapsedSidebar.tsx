import { FocusScope } from '@react-aria/focus';
import { Badge, Box, NavBarItem } from '@rocket.chat/fuselage';
import { GenericMenu } from '@rocket.chat/ui-client';
import type { To } from '@rocket.chat/ui-contexts';
import { useRouter, useUser, useUserSubscriptions } from '@rocket.chat/ui-contexts';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import tinykeys from 'tinykeys';

import SidebarToggleIcon from './SidebarToggleIcon';
import { toggleSidebar } from './sidebarLayout';
import { getSubscriptionUnreadData } from '../../lib/getSubscriptionUnreadData';
import { RoomIcon } from '../components/RoomIcon';
import { roomCoordinator } from '../lib/rooms/roomCoordinator';
import NavBarItemCreateNew from '../navbar/NavBarPagesGroup/NavBarItemCreateNew';
import NavBarItemDirectoryPage from '../navbar/NavBarPagesGroup/NavBarItemDirectoryPage';
import NavBarItemHomePage from '../navbar/NavBarPagesGroup/NavBarItemHomePage';
import NavBarSearch from '../navbar/NavBarSearch';
import { UserMenu } from '../navbar/NavBarSettingsToolbar';
import PaneLayoutMenu from '../navbar/PaneLayoutMenu';
import { usePaneSummary } from '../views/room/panes/bus';

export const COLLAPSED_SIDEBAR_WIDTH = 48;

const openRooms = { open: { $ne: false }, archived: { $ne: true } };

const useUnreadRooms = () => {
	const { t } = useTranslation();
	const router = useRouter();
	const { openViews } = usePaneSummary();
	const subscriptions = useUserSubscriptions(openRooms);
	return subscriptions.flatMap((room) => {
		if (openViews.has(room.rid)) {
			return [];
		}
		const { highlightUnread, showUnread, unreadCount, unreadVariant } = getSubscriptionUnreadData(room, t);
		if (!highlightUnread && !showUnread) {
			return [];
		}
		const path = roomCoordinator.getRouteLink(room.t, room);
		if (!path) {
			return [];
		}
		const name = roomCoordinator.getRoomName(room.t, room) || room.rid;
		return [
			{
				id: room.rid,
				content: name,
				textValue: name,
				status: <RoomIcon room={room} />,
				addon: showUnread && <Badge variant={unreadVariant}>{unreadCount.total}</Badge>,
				onClick: () => router.navigate(path as To),
			},
		];
	});
};

/** The collapsed sidebar: one column of icons for the pages, room search, layouts and the user menu. */
const CollapsedSidebar = () => {
	const { t } = useTranslation();
	const user = useUser();
	const unreadRooms = useUnreadRooms();
	const [searching, setSearching] = useState(false);

	useEffect(
		() =>
			tinykeys(window, {
				'$mod+K': (event) => {
					event.preventDefault();
					setSearching(true);
				},
				'$mod+P': (event) => {
					event.preventDefault();
					setSearching(true);
				},
			}),
		[],
	);

	return (
		<Box
			is='nav'
			aria-label={t('Sidebar')}
			display='flex'
			flexDirection='column'
			alignItems='center'
			height='full'
			paddingBlock={8}
			style={{ gap: 4 }}
		>
			<NavBarItem
				icon={<SidebarToggleIcon collapsed />}
				title={`${t('Sidebar_show')} (Ctrl/Cmd+\\)`}
				aria-pressed={false}
				onClick={toggleSidebar}
			/>
			{unreadRooms.length > 0 && (
				<Box position='relative'>
					<GenericMenu icon='bell' title={`${t('Unread_Rooms')} (${unreadRooms.length})`} placement='right-start' items={unreadRooms} />
					<Box position='absolute' style={{ top: -4, right: -5, pointerEvents: 'none' }}>
						<Badge variant='primary'>{unreadRooms.length}</Badge>
					</Box>
				</Box>
			)}
			<NavBarItemHomePage title={t('Home')} />
			<NavBarItemDirectoryPage title={t('Directory')} />
			<NavBarItemCreateNew placement='right-start' />
			<Box position='relative'>
				<NavBarItem icon='magnifier' title={`${t('Search_rooms')} (Ctrl/Cmd+K)`} pressed={searching} onClick={() => setSearching(true)} />
				{searching && (
					// Not a PopoverSurface: its overflow would clip the results list, which hangs below the input.
					<Box
						position='absolute'
						zIndex={100}
						backgroundColor='light'
						elevation='2'
						borderRadius='medium'
						paddingBlock={8}
						style={{ top: -8, left: 'calc(100% + 10px)', width: 320 }}
					>
						<FocusScope contain>
							<NavBarSearch autoFocus onClose={() => setSearching(false)} />
						</FocusScope>
					</Box>
				)}
			</Box>
			<Box flexGrow={1} />
			<PaneLayoutMenu placement='right-end' />
			{user && <UserMenu user={user} placement='right-end' />}
		</Box>
	);
};

export default CollapsedSidebar;
