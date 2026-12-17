import { useSearchParameter } from '@rocket.chat/ui-contexts';

import { usePane } from '../panes/PaneContext';

/** Only the addressed room may act on a message link. */
export const useMessageJumpParameter = (): string | undefined => {
	const msg = useSearchParameter('msg');
	const pane = usePane();
	return pane && !pane.ownsRoute ? undefined : msg;
};
