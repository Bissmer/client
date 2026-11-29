/*
 * Резервная копия в файле: выбранные группы и, по желанию, токены и ключи. Секреты в файле всегда зашифрованы паролем.
 * Файл при загрузке — недоверенный ввод: всё проверяют `parseMeta`, расшифровка и `apply`.
 */
import { isObject } from '$lib/isObject';
import { intelligence, PROVIDERS } from '$lib/storage/intelligence.svelte';
import { isNewerVersion, readRaw, toCurrentVersion } from '$lib/storage/persisted.svelte';
import { settings, type ProxyItem } from '$lib/storage/settings.svelte';
import { sourceStorage } from '$lib/storage/sources.svelte';
import { DEVICES_KEY, statsDevice, STATS_KEY } from '$lib/storage/stats.svelte';
import { getPermissionKey } from '$lib/api/sources/permissions';
import type { SourcePermission, SourceState } from '$lib/api/sources/types';
import { createKey, FORMAT_VERSION, MAX_BYTES, openJson, openKey, parseMeta, sealJson, type DataKey, type Meta } from './crypto';
import { GROUPS, INTELLIGENCE_KEY, keyRule, pickGroups, SETTINGS_KEY, SOURCES_KEY, type GroupId } from './groups';
import { SECRET_KEYS } from './secrets';
import { apply, collect, keepKeys, savePending, sourceUnchanged, type Snapshot, type SnapshotEntry } from './snapshot';

const FORMAT = 'redtf-backup';
/** Больше не читаем: 8 МБ данных в base64 с запасом */
export const MAX_FILE_BYTES = Math.ceil(MAX_BYTES * 1.5);

const NOT_A_BACKUP = 'Это не резервная копия reDTF';
const NEWER = 'Файл из более новой версии приложения: обновите reDTF';

interface Secrets {
	intelligence?: unknown;
	sources?: unknown;
}

export interface BackupOptions {
	groups: readonly GroupId[];
	/** «Шифровать всё» */
	encrypt: boolean;
	/** «Переносить токены и ключи»: шифруются, даже если «Шифровать всё» выключено */
	secrets: boolean;
	/** Нужен, если включён хотя бы один из переключателей */
	password?: string;
	app: string;
}

/** Текст файла копии */
export async function createBackup({ groups, encrypt, secrets, password = '', app }: BackupOptions): Promise<string> {
	const keys = Object.fromEntries(Object.entries(collect(groups).keys).map(([key, { v, d }]) => [key, { v, d }]));
	const sealed = encrypt || secrets ? await createKey(password) : undefined;
	const meta: Meta = {
		formatVersion: FORMAT_VERSION,
		encrypted: encrypt,
		secrets,
		...(sealed && { keyId: sealed.key.id, wraps: [sealed.wrap] })
	};
	const data = encrypt ? await sealJson(sealed!.key, keys, { meta, place: 'backup', block: 'data' }) : undefined;
	const secretBlock = secrets
		? await sealJson(
				sealed!.key,
				{ intelligence: intelligence.exportKeys(), sources: sourceStorage.exportTokens() } satisfies Secrets,
				// Секреты привязаны к открытой части: подменить настройки, не зная пароля, и сохранить секреты нельзя
				{ meta, place: 'backup', block: 'secrets', data: data ?? JSON.stringify(keys) }
			)
		: undefined;
	return JSON.stringify({
		format: FORMAT,
		formatVersion: 1,
		app,
		exportedAt: new Date().toISOString(),
		meta,
		...(data === undefined ? { keys } : { data }),
		...(secretBlock && { secrets: secretBlock })
	});
}

export interface BackupFile {
	meta: Meta;
	exportedAt: string;
	keys?: unknown;
	data?: unknown;
	secrets?: unknown;
}

/** Разобрать файл. Нужен ли пароль, видно по `meta.wraps` */
export function readBackup(text: string): BackupFile {
	let file: unknown;
	try {
		file = JSON.parse(text);
	} catch {
		throw new Error(NOT_A_BACKUP);
	}
	if (!isObject(file) || file.format !== FORMAT || typeof file.formatVersion !== 'number') throw new Error(NOT_A_BACKUP);
	if (file.formatVersion > 1) throw new Error(NEWER);
	const { keys, data, secrets, exportedAt } = file;
	return { meta: parseMeta(file.meta), exportedAt: typeof exportedAt === 'string' ? exportedAt : '', keys, data, secrets };
}

export interface BackupContent {
	snapshot: Snapshot;
	secrets?: Secrets;
}

export async function openBackup({ meta, keys, data, secrets }: BackupFile, password = ''): Promise<BackupContent> {
	const key: DataKey | undefined = meta.wraps && (await openKey(meta, password));
	const raw = meta.encrypted ? await openJson(key!, data, { meta, place: 'backup', block: 'data' }) : keys;
	if (!isObject(raw)) throw new Error(NOT_A_BACKUP);

	const entries = Object.entries(raw).flatMap(([name, entry]): [string, SnapshotEntry][] => {
		if (!isObject(entry) || typeof entry.v !== 'number' || (!keyRule(name) && name !== SETTINGS_KEY)) return [];
		if (isNewerVersion(name, entry.v)) throw new Error(NEWER);
		// Время из файла не берём: без него загрузка считается изменением на этом устройстве
		return [[name, { v: entry.v, d: entry.d }]];
	});

	const opened = meta.secrets
		? await openJson(key!, secrets, { meta, place: 'backup', block: 'secrets', data: meta.encrypted ? String(data) : JSON.stringify(keys) })
		: undefined;
	return { snapshot: { keys: Object.fromEntries(entries) }, ...(isObject(opened) && { secrets: opened }) };
}

/** Сколько в группе записей, если это имеет смысл показывать. `found` — не пуст */
function countOf(id: GroupId, found: { key: string; d: unknown }[]): number | undefined {
	// У тем запись — это тема целиком, а свои прокси лежат полем общих настроек
	if (id === 'themes') return found.length;
	const [{ key, d }] = found;
	if (id === 'proxies') return (d as { proxies: unknown[] }).proxies.length;
	return keyRule(key)?.records?.(d).length;
}

/** Группы, которые есть в файле. `count` — сколько в группе записей, если это имеет смысл показывать */
export function backupGroups({ snapshot }: BackupContent): { id: GroupId; title: string; count?: number }[] {
	return GROUPS.flatMap(({ id, title }) => {
		const found = Object.entries(snapshot.keys).flatMap(([key, entry]) => {
			const d = pickGroups(key, entry.d, [id]);
			return d === undefined ? [] : [{ key, d }];
		});
		if (!found.length) return [];
		const count = countOf(id, found);
		return [{ id, title, ...(count !== undefined && { count }) }];
	});
}

export interface BackupReview {
	/** Новые и изменившиеся источники: придут выключенными. `updatesFrom` — новый адрес, откуда берутся обновления */
	sources: { name: string; address: string; updatesFrom?: string; permissions: SourcePermission[] }[];
	/** Свои прокси с новым адресом: придут выключенными. Через прокси идут вход и токены DTF */
	proxies: { name: string; url: string }[];
	/** Новые адреса своих серверов ИИ: туда уйдут тексты постов */
	addresses: string[];
}

/** Что в файле отправит данные по новым адресам. Показывается до загрузки */
export function backupReview({ snapshot }: BackupContent, groups: readonly GroupId[]): BackupReview {
	const chosen = (key: string): unknown => {
		const entry = snapshot.keys[key];
		const current = entry && toCurrentVersion(key, entry);
		return current && pickGroups(key, current.d, groups);
	};
	const incoming = chosen(SOURCES_KEY);
	const sources = (Array.isArray(incoming) ? (incoming as SourceState[]) : []).flatMap((s) => {
		const mine = sourceStorage.sources.find((local) => local.manifest.id === s?.manifest?.id);
		const added = (Array.isArray(s?.grantedPermissions) ? s.grantedPermissions : []).filter((p) => typeof p === 'string');
		if (sourceUnchanged(mine, s, added)) return [];
		const updatesFrom = s?.manifestUrl !== mine?.manifestUrl ? String(s?.manifestUrl ?? '') : '';
		const declared = Array.isArray(s?.manifest?.permissions) ? s.manifest.permissions : [];
		// Ключ разрешения — `id` или `id:цель`, а двоеточия есть и в самих id: разбирать строку нельзя
		const permissions = added.map(
			(key) => declared.find((p) => typeof p?.id === 'string' && getPermissionKey(p.id, p.target) === key) ?? { id: key, description: key }
		);
		return [{ name: String(s?.manifest?.name ?? ''), address: String(s?.manifest?.api?.baseUrl ?? ''), ...(updatesFrom && { updatesFrom }), permissions }];
	});

	const proxies = (chosen(SETTINGS_KEY) as { proxies?: ProxyItem[] } | undefined)?.proxies ?? [];
	const known = new Set(settings.value.proxies.map((p) => p.url));

	const providers = (chosen(INTELLIGENCE_KEY) as { providers?: Record<string, { baseUrl?: unknown }> } | undefined)?.providers ?? {};
	const mine = (readRaw(INTELLIGENCE_KEY)?.d as { providers?: Record<string, { baseUrl?: string }> } | undefined)?.providers ?? {};
	const addresses = PROVIDERS.flatMap(({ id, keyUrl }) => {
		const url = providers[id]?.baseUrl;
		return !keyUrl && typeof url === 'string' && url && url !== mine[id]?.baseUrl ? [url] : [];
	});

	return {
		sources,
		proxies: proxies.filter((p) => !known.has(p?.url)).map((p) => ({ name: String(p?.name ?? ''), url: String(p?.url ?? '') })),
		addresses
	};
}

/**
 * Заменить выбранные группы значениями из файла. Возвращает отмену: она убирает то, что внесла загрузка, а
 * сделанное после неё оставляет. Если что-то не записалось, загрузка отменяется целиком и бросается ошибка
 */
export function restoreBackup(content: BackupContent, groups: readonly GroupId[], withSecrets: boolean): () => void {
	// Накопленное в памяти сохраняется до копии, чтобы отмена вернула и его
	savePending(groups);
	const secrets = withSecrets ? content.secrets : undefined;
	// Только выбранное: отмена не должна откатывать то, чего загрузка не касалась. Отбор тот же, что в `apply`
	const affected = Object.entries(content.snapshot.keys).flatMap(([key, entry]) => {
		const current = toCurrentVersion(key, entry);
		return current && pickGroups(key, current.d, groups) !== undefined ? [key] : [];
	});
	// Своя статистика приходит внутри общего ключа, а лежит отдельно. Нет её в файле — она не меняется
	const incomingStats = affected.includes(DEVICES_KEY) ? content.snapshot.keys[DEVICES_KEY].d : undefined;
	const device = statsDevice();
	if (device && isObject(incomingStats) && isObject(incomingStats[device])) affected.push(STATS_KEY);
	if (secrets) affected.push(...SECRET_KEYS);
	const kept = keepKeys(affected);
	try {
		apply(content.snapshot, groups, 'file');
		if (secrets) {
			intelligence.importKeys(secrets.intelligence);
			sourceStorage.importTokens(secrets.sources);
		}
	} catch (e) {
		kept.rollback();
		throw e;
	}
	return kept.seal();
}
