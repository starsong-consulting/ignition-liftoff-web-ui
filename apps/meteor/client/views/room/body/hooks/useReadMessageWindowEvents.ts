import { useEffect } from 'react';

import { useChat } from '../../contexts/ChatContext';
import { usePane } from '../../panes/PaneContext';

export function useReadMessageWindowEvents() {
	const focused = usePane()?.focused ?? true;
	const chat = useChat();

	useEffect(() => {
		if (focused) {
			return chat?.readStateManager.handleWindowEvents();
		}
	}, [chat?.readStateManager, focused]);
}
