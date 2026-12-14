// Filled shapes on the native 12px grid keep one-pixel stems sharp even when a flex item starts between pixels.
const paths = {
	'hash': 'M3 1h1v10H3z M8 1h1v10H8z M1 3h10v1H1z M1 8h10v1H1z',
	'hashtag-lock': 'M3 5V3a3 3 0 0 1 6 0v2h1v6H2V5zm1 0h4V3a2 2 0 0 0-4 0zM3 6v4h6V6z',
	'thread': 'M1 1h10v4H1z M2 2v2h8V2z M2 6h1v2h2V7h6v4H5V9H2z M6 8v2h4V8z',
	'balloon': 'M1 1h10v8H6l-3 3V9H1z M2 2v6h2v2l2-2h4V2z',
	'baloons': 'M0 1h8v6H4L2 9V7H0z M1 2v4h6V2z M9 4h3v6h-2v2l-2-2H5V8h1v1h5V5H9z',
};

export const TabGlyph = ({ name }: { name: keyof typeof paths }) => (
	<svg width='12' height='12' viewBox='0 0 12 12' fill='currentColor' shapeRendering='crispEdges' aria-hidden style={{ flexShrink: 0 }}>
		<path d={paths[name]} />
	</svg>
);

export const hasTabGlyph = (name: string): name is keyof typeof paths => Object.hasOwn(paths, name);
