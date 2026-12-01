/*
 * Один прогон синхронизации: проверить снимок сервера, слить, записать локально, отправить. Сеть, ключи и то, что
 * помнит устройство, приходят снаружи; всё, что может потребовать решения пользователя, бросает `SyncStop`.
 *
 * От `collect` до записи на устройстве нет ни одного `await`: изменение, сделанное во время прогона, не затирается,
 * а уедет в следующий раз.
 */
import { isObject } from '$lib/isObject';
import { changedAt, defaultsOf, readRaw, toCurrentVersion } from '$lib/storage/persisted.svelte';
import { adoptEpoch, clearOwnStats, DEVICES_KEY, joinEpoch, latestEpoch, ownEpoch, statsDevice, STATS_KEY } from '$lib/storage/stats.svelte';
import type { PutResult, ServerState, Upload } from './client';
import { FORMAT_VERSION, openJson, packJson, parseMeta, sealJson, sha256Hex, unpackJson, type DataKey, type Meta, type Wrap } from './crypto';
import { GROUP_IDS, KEYS, keyRule, pickGroups, SETTINGS_KEY, type GroupId } from './groups';
import { mergeSnapshots, nextBase, same } from './merge';
import { applySecrets, localSecrets, mergeSecrets, rebaseSecrets, SECRET_KEYS, secretsBaseOf, toBlock, toEntries, type SecretsBase, type SecretsBlock } from './secrets';
import { apply, keepKeys, readSnapshot, savePending, type Snapshot, type SnapshotEntry } from './snapshot';

/** Как защищены данные на сервере. Эту часть устройство помнит и не даёт серверу ослабить молча */
export interface Protection {
	/** «Шифровать всё» */
	encrypted: boolean;
	/** «Переносить токены и ключи»: сами они зашифрованы всегда */
	secrets: boolean;
	keyId?: string;
	wraps?: Wrap[];
}

export const OPEN: Protection = { encrypted: false, secrets: false };

/** Только два переключателя защиты, без ключа: для согласия на запасной адрес и текстов о нём */
export type Level = Pick<Protection, 'encrypted' | 'secrets'>;
export const levelOf = ({ encrypted, secrets }: Level): Level => ({ encrypted, secrets });

/** Заголовок снимка с такой защитой */
export const metaOf = ({ encrypted, secrets, keyId, wraps }: Protection): Meta => ({
	formatVersion: FORMAT_VERSION,
	encrypted,
	secrets,
	...((encrypted || secrets) && { keyId, wraps })
});

/**
 * Записи ключа для отправки, пока ключ тот же, что помнит устройство. Запись с фразой берётся своя: сервер не должен
 * её подменить. Остальные — с сервера: их могла добавить версия приложения новее нашей
 */
function wrapsOf(meta: Meta, expected: Protection): Wrap[] | undefined {
	if (!meta.keyId || meta.keyId !== expected.keyId || !expected.wraps) return meta.wraps;
	const isPhrase = (wrap: Wrap) => wrap.type === 'password';
	return [...expected.wraps.filter(isPhrase), ...(meta.wraps ?? []).filter((wrap) => !isPhrase(wrap))];
}

/** Что было на устройстве и на сервере после прошлой синхронизации */
export interface SyncBase extends Snapshot {
	userId: number;
	rev: number;
	/** Отпечаток того, что лежало на сервере под этим `rev` */
	digest: string;
}

/**
 * - `reconnect` — нет базы, а сервер пуст: нужно окно подключения;
 * - `rollback` — сервер отдал старый или подменённый снимок;
 * - `deleted` — данные на сервере удалены с другого устройства;
 * - `weaker` — на сервере защита слабее, чем помнит устройство;
 * - `password` — нужна кодовая фраза: ключа нет или он сменился;
 * - `mass-delete` — слияние удалило бы на устройстве больше половины группы;
 * - `conflict` — сервер всё время меняется под рукой;
 * - `session` — за время прогона сменился аккаунт.
 */
export type StopReason = 'reconnect' | 'rollback' | 'deleted' | 'weaker' | 'password' | 'mass-delete' | 'conflict' | 'session';

export interface Removal {
	group: GroupId;
	count: number;
	total: number;
}

export class SyncStop extends Error {
	constructor(
		readonly reason: StopReason,
		readonly details: { meta?: Meta; removals?: Removal[] } = {}
	) {
		super(reason);
		this.name = 'SyncStop';
	}
}

/** Что делать с группой при первом подключении */
export type GroupAction = 'merge' | 'server' | 'local';

export interface RemoteData {
	rev: number;
	digest: string;
	/** Нет, если на сервере пусто */
	meta?: Meta;
	snapshot: Snapshot;
	secrets?: SecretsBlock;
	device: string | null;
	updatedAt: number;
}

/** Отпечаток того, что лежит на сервере */
const digestOf = (meta: Meta, data: string, secrets: string | undefined) =>
	sha256Hex(JSON.stringify([meta.encrypted, meta.secrets, meta.keyId ?? null, data, secrets ?? null]));

/** Ключи снимка без записей неизвестного вида: это чужие данные */
function toSnapshot(raw: unknown): Snapshot {
	const keys = isObject(raw) && isObject(raw.keys) ? raw.keys : {};
	return {
		keys: Object.fromEntries(
			Object.entries(keys).filter((pair): pair is [string, SnapshotEntry] => isObject(pair[1]) && typeof pair[1].v === 'number' && 'd' in pair[1])
		)
	};
}

/** Проверить и открыть снимок сервера. Зашифрованный открывается только ключом из `keys` */
export async function openRemote(state: ServerState, userId: number, keys: readonly DataKey[]): Promise<RemoteData> {
	if (!state.snapshot) return { rev: state.rev, digest: '', snapshot: { keys: {} }, device: null, updatedAt: 0 };
	const { data, secrets, device, updatedAt } = state.snapshot;
	const meta = parseMeta(state.snapshot.meta);
	const key = meta.keyId ? keys.find((k) => k.id === meta.keyId) : undefined;
	if (meta.keyId && !key) throw new SyncStop('password', { meta });
	const place = { userId, rev: state.rev };
	const content = meta.encrypted ? await openJson(key!, data, { meta, place, block: 'data' }) : await unpackJson(data);
	const block = meta.secrets ? await openJson(key!, secrets, { meta, place, block: 'secrets', data }) : undefined;
	return {
		rev: state.rev,
		digest: await digestOf(meta, data, secrets),
		meta,
		snapshot: toSnapshot(content),
		...(block !== undefined && { secrets: toBlock(toEntries(block), isObject(block) && typeof block.t === 'number' ? block.t : 0) }),
		device,
		updatedAt
	};
}

/** Группы, где пропадает больше половины записей и больше `MASS_DELETE` штук */
const MASS_DELETE = 20;

function recordsAt(snapshot: Snapshot, key: string, records: (value: unknown) => string[]): Set<string> {
	const entry = snapshot.keys[key];
	const current = entry && toCurrentVersion(key, entry);
	return new Set(current ? records(current.d) : []);
}

function massRemovals(local: Snapshot, result: Snapshot, groups: readonly GroupId[]): Removal[] {
	return Object.entries(KEYS).flatMap(([key, { group, records, limit }]) => {
		if (!records || !groups.includes(group)) return [];
		const before = recordsAt(local, key, records);
		const after = recordsAt(result, key, records);
		const gone = [...before].filter((id) => !after.has(id)).length;
		// В заполненном до предела журнале новые записи вытесняют старые: столько пропавших — не удаление.
		// ponytail: подмену заполненного журнала другим такого же размера отсюда от вытеснения не отличить
		const pushedOut = limit && after.size >= limit ? [...after].filter((id) => !before.has(id)).length : 0;
		const count = gone - pushedOut;
		return count > MASS_DELETE && count > before.size / 2 ? [{ group, count, total: before.size }] : [];
	});
}

/**
 * База для первого подключения. «Взять с сервера» — это слияние, где базой служит локальное (тогда изменённым
 * считается только сервер), «оставить моё» — где базой служит серверное. «Объединить» — без базы
 */
function actionBase(actions: Partial<Record<GroupId, GroupAction>>, local: Snapshot, remote: Snapshot): Snapshot {
	const keys: Record<string, SnapshotEntry> = {};
	for (const id of GROUP_IDS) {
		const action = actions[id];
		if (action !== 'server' && action !== 'local') continue;
		for (const [key, entry] of Object.entries((action === 'server' ? local : remote).keys)) {
			const current = toCurrentVersion(key, entry);
			const d = current && pickGroups(key, current.d, [id]);
			if (!current || d === undefined) continue;
			// Только настройки делятся между группами по полям
			const joined = keys[key] && key === SETTINGS_KEY ? { ...(keys[key].d as object), ...(d as object) } : d;
			keys[key] = { v: current.v, d: joined };
		}
	}
	return { keys };
}

/** Значение ключа для сравнения «изменилось ли что-то»: пустой список или словарь — то же, что ничего */
function heldIn(key: string): unknown {
	const d = readRaw(key)?.d;
	return typeof d === 'object' && d !== null && !Object.keys(d).length ? undefined : d;
}

/** Что называть пользователю, когда ключ изменился. Настройки делятся между двумя группами по полям */
function partsOf(key: string, before: unknown, after: unknown): ChangedPart[] {
	if (SECRET_KEYS.includes(key)) return ['secrets'];
	if (key !== SETTINGS_KEY) {
		const group = keyRule(key)?.group;
		return group ? [group] : [];
	}
	const was = { ...(defaultsOf(key) as object), ...(before as object | undefined) };
	return (['app', 'proxies'] as const).filter((id) => !same(pickGroups(key, was, [id]), pickGroups(key, after, [id])));
}

const contentOf = (snapshot: Snapshot) => Object.fromEntries(Object.entries(snapshot.keys).map(([key, { v, d }]) => [key, { v, d }]));

/** Номер сброса статистики сверяется до сбора снимка: своя запись меняется на устройстве, а не в слиянии */
function followStatsReset(remote: RemoteData, base: SyncBase | undefined, first: boolean) {
	const devices = remote.snapshot.keys[DEVICES_KEY]?.d;
	if (!isObject(devices) || !Object.keys(devices).length) return;
	const epoch = latestEpoch(devices);
	if (first) return joinEpoch(epoch);
	if (epoch <= ownEpoch()) return;
	const known = base?.keys[DEVICES_KEY]?.d;
	// Уже участвовало в синхронизации — значит, сброс касается его статистики
	if (isObject(known) && (statsDevice() ?? '') in known) clearOwnStats(epoch);
	else adoptEpoch(epoch);
}

export interface CycleInput {
	userId: number;
	/** Метка этого устройства для окна подключения на других */
	device: string;
	/** Что сейчас на сервере */
	first: ServerState;
	put: (upload: Upload) => Promise<PutResult>;
	/** Группы этого прогона */
	groups: readonly GroupId[];
	/** Все включённые на устройстве: из них состоит база */
	enabled: readonly GroupId[];
	/** Защита, которую помнит устройство */
	expected: Protection;
	/**
	 * Пользователь меняет защиту или впервые заливает данные: что изменить в защите, которая сейчас на сервере.
	 * Только само изменение — тогда отставшее устройство не снимет включённое на другом
	 */
	change?: Partial<Protection>;
	keys: readonly DataKey[];
	base?: SyncBase;
	secretsBase?: SecretsBase;
	/** `pass` — переслать блок как есть, `merge` — слить, `take` — взять с сервера */
	secrets: 'pass' | 'merge' | 'take';
	/** Задано — это первое подключение: базы нет, группы сливаются по выбору пользователя */
	actions?: Partial<Record<GroupId, GroupAction>>;
	/** Удаления, показанные пользователю и подтверждённые им */
	acceptedRemovals?: readonly Removal[];
	/** Устройство уже приняло изменения, даже если позже не удастся отправить снимок */
	onLocalChange?: () => void;
	/** `false` — за время прогона сменился аккаунт, писать ничего нельзя */
	current: () => boolean;
}

export interface CycleResult {
	base: SyncBase;
	/** `undefined` — не менялась, `null` — секреты больше не переносятся */
	secretsBase?: SecretsBase | null;
	protection: Protection;
	/** Что изменилось на устройстве */
	changed: ChangedPart[];
	/** Отменить на устройстве то, что изменил прогон; сделанное после него остаётся. Нет, если он ничего не менял */
	undo?: () => void;
}

/** Группа, изменившаяся на устройстве, или токены и ключи */
export type ChangedPart = GroupId | 'secrets';

const MAX_CONFLICTS = 3;

/** Когда токены или ключи здесь менялись в последний раз */
const secretsChangedAt = () => Math.max(...SECRET_KEYS.map(changedAt));

export async function runCycle(input: CycleInput): Promise<CycleResult> {
	const { userId, groups, enabled, expected, change, keys, actions } = input;
	// При первом подключении прежняя база (другого аккаунта или устаревшая) не действует
	const base = actions ? undefined : input.base;
	let state = input.first;
	const changed = new Set<ChangedPart>();
	const undos: (() => void)[] = [];
	let secretsPrev = input.secretsBase;
	/** Прошлая попытка писала токены: `at` — когда их меняли до этого, `written` — какое время оставила сама запись */
	let secretsWrite: { at: number; written: number } | undefined;

	for (let attempt = 0; attempt <= MAX_CONFLICTS; attempt++) {
		const remote = await openRemote(state, userId, keys);
		if (!input.current()) throw new SyncStop('session');

		if (base && remote.rev < base.rev) throw new SyncStop('rollback');
		if (!remote.meta) {
			if (base && remote.rev > base.rev) throw new SyncStop('deleted');
			if (base) throw new SyncStop('rollback');
			if (!change) throw new SyncStop('reconnect');
		} else {
			if (base && remote.rev === base.rev && remote.digest !== base.digest) throw new SyncStop('rollback');
			if ((expected.encrypted && !remote.meta.encrypted) || (expected.secrets && !remote.meta.secrets)) {
				throw new SyncStop('weaker', { meta: remote.meta });
			}
		}

		// Усиление, сделанное на другом устройстве, принимается само
		const onServer: Protection = remote.meta
			? { encrypted: remote.meta.encrypted, secrets: remote.meta.secrets, keyId: remote.meta.keyId, wraps: wrapsOf(remote.meta, expected) }
			: OPEN;
		const next = { ...onServer, ...change };
		// Без обоих переключателей ключ не нужен
		const protection = next.encrypted || next.secrets ? next : OPEN;
		const writeKey = keys.find((k) => k.id === protection.keyId);
		if ((protection.encrypted || protection.secrets) && !writeKey) throw new SyncStop('password', { meta: remote.meta });

		// --- Без `await` до конца записи на устройстве ---
		savePending(groups);
		// Сброс меняет статистику ещё до слияния: остановленный прогон возвращает и её
		const beforeReset = keepKeys([STATS_KEY, DEVICES_KEY]);
		if (groups.includes('stats')) followStatsReset(remote, base, !!actions);
		const local = readSnapshot(groups);
		const merged = mergeSnapshots(actions ? actionBase(actions, local, remote.snapshot) : base, local, remote.snapshot, groups);

		// Переслать как есть можно, только если блок уже есть; иначе он собирается из своих
		const mode = input.secrets === 'pass' && !remote.secrets && protection.secrets ? 'merge' : input.secrets;
		const theirs = toEntries(remote.secrets);
		const mine = protection.secrets && mode !== 'pass' ? localSecrets() : undefined;
		const stamp = secretsChangedAt();
		// Запись принесённого — не изменение этого устройства: в споре участвует время, которое было до неё
		const mineAt = secretsWrite?.written === stamp ? secretsWrite.at : stamp;
		const secretsMerge = mine && mergeSecrets(secretsPrev, mine, theirs, mineAt > (remote.secrets?.t ?? 0), mode === 'take');

		const affected = [...Object.keys(merged.keys), ...(secretsMerge ? SECRET_KEYS : [])];
		const kept = keepKeys(affected);
		const before = affected.map((key) => [key, heldIn(key)] as const);
		let applied: Snapshot;
		try {
			applied = apply(merged, groups, local);
			// Считается по тому, что осталось после проверок `apply`: негодные записи под прежними id — тоже потеря
			if (!actions) {
				const removals = massRemovals(local, readSnapshot(groups), groups);
				if (removals.some((removal) => !input.acceptedRemovals?.some((accepted) => same(accepted, removal)))) {
					throw new SyncStop('mass-delete', { removals });
				}
			}
			if (mine && secretsMerge) applySecrets(mine, secretsMerge.local);
		} catch (e) {
			kept.rollback();
			beforeReset.rollback();
			throw e;
		}
		const parts = before.flatMap(([key, was]) => {
			const now = heldIn(key);
			return same(was, now) ? [] : partsOf(key, was, now);
		});
		if (parts.length) {
			input.onLocalChange?.();
			parts.forEach((part) => changed.add(part));
			undos.unshift(kept.seal());
		}
		let secretsBase: SecretsBase | undefined;
		if (mine && secretsMerge) {
			const actual = localSecrets();
			secretsBase = secretsBaseOf(actual, secretsMerge.remote);
			// Это пригодится, только если сервер ответит конфликтом и будет повтор
			secretsWrite = { at: mineAt, written: secretsChangedAt() };
			secretsPrev &&= rebaseSecrets(secretsPrev, mine, actual);
		}
		// --- Дальше снова можно ждать ---

		const outSecrets = !protection.secrets
			? undefined
			: secretsMerge
				? toBlock(secretsMerge.remote, same(secretsMerge.remote, theirs) ? (remote.secrets?.t ?? 0) : mineAt || Date.now())
				: remote.secrets;

		const needsUpload =
			!remote.meta ||
			remote.meta.encrypted !== protection.encrypted ||
			remote.meta.secrets !== protection.secrets ||
			remote.meta.keyId !== protection.keyId ||
			!same(contentOf(merged), contentOf(remote.snapshot)) ||
			!same(toEntries(outSecrets), theirs);

		let rev = remote.rev;
		let digest = remote.digest;
		if (needsUpload) {
			const meta = metaOf(protection);
			const place = { userId, rev: remote.rev + 1 };
			const data = protection.encrypted ? await sealJson(writeKey!, merged, { meta, place, block: 'data' }) : await packJson(merged);
			const secrets = protection.secrets ? await sealJson(writeKey!, outSecrets, { meta, place, block: 'secrets', data }) : undefined;
			if (!input.current()) throw new SyncStop('session');
			const result = await input.put({ baseRev: remote.rev, device: input.device, meta, data, ...(secrets !== undefined && { secrets }) });
			if (!result.saved) {
				state = result;
				continue;
			}
			rev = place.rev;
			digest = await digestOf(meta, data, secrets);
		}

		return {
			base: { userId, rev, digest, keys: nextBase(base, applied, enabled).keys },
			secretsBase: !protection.secrets ? null : secretsBase,
			protection,
			changed: [...changed],
			// Каждая попытка возвращает то, что застала: от последней к первой
			...(undos.length && { undo: () => undos.forEach((undo) => undo()) })
		};
	}
	throw new SyncStop('conflict');
}
