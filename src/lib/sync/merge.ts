/*
 * Трёхстороннее слияние: база (снимок после прошлой синхронизации), локальное и серверное значения.
 * Чистые функции: хранилище не читают и не пишут.
 */
import { isObject } from '$lib/isObject';
import { isNewerVersion, toCurrentVersion } from '$lib/storage/persisted.svelte';
import { DEVICES_KEY, mergeDevices, type Stats } from '$lib/storage/stats.svelte';
import { fieldGroup, keyRule, pickGroups, SETTINGS_KEY, SETTINGS_MERGE, type GroupId, type KeyRule } from './groups';
import type { Snapshot, SnapshotEntry } from './snapshot';

export type MergeSpec =
	/** Свой способ слияния. Вызывается, только когда обе стороны на месте и разошлись */
	| ((base: unknown, local: unknown, remote: unknown) => unknown)
	/** Массив без повторов: записи различаются по id. Изменённая с обеих сторон запись берётся целиком */
	| { id: (item: unknown) => string | number }
	/** Правила для отдельных полей объекта */
	| { fields: Record<string, MergeSpec> };

export function same(a: unknown, b: unknown): boolean {
	if (a === b) return true;
	if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((item, i) => same(item, b[i]));
	if (!isObject(a) || !isObject(b)) return false;
	const keys = Object.keys(a);
	return keys.length === Object.keys(b).length && keys.every((key) => key in b && same(a[key], b[key]));
}

/** Случаи, где хватает одной из сторон. `null` — разошлись обе */
function oneSide(base: unknown, local: unknown, remote: unknown): { value: unknown } | null {
	if (same(local, remote) || same(remote, base)) return { value: local };
	if (same(local, base)) return { value: remote };
	// Удалённое с любой стороны не возвращается, даже если с другой его изменили
	if (local === undefined || remote === undefined) return { value: undefined };
	return null;
}

export function merge3(base: unknown, local: unknown, remote: unknown, preferLocal: boolean, spec?: MergeSpec): unknown {
	const done = oneSide(base, local, remote);
	if (done) return done.value;
	if (typeof spec === 'function') return spec(base, local, remote);

	if (spec && 'id' in spec && Array.isArray(local) && Array.isArray(remote)) {
		const byId = (list: unknown) => new Map((Array.isArray(list) ? list : []).map((item) => [spec.id(item), item]));
		const [b, l, r] = [byId(base), byId(local), byId(remote)];
		// Порядок локальный, новое с другой стороны — в конце
		return [...new Set([...l.keys(), ...r.keys()])].flatMap((id) => {
			const [mine, theirs] = [l.get(id), r.get(id)];
			const picked = oneSide(b.get(id), mine, theirs);
			const item = picked ? picked.value : preferLocal ? mine : theirs;
			return item === undefined ? [] : [item];
		});
	}

	if (isObject(local) && isObject(remote)) {
		const fields = spec && 'fields' in spec ? spec.fields : undefined;
		return Object.fromEntries(
			[...new Set([...Object.keys(local), ...Object.keys(remote)])].flatMap((key) => {
				const value = merge3(isObject(base) ? base[key] : undefined, local[key], remote[key], preferLocal, fields?.[key]);
				return value === undefined ? [] : [[key, value]];
			})
		);
	}

	return preferLocal ? local : remote;
}

/** Настройки сливаются по полям: у полей разные группы. Поля из них не удаляются: чего нет на одной стороне, берётся с другой */
function mergeSettings(base: unknown, local: unknown, remote: unknown, preferLocal: boolean, groups: readonly GroupId[]) {
	const [l, r] = [local as Record<string, unknown>, remote as Record<string, unknown>];
	return Object.fromEntries(
		[...new Set([...Object.keys(l), ...Object.keys(r)])].flatMap((field): [string, unknown][] => {
			const group = fieldGroup(field);
			if (!group || !groups.includes(group)) return field in r ? [[field, r[field]]] : [];
			if (!(field in r)) return [[field, l[field]]];
			if (!(field in l)) return [[field, r[field]]];
			const before = isObject(base) ? base[field] : undefined;
			return [[field, merge3(before, l[field], r[field], preferLocal, SETTINGS_MERGE[field])]];
		})
	);
}

function mergeEntry(
	key: string,
	rule: KeyRule | undefined,
	base: SnapshotEntry | undefined,
	local: SnapshotEntry | undefined,
	remote: SnapshotEntry | undefined,
	groups: readonly GroupId[]
): SnapshotEntry | undefined {
	// Выключенная группа остаётся такой, какая она на сервере
	if (rule && !groups.includes(rule.group)) return remote;
	// Ключ неизвестен или записан более новой версией приложения: старая не должна его затирать
	if (!rule && key !== SETTINGS_KEY) return remote;
	if (remote && isNewerVersion(key, remote.v)) return remote;

	const current = remote && toCurrentVersion(key, remote);
	const theirs = current && { ...remote, ...current };
	// Ключа нет на одной из сторон: это не удаление. Нечитаемое серверное значение заменяется локальным
	if (!local) return theirs ?? remote;
	if (!theirs) return local;

	const saved = base && toCurrentVersion(key, base)?.d;
	const preferLocal = (local.t ?? 0) > (theirs.t ?? 0);
	const objects = isObject(local.d) && isObject(theirs.d);
	let d =
		key === DEVICES_KEY
			? mergeDevices(isObject(local.d) ? (local.d as Record<string, Stats>) : {}, isObject(theirs.d) ? (theirs.d as Record<string, Stats>) : {})
			: key !== SETTINGS_KEY
				? merge3(saved, local.d, theirs.d, preferLocal, rule!.merge)
				: objects
					? mergeSettings(saved, local.d, theirs.d, preferLocal, groups)
					: isObject(local.d)
						? local.d
						: theirs.d;
	if (rule?.normalize) d = rule.normalize(d) as typeof d;
	return { v: local.v, d, t: Math.max(local.t ?? 0, theirs.t ?? 0) };
}

/** Слить снимки ключ за ключом. Результат применяется локально и уходит на сервер */
export function mergeSnapshots(base: Snapshot | undefined, local: Snapshot, remote: Snapshot, groups: readonly GroupId[]): Snapshot {
	const keys: Record<string, SnapshotEntry> = {};
	for (const key of new Set([...Object.keys(local.keys), ...Object.keys(remote.keys)])) {
		let entry: SnapshotEntry | undefined;
		try {
			entry = mergeEntry(key, keyRule(key), base?.keys[key], local.keys[key], remote.keys[key], groups);
		} catch (e) {
			// Чужие данные не должны останавливать синхронизацию остальных ключей: этот остаётся локальным
			console.error(`[sync] Не удалось слить "${key}":`, e);
			entry = local.keys[key] ?? remote.keys[key];
		}
		if (entry) keys[key] = entry;
	}
	return { keys };
}

/**
 * База для следующей синхронизации: прежняя база, поверх неё — то, что `apply` реально записал (или нашёл уже
 * совпадающим) на этом устройстве. Ключ более новой версии, пропущенный или изменившийся во время синхронизации
 * сохраняет прежнюю запись. Выключенные группы (у настроек — поля) из базы убираются: включённая группа сливается без базы
 */
export function nextBase(base: Snapshot | undefined, applied: Snapshot, groups: readonly GroupId[]): Snapshot {
	const keys: Record<string, SnapshotEntry> = {};
	for (const [key, entry] of Object.entries({ ...base?.keys, ...applied.keys })) {
		const d = pickGroups(key, entry.d, groups);
		if (d !== undefined) keys[key] = { ...entry, d };
	}
	return { keys };
}
