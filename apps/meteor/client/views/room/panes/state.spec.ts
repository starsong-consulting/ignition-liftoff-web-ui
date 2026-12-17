import { allViews, arrange, groupOf, groups, project } from './layout';
import type { WorkspaceState } from './state';
import { loadState, reduce, storageKey } from './state';

const run = (actions: Parameters<typeof reduce>[1][], start: WorkspaceState = {}) => actions.reduce(reduce, start);
const views = (state: WorkspaceState) => allViews(state.layout);

describe('workspace state', () => {
	it('preserves the selected tab in a collapsed branch when focus leaves it', () => {
		const layout = arrange([['a'], ['b'], ['c']], 'a', 'main');
		const selected = reduce({ layout, focused: 'a' }, { type: 'focus', view: 'c' });
		const state = reduce(loadState(JSON.stringify(selected)), { type: 'focus', view: 'a' });
		if (!state.layout) throw new Error('Expected a layout');
		const projection = project(state.layout, { x: 0, y: 0, width: 1000, height: 400 }, { width: 320, height: 220 }, state.focused);
		expect(projection.visible.map(({ group }) => group.active)).toEqual(['a', 'c']);
	});

	it('keeps the active tab of each group when arranging rows', () => {
		const layout = arrange(
			[
				['a', 'b'],
				['c', 'd'],
			],
			'b',
			'columns',
		);
		const state = run(
			[
				{ type: 'focus', view: 'd' },
				{ type: 'arrange', mode: 'rows' },
			],
			{ layout, focused: 'b' },
		);
		if (!state.layout) throw new Error('Expected a layout');
		expect(groups(state.layout).map((group) => group.active)).toEqual(['b', 'd']);
	});

	it('resolves a later divider before removing the dragged pane', () => {
		const layout = arrange([['a'], ['b'], ['c']], 'a', 'columns');
		if (!layout) throw new Error('Expected a layout');
		const state = reduce({ layout, focused: 'a' }, { type: 'between', view: 'a', splitId: layout.id, index: 2 });
		expect(views(state)).toEqual(['b', 'a', 'c']);
	});
	it('opens the first room, then replaces what the focused pane shows', () => {
		const state = run([
			{ type: 'open', view: 'a' },
			{ type: 'open', view: 'b' },
		]);

		expect(views(state)).toEqual(['b']);
		expect(state.focused).toBe('b');
	});

	it('opens a room as a new tab of the focused pane in tab mode', () => {
		const state = run([
			{ type: 'open', view: 'a' },
			{ type: 'place', view: 'b', beside: 'a', where: 'right' },
			{ type: 'focus', view: 'a' },
			{ type: 'open', view: 'c', mode: 'tab' },
		]);

		expect(groupOf(state.layout, 'a')?.views).toEqual(['a', 'c']);
		expect(groupOf(state.layout, 'b')?.views).toEqual(['b']);
		expect(state.focused).toBe('c');
	});

	it('opens a room in a new pane beside the focused one in tile mode', () => {
		const state = run([
			{ type: 'open', view: 'a' },
			{ type: 'open', view: 'c', mode: 'tile' },
		]);

		expect(state.layout?.type).toBe('split');
		expect(views(state)).toEqual(['a', 'c']);
		expect(state.focused).toBe('c');
	});

	it('moves a whole tab group to a new pane, keeping its order and its front tab', () => {
		const state = run([
			{ type: 'open', view: 'a' },
			{ type: 'place', view: 'b', beside: 'a', where: 'tab' },
			{ type: 'place', view: 'c', beside: 'a', where: 'tab' },
			{ type: 'place', view: 'd', beside: 'a', where: 'right' },
			{ type: 'move', views: ['a', 'b', 'c'], active: 'b', to: { type: 'place', beside: 'd', where: 'below' } },
		]);

		expect(groupOf(state.layout, 'a')?.views).toEqual(['a', 'b', 'c']);
		expect(groupOf(state.layout, 'a')?.active).toBe('b');
		expect(groupOf(state.layout, 'd')?.views).toEqual(['d']);
		expect(views(state)).toEqual(['d', 'a', 'b', 'c']);
		expect(state.focused).toBe('b');
	});

	it('focuses a room that is already open instead of opening it twice', () => {
		const state = run([
			{ type: 'open', view: 'a' },
			{ type: 'place', view: 'b', beside: 'a', where: 'right' },
			{ type: 'open', view: 'a' },
		]);

		expect(views(state)).toEqual(['a', 'b']);
		expect(state.focused).toBe('a');
	});

	it('focuses the placed room after a drop', () => {
		const state = run([
			{ type: 'open', view: 'a' },
			{ type: 'place', view: 'b', beside: 'a', where: 'right' },
			{ type: 'edge', view: 'c', where: 'left' },
		]);

		expect(views(state)).toEqual(['c', 'a', 'b']);
		expect(state.focused).toBe('c');
	});

	it('hands focus to a tab beside the closed one, else to the first pane', () => {
		const tabbed = run([
			{ type: 'open', view: 'a' },
			{ type: 'place', view: 'b', beside: 'a', where: 'tab' },
			{ type: 'place', view: 'c', beside: 'a', where: 'right' },
		]);

		expect(
			run(
				[
					{ type: 'focus', view: 'b' },
					{ type: 'close', views: ['b'] },
				],
				tabbed,
			).focused,
		).toBe('a');
		expect(
			run(
				[
					{ type: 'focus', view: 'c' },
					{ type: 'close', views: ['c'] },
				],
				tabbed,
			).focused,
		).toBe('b');
	});

	it('keeps focus when another room closes, and ends empty when the last one does', () => {
		const state = run([
			{ type: 'open', view: 'a' },
			{ type: 'place', view: 'b', beside: 'a', where: 'right' },
		]);

		expect(reduce(state, { type: 'close', views: ['a'] }).focused).toBe('b');
		expect(run([{ type: 'close', views: ['a', 'b'] }], state)).toEqual({ layout: undefined, focused: undefined });
	});

	it('ignores a focus request for a room that is not open', () => {
		const state = run([{ type: 'open', view: 'a' }]);

		expect(reduce(state, { type: 'focus', view: 'x' })).toBe(state);
	});

	it('arranges every open room', () => {
		const state = run([
			{ type: 'open', view: 'a' },
			{ type: 'place', view: 'b', beside: 'a', where: 'right' },
			{ type: 'arrange', mode: 'tabs' },
		]);

		expect(groupOf(state.layout, 'a')?.views).toEqual(['a', 'b']);
	});

	it('stores per user and restores what it stored', () => {
		const state = run([
			{ type: 'open', view: 'a' },
			{ type: 'place', view: 'b', beside: 'a', where: 'below' },
		]);

		expect(storageKey('u1')).not.toBe(storageKey('u2'));
		expect(views(loadState(JSON.stringify(state)))).toEqual(['a', 'b']);
		expect(loadState('not json')).toEqual({});
		expect(loadState(null)).toEqual({});
		expect(loadState(JSON.stringify({ layout: { type: 'group', id: 'x', views: ['a'], active: 'a' }, focused: 'gone' })).focused).toBe('a');
	});
});
