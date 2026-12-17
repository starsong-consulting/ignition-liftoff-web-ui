import { css } from '@rocket.chat/css-in-js';
import { Box } from '@rocket.chat/fuselage';
import type { KeyboardEvent, PointerEvent } from 'react';
import { useRef } from 'react';

import type { Divider } from './layout';

// A hairline between panes that thickens into the accent while it is hovered, dragged or focused.
const handleStyle = css`
	position: absolute;
	z-index: 5;
	touch-action: none;
	--pane-divider: var(--rcx-color-stroke-light);
	background: linear-gradient(var(--pane-divider), var(--pane-divider)) center / var(--pane-divider-size) no-repeat;

	&:hover,
	&:active,
	&:focus-visible {
		--pane-divider: var(--rcx-color-stroke-highlight);
		outline: none;
	}

	&[aria-orientation='vertical'] {
		cursor: col-resize;
		--pane-divider-size: 1px 100%;
	}

	&[aria-orientation='vertical']:is(:hover, :active, :focus-visible) {
		--pane-divider-size: 3px 100%;
	}

	&[aria-orientation='horizontal'] {
		cursor: row-resize;
		--pane-divider-size: 100% 1px;
	}

	&[aria-orientation='horizontal']:is(:hover, :active, :focus-visible) {
		--pane-divider-size: 100% 3px;
	}
`;

type DividerHandleProps = { divider: Divider; onResize: (divider: Divider, pixels: number) => void };

/** Resizes the two panes on either side of a divider, by pointer or with the arrow keys. */
const DividerHandle = ({ divider, onResize }: DividerHandleProps) => {
	const horizontal = divider.axis === 'row';
	const last = useRef(0);
	const point = (event: PointerEvent) => (horizontal ? event.clientX : event.clientY);

	const handleKey = (event: KeyboardEvent) => {
		const back = horizontal ? 'ArrowLeft' : 'ArrowUp';
		const forward = horizontal ? 'ArrowRight' : 'ArrowDown';
		if (event.key === back || event.key === forward) {
			event.preventDefault();
			onResize(divider, (event.key === back ? -1 : 1) * divider.extent * 0.02);
		}
	};

	return (
		<Box
			role='separator'
			aria-valuenow={Math.round(100 * divider.split.sizes.slice(0, divider.index + 1).reduce((sum, size) => sum + size, 0))}
			tabIndex={0}
			className={handleStyle}
			aria-orientation={horizontal ? 'vertical' : 'horizontal'}
			data-divider={`${divider.split.id}:${divider.index}`}
			onKeyDown={handleKey}
			onPointerDown={(event: PointerEvent<HTMLElement>) => {
				event.currentTarget.setPointerCapture(event.pointerId);
				last.current = point(event);
			}}
			onPointerMove={(event: PointerEvent<HTMLElement>) => {
				if (event.currentTarget.hasPointerCapture(event.pointerId)) {
					onResize(divider, point(event) - last.current);
					last.current = point(event);
				}
			}}
			style={
				horizontal
					? { left: divider.bounds.x - 3, top: divider.bounds.y, width: 6, height: divider.bounds.height }
					: { left: divider.bounds.x, top: divider.bounds.y - 3, width: divider.bounds.width, height: 6 }
			}
		/>
	);
};

export default DividerHandle;
