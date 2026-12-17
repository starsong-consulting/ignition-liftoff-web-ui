import { Box } from '@rocket.chat/fuselage';
import { useRouter } from '@rocket.chat/ui-contexts';
import type { DragEvent, MouseEvent } from 'react';
import { memo, useMemo, useSyncExternalStore } from 'react';
import { ErrorBoundary } from 'react-error-boundary';
import { useTranslation } from 'react-i18next';

import { PaneContext } from './PaneContext';
import type { GroupActions } from './PaneGroup';
import PaneView from './PaneView';
import type { Bounds } from './layout';
import { VIEW_DRAG_TYPE, parseView } from './views';
import GenericError from '../../../components/GenericError';
import { roomCoordinator } from '../../../lib/rooms/roomCoordinator';

// The room's own header is the only <header> outside the message list. It becomes draggable on first press.
const roomHeader = (target: EventTarget) => {
	const header = (target as Element).closest?.('header');
	return header && !header.closest('.messages-box') ? header : null;
};

type PaneBodyProps = {
	view: string;
	bounds: Bounds;
	focused: boolean;
	actions: GroupActions;
};

/**
 * The content of a pane, placed over its group by the workspace. It is keyed by its view rather than by the group,
 * so moving a room to another pane keeps it mounted instead of loading it again.
 */
const PaneBody = ({ view, bounds, focused, actions }: PaneBodyProps) => {
	const { t } = useTranslation();
	const { onFocus, onClose, onPopOut } = actions;
	const { width } = bounds;
	const router = useRouter();
	// The address can already point at the next room while the previous pane still has focus.
	const ownsRoute = useSyncExternalStore(router.subscribeToRouteChange, () => {
		const type = focused && roomCoordinator.getRouteNameIdentifier(router.getRouteName() ?? '');
		if (!type) {
			return false;
		}
		const directives = roomCoordinator.getRoomDirectives(type);
		const target = directives.extractOpenRoomParams?.(router.getRouteParameters());
		return !!target && directives.findRoom(target.reference)?._id === view;
	});
	const pane = useMemo(
		() => ({ focused, ownsRoute, width, popOut: (tmid: string) => onPopOut(view, parseView(view).rid, tmid) }),
		[focused, ownsRoute, width, view, onPopOut],
	);

	const handleMouseDown = (event: MouseEvent<HTMLElement>) => roomHeader(event.target)?.setAttribute('draggable', 'true');

	const handleDragStart = (event: DragEvent<HTMLElement>) => {
		if (!event.dataTransfer.types.includes(VIEW_DRAG_TYPE) && roomHeader(event.target)) {
			event.dataTransfer.setData(VIEW_DRAG_TYPE, view);
			event.dataTransfer.effectAllowed = 'move';
		}
	};

	return (
		<Box
			display='flex'
			minWidth={0}
			style={{ position: 'absolute', left: bounds.x, top: bounds.y, width: bounds.width, height: bounds.height }}
			data-pane-focused={focused}
			onPointerDownCapture={(event) => {
				if (!focused) {
					onFocus(view);
				}
				// The menu restores the element focused before it opened, which may belong to another pane.
				if (event.button === 0 && event.target instanceof Element && roomHeader(event.target)) {
					event.target.closest<HTMLButtonElement>('button[aria-haspopup]')?.focus({ preventScroll: true });
				}
			}}
			onMouseDown={handleMouseDown}
			onDragStart={handleDragStart}
			data-pane-view={view}
		>
			<PaneContext.Provider value={pane}>
				<ErrorBoundary
					fallbackRender={({ resetErrorBoundary }) => (
						<GenericError icon='circle-exclamation' buttonTitle={t('Retry')} buttonAction={() => resetErrorBoundary()} />
					)}
				>
					<PaneView view={view} width={width} onClose={onClose} />
				</ErrorBoundary>
			</PaneContext.Provider>
		</Box>
	);
};

export default memo(PaneBody);
