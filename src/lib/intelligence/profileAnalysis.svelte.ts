import { api } from '$lib/api/index.svelte';
import type { Comment, CursorData, PaginatedResult, Post, Profile } from '$lib/api/types';
import { persistedState } from '$lib/storage/persisted.svelte';
import { analyzeProfile } from './index';

/** Анализ профиля по запросу: что пишет человек, по его постам и комментариям */
interface Analysis {
	text: string;
	posts: number;
	comments: number;
	updatedAt: number;
}

/** Последние анализы, чтобы не собирать заново при каждом заходе; старые вытесняются */
const store = persistedState<Record<string, Analysis>>('redtf:cache:profile-analyses', {});
const MAX_SAVED = 30;

const key = (profile: Pick<Profile, 'id' | 'sourceId'>) => `${profile.sourceId}:${profile.id}`;

/** Последние записи ленты, пока не наберётся limit или не кончатся страницы */
export async function latest<T>(load: (cursor?: CursorData) => Promise<PaginatedResult<T>>, limit: number, pages: number, signal: AbortSignal): Promise<T[]> {
	const items: T[] = [];
	let cursor: CursorData | undefined;
	for (let page = 0; page < pages && items.length < limit; page++) {
		const result = await load(cursor);
		signal.throwIfAborted();
		items.push(...result.items);
		if (!result.items.length || result.lastId === undefined || result.lastSortingValue === undefined) break;
		cursor = { lastId: result.lastId, lastSortingValue: result.lastSortingValue };
	}
	return items.slice(0, limit);
}

/** Анализ идёт один на приложение: уйти с профиля и вернуться — он продолжается */
let running = $state<{ key: string; controller: AbortController } | null>(null);
let streamed = $state('');
let error = $state<{ key: string; text: string } | null>(null);

export const profileAnalysis = {
	saved(profile: Profile): Analysis | undefined {
		return store.value[key(profile)];
	},

	building(profile: Profile) {
		return running?.key === key(profile);
	},

	/** Занят ли анализ другим профилем */
	get busy() {
		return !!running;
	},

	get streamed() {
		return streamed;
	},

	error(profile: Profile) {
		return error?.key === key(profile) ? error.text : '';
	},

	stop() {
		running?.controller.abort();
	},

	clear(profile: Profile) {
		const { [key(profile)]: _, ...rest } = store.value;
		store.value = rest;
	},

	async build(profile: Profile) {
		if (running) return;
		const id = key(profile);
		const controller = new AbortController();
		running = { key: id, controller };
		streamed = '';
		error = null;
		try {
			const { signal } = controller;
			const [posts, comments] = await Promise.all([
				latest<Post>((cursor) => api.getProfilePosts(profile.id, 'new', cursor, profile.isCommunity), 40, 4, signal),
				profile.isCommunity ? [] : latest<Comment>((cursor) => api.getProfileComments(profile.id, 'new', cursor), 200, 8, signal)
			]);
			const own = posts.filter((post) => !post.repost);
			const text = await analyzeProfile(profile.name, own, comments, { signal, onText: (part) => (streamed = part) });
			const entries = Object.entries({ ...store.value, [id]: { text, posts: own.length, comments: comments.length, updatedAt: Date.now() } });
			store.value = Object.fromEntries(entries.sort((a, b) => b[1].updatedAt - a[1].updatedAt).slice(0, MAX_SAVED));
		} catch (e) {
			if (!controller.signal.aborted) error = { key: id, text: (e as Error).message };
		} finally {
			running = null;
		}
	}
};
