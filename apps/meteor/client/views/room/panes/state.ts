import type { OpenMode } from './bus';
import type { Arrangement, Axis, Layout, Placement } from './layout';
import {
	allViews,
	arrange,
	equalize,
	group,
	groupOf,
	groups,
	openInPane,
	parseLayout,
	placeAtEdge,
	placeBetween,
	placeView,
	removeView,
	resizeSplit,
} from './layout';

export type WorkspaceState = { layout?: Layout; focused?: string };

export type WorkspaceAction =
	| { type: 'open'; view: string; mode?: OpenMode }
	| { type: 'focus'; view: string }
	| { type: 'close'; views: string[] }
	| { type: 'place'; view: string; beside: string; where: Placement }
	| { type: 'between'; view: string; splitId: string; index: number }
	| { type: 'edge'; view: string; where: Exclude<Placement, 'tab'> }
	| { type: 'move'; views: string[]; active: string; to: Target }
	| { type: 'resize'; splitId: string; index: number; delta: number }
	| { type: 'equalize'; axis?: Axis }
	| { type: 'arrange'; mode: Arrangement };

type Placing = Extract<WorkspaceAction, { type: 'place' | 'between' | 'edge' }>;
/** Where a drop puts what was dragged, for one view or a whole tab group. */
export type Target = Placing extends infer A ? (A extends Placing ? Omit<A, 'view'> : never) : never;

/** What has focus once `gone` is no longer shown: a neighbour in its own tab group, otherwise the first pane. */
const focusAfterClose = (before: Layout, after: Layout | undefined, gone: string[]): string | undefined => {
	if (!after) {
		return undefined;
	}
	const sibling = groupOf(before, gone[0])?.views.find((view) => !gone.includes(view));
	return groupOf(after, sibling ?? '')?.active ?? groups(after)[0].active;
};

/** The workspace after a change. A placement leaves the placed view focused; closing hands focus to a neighbour. */
const placeIn = (layout: Layout, action: Extract<WorkspaceAction, { type: 'place' | 'between' | 'edge' }>): Layout | undefined => {
	switch (action.type) {
		case 'place':
			return placeView(layout, action.view, action.beside, action.where);
		case 'between':
			return placeBetween(layout, action.view, action.splitId, action.index);
		case 'edge':
			return placeAtEdge(layout, action.view, action.where);
	}
};

export function reduce(state: WorkspaceState, action: WorkspaceAction): WorkspaceState {
	const { layout, focused } = state;

	switch (action.type) {
		case 'open': {
			const known = layout && focused && allViews(layout).includes(focused);
			if (!known || action.mode === undefined || action.mode === 'replace' || allViews(layout).includes(action.view)) {
				return { layout: openInPane(layout, focused, action.view), focused: action.view };
			}
			return { layout: placeView(layout, action.view, focused, action.mode === 'tab' ? 'tab' : 'right'), focused: action.view };
		}
		case 'focus':
			return layout && allViews(layout).includes(action.view)
				? { layout: openInPane(layout, focused, action.view), focused: action.view }
				: state;
		case 'close': {
			if (!layout) {
				return state;
			}
			const after = action.views.reduce<Layout | undefined>((current, view) => removeView(current, view), layout);
			return { layout: after, focused: focused && action.views.includes(focused) ? focusAfterClose(layout, after, action.views) : focused };
		}
		case 'place':
		case 'between':
		case 'edge': {
			const next = layout ? placeIn(layout, action) : group([action.view]);
			return next === layout ? state : { layout: next, focused: action.view };
		}
		case 'move': {
			// The first view lands where it was dropped and the others join it as tabs, in their order.
			const [first, ...rest] = action.views;
			const placed = rest.reduce(
				(current, view) => reduce(current, { type: 'place', view, beside: first, where: 'tab' }),
				reduce(state, { ...action.to, view: first }),
			);
			return reduce(placed, { type: 'focus', view: action.active });
		}
		case 'resize':
			return layout ? { layout: resizeSplit(layout, action.splitId, action.index, action.delta), focused } : state;
		case 'equalize':
			return layout ? { layout: equalize(layout, action.axis), focused } : state;
		case 'arrange': {
			const panes = layout ? groups(layout) : [];
			return {
				layout: arrange(
					panes.map((item) => item.views),
					focused,
					action.mode,
					panes.map((item) => item.active),
				),
				focused,
			};
		}
	}
}

export const storageKey = (userId: string | null | undefined) => `rc-panes:${userId ?? 'anonymous'}`;

export function loadState(raw: string | null): WorkspaceState {
	try {
		const parsed = raw ? JSON.parse(raw) : undefined;
		const layout = parseLayout(parsed?.layout);
		return layout ? { layout, focused: allViews(layout).includes(parsed.focused) ? parsed.focused : groups(layout)[0].active } : {};
	} catch {
		return {};
	}
}
