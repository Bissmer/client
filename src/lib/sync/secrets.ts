/*
 * Токены и ключи в синхронизации: отдельный, всегда зашифрованный блок со своей базой.
 *
 * Правило без базы строже, чем у настроек: чужой секрет не берётся сам (удалённый из-за утечки не должен
 * возвращаться) и не стирается (он может быть нужен другому устройству). Такой секрет «отложен»: на сервере
 * остаётся как есть, пока кто-нибудь его там не изменит или пользователь не попросит взять.
 */
import { isObject } from '$lib/isObject';
import { intelligence, PROVIDERS, type ProviderId } from '$lib/storage/intelligence.svelte';
import { isExpired, sourceStorage } from '$lib/storage/sources.svelte';
import { same } from './merge';

/** Где лежат токены и ключи на устройстве: чтобы отмена вернула и их */
export const SECRET_KEYS = ['redtf:secrets:source-tokens', 'redtf:secrets:intelligence-keys', 'redtf:secrets:intelligence-key-origins'];

/** Записи блока одним словарём: `<вид>/<id>`, сейчас это `intelligence/<провайдер>` и `sources/<источник>` */
export type SecretEntries = Record<string, unknown>;

/**
 * Блок на сервере: словари по видам. `t` — когда содержимое менялось: решает спор, если запись изменили с обеих
 * сторон. Виды из более новой версии приложения проходят насквозь: старая их не применяет и не стирает
 */
export interface SecretsBlock {
	t: number;
	intelligence: Record<string, unknown>;
	sources: Record<string, unknown>;
	[newer: string]: unknown;
}

export interface SecretsBase {
	/** Что было на этом устройстве после прошлой синхронизации */
	base: SecretEntries;
	/** Отложенное: что тогда лежало на сервере вместо этого (`null` — ничего) */
	held: SecretEntries;
}

export function toEntries(block: unknown): SecretEntries {
	return Object.fromEntries(
		Object.entries(isObject(block) ? block : {}).flatMap(([kind, records]) =>
			isObject(records) ? Object.entries(records).map(([id, value]) => [`${kind}/${id}`, value]) : []
		)
	);
}

function splitName(name: string): [kind: string, id: string] {
	const slash = name.indexOf('/');
	return [name.slice(0, slash), name.slice(slash + 1)];
}

export function toBlock(entries: SecretEntries, t: number): SecretsBlock {
	const kinds = new Map<string, [string, unknown][]>([
		['intelligence', []],
		['sources', []]
	]);
	for (const [name, value] of Object.entries(entries)) {
		const [kind, id] = splitName(name);
		if (!kinds.has(kind)) kinds.set(kind, []);
		kinds.get(kind)!.push([id, value]);
	}
	// Имена пришли извне: `fromEntries` и для `__proto__` создаёт обычное поле
	return { ...Object.fromEntries(Array.from(kinds, ([kind, records]) => [kind, Object.fromEntries(records)])), t } as SecretsBlock;
}

/** Умеет ли это приложение применить запись: вид и провайдер могут быть из более новой версии */
function isKnown(name: string): boolean {
	const [kind, id] = splitName(name);
	return kind === 'sources' || (kind === 'intelligence' && PROVIDERS.some((p) => p.id === id));
}

/** Токен, срок которого вышел: из `localSecrets` он пропадает сам */
const lapsed = (value: unknown) => isObject(value) && isExpired(value);

export const localSecrets = (): SecretEntries => toEntries({ intelligence: intelligence.exportKeys(), sources: sourceStorage.exportTokens() });

/** Привести токены и ключи устройства к `next`, не трогая остальное. Не записалось — ошибка */
export function applySecrets(current: SecretEntries, next: SecretEntries) {
	for (const name of new Set([...Object.keys(current), ...Object.keys(next)])) {
		if (same(current[name], next[name]) || !isKnown(name)) continue;
		const [kind, id] = splitName(name);
		if (kind === 'sources') {
			if (next[name] === undefined) sourceStorage.dropImportedToken(id);
			else sourceStorage.importTokens({ [id]: next[name] });
		} else {
			if (next[name] === undefined) intelligence.removeKey(id as ProviderId);
			else intelligence.importKeys({ [id]: next[name] });
		}
	}
}

/**
 * Отмена того, что запись поменяла в токенах и ключах (`before` — какими они были); вызывается сразу после неё.
 * Запись о сервисе возвращается целиком, а изменённая позже целиком остаётся: по полям или по хранилищам откатывать
 * нельзя — новый токен или ключ достался бы чужому адресу
 */
export function sealSecrets(before: SecretEntries): () => void {
	const after = localSecrets();
	return () => {
		const now = localSecrets();
		const next = { ...now };
		for (const name of new Set([...Object.keys(before), ...Object.keys(after)])) {
			if (!same(before[name], after[name]) && same(now[name], after[name])) next[name] = before[name];
		}
		applySecrets(now, next);
	};
}

/**
 * База для повтора после конфликта: `before → now` — то, что прошлая попытка принесла на устройство с сервера. Это не
 * изменение здешнего пользователя: иначе принесённое спорило бы с тем, что на сервере успели изменить ещё раз
 */
export function rebaseSecrets(prev: SecretsBase, before: SecretEntries, now: SecretEntries): SecretsBase {
	const next = { base: { ...prev.base }, held: { ...prev.held } };
	for (const name of new Set([...Object.keys(before), ...Object.keys(now)])) {
		if (same(before[name], now[name])) continue;
		delete next.held[name];
		if (now[name] === undefined) delete next.base[name];
		else next.base[name] = now[name];
	}
	return next;
}

/**
 * Что должно оказаться на устройстве (`local`) и на сервере (`remote`). `take` — пользователь попросил взять
 * секреты с сервера: они заменяют свои для тех же сервисов
 */
export function mergeSecrets(
	prev: SecretsBase | undefined,
	local: SecretEntries,
	remote: SecretEntries,
	preferLocal: boolean,
	take = false
): { local: SecretEntries; remote: SecretEntries } {
	const out = { local: {} as SecretEntries, remote: {} as SecretEntries };
	for (const name of new Set([...Object.keys(local), ...Object.keys(remote), ...Object.keys(prev?.base ?? {}), ...Object.keys(prev?.held ?? {})])) {
		const [l, r, b] = [local[name], remote[name], prev?.base[name]];
		const put = (mine: unknown, theirs: unknown = mine) => {
			if (mine !== undefined) out.local[name] = mine;
			if (theirs !== undefined) out.remote[name] = theirs;
		};
		const held = !!prev && Object.hasOwn(prev.held, name);

		if (same(l, r)) put(l);
		else if (take && r !== undefined) put(r);
		// Свой токен убрал срок, а не пользователь: на сервере он остаётся, а продлённый или удалённый там принимается
		else if (l === undefined && lapsed(b)) put(same(r, b) ? undefined : r, r);
		else if (!prev) {
			if (r === undefined) put(l);
			else put(l, r);
		} else if (held) {
			// Никто не менял — всё остаётся как есть; изменил кто-то один — его значение расходится дальше
			const untouched = same(r ?? null, prev.held[name]);
			if (untouched && same(l, b)) put(l, r);
			else if (!same(l, b)) {
				if (l === undefined) put(l, r);
				else put(l);
			} else if (r === undefined) put(l, r);
			else put(r);
		} else if (same(r, b)) put(l);
		else if (same(l, b)) put(r);
		else put(preferLocal ? l : r);
	}
	return out;
}

/** База после синхронизации: `actual` — что реально оказалось на устройстве, `remote` — что ушло на сервер */
export function secretsBaseOf(actual: SecretEntries, remote: SecretEntries): SecretsBase {
	const result: SecretsBase = { base: {}, held: {} };
	for (const name of new Set([...Object.keys(actual), ...Object.keys(remote)])) {
		if (actual[name] !== undefined) result.base[name] = actual[name];
		if (!same(actual[name], remote[name])) result.held[name] = remote[name] ?? null;
	}
	return result;
}

/** Сколько секретов есть на сервере, но не на этом устройстве (или они там другие), из тех, что есть смысл взять */
export const heldCount = (base: SecretsBase | undefined) =>
	Object.entries(base?.held ?? {}).filter(([name, value]) => value !== null && isKnown(name) && !lapsed(value)).length;
