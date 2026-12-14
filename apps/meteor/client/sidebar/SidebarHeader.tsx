import { Box, NavBar, NavBarGroup, NavBarItem } from '@rocket.chat/fuselage';
import { useResizeObserver } from '@rocket.chat/fuselage-hooks';
import { useRouter } from '@rocket.chat/ui-contexts';
import { useTranslation } from 'react-i18next';

import NavBarPagesSection from '../navbar/NavBarPagesSection';

/** The top bar on desktop: history and pages above the room list, so the panes can use the full height. */
const SidebarHeader = () => {
	const { t } = useTranslation();
	const { navigate } = useRouter();
	const { ref, borderBoxSize } = useResizeObserver<HTMLDivElement>();
	// Fewer page buttons as the sidebar narrows, so they always fit on one row beside the history buttons.
	const width = borderBoxSize.inlineSize ?? Infinity;
	const density = (['minimal', 'compact', 'full'] as const)[Number(width >= 260) + Number(width >= 300)];

	return (
		<Box ref={ref} flexShrink={0}>
			<NavBar aria-label='header' style={{ height: 34, paddingBlock: 0, paddingInline: 4 }}>
				<NavBarGroup aria-label={t('History_navigation')}>
					<NavBarItem title={t('Back_in_history')} onClick={() => navigate(-1)} icon='chevron-right' size='small' />
					<NavBarItem title={t('Forward_in_history')} onClick={() => navigate(1)} icon='chevron-left' size='small' />
				</NavBarGroup>
				<NavBarPagesSection density={density} />
			</NavBar>
		</Box>
	);
};

export default SidebarHeader;
