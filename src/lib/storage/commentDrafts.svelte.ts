import { untrack } from 'svelte';
import { persistedState } from './persisted.svelte';

/** Черновик живёт на устройстве 24 часа с последней правки */
export const COMMENT_DRAFT_TTL_MS = 24 * 60 * 60 * 1000;
/** Больше записей не держим: самые старые уходят первыми */
export const COMMENT_DRAFTS_LIMIT = 100;

interface Draft {
	text: string;
	updatedAt: number;
}

// Слой data, а не cache: это набранный пользователем текст, а не копия данных API. Не синхронизируется (нет в sync/groups.ts)
const store = persistedState<Record<string, Draft>>('redtf:data:comment-drafts', {});

/** Один черновик на место ввода: новый комментарий к посту (`replyTo` пуст) или ответ на конкретный комментарий */
export const commentDraftKey = (sourceId: string, postId: number, replyTo?: string | null): string => `${sourceId}_${postId}:${replyTo ?? ''}`;

export function loadCommentDraft(key: string, now = Date.now()): string {
	const draft = untrack(() => store.value)[key];
	return draft && now - draft.updatedAt < COMMENT_DRAFT_TTL_MS ? draft.text : '';
}

/** Пустой текст удаляет черновик. Заодно убирает протухшие записи и обрезает список */
export function saveCommentDraft(key: string, text: string, now = Date.now()): void {
	const all = untrack(() => store.value);
	const empty = !text.trim();
	if (empty && !(key in all)) return;
	const entries = Object.entries(all).filter(([k, d]) => k !== key && now - d.updatedAt < COMMENT_DRAFT_TTL_MS);
	if (!empty) entries.push([key, { text, updatedAt: now }]);
	entries.sort((a, b) => b[1].updatedAt - a[1].updatedAt);
	store.value = Object.fromEntries(entries.slice(0, COMMENT_DRAFTS_LIMIT));
}

/** Пишет черновик не на каждую букву: последний текст уходит через `delay` мс или сразу по `flush` */
export function createDraftWriter(delay = 300) {
	let timer: ReturnType<typeof setTimeout> | undefined;
	let pending: [key: string, text: string] | null = null;

	function flush() {
		clearTimeout(timer);
		if (pending) saveCommentDraft(...pending);
		pending = null;
	}

	return {
		write(key: string, text: string) {
			pending = [key, text];
			clearTimeout(timer);
			timer = setTimeout(flush, delay);
		},
		flush,
		/** Комментарий отправлен или набор отменён: черновик больше не нужен */
		drop(key: string) {
			if (pending?.[0] === key) pending = null;
			saveCommentDraft(key, '');
		}
	};
}
