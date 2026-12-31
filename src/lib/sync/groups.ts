/*
 * Что синхронизируется и экспортируется: группы, их ключи и правила слияния. Ключа, которого здесь нет
 * (secrets, cache, setup, bio-cleanup), в снимке не бывает.
 */
import type { SourceState } from '$lib/api/sources/types';
import type { NoticeState } from '$lib/feedNotice.svelte';
import { isObject } from '$lib/isObject';
import type { RadioStation } from '$lib/radio/catalog';
import { RADIO_KEY, type RadioStorage } from '$lib/radio/player.svelte';
import type { FilterSettings, HiddenUser } from '$lib/storage/filter.svelte';
import { HIDDEN_LIMIT, type HiddenPost } from '$lib/storage/hiddenPosts.svelte';
import { SEEN_LIMIT } from '$lib/storage/seen.svelte';
import type { AppSettings, ProxyItem } from '$lib/storage/settings.svelte';
import { DEVICES_KEY } from '$lib/storage/stats.svelte';
import type { MergeSpec } from './merge';

export const GROUPS = [
	{ id: 'app', title: 'Настройки приложения' },
	{ id: 'themes', title: 'Оформление тем' },
	{ id: 'filters', title: 'Фильтры и чёрный список' },
	{ id: 'proxies', title: 'Свои прокси' },
	{ id: 'remarks', title: 'Заметки о пользователях' },
	{ id: 'hidden', title: 'Скрытые посты' },
	{ id: 'seen', title: 'Журнал прочитанного' },
	{ id: 'stats', title: 'Статистика' },
	{ id: 'sources', title: 'Источники данных' }
] as const;

export type GroupId = (typeof GROUPS)[number]['id'];

export const GROUP_IDS: readonly GroupId[] = GROUPS.map((group) => group.id);
export const groupTitle = (id: GroupId): string => GROUPS.find((group) => group.id === id)!.title;
export const AUTO_GROUPS: readonly GroupId[] = ['stats', 'seen', 'hidden', 'remarks', 'filters'];

/** Единственный ключ, который делится между группами по полям */
export const SETTINGS_KEY = 'redtf:settings';
export const THEME_PREFIX = 'redtf:theme:';
export const SOURCES_KEY = 'redtf:data:sources';
export const INTELLIGENCE_KEY = 'redtf:settings:intelligence';

/** Поля настроек, которые относятся к этому устройству и никуда не переносятся */
const DEVICE_FIELDS: readonly string[] = [
	'webPush',
	'appIcon',
	'customIconData',
	'haptics',
	'predictiveBack',
	'dataSaver',
	'debugSafeAreaOverlay',
	'debugHud',
	'devMode'
] satisfies (keyof AppSettings)[];

/** Группа поля настроек. Новое поле попадает в «Настройки приложения», пока его не добавили в поля устройства */
export const fieldGroup = (field: string): GroupId | undefined =>
	DEVICE_FIELDS.includes(field) ? undefined : field === 'proxies' ? 'proxies' : 'app';

export interface KeyRule {
	group: GroupId;
	/** Как сливать значение; без правила объекты сливаются по полям, массивы и скаляры берутся целиком */
	merge?: MergeSpec;
	/** Сортировки и лимиты после слияния */
	normalize?: (value: unknown) => unknown;
	/** Убрать из значения поля устройства: в снимок они не попадают */
	strip?: (value: unknown) => unknown;
	/**
	 * Записи значения, потерю которых пользователь заметит: по ним показывается, сколько их, и считается массовое
	 * удаление. Значение может быть чужим
	 */
	records?: (value: unknown) => string[];
	/** Сколько записей хранит ключ: сверх этого новые вытесняют старые */
	limit?: number;
}

const idsOf = (items: unknown, idOf: (item: any) => unknown = (item) => item): string[] =>
	Array.isArray(items) ? items.map((item) => String(idOf(item))) : [];

function filterRecords(value: unknown): string[] {
	const filter = (isObject(value) ? value : {}) as Partial<FilterSettings>;
	return [
		...idsOf(filter.tags).map((tag) => `tag ${tag}`),
		...idsOf(filter.keywords).map((word) => `word ${word}`),
		...idsOf(filter.users, (user) => user?.id).map((id) => `user ${id}`)
	];
}

/**
 * «Включён» у своих прокси и источников — поле устройства. Если бы оно синхронизировалось, выключение пришедшей
 * записи при `apply` разошлось бы на другие устройства
 */
const withoutDeviceFields = (list: unknown[]) =>
	list.map((item) => {
		if (!isObject(item)) return item;
		const { enabled: _, needsReview: __, ...rest } = item;
		return rest;
	});

const mergeNotice = (_base: unknown, local: unknown, remote: unknown): NoticeState => {
	const [l, r] = [local as NoticeState, remote as NoticeState];
	return {
		firstSeen: Math.min(l.firstSeen || r.firstSeen, r.firstSeen || l.firstSeen),
		hiddenUntil: Math.max(l.hiddenUntil, r.hiddenUntil),
		dismissed: l.dismissed || r.dismissed
	};
};

/** Все синхронизируемые ключи, кроме настроек приложения и тем */
export const KEYS: Record<string, KeyRule> = {
	'redtf:settings:reactions': { group: 'app' },
	'redtf:settings:pinned-subsites': { group: 'app' },
	[INTELLIGENCE_KEY]: { group: 'app' },
	'redtf:data:feedNotice': { group: 'app', merge: mergeNotice },
	'redtf:data:announcements': { group: 'app' },
	[RADIO_KEY]: {
		group: 'app',
		// Громкость и текущая станция — состояние устройства; переносим избранные и свои станции
		strip: (value) => {
			if (!isObject(value)) return value;
			const { favorites, custom } = value as Partial<RadioStorage>;
			return {
				...(Array.isArray(favorites) && { favorites }),
				...(Array.isArray(custom) && { custom })
			};
		},
		merge: {
			fields: {
				favorites: { id: (s) => (s as RadioStation | null)?.id ?? '' },
				custom: { id: (s) => (s as RadioStation | null)?.id ?? '' }
			}
		}
	},
	'redtf:settings:filter': {
		group: 'filters',
		merge: { fields: { tags: { id: String }, keywords: { id: String }, users: { id: (user) => (user as HiddenUser | null)?.id ?? '' } } },
		records: filterRecords
	},
	'redtf:data:remarks': { group: 'remarks', records: (remarks) => (isObject(remarks) ? Object.keys(remarks) : []) },
	'redtf:data:hidden-posts': {
		group: 'hidden',
		merge: { id: (post) => (post as HiddenPost | null)?.id ?? '' },
		normalize: (posts) =>
			(Array.isArray(posts) ? (posts as HiddenPost[]) : [])
				.toSorted((a, b) => String(b?.hiddenAt ?? '').localeCompare(String(a?.hiddenAt ?? '')))
				.slice(0, HIDDEN_LIMIT),
		records: (posts) => idsOf(posts, (post: HiddenPost) => post?.id),
		limit: HIDDEN_LIMIT
	},
	'redtf:data:seen-posts': {
		group: 'seen',
		merge: { id: String },
		normalize: (keys) => (Array.isArray(keys) ? keys.slice(-SEEN_LIMIT) : keys),
		records: (keys) => idsOf(keys),
		limit: SEEN_LIMIT
	},
	// Своя статистика и статистика других устройств одним ключом `{ [устройство]: Stats }`; сливается без базы (merge.ts)
	[DEVICES_KEY]: { group: 'stats' },
	[SOURCES_KEY]: {
		group: 'sources',
		// Чужая запись без манифеста не должна ронять слияние: её отбросит apply
		merge: { id: (source) => String((source as SourceState | undefined)?.manifest?.id) },
		strip: (sources) => (Array.isArray(sources) ? withoutDeviceFields(sources) : sources),
		records: (sources) => idsOf(sources, (source: SourceState) => source?.manifest?.id)
	}
};

export const SETTINGS_MERGE: Record<string, MergeSpec> = { proxies: { id: (proxy) => (proxy as ProxyItem | null)?.id ?? '' } };

export const keyRule = (key: string): KeyRule | undefined => (key.startsWith(THEME_PREFIX) ? { group: 'themes' } : KEYS[key]);

/** Часть значения ключа, которая входит в выбранные группы; `undefined` — не входит ничего */
export function pickGroups(key: string, d: unknown, groups: readonly GroupId[]): unknown {
	if (key !== SETTINGS_KEY) {
		const rule = keyRule(key);
		if (!rule || !groups.includes(rule.group)) return undefined;
		return rule.strip ? rule.strip(d) : d;
	}
	if (!isObject(d)) return undefined;
	const fields = Object.entries(d).flatMap(([field, value]): [string, unknown][] => {
		const group = fieldGroup(field);
		if (!group || !groups.includes(group)) return [];
		if (field !== 'proxies') return [[field, value]];
		// Встроенные прокси остаются на устройстве
		return Array.isArray(value) ? [[field, withoutDeviceFields(value.filter((proxy) => !proxy?.isPreset))]] : [];
	});
	return fields.length ? Object.fromEntries(fields) : undefined;
}
