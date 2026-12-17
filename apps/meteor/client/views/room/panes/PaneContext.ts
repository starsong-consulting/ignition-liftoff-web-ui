import { createContext, useContext } from 'react';

/** Set for a room that lives in a workspace pane: it does not own the URL, and only the focused pane is the "opened room". */
export type PaneInfo = {
	focused: boolean;
	ownsRoute: boolean;
	width: number;
	/** Set for a pane that shows one thread; `close` removes the pane. */
	thread?: { close: () => void };
	/** Opens a thread of this pane's room in a new pane beside this one. */
	popOut?: (tmid: string) => void;
};

export const PaneContext = createContext<PaneInfo | null>(null);

export const usePane = (): PaneInfo | null => useContext(PaneContext);
