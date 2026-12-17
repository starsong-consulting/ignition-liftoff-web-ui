import { css } from '@rocket.chat/css-in-js';
import { Box, Icon } from '@rocket.chat/fuselage';
import { GenericMenu } from '@rocket.chat/ui-client';
import type { DragEvent } from 'react';
import { memo, useLayoutEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import PaneTab from './PaneTab';
import { setOpenMode, useOpenMode } from './bus';
import type { Arrangement, Group, Placement } from './layout';
import { GROUP_DRAG_TYPE, VIEW_DRAG_TYPE } from './views';

export const TAB_BAR_HEIGHT = 34;

const tabBarStyle = css`
	flex-shrink: 0;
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

	// Dragging the empty part of the bar carries every tab of the pane; a tab sets its own view.
	const handleDragStart = (event: DragEvent<HTMLElement>) => {
		if (!event.dataTransfer.types.includes(VIEW_DRAG_TYPE) && (event.target as Element).getAttribute?.('role') === 'tablist') {
			event.dataTransfer.setData(VIEW_DRAG_TYPE, group.active);
			event.dataTransfer.setData(GROUP_DRAG_TYPE, JSON.stringify(group.views));
			event.dataTransfer.effectAllowed = 'move';
		}
	};

	return (
		<Box
			display='flex'
			flexDirection='column'
			width='full'
			minWidth={0}
			onPointerDownCapture={() => !focused && onFocus(group.active)}
			onDragStart={handleDragStart}
			data-pane-group={group.id}
			data-pane-focused={focused}
		>
			<Box role='tablist' draggable display='flex' alignItems='flex-start' className={tabBarStyle}>
				<Box
					ref={strip}
					display='flex'
					alignItems='flex-start'
					className={stripStyle}
					onWheel={(event) => {
						if (!event.deltaX && !event.shiftKey && !event.ctrlKey) {
							event.currentTarget.scrollLeft += event.deltaY;
						}
					}}
				>
					{group.views.map((rid) => (
						<PaneTab key={rid} rid={rid} active={rid === group.active} onActivate={onFocus} onClose={(view) => onClose([view])} />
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
