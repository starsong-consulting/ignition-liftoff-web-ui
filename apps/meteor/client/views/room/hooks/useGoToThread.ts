import type { IMessage, IRoom } from '@rocket.chat/core-typings';
import { useStableCallback } from '@rocket.chat/fuselage-hooks';
import { useRoomToolbox, useRouter } from '@rocket.chat/ui-contexts';

import { setMessageJumpQueryStringParameter } from '../../../lib/utils/setMessageJumpQueryStringParameter';
import { usePane } from '../panes/PaneContext';

export const useGoToThread = ({ replace = false }: { replace?: boolean } = {}) => {
	const router = useRouter();
	const pane = usePane();
	const { openTab } = useRoomToolbox();

	// TODO: remove params recycling
	return useStableCallback(({ rid, tmid, msg }: { rid: IRoom['_id']; tmid: IMessage['_id']; msg?: IMessage['_id'] }) => {
		if (pane) {
			if (pane.ownsRoute && msg && msg !== tmid) {
				void setMessageJumpQueryStringParameter(msg);
			}
			return openTab('thread', tmid);
		}

		const routeName = router.getRouteName();

		if (!routeName) {
			throw new Error('Route name is not defined');
		}

		router.navigate(
			{
				name: routeName,
				params: { rid, ...router.getRouteParameters(), tab: 'thread', context: tmid },
				search: { ...router.getSearchParameters(), ...(msg && { msg }) },
			},
			{ replace },
		);
	});
};
