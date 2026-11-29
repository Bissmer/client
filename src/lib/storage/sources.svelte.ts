import { persistedState } from './persisted.svelte';
import { SYNC_SOURCE_ID, type SourceState, type PendingBioCleanup } from '$lib/api/sources/types';
import { getPermissionKey } from '$lib/api/sources/permissions';
import { originOf } from '$lib/secureUrl';
import { isObject } from '$lib/isObject';

interface StoredToken {
	token: string;
	/** timestamp, мс */
	expiresAt?: number;
	/**
	 * Сервер, для которого выдан токен (origin `api.baseUrl` источника). Токен уходит только туда: адрес в манифесте
	 * может смениться из резервной копии или синхронизации. `''` — адрес неизвестен, токен не отдаётся до нового входа.
	 * Поля нет у токенов, сохранённых до привязки: они привязываются при запуске
	 */
	origin?: string;
	/** Только у токена синхронизации: аккаунт DTF, для которого он выдан. Другому аккаунту он не достаётся */
	userId?: number;
}

/** Источник, для которого читают или пишут токен: годится и источник не из списка (по манифесту) */
type TokenOwner = Pick<SourceState, 'manifest'>;

export const isExpired = (t: { expiresAt?: unknown }) => typeof t.expiresAt === 'number' && Date.now() > t.expiresAt;
const sourceOrigin = (source: TokenOwner | undefined) => originOf(source?.manifest?.api?.baseUrl ?? '');

// Манифесты и разрешения (data) отдельно от токенов (secrets)
// v2: диалог установки выдавал разрешениям с target голый id вместо `id:target`, и они не срабатывали
export function migrateSources(saved: unknown): SourceState[] {
	if (!Array.isArray(saved)) return [];
	return saved.map((s: SourceState) => ({
		...s,
		grantedPermissions: [
			...new Set(
				s.grantedPermissions.map((key) => {
					const p = s.manifest.permissions?.find((p) => p.id === key && p.target);
					return p ? getPermissionKey(p.id, p.target) : key;
				})
			)
		]
	}));
}

const sourcesState = persistedState<SourceState[]>('redtf:data:sources', [], 2, migrateSources);
const pendingBioCleanupState = persistedState<PendingBioCleanup | null>('redtf:data:bio-cleanup', null);
const tokensState = persistedState<Record<string, StoredToken>>('redtf:secrets:source-tokens', {});

/**
 * Запуск: просроченные токены убираются (геттеры ничего не пишут), токены без адреса привязываются к нынешнему
 * адресу своего источника. Это происходит до любого импорта, поэтому адрес ещё свой. Токен источника, которого
 * нет в списке, получает пустой адрес
 */
export function prepareTokens(tokens: Record<string, StoredToken>, sources: SourceState[]): Record<string, StoredToken> {
	const byId = new Map(sources.map((s) => [s.manifest?.id, s]));
	return Object.fromEntries(
		Object.entries(tokens)
			.filter(([, t]) => !isExpired(t))
			.map(([id, t]) => [id, 'origin' in t ? t : { ...t, origin: sourceOrigin(byId.get(id)) ?? '' }])
	);
}

tokensState.rewrite(prepareTokens(tokensState.value, sourcesState.value));

/** Токен синхронизации лежит вместе с остальными, но не переносится: вход и выход не меняют то, что переносится */
function writeTokens(changed: string, next: Record<string, StoredToken>) {
	if (changed === SYNC_SOURCE_ID) tokensState.rewrite(next);
	else tokensState.value = next;
}

/** Сохранённый и не просроченный токен с адресом, для которого он выдан */
function stored(source: TokenOwner): (StoredToken & { matches: boolean }) | undefined {
	const t = tokensState.value[source.manifest.id];
	return t && !isExpired(t) ? { ...t, matches: t.origin !== undefined && t.origin === sourceOrigin(source) } : undefined;
}

export const sourceStorage = {
	get sources() {
		return sourcesState.value;
	},
	set sources(v: SourceState[]) {
		sourcesState.value = v;
	},

	/** Токен для отправки: только если он выдан для нынешнего адреса источника. Единственное место, где токен читают */
	getToken(source: TokenOwner): string | undefined {
		const t = stored(source);
		return t?.matches ? t.token : undefined;
	},

	/** Токен синхронизации: один на все её адреса из сборки. Выданный любым другим сервером не отдаётся */
	syncToken(urls: string[]): { token: string; userId?: number } | undefined {
		const t = tokensState.value[SYNC_SOURCE_ID];
		return t && !isExpired(t) && t.origin && urls.some((url) => originOf(url) === t.origin) ? { token: t.token, userId: t.userId } : undefined;
	},

	/** Есть ли сохранённый токен, годный или нет */
	hasToken: (sourceId: string) => Object.hasOwn(tokensState.value, sourceId),

	/** Токен есть, но выдан для другого адреса: origin того адреса (`''` — неизвестен). Иначе `undefined` */
	tokenElsewhere(source: TokenOwner): string | undefined {
		const t = stored(source);
		return t && !t.matches ? (t.origin ?? '') : undefined;
	},

	/** Токен привязывается к нынешнему адресу источника (с него токен и получен), а токен синхронизации — и к аккаунту */
	setToken(source: TokenOwner, token: string, expiresAt?: number, userId?: number): void {
		const { id } = source.manifest;
		const bound = { token, expiresAt, origin: sourceOrigin(source) ?? '', ...(id === SYNC_SOURCE_ID && { userId }) };
		writeTokens(id, { ...tokensState.value, [id]: bound });
	},

	/**
	 * Токены вместе с их адресами для резервной копии и синхронизации. Наружу они уходят только зашифрованными.
	 * Токен синхронизации не переносится никогда: у каждого устройства он свой
	 */
	exportTokens(): Record<string, StoredToken> {
		return Object.fromEntries(
			Object.entries(tokensState.value).filter(([id, t]) => id !== SYNC_SOURCE_ID && !isExpired(t) && t.origin)
		);
	},

	/**
	 * Токены из копии или с другого устройства заменяют токены тех же источников и сохраняют свой адрес. Недоверенный
	 * ввод: негодное пропускается, просроченное тоже — свой рабочий токен оно не заменяет. Не записалось — ошибка
	 */
	importTokens(incoming: unknown): void {
		if (!isObject(incoming)) return;
		const valid = (Object.entries(incoming) as [string, Partial<StoredToken> | undefined][]).flatMap(([id, t]): [string, StoredToken][] => {
			if (id === SYNC_SOURCE_ID || typeof t?.token !== 'string' || !t.token || typeof t.origin !== 'string' || originOf(t.origin) !== t.origin) return [];
			const expiresAt = Number.isFinite(t.expiresAt) ? (t.expiresAt as number) : undefined;
			return isExpired({ expiresAt }) ? [] : [[id, { token: t.token, origin: t.origin, ...(expiresAt !== undefined && { expiresAt }) }]];
		});
		if (valid.length) tokensState.commit({ ...tokensState.value, ...Object.fromEntries(valid) });
	},

	/** Удаление, пришедшее с другого устройства (или его отмена): как и импорт, не записавшись, бросает ошибку */
	dropImportedToken(sourceId: string): void {
		const { [sourceId]: _removed, ...rest } = tokensState.value;
		tokensState.commit(rest);
	},

	removeToken(sourceId: string): void {
		const { [sourceId]: _removed, ...rest } = tokensState.value;
		writeTokens(sourceId, rest);
	},

	get pendingBioCleanup() {
		return pendingBioCleanupState.value;
	},
	set pendingBioCleanup(v: PendingBioCleanup | null) {
		pendingBioCleanupState.value = v;
	}
};
