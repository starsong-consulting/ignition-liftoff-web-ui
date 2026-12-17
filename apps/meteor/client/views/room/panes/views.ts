export const VIEW_DRAG_TYPE = 'application/x-rocketchat-pane-view';

/** A pane shows a room, or one thread of a room; a thread's view id carries both ids. */
const THREAD_PREFIX = 'thread:';

export const threadView = (rid: string, tmid: string): string => `${THREAD_PREFIX}${rid}:${tmid}`;

export const parseView = (view: string): { rid: string; tmid?: string } => {
	if (!view.startsWith(THREAD_PREFIX)) {
		return { rid: view };
	}
	const [rid, tmid] = view.slice(THREAD_PREFIX.length).split(':');
	return { rid, tmid };
};
