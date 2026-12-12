import { CurrentEditingMessage } from './CurrentEditingMessage';
import type { ChatAPI } from './chats/ChatAPI';
import { processMessageEditing } from './chats/flows/processMessageEditing';

jest.mock('../views/room/MessageList/providers/messageHighlightSubscription', () => ({ clearHighlightMessage: jest.fn() }));
jest.mock('./toast', () => ({ dispatchToastMessage: jest.fn() }));

const setup = () => {
	const drafts = new Map<string | undefined, string>([[undefined, 'next message']]);
	const composer = {
		text: 'first message',
		setText(text: string) {
			this.text = text;
		},
		clear() {
			this.text = '';
		},
		setEditingMode: jest.fn(),
	};
	const data = {
		findMessageByID: async () => ({ msg: 'first message' }),
		getDraft: async (mid: string | undefined) => drafts.get(mid),
		saveDraft: async (mid: string, text: string) => drafts.set(mid, text),
		discardDraft: async (mid: string) => drafts.delete(mid),
		updateMessage: jest.fn(),
	};
	const chat = { composer, data } as unknown as ChatAPI;
	const editing = new CurrentEditingMessage(chat);
	Object.assign(chat, { currentEditingMessage: editing });
	editing.setMID('first');
	return { chat, editing, drafts, data, composer };
};

describe('message edit drafts', () => {
	it('restores the room draft without caching it as the canceled edit', async () => {
		const { editing, drafts, composer } = setup();
		drafts.set('first', 'old edit');
		await editing.stop();
		expect(composer.text).toBe('next message');
		expect(drafts.has('first')).toBe(false);
		expect(editing.getMID()).toBeUndefined();
	});

	it('keeps the latest unfinished edit separate when switching between messages', async () => {
		const { editing, drafts, composer } = setup();
		drafts.set('first', 'older draft');
		composer.text = 'revised draft';
		await editing.stop({ switching: true });
		expect(drafts.get('first')).toBe('revised draft');
		expect(drafts.get(undefined)).toBe('next message');
	});

	it('does not capture new input or stop another edit when an update finishes', async () => {
		const { chat, editing, drafts, data, composer } = setup();
		data.updateMessage.mockImplementation(async () => {
			composer.text = 'second edit';
			editing.setMID('second');
		});
		await processMessageEditing(chat, { _id: 'outgoing', msg: 'revised first message' });
		expect(data.updateMessage).toHaveBeenCalledWith(expect.objectContaining({ _id: 'first' }), undefined);
		expect(editing.getMID()).toBe('second');
		expect(composer.text).toBe('second edit');
		expect(drafts.has('first')).toBe(false);
	});
});
