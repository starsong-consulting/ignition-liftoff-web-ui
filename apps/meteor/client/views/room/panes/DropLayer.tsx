import { Box } from '@rocket.chat/fuselage';
import type { CSSProperties, DragEvent, PointerEvent } from 'react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { TAB_BAR_HEIGHT } from './PaneGroup';
import type { Bounds, Divider, Placement, VisibleGroup } from './layout';
import { VIEW_DRAG_TYPE } from './views';
import { roomCoordinator } from '../../../lib/rooms/roomCoordinator';
import { Subscriptions } from '../../../stores';

/** The room a link points at, if it is one of the user's rooms. */
export const roomFromHref = (href: string): string | undefined => {
	let pathname: string;
	try {
		const url = new URL(href, window.location.href);
		if (url.origin !== window.location.origin) {
			return undefined;
		}
		pathname = url.pathname;
	} catch {
		return undefined;
	}
	return Subscriptions.state.find((subscription) => {
		const link = roomCoordinator.getRouteLink(subscription.t, subscription);
		return !!link && pathname.endsWith(link);
	})?.rid;
};

export const isRoomDrag = (event: globalThis.DragEvent): boolean => {
	const types = Array.from(event.dataTransfer?.types ?? []);
	if (types.includes(VIEW_DRAG_TYPE)) {
		return true;
	}
	const link = types.includes('text/uri-list') && (event.target as Element | null)?.closest?.('a[href]');
	return !!link && !!roomFromHref((link as HTMLAnchorElement).href);
};

/** What was dropped: one view, or every view of a dragged tab group, and which of them should be in front. */
export type Dragged = { views: string[]; active: string };

const dropped = (event: DragEvent): Dragged | undefined => {
	const active = event.dataTransfer.getData(VIEW_DRAG_TYPE) || roomFromHref(event.dataTransfer.getData('text/uri-list').split('\n')[0]);
	return active ? { views: [active], active } : undefined;
};

export type Drop =
	| { kind: 'group'; groupId: string; beside: string; where: Placement }
	| { kind: 'between'; splitId: string; index: number }
	| { kind: 'edge'; where: Exclude<Placement, 'tab'> };

const STRIP = 28;

type DropEvent = DragEvent<HTMLElement> | PointerEvent<HTMLElement>;

/** The tab bar or the middle makes a tab, an edge splits that side off. */
const zoneOf = (event: DropEvent): Placement => {
	const box = event.currentTarget.getBoundingClientRect();
	if (event.clientY - box.top < TAB_BAR_HEIGHT) {
		return 'tab';
	}
	const x = (event.clientX - box.left) / box.width;
	const y = (event.clientY - box.top) / box.height;
	if (x > 0.25 && x < 0.75 && y > 0.25 && y < 0.75) {
		return 'tab';
	}
	const distances: [Placement, number][] = [
		['left', x],
		['right', 1 - x],
		['above', y],
		['below', 1 - y],
	];
	return distances.reduce((nearest, candidate) => (candidate[1] < nearest[1] ? candidate : nearest))[0];
};

const previewStyle = (where: Placement): CSSProperties => ({
	position: 'absolute',
	inset: 6,
	...(where === 'tab' && { inset: '25%' }),
	...(where === 'left' && { right: '50%' }),
	...(where === 'right' && { left: '50%' }),
	...(where === 'above' && { bottom: '50%' }),
	...(where === 'below' && { top: '50%' }),
	display: 'flex',
	alignItems: 'center',
	justifyContent: 'center',
	borderRadius: 8,
	border: '2px solid var(--rcx-color-stroke-highlight)',
	background: 'color-mix(in srgb, var(--rcx-color-stroke-highlight) 14%, transparent)',
	pointerEvents: 'none',
	transition: 'inset 0.12s ease-out',
});

const labelStyle: CSSProperties = {
	padding: '4px 10px',
	borderRadius: 6,
	background: 'var(--rcx-color-stroke-highlight)',
	color: 'var(--rcx-color-font-pure-white)',
	whiteSpace: 'nowrap',
	pointerEvents: 'none',
};

const stripStyle = (active: boolean): CSSProperties => ({
	display: 'flex',
	alignItems: 'center',
	justifyContent: 'center',
	borderRadius: 6,
	background: `color-mix(in srgb, var(--rcx-color-stroke-highlight) ${active ? 30 : 8}%, transparent)`,
	boxShadow: active ? 'inset 0 0 0 2px var(--rcx-color-stroke-highlight)' : 'none',
	overflow: 'visible',
});

const splitLabels = {
	tab: 'Panes_Drop_tab',
	left: 'Panes_Drop_split_left',
	right: 'Panes_Drop_split_right',
	above: 'Panes_Drop_split_above',
	below: 'Panes_Drop_split_below',
} as const;
const edgeLabels = {
	left: 'Panes_Drop_edge_left',
	right: 'Panes_Drop_edge_right',
	above: 'Panes_Drop_edge_above',
	below: 'Panes_Drop_edge_below',
} as const;

// A new tab lands in the tab bar, so the bar lights up along with the middle of the pane.
const tabBarPreview: CSSProperties = {
	position: 'absolute',
	left: 0,
	right: 0,
	top: 0,
	height: TAB_BAR_HEIGHT,
	boxShadow: 'inset 0 0 0 2px var(--rcx-color-stroke-highlight)',
	background: 'color-mix(in srgb, var(--rcx-color-stroke-highlight) 14%, transparent)',
	pointerEvents: 'none',
};

const rect = ({ x, y, width, height }: Bounds): CSSProperties => ({ position: 'absolute', left: x, top: y, width, height });

type DropLayerProps = {
	dragging: Dragged | 'native';
	visible: VisibleGroup[];
	dividers: Divider[];
	size: { width: number; height: number };
	onDrop: (dragged: Dragged, drop: Drop) => void;
};

/** Targets that cover the workspace while a room is dragged: each pane, the gaps between panes and the outer edges. */
const DropLayer = ({ dragging, visible, dividers, size, onDrop }: DropLayerProps) => {
	const { t } = useTranslation();
	const [hover, setHover] = useState<Drop | undefined>();

	const target = (drop: Drop) => {
		const at = (event: DropEvent): Drop => (drop.kind === 'group' ? { ...drop, where: zoneOf(event) } : drop);
		const preview = (event: DropEvent) => {
			const next = at(event);
			setHover((current) => (JSON.stringify(current) === JSON.stringify(next) ? current : next));
		};
		const leave = () => setHover(undefined);
		if (dragging !== 'native') {
			return {
				onPointerMove: preview,
				onPointerLeave: leave,
				onPointerUp: (event: PointerEvent<HTMLElement>) => {
					if (event.isPrimary && event.button === 0) {
						onDrop(dragging, at(event));
					}
				},
			};
		}
		return {
			onDragOver: (event: DragEvent<HTMLElement>) => {
				event.preventDefault();
				event.dataTransfer.dropEffect = 'move';
				preview(event);
			},
			onDragLeave: leave,
			onDrop: (event: DragEvent<HTMLElement>) => {
				event.preventDefault();
				const dragged = dropped(event);
				if (dragged) {
					onDrop(dragged, at(event));
				}
			},
		};
	};

	// Where a new pane would land for a drop between panes or on an outer edge: a band the size of its future share.
	const band = ((): { bounds: Bounds; label: string } | undefined => {
		if (hover?.kind === 'edge') {
			const across = hover.where === 'left' || hover.where === 'right';
			const share = (across ? size.width : size.height) / (visible.length + 1);
			const bounds = {
				x: hover.where === 'right' ? size.width - share : 0,
				y: hover.where === 'below' ? size.height - share : 0,
				width: across ? share : size.width,
				height: across ? size.height : share,
			};
			return { bounds, label: t(edgeLabels[hover.where]) };
		}
		if (hover?.kind === 'between') {
			const divider = dividers.find((item) => item.split.id === hover.splitId && item.index + 1 === hover.index);
			if (!divider) {
				return undefined;
			}
			const share = divider.extent / (divider.split.children.length + 1);
			const { x, y, width, height } = divider.bounds;
			const bounds = divider.axis === 'row' ? { x: x - share / 2, y, width: share, height } : { x, y: y - share / 2, width, height: share };
			return { bounds, label: t('Panes_Drop_between') };
		}
		return undefined;
	})();

	const edges: { where: Exclude<Placement, 'tab'>; style: CSSProperties }[] = [
		{ where: 'left', style: { left: 0, top: 0, width: STRIP, height: size.height } },
		{ where: 'right', style: { right: 0, top: 0, width: STRIP, height: size.height } },
		// Thin, so the tab bars of the top panes stay reachable as drop targets.
		{ where: 'above', style: { left: 0, top: 0, width: size.width, height: STRIP / 3 } },
		{ where: 'below', style: { left: 0, bottom: 0, width: size.width, height: STRIP } },
	];

	return (
		<Box style={{ position: 'absolute', inset: 0, zIndex: 20, cursor: 'grabbing', userSelect: 'none' }}>
			{visible.map(({ group, bounds }) => {
				const drop: Drop = { kind: 'group', groupId: group.id, beside: group.active, where: 'tab' };
				const active = hover?.kind === 'group' && hover.groupId === group.id ? hover.where : undefined;
				return (
					<Box key={group.id} style={rect(bounds)} {...target(drop)}>
						{active === 'tab' && <Box style={tabBarPreview} />}
						{active && (
							<Box style={previewStyle(active)}>
								<Box fontScale='p2m' style={labelStyle}>
									{t(splitLabels[active])}
								</Box>
							</Box>
						)}
					</Box>
				);
			})}
			{dividers.map((divider) => {
				const horizontal = divider.axis === 'row';
				const drop: Drop = { kind: 'between', splitId: divider.split.id, index: divider.index + 1 };
				const active = hover?.kind === 'between' && hover.splitId === drop.splitId && hover.index === drop.index;
				const box = divider.bounds;
				return (
					<Box
						key={`${divider.split.id}:${divider.index}`}
						data-drop-between={`${divider.split.id}:${divider.index + 1}`}
						style={{
							position: 'absolute',
							zIndex: 1,
							...(horizontal
								? { left: box.x - STRIP / 2, top: box.y, width: STRIP, height: box.height }
								: { left: box.x, top: box.y - STRIP / 2, width: box.width, height: STRIP }),
							...stripStyle(active),
						}}
						{...target(drop)}
					/>
				);
			})}
			{edges.map(({ where, style }) => {
				const active = hover?.kind === 'edge' && hover.where === where;
				return (
					<Box
						key={where}
						data-drop-edge={where}
						style={{
							position: 'absolute',
							zIndex: 2,
							...style,
							...stripStyle(active),
						}}
						{...target({ kind: 'edge', where })}
					/>
				);
			})}
			{band && (
				<Box style={{ ...rect(band.bounds), zIndex: 3, pointerEvents: 'none', padding: 6 }}>
					<Box style={{ ...previewStyle('tab'), inset: 6 }}>
						<Box fontScale='p2m' style={labelStyle}>
							{band.label}
						</Box>
					</Box>
				</Box>
			)}
		</Box>
	);
};

export default DropLayer;
