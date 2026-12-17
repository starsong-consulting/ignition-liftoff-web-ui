import { css } from '@rocket.chat/css-in-js';
import { Box, IconButton } from '@rocket.chat/fuselage';
import type { KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';

import { parseView } from './views';
import { getSubscriptionUnreadData } from '../../../../lib/getSubscriptionUnreadData';
import { RoomIcon } from '../../../components/RoomIcon';
import { TabGlyph } from '../../../components/RoomIcon/TabGlyph';
import { roomCoordinator } from '../../../lib/rooms/roomCoordinator';
import { Rooms, Subscriptions } from '../../../stores';

const useTab = (view: string) => {
	const { t } = useTranslation();
	const { rid, tmid } = parseView(view);
	const subscription = Subscriptions.use((state) => state.find((record) => record.rid === rid));
	const room = Rooms.use((state) => state.get(rid));
	const activity = subscription && getSubscriptionUnreadData(subscription, t);
	const source = subscription ?? room;
	const roomName = source ? roomCoordinator.getRoomName(source.t, source) || rid : rid;

	return {
		// The subscription identifies which DM participant is the signed-in user.
		room: source,
		thread: !!tmid,
		name: tmid ? t('Panes_Thread_in__roomName__', { roomName }) : roomName,
		unread: activity?.showUnread ? activity.unreadCount.total : 0,
		alert: activity?.highlightUnread,
		mentioned: !subscription?.hideMentionStatus && !!(activity?.unreadCount.mentions || activity?.unreadCount.groupMentions),
	};
};

// The active tab shares the room's surface, so it reads as the front of its pane; the focused pane's tab carries an accent.
const tabStyle = css`
	position: relative;
	display: flex;
	align-items: center;
	gap: 4px;
	align-self: flex-end;
	height: 28px;
	padding-inline: 6px;
	min-width: 100px;
	max-width: 220px;
	color: color-mix(in srgb, var(--rcx-color-font-default) 65%, var(--rcx-color-font-hint));
	cursor: grab;
	user-select: none;

	&:hover {
		background: color-mix(in srgb, var(--rcx-color-surface-room) 55%, transparent);
		color: var(--rcx-color-font-default);
	}

	& .pane-tab__name {
		font-size: 13px;
		letter-spacing: -0.15px;
	}

	& [role='tab'] {
		display: flex;
		align-items: center;
		gap: 4px;
		min-width: 0;
		flex: 1;
		outline: none;
	}

	& [role='tab']::after {
		content: '';
		position: absolute;
		inset: 0;
	}

	& .pane-tab__close {
		position: relative;
	}

	&[data-active='false'] .pane-tab__close {
		position: absolute;
		inset-inline-end: 2px;
		visibility: hidden;
	}

	&[data-active='false']:hover .pane-tab__close {
		visibility: visible;
		background-color: color-mix(in srgb, var(--rcx-color-surface-room) 55%, var(--pane-strip));
		box-shadow: 0 0 0 2px var(--pane-strip);
	}

	&[data-active='false']:hover .pane-tab__close:hover {
		background-color: var(--pane-strip);
	}

	/* The active tab is the front of its pane: the room's own surface, full-strength text and a bar along its top,
	   blue in the focused pane and neutral in the others. */
	&[data-active='true'] {
		min-width: 126px;
		padding-inline-end: 3px;
		background: var(--rcx-color-surface-room);
		color: var(--rcx-color-font-default);
		font-weight: 600;
		box-shadow:
			inset 1px 0 0 var(--rcx-color-stroke-light),
			inset -1px 0 0 var(--rcx-color-stroke-light),
			inset 0 3px 0 var(--rcx-color-stroke-dark);
	}

	[data-pane-focused='true'] &[data-active='true'] {
		box-shadow:
			inset 1px 0 0 var(--rcx-color-stroke-light),
			inset -1px 0 0 var(--rcx-color-stroke-light),
			inset 0 3px 0 var(--rcx-color-stroke-highlight);
	}

	&:has([role='tab']:focus-visible) {
		outline: 2px solid var(--rcx-color-stroke-highlight);
		outline-offset: -2px;
	}
`;

const unreadStyle = css`
	flex-shrink: 0;
	min-width: 18px;
	padding: 0 5px;
	border-radius: 9px;
	text-align: center;
	color: var(--rcx-color-font-pure-white);
	background: var(--rcx-color-badge-background-level-2);

	&.pane-tab__dot {
		min-width: 8px;
		height: 8px;
		padding: 0;
		background: var(--rcx-color-stroke-highlight);
	}

	&.pane-tab__unread--mention {
		background: var(--rcx-color-badge-background-level-4);
	}
`;

type TabProps = {
	id: string;
	rid: string;
	active: boolean;
	onActivate: (rid: string) => void;
	onClose: (rid: string) => void;
};

/** One room or thread in a pane's tab bar; it can be dragged onto other panes. */
const PaneTab = ({ id, rid, active, onActivate, onClose }: TabProps) => {
	const { t } = useTranslation();
	const { room, name, unread, alert, mentioned, thread } = useTab(rid);

	return (
		<Box role='presentation' className={tabStyle} data-active={active}>
			<Box
				role='tab'
				id={id}
				tabIndex={active ? 0 : -1}
				aria-selected={active}
				data-pane-tab={rid}
				onClick={() => onActivate(rid)}
				onKeyDown={(event: KeyboardEvent) => {
					if (event.key === 'Enter' || event.key === ' ') {
						event.preventDefault();
						onActivate(rid);
					}
				}}
				title={name}
			>
				{thread ? <TabGlyph name='thread' /> : room && <RoomIcon room={room} placement='tab' size='x12' />}
				<Box is='span' className='pane-tab__name' withTruncatedText flexGrow={1} style={{ fontWeight: 'inherit' }}>
					{name}
				</Box>
				{alert && !unread && <Box is='span' role='img' aria-label={t('Unread')} className={[unreadStyle, 'pane-tab__dot']} />}
				{unread > 0 && (
					<Box is='span' fontScale='c2' className={[unreadStyle, mentioned && 'pane-tab__unread--mention'].filter(Boolean)}>
						{unread > 99 ? '99+' : unread}
					</Box>
				)}
			</Box>
			<IconButton
				tiny
				icon='cross'
				className='pane-tab__close'
				title={t('Close')}
				aria-label={t('Panes_Close__name__', { name })}
				onClick={(event) => {
					event.stopPropagation();
					onClose(rid);
				}}
			/>
		</Box>
	);
};

export default PaneTab;
