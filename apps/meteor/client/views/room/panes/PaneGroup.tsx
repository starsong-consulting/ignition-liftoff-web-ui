import { css } from '@rocket.chat/css-in-js';
import { Box, Icon } from '@rocket.chat/fuselage';
import { GenericMenu } from '@rocket.chat/ui-client';
import type { PointerEvent } from 'react';
import { memo, useEffect, useId, useLayoutEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import type { Dragged } from './DropLayer';
import PaneTab from './PaneTab';
import { setOpenMode, useOpenMode } from './bus';
import type { Arrangement, Group, Placement } from './layout';

export const TAB_BAR_HEIGHT = 34;

const tabBarStyle = css`
	flex-shrink: 0;
	user-select: none;
	height: ${TAB_BAR_HEIGHT}px;
	--pane-strip: color-mix(in srgb, var(--rcx-color-stroke-highlight) 8%, var(--rcx-color-surface-neutral));
	background: var(--pane-strip);
	box-shadow: inset 0 -1px 0 var(--rcx-color-stroke-light);
`;

const stripStyle = css`
	flex: 1;
	min-width: 0;
	margin-inline-start: 2px;
	height: 100%;
	overflow-x: auto;
	overflow-y: hidden;
	scrollbar-width: none;
`;

export type GroupActions = {
	onFocus: (rid: string) => void;
	onDrag: (dragged: Dragged) => void;
	onClose: (rids: string[]) => void;
	onSplit: (rid: string, where: Exclude<Placement, 'tab'>) => void;
	onArrange: (mode: Arrangement) => void;
	onEqualize: () => void;
	onPopOut: (beside: string, rid: string, tmid: string) => void;
};

type PaneGroupProps = {
	group: Group;
	focused: boolean;
	multiple: boolean;
	actions: GroupActions;
};

const PaneGroup = ({ group, focused, multiple, actions }: PaneGroupProps) => {
	const { onFocus, onClose, onSplit, onArrange, onEqualize } = actions;

	const { t } = useTranslation();
	const openMode = useOpenMode();
	const strip = useRef<HTMLDivElement>(null);
	const id = useId();
	useLayoutEffect(() => {
		const element = strip.current;
		if (!element) {
			return;
		}

		const reveal = () => element.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
		const observer = new ResizeObserver(reveal);
		observer.observe(element);
		reveal();
		return () => observer.disconnect();
	}, [group.active, group.views]);
	const items = [
		...(group.views.length > 1
			? [
					{ id: 'split-right', content: t('Panes_Move_tab_right'), onClick: () => onSplit(group.active, 'right') },
					{ id: 'split-below', content: t('Panes_Move_tab_below'), onClick: () => onSplit(group.active, 'below') },
				]
			: []),
		...(multiple
			? [
					{ id: 'equalize', content: t('Panes_Equalize'), onClick: onEqualize },
					{ id: 'columns', content: t('Panes_Arrange_columns'), onClick: () => onArrange('columns') },
					{ id: 'rows', content: t('Panes_Arrange_rows'), onClick: () => onArrange('rows') },
					{ id: 'grid', content: t('Panes_Arrange_grid'), onClick: () => onArrange('grid') },
					{ id: 'main', content: t('Panes_Arrange_main'), onClick: () => onArrange('main') },
				]
			: []),
		{ id: 'tabs', content: t('Panes_Arrange_tabs'), onClick: () => onArrange('tabs') },
		{
			id: 'close',
			content: group.views.length > 1 ? t('Panes_Close_all_tabs') : t('Panes_Close_pane'),
			onClick: () => onClose(group.views),
		},
	];
	const openModes = [
		{ mode: 'tab', label: t('Panes_Open_as_tab') },
		{ mode: 'tile', label: t('Panes_Open_in_new_pane') },
		{ mode: 'replace', label: t('Panes_Open_in_place') },
	] as const;
	const openItems = openModes.map(({ mode, label }) => ({
		id: `open-${mode}`,
		content: label,
		addon: mode === openMode ? <Icon name='check' size='x16' /> : undefined,
		onClick: () => setOpenMode(mode),
	}));

	// Keep tab moves inside the workspace. Native drag sessions can stall input in the Windows webview.
	const press = useRef<{ id: number; x: number; y: number; source: HTMLElement } | undefined>(undefined);
	useEffect(() => {
		const cancel = () => {
			const start = press.current;
			press.current = undefined;
			if (start?.source.hasPointerCapture(start.id)) {
				start.source.releasePointerCapture(start.id);
			}
		};
		const escape = (event: KeyboardEvent) => {
			if (event.key === 'Escape') {
				cancel();
			}
		};
		window.addEventListener('keydown', escape, true);
		window.addEventListener('blur', cancel);
		return () => {
			cancel();
			window.removeEventListener('keydown', escape, true);
			window.removeEventListener('blur', cancel);
		};
	}, []);
	const handlePointerDown = (event: PointerEvent<HTMLElement>) => {
		if (!event.isPrimary || event.button !== 0 || !(event.target instanceof Element)) {
			return;
		}
		if (!event.currentTarget.contains(event.target) || event.target.closest('button')) {
			return;
		}
		const source = event.target.closest<HTMLElement>('[data-pane-tab]') ?? event.currentTarget;
		source.setPointerCapture(event.pointerId);
		press.current = { id: event.pointerId, x: event.clientX, y: event.clientY, source };
	};
	const handlePointerMove = (event: PointerEvent<HTMLElement>) => {
		const start = press.current;
		if (!start || start.id !== event.pointerId || !(event.buttons & 1)) {
			return;
		}
		if (Math.hypot(event.clientX - start.x, event.clientY - start.y) < 5) {
			return;
		}
		press.current = undefined;
		start.source.releasePointerCapture(start.id);
		const view = start.source.dataset.paneTab;
		actions.onDrag(view ? { views: [view], active: view } : { views: group.views, active: group.active });
	};

	return (
		<Box
			display='flex'
			flexDirection='column'
			width='full'
			minWidth={0}
			onPointerDownCapture={() => !focused && onFocus(group.active)}
			data-pane-group={group.id}
			data-pane-focused={focused}
		>
			<Box
				display='flex'
				alignItems='flex-start'
				className={tabBarStyle}
				onPointerDown={handlePointerDown}
				onPointerMove={handlePointerMove}
				onLostPointerCapture={() => {
					press.current = undefined;
				}}
				onDragStart={(event) => event.preventDefault()}
			>
				<Box
					ref={strip}
					position='relative'
					onKeyDown={(event) => {
						const tabs = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]'));
						const index = tabs.findIndex((tab) => tab === event.target);
						if (index < 0 || !['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)) {
							return;
						}
						event.preventDefault();
						const forward = (event.key === 'ArrowRight') !== (getComputedStyle(event.currentTarget).direction === 'rtl');
						const edge = event.key === 'Home' ? 0 : tabs.length - 1;
						const next = event.key.startsWith('Arrow') ? (index + (forward ? 1 : -1) + tabs.length) % tabs.length : edge;
						tabs[next].focus();
					}}
					display='flex'
					alignItems='flex-start'
					className={stripStyle}
					onWheel={(event) => {
						if (!event.deltaX && !event.shiftKey && !event.ctrlKey) {
							event.currentTarget.scrollLeft += event.deltaY;
						}
					}}
				>
					{/* Close buttons share the visual strip but are not children of the accessible tab list. */}
					<Box
						role='tablist'
						aria-owns={group.views.map((_, index) => `${id}-${index}`).join(' ')}
						position='absolute'
						width='full'
						height='full'
						style={{ pointerEvents: 'none' }}
					/>
					{group.views.map((rid, index) => (
						<PaneTab
							key={rid}
							id={`${id}-${index}`}
							rid={rid}
							active={rid === group.active}
							onActivate={onFocus}
							onClose={(view) => onClose([view])}
						/>
					))}
				</Box>
				<Box alignSelf='center' marginInlineEnd={4}>
					<GenericMenu title={t('Panes_Options')} icon='kebab' sections={[{ items }, { title: t('Panes_Open_rooms'), items: openItems }]} />
				</Box>
			</Box>
		</Box>
	);
};

export default memo(PaneGroup);
