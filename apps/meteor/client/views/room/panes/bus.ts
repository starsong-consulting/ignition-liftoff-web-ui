import { Emitter } from '@rocket.chat/emitter';
import { useSyncExternalStore } from 'react';

import type { WorkspaceAction } from './state';

/** How the rest of the app (the top bar) talks to the workspace of panes that is on screen. */
export const paneCommands = new Emitter<{ action: WorkspaceAction }>();

export type PaneSummary = { focused?: string; views: number; panes: number; openViews: ReadonlySet<string> };

export const emptySummary: PaneSummary = { views: 0, panes: 0, openViews: new Set() };
let summary = emptySummary;
const changes = new Emitter<{ changed: void }>();

export const publishPaneSummary = (next: PaneSummary) => {
	if (
		next.focused === summary.focused &&
		next.views === summary.views &&
		next.panes === summary.panes &&
		[...next.openViews].every((view) => summary.openViews.has(view))
	) {
		return;
	}
	summary = next;
	changes.emit('changed');
};

export const usePaneSummary = (): PaneSummary =>
	useSyncExternalStore(
		(onChange) => changes.on('changed', onChange),
		() => summary,
	);

/** Where a room opened from the sidebar or a link goes: a new tab in the focused pane, a new pane beside it, or in place of its room. */
export type OpenMode = 'tab' | 'tile' | 'replace';

const OPEN_MODE_KEY = 'rc-panes:open-mode';
const isOpenMode = (value: unknown): value is OpenMode => value === 'tab' || value === 'tile' || value === 'replace';

export const getOpenMode = (): OpenMode => {
	const stored = window.localStorage.getItem(OPEN_MODE_KEY);
	return isOpenMode(stored) ? stored : 'tab';
};

export const setOpenMode = (mode: OpenMode) => {
	window.localStorage.setItem(OPEN_MODE_KEY, mode);
	changes.emit('changed');
};

export const useOpenMode = (): OpenMode => useSyncExternalStore((onChange) => changes.on('changed', onChange), getOpenMode);
