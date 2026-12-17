import type { RoomType } from '@rocket.chat/core-typings';
import { Box } from '@rocket.chat/fuselage';
import { useResizeObserver } from '@rocket.chat/fuselage-hooks';
import type { To } from '@rocket.chat/ui-contexts';
import { useRouteParameter, useRouter, useSearchParameter, useUserId } from '@rocket.chat/ui-contexts';
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import DividerHandle from './DividerHandle';
import type { Drop, Dragged } from './DropLayer';
import DropLayer, { isRoomDrag } from './DropLayer';
import PaneBody from './PaneBody';
import type { GroupActions } from './PaneGroup';
import PaneGroup, { TAB_BAR_HEIGHT } from './PaneGroup';
import { emptySummary, getOpenMode, paneCommands, publishPaneSummary } from './bus';
import type { Divider, Placement } from './layout';
import { allViews, project } from './layout';
import type { Target, WorkspaceAction } from './state';
import { loadState, reduce, storageKey } from './state';
import { parseView, threadView } from './views';
import { roomCoordinator } from '../../../lib/rooms/roomCoordinator';
import { Rooms, Subscriptions } from '../../../stores';
import RoomOpener from '../RoomOpener';
import RoomSkeleton from '../RoomSkeleton';
import { useOpenRoom } from '../hooks/useOpenRoom';

const MINIMUM = { width: 320, height: 220 };
const NARROW = 640;

const goToRoom = (router: ReturnType<typeof useRouter>, rid: string) => {
	const source = Subscriptions.state.find((record) => record.rid === rid) ?? Rooms.state.get(rid);
	const path = source && roomCoordinator.getRouteLink(source.t, source);
	if (path) {
		router.navigate(path as To, { replace: true });
	}
};

const targetOf = (drop: Drop): Target => {
	switch (drop.kind) {
		case 'group':
			return { type: 'place', beside: drop.beside, where: drop.where };
		case 'between':
			return { type: 'between', splitId: drop.splitId, index: drop.index };
		case 'edge':
			return { type: 'edge', where: drop.where };
	}
};

type WorkspaceProps = { type: RoomType; reference: string };

/** The rooms of a workspace in panes. The route names the room that has focus; every pane is a room opened by id. */
const Workspace = ({ type, reference }: WorkspaceProps) => {
	const router = useRouter();
	const { t } = useTranslation();
	const userId = useUserId();
	const routed = useOpenRoom({ type, reference });
	const routedRid = routed.data?.rid;
	const routeTab = useRouteParameter('tab');
	const routeMessage = useSearchParameter('msg');

	const [state, replace] = useReducer(
		(_: ReturnType<typeof loadState>, next: ReturnType<typeof loadState>) => next,
		undefined,
		() => loadState(window.localStorage.getItem(storageKey(userId))),
	);
	const stateRef = useRef(state);
	stateRef.current = state;
	const routedRef = useRef(routedRid);
	routedRef.current = routedRid;

	const apply = useCallback(
		(action: WorkspaceAction, navigate = true) => {
			const next = reduce(stateRef.current, action);
			stateRef.current = next;
			replace(next);
			// A thread pane leaves the address alone, so the room it belongs to is not pulled back into focus.
			const { rid, tmid } = parseView(next.focused ?? '');
			if (action.type === 'close' && !next.layout) {
				window.localStorage.setItem(storageKey(userId), JSON.stringify(next));
				router.navigate({ name: 'home' }, { replace: true });
			} else if (navigate && next.focused && !tmid && rid !== routedRef.current) {
				goToRoom(router, rid);
			}
		},
		[router, userId],
	);

	useEffect(() => {
		// A link can target the current address while a popped-out thread has focus.
		if (routedRid && routedRid !== stateRef.current.focused) {
			apply({ type: 'open', view: routedRid, mode: getOpenMode() }, false);
		}
	}, [routedRid, routeTab, routeMessage, apply]);

	useEffect(() => {
		window.localStorage.setItem(storageKey(userId), JSON.stringify(state));
	}, [state, userId]);

	const { ref, borderBoxSize } = useResizeObserver<HTMLDivElement>({ debounceDelay: 20 });
	const size = { width: borderBoxSize.inlineSize ?? 0, height: borderBoxSize.blockSize ?? 0 };
	const { layout, focused } = state;

	const projection = useMemo(
		() => (layout && size.width > 0 ? project(layout, { x: 0, y: 0, ...size }, MINIMUM, focused, size.width < NARROW) : undefined),
		// eslint-disable-next-line react-hooks/exhaustive-deps
		[layout, focused, size.width, size.height],
	);

	const paneCount = projection?.visible.length ?? 0;
	useEffect(() => {
		const openViews = new Set(allViews(layout));
		publishPaneSummary({ focused, views: openViews.size, panes: paneCount, openViews });
	}, [focused, layout, paneCount]);
	useEffect(() => () => publishPaneSummary(emptySummary), []);
	useEffect(() => paneCommands.on('action', (action) => apply(action)), [apply]);

	const [dragging, setDragging] = useState<Dragged | 'native'>();
	useEffect(() => {
		let pending: number | undefined;
		const stop = () => {
			window.clearTimeout(pending);
			setDragging(undefined);
		};
		// A native drag may end before the browser allows the overlay to cover its source.
		const start = (event: DragEvent) => {
			if (!event.defaultPrevented && isRoomDrag(event)) {
				pending = window.setTimeout(() => setDragging('native'), 0);
				return;
			}

			// Native URL drags can leave the Windows desktop client unresponsive.
			if (
				window.RocketChatDesktop &&
				navigator.platform.startsWith('Win') &&
				event.target instanceof HTMLAnchorElement &&
				event.target.closest('.messages-box, [data-id]')
			) {
				event.preventDefault();
			}
		};
		const controller = new AbortController();
		const { signal } = controller;
		window.addEventListener('dragstart', start, { signal });
		window.addEventListener('dragend', stop, { signal });
		window.addEventListener('drop', stop, { signal });
		window.addEventListener('blur', stop, { signal });
		window.addEventListener('pointerup', stop, { signal });
		window.addEventListener('keydown', (event) => event.key === 'Escape' && stop(), { signal, capture: true });
		if (dragging) {
			window.addEventListener('pointerdown', stop, { signal, capture: true });
			window.addEventListener('pointermove', (event) => !(event.buttons & 1) && stop(), { signal });
			if (dragging === 'native') {
				// A drop outside a pane must not follow the dragged link away from the page.
				window.addEventListener('dragover', (event) => event.preventDefault(), { signal });
				window.addEventListener('drop', (event) => event.preventDefault(), { signal });
			} else {
				window.addEventListener('pointercancel', stop, { signal });
			}
		}
		return () => {
			window.clearTimeout(pending);
			controller.abort();
		};
	}, [dragging]);

	const actions: GroupActions = useMemo(
		() => ({
			onFocus: (rid) => apply({ type: 'focus', view: rid }),
			onDrag: setDragging,
			onClose: (views) => apply({ type: 'close', views }),
			onSplit: (rid, where: Exclude<Placement, 'tab'>) => apply({ type: 'place', view: rid, beside: rid, where }),
			onArrange: (mode) => apply({ type: 'arrange', mode }),
			onEqualize: () => apply({ type: 'equalize' }),
			onPopOut: (beside, rid, tmid) => apply({ type: 'place', view: threadView(rid, tmid), beside, where: 'right' }),
		}),
		[apply],
	);

	// Sorted by view so that rearranging panes never reorders, and so never remounts, the rooms in the DOM.
	const bodies = (projection?.visible ?? [])
		.map(({ group, bounds }) => ({
			view: group.active,
			focused: group.active === focused,
			bounds: { ...bounds, y: bounds.y + TAB_BAR_HEIGHT, height: Math.max(0, bounds.height - TAB_BAR_HEIGHT) },
		}))
		.sort((a, b) => a.view.localeCompare(b.view));

	const handleDrop = ({ views, active }: Dragged, drop: Drop) => {
		setDragging(undefined);
		apply({ type: 'move', views, active, to: targetOf(drop) });
	};

	const handleResize = (divider: Divider, pixels: number) =>
		apply({ type: 'resize', splitId: divider.split.id, index: divider.index, delta: pixels / divider.extent }, false);

	if (routed.isError) {
		return <RoomOpener type={type} reference={reference} />;
	}
	if (!layout && routed.isLoading) {
		return <RoomSkeleton />;
	}

	return (
		<Box ref={ref} position='relative' width='full' height='full' style={{ overflow: 'hidden' }} data-panes={allViews(layout).length}>
			{projection?.visible.map(({ group, bounds }) => (
				<Box key={group.id} style={{ position: 'absolute', left: bounds.x, top: bounds.y, width: bounds.width, height: bounds.height }}>
					<PaneGroup group={group} focused={group.active === focused} multiple={projection.visible.length > 1} actions={actions} />
				</Box>
			))}
			{bodies.map(({ view, bounds, focused: isFocused }) => (
				<PaneBody key={view} view={view} bounds={bounds} focused={isFocused} actions={actions} />
			))}
			{projection?.dividers.map((divider) => (
				<DividerHandle key={`${divider.split.id}:${divider.index}`} divider={divider} onResize={handleResize} />
			))}
			{projection && dragging && (
				<DropLayer dragging={dragging} visible={projection.visible} dividers={projection.dividers} size={size} onDrop={handleDrop} />
			)}
			{!layout && (
				<Box display='flex' width='full' height='full' alignItems='center' justifyContent='center' color='hint' fontScale='p2'>
					{t('Panes_Empty')}
				</Box>
			)}
		</Box>
	);
};

export default Workspace;
