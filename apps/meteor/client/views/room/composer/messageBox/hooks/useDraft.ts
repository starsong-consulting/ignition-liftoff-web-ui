import { useEndpoint } from '@rocket.chat/ui-contexts';
import { useCallback, useEffect, useRef } from 'react';

import { Subscriptions } from '../../../../../stores';

export const useDraft = (rid: string, serverDraft?: string, tmid?: string, threadExists = true) => {
	const storageKey = `messagebox_${rid}${tmid ? `-${tmid}` : ''}`;
	const saveDraft = useEndpoint('POST', '/v1/rooms.saveDraft');

	const setLocalDraft = useCallback(
		(value?: string) => {
			if (value) {
				localStorage.setItem(storageKey, value);
			} else {
				localStorage.removeItem(storageKey);
			}
		},
		[storageKey],
	);

	const initialValueRef = useRef(serverDraft || localStorage.getItem(storageKey) || '');
	const draftRef = useRef<string | null>(null);
	const threadExistsRef = useRef(threadExists);
	const serverValueRef = useRef(serverDraft ?? '');

	useEffect(() => {
		threadExistsRef.current = threadExists;
	}, [threadExists]);

	const persistLocal = useCallback(
		(value: string) => {
			draftRef.current = value;
			setLocalDraft(value);
		},
		[setLocalDraft],
	);

	const flushDraft = useCallback(
		(value?: string) => {
			const draft = value ?? draftRef.current;

			if (draft === null) {
				return;
			}

			const local = localStorage.getItem(storageKey);
			const ownsLocal = draftRef.current === null || (local ?? '') === draftRef.current;
			draftRef.current = null;
			if (!ownsLocal && value === undefined) {
				return;
			}

			if (tmid && !threadExistsRef.current && draft) {
				return;
			}

			if (draft === serverValueRef.current) {
				if (ownsLocal) {
					setLocalDraft();
				}
				return;
			}

			const previousServerValue = serverValueRef.current;
			serverValueRef.current = draft;

			void saveDraft({ rid, draft, ...(tmid && { tmid }) })
				.then(() => {
					if (ownsLocal && draftRef.current === null && localStorage.getItem(storageKey) === local) {
						// A remount can precede the subscription echo of a successful save.
						Subscriptions.state.update(
							(sub) => sub.rid === rid && ((tmid ? sub.threadDrafts?.[tmid] : sub.draft) ?? '') === previousServerValue,
							(sub) => (tmid ? { ...sub, threadDrafts: { ...sub.threadDrafts, [tmid]: draft } } : { ...sub, draft }),
						);
						setLocalDraft();
					}
				})
				.catch((error) => {
					if (serverValueRef.current === draft) {
						serverValueRef.current = previousServerValue;
					}

					console.warn(error);
				});
		},
		[saveDraft, rid, tmid, setLocalDraft, storageKey],
	);

	const discardDraft = useCallback(() => flushDraft(''), [flushDraft]);

	return {
		initialValue: initialValueRef.current,
		persistLocal,
		flushDraft,
		discardDraft,
	};
};
