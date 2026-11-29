/*
 * Локальная статистика: сколько времени проведено в приложении, что и кого читали, какие реакции ставили.
 * Лежит в localStorage (слой data); уходит, только если пользователь включил синхронизацию статистики.
 * Своя статистика и статистика других устройств хранятся отдельно, экран показывает сумму.
 *
 * Считают общие точки, а не темы: фасад API (реакции, комментарии, закладки), PostContent (прочитанные посты)
 * и секундный тик из корневого layout. Пост считается прочитанным после READ_AFTER секунд на нём.
 */
import type { Post, User } from '$lib/api/types';
import { postHashtags } from '$lib/hashtags';
import { isObject } from '$lib/isObject';
import { persistedState, readRaw, writeRaw } from './persisted.svelte';
import { settings } from './settings.svelte';

/** Через сколько секунд на посте он считается прочитанным */
export const READ_AFTER = 5;
/** Без движений и нажатий дольше этого времени (мс) время не считается */
const IDLE_MS = 60_000;
/** Тики копятся в памяти и сохраняются пачкой: persistedState пишет весь JSON целиком */
const FLUSH_EVERY = 20;
/** Сколько авторов и подсайтов хранить: когда накопится больше, остаются самые частые */
const TOP_LIMIT = 200;
/** Сколько последних прочитанных постов помнить, чтобы не считать их повторно */
const RECENT_LIMIT = 1000;

/** Где проведено время; `comments` — открыт пост и прокручен до комментариев */
export type Area = 'feed' | 'post' | 'comments' | 'profile' | 'other';
export type ReactionTarget = 'post' | 'comment';

/** Человек или подсайт с числом событий; id вместе с источником отличает одноимённых */
export interface Counted {
	id: number;
	sourceId: string;
	name: string;
	count: number;
}

export interface Stats {
	/** Дата начала подсчёта, ГГГГ-ММ-ДД */
	since: string;
	seconds: number;
	/** Секунды по дням (ГГГГ-ММ-ДД) */
	days: Record<string, number>;
	/** Секунды по часам суток (0–23) */
	hours: number[];
	byArea: Record<Area, number>;
	byTheme: Record<string, number>;
	postsRead: number;
	/** Ключи последних прочитанных постов: один пост считается один раз, даже после перезагрузки страницы */
	recentPosts: string[];
	authorsRead: Record<string, Counted>;
	subsitesRead: Record<string, Counted>;
	tagsRead: Record<string, number>;
	reactions: Record<ReactionTarget, Record<number, number>>;
	authorsReacted: Record<string, Counted>;
	commentsWritten: number;
	favorites: Record<ReactionTarget, number>;
	subscriptions: number;
	/** Случайный id устройства: появляется с первой записью и теряется только вместе со статистикой */
	device?: string;
	/** Когда устройство последний раз меняло свою статистику, мс; по нему синхронизация выбирает свежую копию */
	updated?: number;
	/**
	 * Номер сброса статистики на всех устройствах (нет — 0). Записи с номером меньше наибольшего выброшены сбросом.
	 * Номер, а не время: времена разных устройств сравнивать нельзя
	 */
	epoch?: number;
}

export interface TickContext {
	area: Area;
	theme: string;
	/** Ключ открытого сейчас поста (`<источник>_<id>`), если смотрим пост */
	post?: string;
}

interface Tick {
	day: string;
	hour: number;
	area: Area;
	theme: string;
}

const pad = (n: number) => String(n).padStart(2, '0');
export const dayKey = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
export const postKey = (post: { id: number; sourceId: string }) => `${post.sourceId}_${post.id}`;

export function emptyStats(date = new Date()): Stats {
	return {
		since: dayKey(date),
		seconds: 0,
		days: {},
		hours: Array(24).fill(0),
		byArea: { feed: 0, post: 0, comments: 0, profile: 0, other: 0 },
		byTheme: {},
		postsRead: 0,
		recentPosts: [],
		authorsRead: {},
		subsitesRead: {},
		tagsRead: {},
		reactions: { post: {}, comment: {} },
		authorsReacted: {},
		commentsWritten: 0,
		favorites: { post: 0, comment: 0 },
		subscriptions: 0
	};
}

// --- Чистые функции: берут статистику, возвращают новую ---

const plus = <K extends string | number>(map: Record<K, number>, key: K, by = 1) => ({ ...map, [key]: (map[key] ?? 0) + by });

/** Оставляет самые частые записи, когда словарь разрастается сверх лимита */
function capTop<T>(map: Record<string, T>, countOf: (value: T) => number): Record<string, T> {
	if (Object.keys(map).length <= TOP_LIMIT * 1.25) return map;
	return Object.fromEntries(Object.entries(map).sort((a, b) => countOf(b[1]) - countOf(a[1])).slice(0, TOP_LIMIT));
}

/** +1 к человеку или подсайту; когда записей слишком много, остаются самые частые */
function bump(map: Record<string, Counted>, who: { id: number; name: string }, sourceId: string): Record<string, Counted> {
	const key = `${sourceId}_${who.id}`;
	return capTop({ ...map, [key]: { id: who.id, sourceId, name: who.name, count: (map[key]?.count ?? 0) + 1 } }, (c) => c.count);
}

function bumpTags(map: Record<string, number>, tags: string[]): Record<string, number> {
	if (!tags.length) return map;
	const next = { ...map };
	for (const tag of tags) next[tag] = (next[tag] ?? 0) + 1;
	return capTop(next, (n) => n);
}

export function addTick(stats: Stats, tick: Tick): Stats {
	return {
		...stats,
		seconds: stats.seconds + 1,
		days: plus(stats.days, tick.day),
		hours: stats.hours.map((s, hour) => (hour === tick.hour ? s + 1 : s)),
		byArea: plus(stats.byArea, tick.area),
		byTheme: plus(stats.byTheme, tick.theme)
	};
}

export function addRead(stats: Stats, post: Post): Stats {
	return {
		...stats,
		postsRead: stats.postsRead + 1,
		recentPosts: [...stats.recentPosts, postKey(post)].slice(-RECENT_LIMIT),
		authorsRead: bump(stats.authorsRead, post.author, post.sourceId),
		subsitesRead: post.subsite ? bump(stats.subsitesRead, post.subsite, post.sourceId) : stats.subsitesRead,
		tagsRead: bumpTags(stats.tagsRead, postHashtags(post))
	};
}

/** Реакция 0 — это снятие, его не считаем */
export function addReaction(stats: Stats, target: ReactionTarget, reactionId: number, author?: User, sourceId = 'dtf'): Stats {
	if (!reactionId) return stats;
	return {
		...stats,
		reactions: { ...stats.reactions, [target]: plus(stats.reactions[target], reactionId) },
		authorsReacted: author ? bump(stats.authorsReacted, author, sourceId) : stats.authorsReacted
	};
}

// --- Статистика по устройствам. Каждое устройство пишет только свою, поэтому сумма не удваивается ---

const num = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? Math.max(0, value) : 0);
const entriesOf = (value: unknown) => (isObject(value) ? Object.entries(value) : []);

/**
 * Сложить статистику двух устройств для показа. Статистика других устройств пришла извне,
 * поэтому чужой вид данных не роняет сложение: негодные числа и записи пропускаются
 */
export function addStats(a: Stats, b: Stats): Stats {
	const sums = (x: unknown, y: unknown, keyOf = (key: string): string | undefined => key) => {
		const out: Record<string, number> = {};
		for (const [raw, n] of [...entriesOf(x), ...entriesOf(y)]) {
			const key = keyOf(raw);
			if (key !== undefined && num(n)) out[key] = (out[key] ?? 0) + num(n);
		}
		return out;
	};
	// Ключ записи совпадает с её id и источником: экран различает записи по ним
	const people = (x: unknown, y: unknown) => {
		const out: Record<string, Counted> = {};
		for (const [key, who] of [...entriesOf(x), ...entriesOf(y)]) {
			if (!isObject(who) || typeof who.name !== 'string' || key !== `${who.sourceId}_${who.id}`) continue;
			const { id, sourceId, name } = (out[key] ?? who) as Counted;
			out[key] = { id, sourceId, name, count: (out[key]?.count ?? 0) + num(who.count) };
		}
		return capTop(out, (who) => who.count);
	};
	const reactionId = (key: string) => (Number.isInteger(Number(key)) ? String(Number(key)) : undefined);
	const empty = emptyStats();
	const earliest = [a.since, b.since].filter((since) => typeof since === 'string').sort()[0];

	return {
		...a,
		since: earliest ?? empty.since,
		seconds: num(a.seconds) + num(b.seconds),
		days: sums(a.days, b.days),
		hours: empty.hours.map((_, hour) => num(a.hours?.[hour]) + num(b.hours?.[hour])),
		byArea: { ...empty.byArea, ...sums(a.byArea, b.byArea) },
		byTheme: sums(a.byTheme, b.byTheme),
		postsRead: num(a.postsRead) + num(b.postsRead),
		// ponytail: недавние посты нужны только своему устройству (повторно не засчитывать), в сумму не входят
		recentPosts: a.recentPosts,
		authorsRead: people(a.authorsRead, b.authorsRead),
		subsitesRead: people(a.subsitesRead, b.subsitesRead),
		tagsRead: capTop(sums(a.tagsRead, b.tagsRead), (n) => n),
		reactions: { post: sums(a.reactions?.post, b.reactions?.post, reactionId), comment: sums(a.reactions?.comment, b.reactions?.comment, reactionId) },
		authorsReacted: people(a.authorsReacted, b.authorsReacted),
		commentsWritten: num(a.commentsWritten) + num(b.commentsWritten),
		favorites: { ...empty.favorites, ...sums(a.favorites, b.favorites) },
		subscriptions: num(a.subscriptions) + num(b.subscriptions)
	};
}

/** Наибольший номер сброса среди записей */
export const latestEpoch = (devices: unknown): number =>
	entriesOf(devices).reduce((max, [, stats]) => Math.max(max, num((stats as Stats | undefined)?.epoch)), 0);

/**
 * Свести статистику по устройствам `{ [устройство]: Stats }`. Статистику устройства пишет только оно само,
 * поэтому из двух копий свежее та, у которой больше `updated`; база не нужна. При равенстве — локальная.
 * Записи, не знающие о последнем сбросе, выбрасываются
 */
export function mergeDevices(local: Record<string, Stats>, remote: Record<string, Stats>): Record<string, Stats> {
	const out = { ...remote };
	for (const [id, mine] of Object.entries(local)) {
		if (!(id in out) || num(mine?.updated) >= num(out[id]?.updated)) out[id] = mine;
	}
	const epoch = latestEpoch(out);
	return epoch ? Object.fromEntries(Object.entries(out).filter(([, stats]) => num(stats?.epoch) >= epoch)) : out;
}

/** Серии дней подряд: текущая (считается, если заходили сегодня или вчера) и самая длинная */
export function dayStreaks(days: Record<string, number>, today = new Date()): { current: number; longest: number } {
	const dayNumber = (key: string) => Date.parse(`${key}T00:00:00Z`) / 86_400_000;
	const numbers = Object.keys(days).filter((key) => days[key] > 0).map(dayNumber).sort((a, b) => a - b);

	let longest = 0;
	let run = 0;
	numbers.forEach((n, i) => {
		run = n - numbers[i - 1] === 1 ? run + 1 : 1;
		longest = Math.max(longest, run);
	});

	const last = numbers.at(-1);
	const current = last !== undefined && dayNumber(dayKey(today)) - last <= 1 ? run : 0;
	return { current, longest };
}

// --- Хранилище и сбор ---

/** Версия формата Stats. Она же у статистики других устройств: при смене формата переносить нужно оба ключа */
export const STATS_VERSION = 2;
export const STATS_KEY = 'redtf:data:stats';
/** Статистика других устройств `{ [устройство]: Stats }`, полученная синхронизацией. Своя лежит только в STATS_KEY */
export const DEVICES_KEY = 'redtf:data:stats-devices';

const store = persistedState<Stats>(STATS_KEY, emptyStats(), STATS_VERSION);
const devices = persistedState<Record<string, Stats>>(DEVICES_KEY, {}, STATS_VERSION);
const enabled = () => settings.value.collectStats;

const newDevice = () => Array.from(globalThis.crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');

/** Все записи своей статистики идут сюда: id устройства сохраняется, время изменения обновляется */
function save(next: Stats) {
	store.value = { ...next, device: next.device || store.value.device || newDevice(), updated: Date.now() };
}

function update(change: (stats: Stats) => Stats) {
	if (enabled()) save(change(store.value));
}

let ticks: Tick[] = [];

/** Сохранить накопленные тики; применяются к свежему значению, чтобы не затереть данные другой вкладки */
export function flush() {
	if (ticks.length === 0) return;
	const pending = ticks;
	ticks = [];
	save(pending.reduce(addTick, store.value));
}

// Загруженные посты и секунды на них живут в памяти до перезагрузки страницы.
// Уже засчитанные посты помнит само хранилище (recentPosts): иначе каждое обновление страницы накручивало бы счётчик.
const loaded = new Map<string, Post>();
const watched = new Map<string, number>();
const inComments = new Set<string>();

/** PostContent загрузил пост: время на нём пойдёт, когда он станет открытым (см. TickContext.post) */
export function trackPostLoaded(post: Post) {
	loaded.set(postKey(post), post);
}

export function trackPostClosed(post: { id: number; sourceId: string }) {
	const key = postKey(post);
	loaded.delete(key);
	watched.delete(key);
	inComments.delete(key);
}

/** Пустой элемент перед комментариями поста: когда он выше середины окна, пользователь «в комментариях». Возвращает снятие метки. */
export function markCommentsStart(post: { id: number; sourceId: string }, element: HTMLElement) {
	const key = postKey(post);
	if (typeof IntersectionObserver === 'undefined') return () => inComments.delete(key);
	const observer = new IntersectionObserver(
		(entries) => {
			if (entries[0].isIntersecting) inComments.add(key);
			else inComments.delete(key);
		},
		{ rootMargin: '1000000px 0px -50% 0px' }
	);
	observer.observe(element);
	return () => {
		observer.disconnect();
		inComments.delete(key);
	};
}

/** Открытый пост считается «комментариями», если граница комментариев прокручена выше середины окна */
export function withComments(context: TickContext): TickContext {
	return context.area === 'post' && context.post && inComments.has(context.post) ? { ...context, area: 'comments' } : context;
}

/** Один шаг в секунду: время в приложении и время на открытом посте */
export function tick(context: TickContext, now = new Date()) {
	if (!enabled()) return;
	ticks.push({ day: dayKey(now), hour: now.getHours(), area: context.area, theme: context.theme });
	if (ticks.length >= FLUSH_EVERY) flush();

	const post = context.post && !store.value.recentPosts.includes(context.post) ? loaded.get(context.post) : undefined;
	if (!post || !context.post) return;
	const seconds = (watched.get(context.post) ?? 0) + 1;
	watched.set(context.post, seconds);
	if (seconds >= READ_AFTER) update((stats) => addRead(stats, post));
}

/**
 * Запускает секундный счётчик: идёт, только пока вкладка видна и недавно были движения или нажатия.
 * `context` вызывается на каждом шаге. Возвращает остановку.
 */
export function startTracking(context: () => TickContext) {
	let lastInput = Date.now();
	const onInput = () => (lastInput = Date.now());
	const inputEvents = ['pointermove', 'pointerdown', 'keydown', 'wheel', 'scroll', 'touchstart'];
	for (const name of inputEvents) addEventListener(name, onInput, { passive: true, capture: true });

	const onVisibility = () => document.visibilityState === 'hidden' && flush();
	document.addEventListener('visibilitychange', onVisibility);
	addEventListener('pagehide', flush);

	const timer = setInterval(() => {
		if (document.visibilityState === 'visible' && Date.now() - lastInput < IDLE_MS) tick(withComments(context()));
	}, 1000);

	return () => {
		clearInterval(timer);
		for (const name of inputEvents) removeEventListener(name, onInput, { capture: true });
		document.removeEventListener('visibilitychange', onVisibility);
		removeEventListener('pagehide', flush);
		flush();
	};
}

export const trackReaction = (target: ReactionTarget, reactionId: number, author?: User, sourceId?: string) =>
	update((stats) => addReaction(stats, target, reactionId, author, sourceId));
export const trackComment = () => update((stats) => ({ ...stats, commentsWritten: stats.commentsWritten + 1 }));
export const trackFavorite = (target: ReactionTarget) =>
	update((stats) => ({ ...stats, favorites: plus(stats.favorites, target) }));
export const trackSubscription = () => update((stats) => ({ ...stats, subscriptions: stats.subscriptions + 1 }));

/** Выдать id статистике, накопленной до синхронизации. Пустой, которую ещё не записывали, он не нужен */
export function assignStatsDevice() {
	if (!store.value.device && readRaw(STATS_KEY)) save(store.value);
}

/** Своя статистика для снимка: `{ [устройство]: Stats }`. Пусто, пока у неё нет id. Ничего не пишет */
export const ownStats = (): Record<string, Stats> => (store.value.device ? { [store.value.device]: store.value } : {});

export const statsDevice = () => store.value.device;

/** Номер последнего сброса, о котором знает это устройство */
export const knownEpoch = () => Math.max(num(store.value.epoch), latestEpoch(devices.value));

/** Обнулить свою статистику с этим номером сброса. Накопленное в памяти тоже сбрасывается */
export function clearOwnStats(epoch: number) {
	ticks = [];
	save({ ...emptyStats(), epoch });
}

/** Номер сброса своей записи */
export const ownEpoch = () => num(store.value.epoch);

/** Принять номер сброса, сохранив свою статистику: устройство ещё не участвовало в синхронизации */
export function adoptEpoch(epoch: number) {
	if ((store.value.device || readRaw(STATS_KEY)) && ownEpoch() !== epoch) save({ ...store.value, epoch });
}

/**
 * Первое подключение (в том числе после потери базы): всё, что есть на устройстве, получает номер сервера, даже
 * меньший. Иначе старое устройство стёрлось бы из-за давнего сброса, а больший номер на нём стёр бы всё на сервере
 */
export function joinEpoch(epoch: number) {
	adoptEpoch(epoch);
	const cached = Object.entries(devices.value);
	if (cached.some(([, stats]) => num(stats?.epoch) !== epoch)) devices.value = Object.fromEntries(cached.map(([id, stats]) => [id, { ...stats, epoch }]));
}

/**
 * Своя статистика из файла копии (или из отмены загрузки) встаёт на место нынешней. Это замена пользователем:
 * id устройства остаётся своим, а `updated` — нынешнее время, иначе синхронизация вернула бы копию посвежее.
 * Данные могут быть чужими, поэтому проходят через сложение с пустой статистикой. Неудачная запись бросает ошибку
 */
export function replaceOwnStats(saved: Stats) {
	const recentPosts = (Array.isArray(saved.recentPosts) ? saved.recentPosts : [])
		.filter((key) => typeof key === 'string')
		.slice(-RECENT_LIMIT);
	// Восстановленному — нынешний номер сброса, иначе следующая синхронизация выбросила бы его
	const epoch = knownEpoch();
	const d = { ...addStats({ ...emptyStats(), recentPosts }, saved), device: statsDevice(), updated: Date.now(), ...(epoch && { epoch }) };
	writeRaw(STATS_KEY, { v: STATS_VERSION, d });
}

export const statsStore = {
	/** Сумма по всем устройствам, реактивно: для экрана настроек */
	get value() {
		const others = Object.values(devices.value);
		return others.length ? others.reduce(addStats, store.value) : store.value;
	},
	/**
	 * Обнуляет свою статистику (id устройства остаётся) и убирает чужую на этом устройстве.
	 * `everywhere` — со следующим номером сброса: после синхронизации обнулятся и остальные устройства
	 */
	reset(everywhere = false) {
		clearOwnStats(knownEpoch() + (everywhere ? 1 : 0));
		devices.value = {};
	}
};
