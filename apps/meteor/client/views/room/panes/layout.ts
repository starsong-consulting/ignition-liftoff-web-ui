/**
 * The arrangement of panes: a tree of splits and tab groups.
 *
 * A split holds any number of children along one axis, each with a share of the space. Keeping the children flat
 * (rather than nesting binary splits) is what lets a view be dropped *between* two panes and have all of them share
 * the space, while dropping on a pane's own edge only subdivides that pane.
 *
 * A view is a room id. A room appears at most once in a layout.
 */

export type Axis = 'row' | 'column';
export type Placement = 'tab' | 'left' | 'right' | 'above' | 'below';

export type Group = { type: 'group'; id: string; views: string[]; active: string };
export type Split = { type: 'split'; id: string; axis: Axis; children: Layout[]; sizes: number[]; active?: string };
export type Layout = Group | Split;

export type Bounds = { x: number; y: number; width: number; height: number };

// Layouts are restored from storage, so ids must not repeat across page loads.
const newId = (prefix: string) => `${prefix}:${crypto.randomUUID()}`;

export const group = (views: string[], active = views[0]): Group => ({ type: 'group', id: newId('group'), views, active });

export const groups = (layout: Layout): Group[] => (layout.type === 'group' ? [layout] : layout.children.flatMap(groups));

export const allViews = (layout: Layout | undefined): string[] => (layout ? groups(layout).flatMap((item) => item.views) : []);

export const groupOf = (layout: Layout | undefined, view: string): Group | undefined =>
	groups(layout ?? group([], '')).find((item) => item.views.includes(view));

const axisOf = (placement: Exclude<Placement, 'tab'>): Axis => (placement === 'left' || placement === 'right' ? 'row' : 'column');
const comesFirst = (placement: Exclude<Placement, 'tab'>) => placement === 'left' || placement === 'above';

const evenSizes = (count: number) => Array.from({ length: count }, () => 1 / count);

/** Brings sizes back to a total of one. */
const rescale = (sizes: number[]): number[] => {
	const total = sizes.reduce((sum, size) => sum + size, 0);
	return total > 0 ? sizes.map((size) => size / total) : evenSizes(sizes.length);
};

/** Drops empty groups, unwraps one-child splits and merges a split into a parent that runs the same way. */
export function normalize(layout: Layout | undefined): Layout | undefined {
	if (!layout) {
		return undefined;
	}
	if (layout.type === 'group') {
		return layout.views.length ? layout : undefined;
	}

	const children: Layout[] = [];
	const sizes: number[] = [];
	layout.children.forEach((child, index) => {
		const next = normalize(child);
		if (!next) {
			return;
		}
		if (next.type === 'split' && next.axis === layout.axis) {
			next.children.forEach((inner, innerIndex) => {
				children.push(inner);
				sizes.push(layout.sizes[index] * next.sizes[innerIndex]);
			});
			return;
		}
		children.push(next);
		sizes.push(layout.sizes[index]);
	});

	if (children.length === 0) {
		return undefined;
	}
	if (children.length === 1) {
		return children[0];
	}
	return { ...layout, children, sizes: rescale(sizes) };
}

const mapGroups = (layout: Layout, change: (item: Group) => Group): Layout => {
	if (layout.type === 'group') {
		return change(layout);
	}
	return { ...layout, children: layout.children.map((child) => mapGroups(child, change)) };
};

export function removeView(layout: Layout | undefined, view: string): Layout | undefined {
	if (!layout || !allViews(layout).includes(view)) {
		return layout;
	}
	return normalize(
		mapGroups(layout, (item) => {
			if (!item.views.includes(view)) {
				return item;
			}
			const views = item.views.filter((other) => other !== view);
			const index = item.views.indexOf(view);
			return { ...item, views, active: item.active === view ? (views[Math.min(index, views.length - 1)] ?? '') : item.active };
		}),
	);
}

export function activateView(layout: Layout, view: string): Layout {
	if (layout.type === 'group') {
		return layout.views.includes(view) && layout.active !== view ? { ...layout, active: view } : layout;
	}
	const index = layout.children.findIndex((child) => groupOf(child, view));
	if (index < 0) {
		return layout;
	}
	const children = [...layout.children];
	children[index] = activateView(children[index], view);
	return { ...layout, children, active: view };
}

/** Replaces `target` (by id) with whatever `change` returns. */
const replaceNode = (layout: Layout, id: string, change: (node: Layout) => Layout): Layout => {
	if (layout.id === id) {
		return change(layout);
	}
	if (layout.type === 'group') {
		return layout;
	}
	return { ...layout, children: layout.children.map((child) => replaceNode(child, id, change)) };
};

/** Puts `view` next to the pane showing `beside`: as a tab in it, or in a new pane taking half of it. */
export function placeView(layout: Layout | undefined, view: string, beside: string, where: Placement): Layout | undefined {
	const target = groupOf(layout, beside);
	if (!layout || !target) {
		return layout;
	}
	const source = groupOf(layout, view);
	if (source === target) {
		if (where === 'tab' || target.views.length === 1) {
			return activateView(layout, view);
		}
	}
	if (where === 'tab') {
		const without = removeView(layout, view) ?? layout;
		return replaceNode(without, target.id, (node) => {
			const current = node as Group;
			return { ...current, views: [...current.views, view], active: view };
		});
	}

	const without = removeView(layout, view);
	if (!without) {
		return layout;
	}
	const added = group([view]);
	return normalize(
		replaceNode(without, target.id, (node) => ({
			type: 'split',
			id: newId('split'),
			axis: axisOf(where),
			children: comesFirst(where) ? [added, node] : [node, added],
			sizes: [0.5, 0.5],
		})),
	);
}

/**
 * Puts `view` between the children of a split, at `index` (1 is between the first and second), and gives every child
 * of that split an equal share.
 */
export function placeBetween(layout: Layout | undefined, view: string, splitId: string, index: number): Layout | undefined {
	if (!layout) {
		return layout;
	}
	// Resolve the divider against the original neighbors before removal changes their indices.
	const findSplit = (node: Layout): Split | undefined => {
		if (node.type === 'group') {
			return undefined;
		}
		return node.id === splitId ? node : node.children.map(findSplit).find(Boolean);
	};
	const target = findSplit(layout);
	const without = removeView(layout, view);
	if (!without || !target) {
		return layout;
	}
	const before = new Set(target.children.slice(0, index).flatMap(allViews));
	const added = group([view]);
	let found = false;
	const inserted = replaceNode(without, splitId, (node) => {
		if (node.type !== 'split') {
			return node;
		}
		found = true;
		const children = [...node.children];
		const position = children.filter((child) => before.has(allViews(child)[0])).length;
		children.splice(position, 0, added);
		return { ...node, children, sizes: evenSizes(children.length) };
	});
	// Removing the view can dissolve the split it was dropped on, which only happens when it was dropped on its own edge.
	return found ? normalize(inserted) : layout;
}

/** Puts `view` along an outer edge of the whole workspace, and gives every pane on that axis an equal share. */
export function placeAtEdge(layout: Layout | undefined, view: string, where: Exclude<Placement, 'tab'>): Layout | undefined {
	if (!layout) {
		return group([view]);
	}
	const without = removeView(layout, view);
	if (!without) {
		return layout;
	}
	const added = group([view]);
	const axis = axisOf(where);
	const base: Split =
		without.type === 'split' && without.axis === axis
			? without
			: { type: 'split', id: newId('split'), axis, children: [without], sizes: [1] };
	const children = comesFirst(where) ? [added, ...base.children] : [...base.children, added];
	return normalize({ ...base, children, sizes: evenSizes(children.length) });
}

/** Opens a room in the pane that has focus, in place of what that pane was showing. A room already open is left where it is. */
export function openInPane(layout: Layout | undefined, focused: string | undefined, view: string): Layout {
	if (!layout) {
		return group([view]);
	}
	if (allViews(layout).includes(view)) {
		return activateView(layout, view);
	}
	const target = groupOf(layout, focused ?? '') ?? groups(layout)[0];
	return mapGroups(layout, (item) =>
		item === target ? { ...item, views: item.views.map((other) => (other === item.active ? view : other)), active: view } : item,
	);
}

/** Moves the divider after child `index` of a split by `delta` (a fraction of the split), keeping both neighbors visible. */
export function resizeSplit(layout: Layout, splitId: string, index: number, delta: number): Layout {
	const floor = 0.05;
	return replaceNode(layout, splitId, (node) => {
		if (node.type !== 'split') {
			return node;
		}
		const before = node.sizes[index];
		const after = node.sizes[index + 1];
		const moved = Math.max(floor - before, Math.min(after - floor, delta));
		const sizes = [...node.sizes];
		sizes[index] = before + moved;
		sizes[index + 1] = after - moved;
		return { ...node, sizes };
	});
}

/** Every split evenly divided, or only the splits along `axis`: `row` evens out column widths, `column` row heights. */
export const equalize = (layout: Layout, axis?: Axis): Layout =>
	layout.type === 'group'
		? layout
		: {
				...layout,
				sizes: !axis || layout.axis === axis ? evenSizes(layout.children.length) : layout.sizes,
				children: layout.children.map((child) => equalize(child, axis)),
			};

export type Arrangement = 'columns' | 'rows' | 'grid' | 'main' | 'spread' | 'tabs';

/**
 * The open rooms laid out afresh. `tabGroups` lists the tabs of each pane, and a pane keeps its tabs together;
 * with only one pane, or for `spread`, every room gets a pane of its own.
 */
export function arrange(tabGroups: string[][], active: string | undefined, mode: Arrangement, selected: string[] = []): Layout | undefined {
	const views = tabGroups.flat();
	if (!views.length) {
		return undefined;
	}
	const front = (tabs: string[]) => (active && tabs.includes(active) ? active : tabs[0]);
	if (mode === 'tabs') {
		return group(views, front(views));
	}
	const spread = mode === 'spread' || tabGroups.length === 1;
	const cells = spread ? views.map((view) => group([view])) : tabGroups.map((tabs, index) => group(tabs, selected[index] ?? front(tabs)));
	const even = (nodes: Layout[], axis: Axis): Layout =>
		nodes.length === 1 ? nodes[0] : { type: 'split', id: newId('split'), axis, children: nodes, sizes: evenSizes(nodes.length) };
	if (mode === 'columns') {
		return even(cells, 'row');
	}
	if (mode === 'rows') {
		return even(cells, 'column');
	}
	if (mode === 'main' && cells.length > 1) {
		// The focused pane takes the larger left part, the others share the right.
		const main = cells.find((cell) => active && cell.views.includes(active)) ?? cells[0];
		const side = even(
			cells.filter((cell) => cell !== main),
			'column',
		);
		return { type: 'split', id: newId('split'), axis: 'row', children: [main, side], sizes: [0.6, 0.4] };
	}
	const columns = Math.ceil(Math.sqrt(cells.length));
	const rows: Layout[] = [];
	for (let at = 0; at < cells.length; at += columns) {
		rows.push(even(cells.slice(at, at + columns), 'row'));
	}
	return even(rows, 'column');
}

export type VisibleGroup = { group: Group; bounds: Bounds };
export type Divider = { split: Split; index: number; axis: Axis; bounds: Bounds; extent: number };
export type Minimum = { width: number; height: number };

const minimumAlong = (layout: Layout, axis: Axis, minimum: Minimum): number => {
	if (layout.type === 'group') {
		return axis === 'row' ? minimum.width : minimum.height;
	}
	const inner = layout.children.map((child) => minimumAlong(child, axis, minimum));
	return layout.axis === axis ? inner.reduce((sum, size) => sum + size, 0) : Math.max(...inner);
};

/** Pixel sizes for a split's children: shares, but no child below its minimum. */
function pixelSizes(sizes: number[], extent: number, minimums: number[]): number[] {
	const pixels = sizes.map((size) => size * extent);
	const pinned = new Set<number>();
	for (let round = 0; round < sizes.length; round++) {
		const free = sizes.map((_, index) => index).filter((index) => !pinned.has(index));
		const room = extent - [...pinned].reduce((sum, index) => sum + minimums[index], 0);
		const weight = free.reduce((sum, index) => sum + sizes[index], 0);
		let changed = false;
		free.forEach((index) => {
			pixels[index] = (sizes[index] / weight) * room;
			if (pixels[index] < minimums[index]) {
				pinned.add(index);
				changed = true;
			}
		});
		if (!changed) {
			break;
		}
	}
	pinned.forEach((index) => {
		pixels[index] = minimums[index];
	});
	return pixels;
}

/**
 * Where each pane goes in `bounds`. A split that cannot give each of its panes its minimum size, or all of them when
 * `narrow`, shows its views as tabs in one pane instead; the layout itself is left as it was for when room returns.
 */
export function project(layout: Layout, bounds: Bounds, minimum: Minimum, preferred?: string, narrow = false) {
	const visible: VisibleGroup[] = [];
	const dividers: Divider[] = [];

	const visit = (node: Layout, box: Bounds) => {
		if (node.type === 'group') {
			visible.push({ group: node, bounds: box });
			return;
		}
		const horizontal = node.axis === 'row';
		const extent = horizontal ? box.width : box.height;
		if (narrow || minimumAlong(node, node.axis, minimum) > extent) {
			const views = allViews(node);
			const active = [preferred, node.active].find((view) => view && views.includes(view)) ?? groups(node)[0].active;
			visible.push({
				group: { type: 'group', id: node.id, views, active },
				bounds: box,
			});
			return;
		}
		const sizes = pixelSizes(
			node.sizes,
			extent,
			node.children.map((child) => minimumAlong(child, node.axis, minimum)),
		);
		let offset = 0;
		node.children.forEach((child, index) => {
			const childBox = horizontal
				? { ...box, x: box.x + offset, width: sizes[index] }
				: { ...box, y: box.y + offset, height: sizes[index] };
			offset += sizes[index];
			visit(child, childBox);
			if (index < node.children.length - 1) {
				dividers.push({
					split: node,
					index,
					axis: node.axis,
					extent,
					bounds: horizontal
						? { x: box.x + offset, y: box.y, width: 0, height: box.height }
						: { x: box.x, y: box.y + offset, width: box.width, height: 0 },
				});
			}
		});
	};

	visit(layout, bounds);
	return { visible, dividers };
}

/** Rebuilds a layout read back from storage, or nothing when it does not look like one. */
export function parseLayout(value: unknown): Layout | undefined {
	return parseNode(value, new Set());
}

const claimId = (id: string, prefix: string, seen: Set<string>): string => {
	const unique = seen.has(id) ? newId(prefix) : id;
	seen.add(unique);
	return unique;
};

/** Ids come from storage and may repeat (older builds reused them across reloads), so a repeated id is replaced. */
function parseNode(value: unknown, seen: Set<string>): Layout | undefined {
	const node = value as {
		type?: string;
		id?: string;
		views?: unknown;
		active?: unknown;
		axis?: unknown;
		children?: unknown;
		sizes?: unknown;
	} | null;
	if (!node || typeof node !== 'object') {
		return undefined;
	}
	if (node.type === 'group') {
		const { views } = node;
		return Array.isArray(views) &&
			views.every((view) => typeof view === 'string') &&
			typeof node.active === 'string' &&
			typeof node.id === 'string'
			? normalize({
					type: 'group',
					id: claimId(node.id, 'group', seen),
					views,
					active: views.includes(node.active) ? node.active : views[0],
				})
			: undefined;
	}
	if (
		node.type === 'split' &&
		Array.isArray(node.children) &&
		Array.isArray(node.sizes) &&
		(node.axis === 'row' || node.axis === 'column') &&
		typeof node.id === 'string'
	) {
		const id = claimId(node.id, 'split', seen);
		const children = node.children.map((child) => parseNode(child, seen));
		if (children.some((child) => !child) || node.sizes.length !== children.length) {
			return undefined;
		}
		return normalize({
			type: 'split',
			id,
			axis: node.axis,
			children: children as Layout[],
			sizes: node.sizes.map(Number),
			...(typeof node.active === 'string' && { active: node.active }),
		});
	}
	return undefined;
}
