import { api } from '$lib/api/index.svelte';
import { currentUser } from '$lib/api/currentUser.svelte';
import type { Comment, CursorData } from '$lib/api/types';
import { persistedState } from '$lib/storage/persisted.svelte';
import { buildPersona } from './index';

/** Персона: манера письма вошедшего пользователя по его комментариям, чтобы предлагаемые ответы звучали как он */
interface Persona {
	/** Чья персона: после входа под другим аккаунтом её не подставляем */
	userId: number;
	text: string;
	/** Подставлять в предлагаемые ответы */
	enabled: boolean;
	/** По скольким комментариям собрана */
	comments: number;
	updatedAt: number;
}

const store = persistedState<Persona | null>('redtf:data:reply-persona', null);

/** Сколько своих комментариев читаем: последние, пока не наберётся или не кончатся страницы */
const MAX_COMMENTS = 200;
const MAX_PAGES = 8;

/** Сборка идёт одна на приложение: её видно и у формы комментария, и в настройках */
let controller = $state<AbortController | null>(null);
let streamed = $state('');
let error = $state('');

/** Свои последние комментарии, пока не наберётся или не кончатся страницы */
async function ownComments(userId: number, signal: AbortSignal): Promise<Comment[]> {
	const comments: Comment[] = [];
	let cursor: CursorData | undefined;
	for (let page = 0; page < MAX_PAGES && comments.length < MAX_COMMENTS; page++) {
		const result = await api.getProfileComments(userId, 'new', cursor);
		signal.throwIfAborted();
		comments.push(...result.items);
		if (!result.items.length || result.lastId === undefined || result.lastSortingValue === undefined) break;
		cursor = { lastId: result.lastId, lastSortingValue: result.lastSortingValue };
	}
	return comments;
}

export const persona = {
	/** Персона текущего пользователя или null */
	get value(): Persona | null {
		const saved = store.value;
		return saved && saved.userId === currentUser.value?.id ? saved : null;
	},

	/** Текст для подстановки в ответ: пустой, если персоны нет или она выключена */
	get active(): string {
		const saved = this.value;
		return saved?.enabled ? saved.text : '';
	},

	get building() {
		return !!controller;
	},

	/** Описание, пока модель его пишет */
	get streamed() {
		return streamed;
	},

	get error() {
		return error;
	},

	patch(next: Partial<Pick<Persona, 'text' | 'enabled'>>) {
		const saved = this.value;
		if (saved) store.value = { ...saved, ...next };
	},

	clear() {
		if (this.value) store.value = null;
	},

	stop() {
		controller?.abort();
	},

	/** Прочитать свои последние комментарии и описать по ним манеру; описание приходит потоком в `streamed` */
	async build() {
		const user = currentUser.value;
		if (!user || controller) return;
		const current = new AbortController();
		controller = current;
		streamed = '';
		error = '';
		try {
			const comments = await ownComments(user.id, current.signal);
			const text = await buildPersona(comments, { signal: current.signal, onText: (part) => (streamed = part) });
			store.value = { userId: user.id, text, enabled: this.value?.enabled ?? true, comments: comments.length, updatedAt: Date.now() };
		} catch (e) {
			if (!current.signal.aborted) error = (e as Error).message;
		} finally {
			controller = null;
		}
	}
};
