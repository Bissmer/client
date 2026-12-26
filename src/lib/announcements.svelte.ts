/*
 * Объявления проекта из репозитория re-dtf/data (файл announcements.json, формат — docs/architecture/announcements.md).
 * Важные стоят над лентой и от DTF не зависят, скрыть их можно только на время. Анонс — первый пост «Популярного»: его скрывают
 * до следующего анонса или выключают анонсы совсем в настройках. Последний ответ лежит в кэше: объявление видно сразу и без сети.
 */
import { fetchDataFile } from './dataRepo';
import { isObject } from './isObject';
import { safeHttpUrl } from './sanitize';
import { persistedState } from './storage/persisted.svelte';
import { settings } from './storage/settings.svelte';

export interface Announcement {
	/** UUID: по нему помнится, что объявление скрыли. Новое объявление — новый id */
	id: string;
	title: string;
	/** Простой текст, переносы строк сохраняются */
	text?: string;
	image?: string;
	link?: string;
	linkText?: string;
	/** Дата публикации, ISO */
	date?: string;
	/** Когда объявление перестаёт показываться, ISO */
	until?: string;
	/** Анонс опубликован на DTF: вместо карточки показывается этот пост */
	postId?: number;
}

export interface AnnouncementsFile {
	/** Когда файл правили, ISO: ответ старше того, что в кэше, не принимается */
	updatedAt?: string;
	important: Announcement[];
	/** Новые сверху, показывается только первый */
	posts: Announcement[];
}

/** На сколько скрывается важное объявление */
export const SNOOZE_FOR = 86_400_000;
/** Чаще перечитывать файл незачем: столько же его держит кэш GitHub */
const FRESH_FOR = 5 * 60_000;

const text = (value: unknown) => (typeof value === 'string' && value.trim()) || undefined;
const date = (value: unknown) => (Number.isNaN(Date.parse(text(value) ?? '')) ? undefined : text(value));

function parseList(raw: unknown): Announcement[] {
	const seen = new Set<string>();
	return (Array.isArray(raw) ? raw : []).flatMap((item) => {
		const id = isObject(item) && text(item.id);
		// Повтор id (запись скопировали и забыли сменить UUID) сломал бы список с ключами на главной
		if (!id || seen.has(id)) return [];
		const postId = Number.isInteger(item.postId) ? (item.postId as number) : undefined;
		const title = text(item.title) ?? '';
		if (!title && !postId) return [];
		seen.add(id);
		return [{
			id,
			title,
			text: text(item.text),
			image: safeHttpUrl(text(item.image)),
			link: safeHttpUrl(text(item.link)),
			linkText: text(item.linkText),
			date: date(item.date),
			until: date(item.until),
			postId
		}];
	});
}

export function parseAnnouncements(raw: unknown): AnnouncementsFile {
	if (!isObject(raw)) throw new Error('Файл объявлений повреждён');
	return { updatedAt: date(raw.updatedAt), important: parseList(raw.important).filter((item) => item.title), posts: parseList(raw.posts) };
}

const cache = persistedState<AnnouncementsFile & { checkedAt: number }>('redtf:cache:announcements', { checkedAt: 0, important: [], posts: [] });
const hidden = persistedState<{ until: Record<string, number>; post: string }>('redtf:data:announcements', {
	/** Важные: до какого момента скрыто объявление, мс */
	until: {},
	/** id анонса, который скрыли до следующего */
	post: ''
});

const isLive = (item: Announcement) => !item.until || Date.now() < Date.parse(item.until);

let loading: Promise<void> | undefined;

export const announcements = {
	/** Важные объявления, которые сейчас нужно показать */
	get important(): Announcement[] {
		return cache.value.important.filter((item) => isLive(item) && !(hidden.value.until[item.id] > Date.now()));
	},
	/** Анонс для ленты. Скрыт верхний — прежние вместо него не всплывают */
	get post(): Announcement | undefined {
		const item = cache.value.posts[0];
		return settings.value.announcements && item && isLive(item) && item.id !== hidden.value.post ? item : undefined;
	},
	/** Скрыть важное объявление на сутки */
	snooze(id: string) {
		const active = Object.entries(hidden.value.until).filter(([, until]) => until > Date.now());
		hidden.patch({ until: { ...Object.fromEntries(active), [id]: Date.now() + SNOOZE_FOR } });
	},
	/** Скрыть анонс до следующего */
	hidePost: (id: string) => hidden.patch({ post: id }),
	/** Перечитать файл, если прошлый ответ устарел. Ошибок не бросает: остаётся то, что в кэше */
	load(fetcher?: typeof fetch): Promise<void> {
		// Витрина (docs/architecture/showcase.md) в сеть не ходит
		if (import.meta.env.VITE_SHOWCASE === '1' || Math.abs(Date.now() - cache.value.checkedAt) < FRESH_FOR) return Promise.resolve();
		return (loading ??= fetchDataFile('announcements.json', parseAnnouncements, { fetch: fetcher })
			.then(
				(file) => {
					// Зеркало отстаёт от GitHub: старый файл вернул бы снятые объявления и убрал новые
					if (Date.parse(file.updatedAt ?? '') < Date.parse(cache.value.updatedAt ?? '')) return;
					cache.value = { ...file, checkedAt: Date.now() };
				},
				(e) => console.warn('Не удалось загрузить объявления:', e)
			)
			.finally(() => (loading = undefined)));
	}
};
