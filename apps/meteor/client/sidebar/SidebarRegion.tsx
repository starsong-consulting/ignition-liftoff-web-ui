import { FocusScope } from '@react-aria/focus';
import { css } from '@rocket.chat/css-in-js';
import { Box } from '@rocket.chat/fuselage';
import { useLayout } from '@rocket.chat/ui-contexts';
import type { PointerEvent } from 'react';
import { memo, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import tinykeys from 'tinykeys';

import CollapsedSidebar, { COLLAPSED_SIDEBAR_WIDTH } from './CollapsedSidebar';
import Sidebar from './Sidebar';
import { SIDEBAR_MAX_WIDTH, SIDEBAR_MIN_WIDTH, setSidebarLayout, toggleSidebar, useSidebarLayout } from './sidebarLayout';

const SidebarRegion = () => {
	const { t } = useTranslation();
	const { sidebar } = useLayout();
	const { width, collapsed } = useSidebarLayout();
	const region = useRef<HTMLElement>(null);
	const [resizing, setResizing] = useState(false);
	const customized = !sidebar.shouldToggle;

	useEffect(
		() =>
			tinykeys(window, {
				'$mod+Backslash': (event) => {
					event.preventDefault();
					toggleSidebar();
				},
			}),
		[],
	);

	const resize = (event: PointerEvent<HTMLElement>) => {
		if (!event.currentTarget.hasPointerCapture(event.pointerId) || !region.current) {
			return;
		}
		const { left } = region.current.getBoundingClientRect();
		setSidebarLayout({
			collapsed: false,
			width: Math.round(Math.min(SIDEBAR_MAX_WIDTH, Math.max(SIDEBAR_MIN_WIDTH, event.clientX - left))),
		});
	};

	const sidebarMobileClass = css`
		position: absolute;
		user-select: none;
		transform: translate3d(-100%, 0, 0);
		-webkit-tap-highlight-color: rgba(0, 0, 0, 0);
		-webkit-user-drag: none;
		touch-action: pan-y;
		will-change: transform;

		.rtl & {
			transform: translate3d(200%, 0, 0);

			&.opened {
				box-shadow: rgba(0, 0, 0, 0.3) 0px 0px 15px 1px;
				transform: translate3d(0px, 0px, 0px);
			}
		}
	`;

	const sideBarStyle = css`
		position: relative;
		z-index: 2;
		display: flex;
		flex-direction: column;
		height: 100%;
		user-select: none;
		transition: transform 0.3s;
		width: var(--sidebar-width);
		min-width: var(--sidebar-width);

		> .sidebar-region-item:not(:last-child) {
			visibility: hidden;
		}

		&.opened {
			box-shadow: rgba(0, 0, 0, 0.3) 0px 0px 15px 1px;
			transform: translate3d(0px, 0px, 0px);
		}

		&:not(:has(.rcx-sidebar__fixed-width)) {
			// 1600px to 1919px
			// using em unit base 16
			@media (min-width: 100em) {
				width: var(--sidebar-md-width);
				min-width: var(--sidebar-md-width);
			}

			// 1920px and up
			// using em unit base 16
			@media (min-width: 120em) {
				width: var(--sidebar-lg-width);
				min-width: var(--sidebar-lg-width);
			}
		}
	`;

	const sidebarWrapStyle = css`
		position: absolute;
		z-index: 1;
		top: 0;
		left: 0;
		height: 100%;
		user-select: none;
		transition: opacity 0.3s;
		-webkit-tap-highlight-color: rgba(0, 0, 0, 0);
		touch-action: pan-y;
		-webkit-user-drag: none;

		&.opened {
			width: 100%;
			background-color: rgb(0, 0, 0);
			opacity: 0.8;
		}
	`;

	return (
		<FocusScope>
			<Box
				ref={region}
				id='sidebar-region'
				className={[
					'rcx-sidebar',
					!sidebar.isCollapsed && sidebar.shouldToggle && 'opened',
					sideBarStyle,
					sidebar.shouldToggle && sidebarMobileClass,
				].filter(Boolean)}
				style={
					customized && (collapsed || width)
						? {
								width: collapsed ? COLLAPSED_SIDEBAR_WIDTH : width,
								minWidth: collapsed ? COLLAPSED_SIDEBAR_WIDTH : width,
								transition: resizing ? 'none' : 'width 0.15s, min-width 0.15s',
							}
						: undefined
				}
			>
				{customized && collapsed ? (
					<CollapsedSidebar />
				) : (
					<Box display='flex' flexDirection='column' width='full' height='full' style={{ overflow: 'hidden' }}>
						<Sidebar />
					</Box>
				)}
				{customized && (
					<Box
						role='separator'
						aria-valuemin={COLLAPSED_SIDEBAR_WIDTH}
						aria-valuemax={SIDEBAR_MAX_WIDTH}
						aria-valuenow={collapsed ? COLLAPSED_SIDEBAR_WIDTH : (width ?? region.current?.offsetWidth ?? SIDEBAR_MIN_WIDTH)}
						tabIndex={0}
						aria-orientation='vertical'
						aria-label={t('Sidebar_resize')}
						title={t('Sidebar_resize_hint')}
						onDoubleClick={toggleSidebar}
						onPointerDown={(event: PointerEvent<HTMLElement>) => {
							event.currentTarget.setPointerCapture(event.pointerId);
							setResizing(true);
						}}
						onPointerMove={resize}
						onPointerUp={() => setResizing(false)}
						onKeyDown={(event) => {
							const current = region.current?.getBoundingClientRect().width ?? SIDEBAR_MIN_WIDTH;
							if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
								event.preventDefault();
								setSidebarLayout({
									collapsed: false,
									width: Math.min(SIDEBAR_MAX_WIDTH, Math.max(SIDEBAR_MIN_WIDTH, current + (event.key === 'ArrowLeft' ? -16 : 16))),
								});
							}
						}}
						style={{
							position: 'absolute',
							top: 0,
							right: -3,
							width: 6,
							height: '100%',
							zIndex: 10,
							cursor: 'col-resize',
							touchAction: 'none',
						}}
					/>
				)}
			</Box>
			{sidebar.shouldToggle && (
				<Box className={[sidebarWrapStyle, !sidebar.isCollapsed && 'opened'].filter(Boolean)} onClick={() => sidebar.toggle()} />
			)}
		</FocusScope>
	);
};

export default memo(SidebarRegion);
