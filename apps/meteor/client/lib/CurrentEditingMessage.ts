import type { ChatAPI } from './chats/ChatAPI';
import { clearHighlightMessage } from '../views/room/MessageList/providers/messageHighlightSubscription';

export class CurrentEditingMessage {
	private lock = false;

	private mid?: string;

	private queue: {
		resolve: (release: () => void) => void;
	}[] = [];

	private chat: ChatAPI;

	constructor(chat: ChatAPI) {
		this.chat = chat;
	}

	public reset = async () => {
		return this.runExclusive(async () => {
			if (!this.chat.composer || !this.mid) {
				return false;
			}

			const message = await this.chat.data.findMessageByID(this.mid);

			if (this.chat.composer.text !== message?.msg) {
				this.chat.composer.setText(message?.msg ?? '');
				return true;
			}

			return false;
		});
	};

	public stop = async ({ switching = false } = {}) => {
		await this.runExclusive(async () => {
			if (!this.mid) {
				return;
			}

			// Only switching between edits can leave an unfinished draft for this message.
			const draft = switching ? this.chat.composer?.text : undefined;
			if (draft !== undefined && draft !== (await this.chat.data.findMessageByID(this.mid))?.msg) {
				await this.chat.data.saveDraft(this.mid, draft);
			} else {
				await this.chat.data.discardDraft(this.mid);
			}

			this.mid = undefined;
			this.chat.composer?.setEditingMode(false);
			clearHighlightMessage();
			if (!switching) {
				this.chat.composer?.setText((await this.chat.data.getDraft(undefined)) ?? '');
			}
		});
	};

	private acquire = async () => {
		return new Promise<() => void>((resolve) => {
			this.queue.push({ resolve });
			this.dispatch();
		});
	};

	private dispatch() {
		if (this.lock) {
			return;
		}

		const next = this.queue.shift();

		if (!next) {
			return;
		}

		this.lock = true;
		next.resolve(this.buildRelease());
	}

	private buildRelease = () => {
		return async () => {
			this.lock = false;
			this.dispatch();
		};
	};

	public getMID() {
		return this.mid;
	}

	public setMID(mid: string) {
		this.mid = mid;
	}

	private async runExclusive<T>(callback: () => Promise<T>) {
		const release = await this.acquire();

		try {
			return await callback();
		} finally {
			release();
		}
	}
}
