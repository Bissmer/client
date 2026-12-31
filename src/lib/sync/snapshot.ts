/*
 * Снимок выбранных групп: собрать из хранилища и разложить обратно. Общий для синхронизации и резервной копии.
 */
import { validateManifest } from '$lib/api/sources/manifest-loader';
import type { SourceManifest, SourceState } from '$lib/api/sources/types';
import { isObject } from '$lib/isObject';
import { validateCustomStationUrl, type RadioStation } from '$lib/radio/catalog';
import { RADIO_KEY, type RadioStorage } from '$lib/radio/player.svelte';
import { isSecureUrl } from '$lib/secureUrl';
import { PROVIDERS } from '$lib/storage/intelligence.svelte';
import { changedAt, defaultsOf, listKeys, readRaw, removeRaw, toCurrentVersion, writeRaw, type RawValue } from '$lib/storage/persisted.svelte';
import type { FilterSettings, HiddenUser } from '$lib/storage/filter.svelte';
import type { HiddenPost } from '$lib/storage/hiddenPosts.svelte';
import { PINNED_SUBSITES_LIMIT, type PinnedSubsite } from '$lib/storage/pinnedSubsites.svelte';
import { MAX_FAVORITES, type ReactionSettings } from '$lib/storage/reactions.svelte';
import { flushSeen } from '$lib/storage/seen.svelte';
import type { ProxyItem } from '$lib/storage/settings.svelte';
import {
	assignStatsDevice,
	DEVICES_KEY,
	emptyStats,
	flush as flushStats,
	knownEpoch,
	mergeDevices,
	ownStats,
	replaceOwnStats,
	statsDevice,
	STATS_KEY,
	STATS_VERSION,
	type Stats
} from '$lib/storage/stats.svelte';
// Хранилища должны быть в реестре к моменту чтения и записи: без него не узнать версию ключа
import '$lib/announcements.svelte';
import '$lib/feedNotice.svelte';
import '$lib/storage/filter.svelte';
import '$lib/storage/hiddenPosts.svelte';
import '$lib/storage/remarks.svelte';
import '$lib/storage/sources.svelte';
import '$lib/themes/settings.svelte';
import { INTELLIGENCE_KEY, KEYS, keyRule, pickGroups, SETTINGS_KEY, SETTINGS_MERGE, SOURCES_KEY, THEME_PREFIX, type GroupId } from './groups';
import { merge3, same } from './merge';
import { localSecrets, SECRET_KEYS, sealSecrets } from './secrets';

export interface SnapshotEntry extends RawValue {
	/** Когда ключ менялся, мс. В резервной копии времени нет */
	t?: number;
}

export interface Snapshot {
	keys: Record<string, SnapshotEntry>;
}

/** Что из ключа лежит в хранилище этого устройства, в виде снимка: текущая версия, только выбранные группы */
function stored(key: string, groups: readonly GroupId[]): RawValue | undefined {
	const saved = readRaw(key);
	const current = saved && toCurrentVersion(key, saved);
	const d = current && pickGroups(key, current.d, groups);
	return current && d !== undefined ? { v: current.v, d } : undefined;
}

/** Значение ключа для снимка. К статистике других устройств добавляется своя: в снимке она одним ключом */
function entryOf(key: string, groups: readonly GroupId[]): SnapshotEntry | undefined {
	const raw = stored(key, groups);
	if (key !== DEVICES_KEY || !groups.includes('stats')) return raw && { ...raw, t: changedAt(key) };
	const own = ownStats();
	if (!raw && !Object.keys(own).length) return undefined;
	return { v: STATS_VERSION, d: { ...withoutOwn(raw?.d), ...own }, t: Math.max(changedAt(key), changedAt(STATS_KEY)) };
}

/** Статистика других устройств без своей: своя в хранилище лежит отдельно, и снимок её не меняет */
function withoutOwn(devices: unknown): Record<string, unknown> {
	const { [statsDevice() ?? '']: _, ...others } = isObject(devices) ? devices : {};
	return others;
}

/**
 * Сохранить накопленное в памяти, а статистике, накопленной до синхронизации, выдать id. Это делается до сбора
 * снимка, а не в `apply`: иначе `apply` затёр бы то, что накопилось в очередях
 */
export function savePending(groups: readonly GroupId[]) {
	flushStats();
	flushSeen();
	if (groups.includes('stats')) assignStatsDevice();
}

/**
 * Снимок того, что лежит на устройстве. Ключи, которых нет в localStorage, не входят: нетронутое значение по
 * умолчанию не должно ничего побеждать. Ничего не пишет, поэтому годится и для показа
 */
export function readSnapshot(groups: readonly GroupId[]): Snapshot {
	const keys: Record<string, SnapshotEntry> = {};
	for (const key of [SETTINGS_KEY, ...Object.keys(KEYS), ...listKeys(THEME_PREFIX)]) {
		const entry = entryOf(key, groups);
		if (entry) keys[key] = entry;
	}
	return { keys };
}

/** Снимок для переноса: с накопленным в памяти */
export function collect(groups: readonly GroupId[]): Snapshot {
	savePending(groups);
	return readSnapshot(groups);
}

/** Положить значение в ключ как есть, если он там другой. Без `at` это изменение пользователя */
function restore(key: string, raw: RawValue | undefined, at?: number) {
	if (same(readRaw(key), raw)) return;
	if (!raw) removeRaw(key, at);
	else writeRaw(key, raw, at);
}

/**
 * Положить в ключ то, что получилось после отмены. Своя статистика возвращается заменой: так её не перебьёт копия
 * посвежее с сервера
 */
function put(key: string, raw: RawValue | undefined) {
	if (key === STATS_KEY && raw && !same(readRaw(key), raw)) replaceOwnStats(raw.d as Stats);
	else restore(key, raw);
}

/**
 * Что должно лежать в ключе после отмены записи `before → after`, если сейчас там `now`: то, что внесла запись,
 * убирается, а сделанное после неё остаётся. Это то же трёхстороннее слияние, где база — записанное
 */
function reverted(key: string, before: RawValue | undefined, after: RawValue | undefined, now: RawValue | undefined): RawValue | undefined {
	// После записи ключ не трогали. Своя статистика не сливается
	if (key === STATS_KEY || same(now, after)) return before;
	if (!after || !now) return now;
	const was = before ? before.d : (defaultsOf(key) ?? (Array.isArray(after.d) ? [] : {}));
	const rule = keyRule(key);
	// Свой способ слияния базу не учитывает, для отмены он не годится: такой ключ сливается по полям
	const spec = key === SETTINGS_KEY ? { fields: SETTINGS_MERGE } : typeof rule?.merge === 'function' ? undefined : rule?.merge;
	const d = merge3(after.d, now.d, was, true, spec);
	return { v: now.v, d: rule?.normalize ? rule.normalize(d) : d };
}

/** Запомнить, как ключи лежат сейчас: для загрузки копии и прогона синхронизации */
export function keepKeys(keys: readonly string[]) {
	const before = [...new Set(keys)].map((key) => ({ key, raw: readRaw(key), at: changedAt(key) }));
	const secrets = keys.some((key) => SECRET_KEYS.includes(key)) ? localSecrets() : undefined;
	return {
		/** Вернуть всё как было, вместе с временем изменения: запись не удалась или не должна состояться */
		rollback() {
			for (const { key, raw, at } of before) restore(key, raw, at);
		},
		/** Вызывается сразу после записи и даёт отмену того, что внесла она, и только этого */
		seal(): () => void {
			const undoSecrets = secrets && sealSecrets(secrets);
			const written = before.flatMap(({ key, raw }) => {
				const after = readRaw(key);
				return SECRET_KEYS.includes(key) || same(raw, after) ? [] : [{ key, raw, after }];
			});
			return () => {
				for (const { key, raw, after } of written) put(key, reverted(key, raw, after, readRaw(key)));
				undoSecrets?.();
			};
		}
	};
}

/*
 * Снимок и файл копии — недоверенный ввод: они меняют адреса, на которые уходят токены и данные. Поэтому пришедшее
 * проверяется так же, как введённое руками, а «включён» у прокси и источников остаётся за устройством:
 * новая запись или запись с новым адресом приходит выключенной
 */

/** Свои прокси из снимка встают на место своих локальных; встроенные и их порядок не меняются */
function applyProxies(local: ProxyItem[], incoming: ProxyItem[]): ProxyItem[] {
	const defaults = (defaultsOf(SETTINGS_KEY) as { proxies: ProxyItem[] }).proxies;
	const builtIn = new Set([...local, ...defaults].filter((p) => p.isPreset).map((p) => p.id));
	const mine = new Map(local.filter((p) => !p.isPreset).map((p) => [p.id, p]));
	const own = new Map(
		incoming
			// Через прокси идут токены DTF, поэтому пришедшие адреса проверяются так же, как введённые руками
			.filter((p) => typeof p?.id === 'string' && typeof p.name === 'string' && !builtIn.has(p.id) && (p.url === '' || isSecureUrl(p.url)))
			.map((p): [string, ProxyItem] => {
				const enabled = mine.get(p.id)?.url === p.url && !!mine.get(p.id)?.enabled;
				// Только поля своего прокси: ссылка (`linkUrl`) бывает лишь у встроенных
				return [p.id, { id: p.id, name: p.name, url: p.url, enabled, isPreset: false, ...(typeof p.description === 'string' && { description: p.description }) }];
			})
	);
	const kept = local.flatMap((proxy) => {
		if (proxy.isPreset) return [proxy];
		const next = own.get(proxy.id);
		own.delete(proxy.id);
		return next ? [next] : [];
	});
	return [...kept, ...own.values()];
}

const finite = (value: unknown, fallback: number) => (typeof value === 'number' && Number.isFinite(value) ? value : fallback);

/**
 * Источник из снимка не отличается от своего: те же адрес манифеста и манифест, разрешений не прибавилось. Иначе он
 * придёт выключенным, а до загрузки будет показан
 */
export const sourceUnchanged = (own: SourceState | undefined, incoming: { manifestUrl?: unknown; manifest?: unknown }, granted: readonly string[]) =>
	!!own && own.manifestUrl === incoming.manifestUrl && same(own.manifest, incoming.manifest) && granted.every((p) => own.grantedPermissions.includes(p));

/**
 * Источники из снимка: манифест проверяется как при установке, встроенность берётся с устройства, негодные записи
 * отбрасываются. Включённым остаётся только источник, у которого не сменились адрес манифеста, сам манифест и не
 * добавилось разрешений. Встроенные источники удалить нельзя, поэтому снимок их не убирает
 */
export function applySources(local: SourceState[], incoming: unknown[]): SourceState[] {
	const mine = new Map(local.map((s) => [s.manifest.id, s]));
	const taken = new Set<string>();
	const next = incoming.flatMap((s): SourceState[] => {
		if (!isObject(s) || typeof s.manifestUrl !== 'string' || !Array.isArray(s.grantedPermissions)) return [];
		const old = mine.get((s.manifest as SourceManifest | undefined)?.id as string);
		const isBuiltin = old?.isBuiltin ?? false;
		if (!validateManifest(s.manifest, isBuiltin) || taken.has(s.manifest.id)) return [];
		taken.add(s.manifest.id);
		const grantedPermissions = s.grantedPermissions.filter((p): p is string => typeof p === 'string');
		const unchanged = sourceUnchanged(old, s, grantedPermissions);
		return [
			{
				manifestUrl: s.manifestUrl,
				manifest: s.manifest,
				enabled: unchanged && !!old?.enabled,
				...((!unchanged || old?.needsReview) && { needsReview: true }),
				grantedPermissions,
				addedAt: finite(s.addedAt, old?.addedAt ?? 0),
				lastUpdated: finite(s.lastUpdated, old?.lastUpdated ?? 0),
				isBuiltin
			}
		];
	});
	return [...next, ...local.filter((s) => s.isBuiltin && !taken.has(s.manifest.id))];
}

/** Свой адрес бывает только у своего сервера и только защищённый; иначе остаётся локальный. Модели — только строки */
function applyIntelligence(local: Record<string, unknown>, incoming: Record<string, unknown>) {
	if (!isObject(incoming.providers)) return { ...incoming, providers: local.providers };
	const mine = isObject(local.providers) ? local.providers : {};
	const providers = Object.entries(incoming.providers).flatMap(([id, p]) => {
		const provider = PROVIDERS.find((known) => known.id === id);
		if (!provider || !isObject(p)) return [];
		const own = (isObject(mine[id]) ? mine[id] : {}) as { baseUrl?: string };
		const url = p.baseUrl;
		const baseUrl = !provider.keyUrl && typeof url === 'string' && (url === '' || isSecureUrl(url)) ? url : own.baseUrl;
		const models = isObject(p.models) ? Object.fromEntries(Object.entries(p.models).filter(([, model]) => typeof model === 'string')) : undefined;
		return [[id, { ...(baseUrl !== undefined && { baseUrl }), ...(models && { models }) }]];
	});
	return { ...incoming, providers: Object.fromEntries(providers) };
}

/**
 * Привести недоверенное значение к виду значения по умолчанию: поле другого типа остаётся локальным, объект на месте
 * массива и наоборот не принимаются. Поля, которых нет в значениях по умолчанию (необязательные или из более новой
 * версии), проходят как есть. `undefined` — нет ни годного, ни локального значения
 */
function conform(value: unknown, local: unknown, defaults: unknown): unknown {
	if (Array.isArray(defaults)) return Array.isArray(value) ? value : local;
	if (!isObject(defaults)) return defaults == null || typeof value === typeof defaults ? value : local;
	if (!isObject(value)) return local;
	const mine = isObject(local) ? local : {};
	return Object.fromEntries(
		Object.entries(value).flatMap(([field, v]) => {
			const next = Object.hasOwn(defaults, field) ? conform(v, mine[field], defaults[field]) : v;
			return next === undefined ? [] : [[field, next]];
		})
	);
}

/** Записи списка, прошедшие проверку, без повторов по ключу */
function uniqueBy<T>(list: unknown, ok: (item: any) => boolean, keyOf: (item: T) => unknown = (item) => item): T[] {
	const seen = new Set<unknown>();
	return (Array.isArray(list) ? list : []).filter((item) => ok(item) && !seen.has(keyOf(item)) && !!seen.add(keyOf(item)));
}

const isString = (value: unknown) => typeof value === 'string';
const LEONARDO = 'https://leonardo.osnova.io/';
const RADIO_SOURCES = new Set<RadioStation['source']>(['preset', 'radiobrowser', 'custom']);

function sanitizeRadioStations(list: unknown): RadioStation[] {
	return uniqueBy<RadioStation>(
		list,
		(s) => isObject(s) && isString(s.id) && s.id.length > 0 && isString(s.name) && s.name.trim().length > 0 && isString(s.url) && !!validateCustomStationUrl(s.url),
		(s) => s.id
	).map((s) => {
		const url = validateCustomStationUrl(s.url)!;
		const favicon = isString(s.favicon) ? validateCustomStationUrl(s.favicon) ?? undefined : undefined;
		const homepage = isString(s.homepage) ? validateCustomStationUrl(s.homepage) ?? undefined : undefined;
		return {
			id: s.id,
			name: s.name.trim(),
			url,
			source: RADIO_SOURCES.has(s.source) ? s.source : 'custom',
			...(isString(s.tags) && s.tags.trim() && { tags: s.tags.trim() }),
			...(isString(s.country) && s.country.trim() && { country: s.country.trim() }),
			...(favicon && { favicon }),
			...(homepage && { homepage }),
			...(typeof s.bitrate === 'number' && s.bitrate > 0 && { bitrate: s.bitrate })
		};
	});
}

/** Как принять недоверенное значение ключа поверх локального (локальное — с подставленными значениями по умолчанию) */
const GUARDS: Record<string, (incoming: any, local: any) => unknown> = {
	// Настройки накладываются поверх локальных: поля устройства и поля других групп не трогаются
	[SETTINGS_KEY]: (incoming: { proxies?: ProxyItem[] }, local: { proxies: ProxyItem[] }) => ({
		...local,
		...incoming,
		...(incoming.proxies && { proxies: applyProxies(local.proxies, incoming.proxies) })
	}),
	[SOURCES_KEY]: (incoming: unknown[], local: SourceState[]) => applySources(local, incoming),
	[INTELLIGENCE_KEY]: (incoming: Record<string, unknown>, local: Record<string, unknown>) => applyIntelligence(local, incoming),
	// Картинка подсайта грузится при каждом запуске: чужой адрес отдал бы IP пользователя, поэтому — только Leonardo
	'redtf:settings:pinned-subsites': (incoming: { items?: PinnedSubsite[] }, local: { items: PinnedSubsite[] }) => ({
		...local,
		...incoming,
		items: uniqueBy<PinnedSubsite>(incoming.items ?? local.items, (s) => isObject(s) && Number.isInteger(s.id) && isString(s.name), (s) => s.id)
			.slice(0, PINNED_SUBSITES_LIMIT)
			.map(({ avatarUrl, ...subsite }) => ({ ...subsite, ...(isString(avatarUrl) && avatarUrl.startsWith(LEONARDO) && { avatarUrl }) }))
	}),
	'redtf:settings:filter': (incoming: Partial<FilterSettings>, local: FilterSettings) => ({
		...local,
		...incoming,
		tags: uniqueBy(incoming.tags ?? local.tags, isString),
		keywords: uniqueBy(incoming.keywords ?? local.keywords, isString),
		users: uniqueBy<HiddenUser>(incoming.users ?? local.users, (u) => isObject(u) && Number.isInteger(u.id) && isString(u.name), (u) => u.id)
	}),
	'redtf:settings:reactions': (incoming: Partial<ReactionSettings>, local: ReactionSettings) => ({
		...local,
		...incoming,
		favorites: uniqueBy(incoming.favorites ?? local.favorites, Number.isInteger).slice(0, MAX_FAVORITES)
	}),
	[RADIO_KEY]: (incoming: Partial<RadioStorage>, local: RadioStorage) => ({
		...local,
		favorites: sanitizeRadioStations(incoming.favorites ?? local.favorites),
		custom: sanitizeRadioStations(incoming.custom ?? local.custom)
	}),
	'redtf:data:remarks': (incoming: Record<string, unknown>) =>
		Object.fromEntries(Object.entries(incoming).filter(([id, r]) => Number.isInteger(Number(id)) && isObject(r) && isString(r.text))),
	'redtf:data:hidden-posts': (incoming: unknown[]) =>
		uniqueBy<HiddenPost>(incoming, (p) => isObject(p) && Number.isInteger(p.id) && isString(p.hiddenAt), (p) => p.id),
	'redtf:data:seen-posts': (incoming: unknown[]) => uniqueBy(incoming, isString),
	// Здесь свою статистику снимок не меняет (при загрузке файла это делает `apply`); у чужой каждое поле сверяется с пустой
	[DEVICES_KEY]: (incoming: Record<string, unknown>, local: Record<string, Stats>) => {
		const empty = emptyStats();
		const valid = Object.entries(incoming).flatMap(([id, s]) => (isObject(s) ? [[id, conform(s, empty, empty) as Stats]] : []));
		return withoutOwn(mergeDevices(local, Object.fromEntries(valid)));
	}
};

/** Тем, которых нет в этой сборке (форки, удалённые, из более новой версии), — не больше стольких ключей и такого размера */
const FOREIGN_THEMES = 20;
const FOREIGN_THEME_SIZE = 4096;
const isForeignTheme = (key: string) => key.startsWith(THEME_PREFIX) && defaultsOf(key) === undefined;
const fitsForeignTheme = (key: string, d: unknown) =>
	/^redtf:theme:[\w-]{1,64}$/.test(key) &&
	isObject(d) &&
	Object.values(d).every((value) => ['string', 'number', 'boolean'].includes(typeof value)) &&
	JSON.stringify(d).length <= FOREIGN_THEME_SIZE;

/**
 * Статистика из файла копии: запись с id этого устройства становится своей, остальные встанут на место чужих.
 * Все получают нынешний номер сброса, иначе синхронизация их выбросила бы
 */
function restoreStats(devices: Record<string, unknown>): Record<string, unknown> {
	const device = statsDevice();
	const own = device ? devices[device] : undefined;
	if (isObject(own)) replaceOwnStats(own as unknown as Stats);
	const epoch = knownEpoch();
	return Object.fromEntries(
		Object.entries(devices).map(([id, stats]) => {
			if (!isObject(stats)) return [id, stats];
			const { epoch: _, ...rest } = stats;
			return [id, epoch ? { ...rest, epoch } : rest];
		})
	);
}

/**
 * Записать выбранные группы из снимка. Ключи, версию которых это приложение не понимает, пропускаются.
 * Запись с `t` пришла с другого устройства, без `t` считается изменением пользователя.
 *
 * `from` говорит, что это за запись. `'file'` — загрузка копии: статистика заменяется целиком. Снимок из `collect` —
 * синхронизация, это он участвовал в слиянии: ключ, изменившийся с тех пор (другой вкладкой), не пишется, а свою
 * статистику меняет только само устройство.
 *
 * Возвращает то, что теперь лежит на устройстве по записанным и уже совпадавшим ключам: из этого строится база
 * (`nextBase`). Неудачная запись бросает ошибку: базу после неё писать нельзя
 */
export function apply(snapshot: Snapshot, groups: readonly GroupId[], from: Snapshot | 'file'): Snapshot {
	const collected = from === 'file' ? undefined : from;
	const applied: Snapshot = { keys: {} };
	let foreignThemes = listKeys(THEME_PREFIX).filter(isForeignTheme).length;
	for (const [key, entry] of Object.entries(snapshot.keys)) {
		const current = toCurrentVersion(key, entry);
		let d = current && pickGroups(key, current.d, groups);
		if (!current || d === undefined) continue;
		const saved = readRaw(key);
		const defaults = defaultsOf(key);
		if (isForeignTheme(key)) {
			if (!fitsForeignTheme(key, d) || (!saved && foreignThemes >= FOREIGN_THEMES)) continue;
			if (!saved) foreignThemes++;
		} else {
			// Объект вместо массива и наоборот уронил бы приложение
			if (Array.isArray(defaults) ? !Array.isArray(d) : !isObject(d)) continue;
			const replaceStats = key === DEVICES_KEY && !collected;
			if (replaceStats) d = restoreStats(d as Record<string, unknown>);
			const raw = replaceStats ? undefined : saved?.d;
			const mine = isObject(defaults) ? { ...defaults, ...(isObject(raw) && raw) } : Array.isArray(raw) ? raw : defaults;
			d = conform(d, mine, defaults);
			const guard = GUARDS[key];
			if (guard) d = guard(d, mine);
		}

		if (collected) {
			const before = collected.keys[key]?.d;
			const now = stored(key, groups)?.d;
			// Свежая правка важнее: она уедет в следующий раз. В базу ключ не идёт
			if (key === DEVICES_KEY ? !same(withoutOwn(now), withoutOwn(before)) : !same(now, before)) continue;
		}
		if (saved?.v !== current.v || !same(saved.d, d)) writeRaw(key, { v: current.v, d }, entry.t);
		const now = entryOf(key, groups);
		if (now) applied.keys[key] = now;
	}
	return applied;
}
