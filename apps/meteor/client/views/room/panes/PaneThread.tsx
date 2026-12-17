import { Box } from '@rocket.chat/fuselage';
import { lazy, Suspense, useMemo } from 'react';

import { PaneContext } from './PaneContext';
import RoomSkeleton from '../RoomSkeleton';
import { useOpenRoomById } from '../hooks/useOpenRoomById';

const RoomProvider = lazy(() => import('../providers/RoomProvider'));
const RoomNotFound = lazy(() => import('../RoomNotFound'));
const ThreadPane = lazy(() => import('./ThreadPane'));

/** One thread in a pane of its own, with the room it belongs to opened behind it. */
const PaneThread = ({ rid, tmid, width, onClose }: { rid: string; tmid: string; width: number; onClose: () => void }) => {
	const { data, isSuccess, isError, isLoading } = useOpenRoomById(rid);
	const pane = useMemo(() => ({ focused: false, ownsRoute: false, width, thread: { close: onClose } }), [width, onClose]);

	return (
		<Box display='flex' width='full' height='full' minWidth={0}>
			<Suspense fallback={<RoomSkeleton />}>
				{isLoading && <RoomSkeleton />}
				{isError && <RoomNotFound />}
				{isSuccess && (
					<PaneContext.Provider value={pane}>
						<RoomProvider rid={data.rid}>
							<ThreadPane tmid={tmid} />
						</RoomProvider>
					</PaneContext.Provider>
				)}
			</Suspense>
		</Box>
	);
};

export default PaneThread;
