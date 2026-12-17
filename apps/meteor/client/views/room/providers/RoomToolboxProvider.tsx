import { useStableCallback, useStableArray } from '@rocket.chat/fuselage-hooks';
import {
	useUserId,
	useSetting,
	useRouter,
	useRouteParameter,
	useLayoutHiddenActions,
	RoomToolboxContext,
	type RoomToolboxContextValue,
} from '@rocket.chat/ui-contexts';
import type { ReactNode } from 'react';
import { useEffect, useMemo, useState } from 'react';

import { useRoom } from '../contexts/RoomContext';
import { getRoomGroup } from '../lib/getRoomGroup';
import { usePane } from '../panes/PaneContext';
import { useAppsRoomActions } from './hooks/useAppsRoomActions';
import { useCoreRoomActions } from './hooks/useCoreRoomActions';
import { useCoreRoomRoutes } from './hooks/useCoreRoomRoutes';

export type RoomToolboxProviderProps = { children: ReactNode };

const RoomToolboxProvider = ({ children }: RoomToolboxProviderProps) => {
	const room = useRoom();

	const router = useRouter();

	const openTab = useStableCallback((actionId: string, context?: string) => {
		if (actionId === tab?.id && context === undefined) {
			return closeTab();
		}

		if (pane) {
			return setPaneTab({ tab: actionId, context });
		}

		const routeName = router.getRouteName();

		if (!routeName) {
			throw new Error('Route name is not defined');
		}

		const { layout } = router.getSearchParameters();

		router.navigate({
			name: routeName,
			params: {
				...router.getRouteParameters(),
				tab: actionId,
				context: context ?? '',
			},
			search: layout ? { layout } : undefined,
		});
	});

	const closeTab = useStableCallback(() => {
		if (pane?.thread) {
			return pane.thread.close();
		}

		if (pane) {
			return setPaneTab({});
		}

		const routeName = router.getRouteName();

		if (!routeName) {
			throw new Error('Route name is not defined');
		}

		router.navigate({
			name: routeName,
			params: {
				...router.getRouteParameters(),
				tab: '',
				context: '',
			},
			search: (({ msg: _, ...rest }) => rest)(router.getSearchParameters()),
		});
	});

	const pane = usePane();
	const [paneTab, setPaneTab] = useState<{ tab?: string; context?: string }>({});
	const routeContext = useRouteParameter('context');
	const routeTabParameter = useRouteParameter('tab');
	const context = pane ? paneTab.context : routeContext;

	// Leave the link intact until the destination pane can open its tab.
	useEffect(() => {
		if (!pane?.ownsRoute || !routeTabParameter) {
			return;
		}
		setPaneTab({ tab: routeTabParameter, context: routeContext });
		const routeName = router.getRouteName();
		if (routeName) {
			router.navigate(
				{ name: routeName, params: { ...router.getRouteParameters(), tab: '', context: '' }, search: router.getSearchParameters() },
				{ replace: true },
			);
		}
	}, [pane?.ownsRoute, routeTabParameter, routeContext, router]);

	const coreRoomActions = useCoreRoomActions();
	const appsRoomActions = useAppsRoomActions();

	// core routes open the contextual bar, but have no button on the header
	const coreRoomRoutes = useCoreRoomRoutes();

	const allowAnonymousRead = useSetting<boolean>('Accounts_AllowAnonymousRead', false);
	const uid = useUserId();

	const { roomToolbox: hiddenActions } = useLayoutHiddenActions();

	const actions = useStableArray(
		[...coreRoomActions, ...appsRoomActions]
			.filter((action) => uid || (allowAnonymousRead && 'anonymous' in action && action.anonymous))
			.filter((action) => !action.groups || action.groups.includes(getRoomGroup(room)))
			.filter((action) => !hiddenActions.includes(action.id))
			.sort((a, b) => (a.order ?? 0) - (b.order ?? 0)),
	);

	const routeTab = useRouteParameter('tab');
	const tabActionId = pane ? paneTab.tab : routeTab;
	const tab = useMemo(() => {
		if (!tabActionId) {
			return undefined;
		}

		const coreRouteTab = coreRoomRoutes.find((route) => route.id === tabActionId);
		if (coreRouteTab) {
			return coreRouteTab;
		}

		return actions.find((action) => action.id === tabActionId);
	}, [coreRoomRoutes, actions, tabActionId]);

	const contextValue = useMemo(
		(): RoomToolboxContextValue => ({
			actions,
			tab,
			context,
			openTab,
			closeTab,
		}),
		[actions, tab, context, openTab, closeTab],
	);

	return <RoomToolboxContext.Provider value={contextValue}>{children}</RoomToolboxContext.Provider>;
};

export default RoomToolboxProvider;
