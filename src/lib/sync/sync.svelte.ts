/*
 * Состояние синхронизации и всё, что с ней делает страница настроек и окно подключения. Один прогон — `cycle.ts`;
 * здесь решается, когда его запускать, каким адресом идти и что помнить между прогонами. Подключается лениво
 * (см. `autoSync.ts`): пока синхронизация не нужна, этот код не грузится.
 */
import { api } from '$lib/api/index.svelte';
import { currentUser } from '$lib/api/currentUser.svelte';
import { SYNC_SOURCE_ID } from '$lib/api/sources/types';
import { isNative } from '$lib/capacitor';
import { createLock } from '$lib/createLock';
import { errorMessage } from '$lib/errorMessage';
import { authStorage } from '$lib/storage/auth.svelte';
import { persistedState } from '$lib/storage/persisted.svelte';
import { sourceStorage } from '$lib/storage/sources.svelte';
import { SYNC_CONFIG_KEY } from './autoSync';
import {
	deleteSnapshot,
	getSnapshot,
	hasMirror,
	putSnapshot,
	revokeToken,
	savedSyncToken,
	syncAvailable,
	SyncError,
	syncToken,
	type Route,
	type ServerState
} from './client';
import { createKey, openKey, parseMeta, SyncCryptoError, type DataKey, type Meta } from './crypto';
import { levelOf, metaOf, openRemote, OPEN, runCycle, SyncStop, type CycleInput, type CycleResult, type GroupAction, type Level, type Protection, type Removal, type RemoteData, type StopReason, type SyncBase } from './cycle';
import { AUTO_GROUPS, GROUP_IDS, GROUPS, type GroupId } from './groups';
import { forgetKey, loadKey, saveKey } from './keyStore';
import { same } from './merge';
import { heldCount, type SecretsBase } from './secrets';

/** Интервал между прогонами по расписанию */
const AUTO_INTERVAL_MS = 30 * 60_000;

export interface SyncConfig {
	enabled: boolean;
	/** Аккаунт DTF, для которого настроена синхронизация. Остаётся и после отключения: по нему видна смена аккаунта */
	userId: number;
	groups: Partial<Record<GroupId, boolean>>;
	protection: Protection;
	/** Какой уровень защиты пользователь видел, соглашаясь идти через запасной адрес */
	consent?: Level | null;
	/** Последний прогон по кнопке. Автоматический сюда не пишет: иначе настройки казались бы свежими */
	lastSync?: { at: number; route: Route } | null;
}

const NEW_CONFIG: SyncConfig = { enabled: false, userId: 0, groups: {}, protection: OPEN };

const config = persistedState<SyncConfig>(SYNC_CONFIG_KEY, NEW_CONFIG);
const base = persistedState<SyncBase | null>('redtf:cache:sync-base', null);
const secretsBase = persistedState<(SecretsBase & { userId: number }) | null>('redtf:secrets:sync-secrets-base', null);
/** Когда прогон запускали в последний раз. Хранится: иначе каждый запуск и каждая вкладка сразу шли бы на сервер */
const lastRun = persistedState<number>('redtf:cache:sync-auto', 0);

/** Почему синхронизация стоит и ждёт пользователя */
export type ProblemReason = Exclude<StopReason, 'session' | 'reconnect'> | 'needs-reconnect' | 'consent' | 'error';

export interface Problem {
	reason: ProblemReason;
	message: string;
	meta?: Meta;
	removals?: Removal[];
}

export type SyncStatus = 'unavailable' | 'off' | 'idle' | 'syncing' | 'paused' | ProblemReason;

const MESSAGES: Record<Exclude<StopReason, 'session' | 'reconnect'>, string> = {
	rollback: 'Сервер вернул старую или изменённую копию данных. На этом устройстве ничего не поменялось',
	deleted: 'Данные на сервере удалили с другого устройства. Отсюда они сами обратно не отправятся',
	weaker: 'На другом устройстве защиту данных на сервере ослабили. Если это были не вы, не соглашайтесь',
	password: 'Нужна кодовая фраза синхронизации',
	'mass-delete': 'С другого устройства пришло удаление большей части записей',
	conflict: 'Данные прямо сейчас меняются на другом устройстве. Попробуйте чуть позже'
};

let busy = $state(false);
let problem = $state.raw<Problem | null>(null);
let undo = $state.raw<{ after: SyncBase; apply: () => void } | null>(null);
let updated = $state.raw<string[]>([]);
/** Ключ данных в памяти. Запомненный подгружается из IndexedDB */
let key: DataKey | undefined;

const enabledGroups = (groups: SyncConfig['groups']): GroupId[] => GROUP_IDS.filter((id) => groups[id]);

/** Прогоны и всё, что меняет их состояние, идут по одному */
const locked = createLock('redtf-sync');

/** «Android · Chrome»: по этой метке окно подключения называет устройство, менявшее данные последним */
function deviceLabel(userAgent = globalThis.navigator?.userAgent ?? '', native = isNative()): string {
	const system = [['Android', /Android/], ['iPhone', /iPhone|iPad/], ['Windows', /Windows/], ['macOS', /Mac OS/], ['Linux', /Linux/]] as const;
	const browser = [['Edge', /Edg\//], ['Яндекс Браузер', /YaBrowser/], ['Opera', /OPR\//], ['Firefox', /Firefox|FxiOS/], ['Chrome', /Chrome|CriOS/], ['Safari', /Safari/]] as const;
	const find = (list: readonly (readonly [string, RegExp])[]) => list.find(([, re]) => re.test(userAgent))?.[0];
	return [find(system), native ? 'приложение' : find(browser)].filter(Boolean).join(' · ') || 'Неизвестное устройство';
}

/** Согласие действует, пока защита не слабее той, при которой его дали */
export const consentCovers = (consent: Level | null | undefined, p: Level) =>
	!!consent && (p.encrypted || !consent.encrypted) && (p.secrets || !consent.secrets);

class NeedsConsent extends Error {
	constructor() {
		super('Основной сервер не отвечает. Синхронизировать через запасной можно только с вашего согласия');
	}
}

/**
 * Адрес для запросов одной операции. Если до основного не достучаться, этот и следующие идут через запасной, когда
 * `allowed` разрешает. Основной может отказать и посреди дела (мелкие запросы проходят, а передача замирает),
 * поэтому так идёт каждый запрос, а не только первый
 */
function routed(start: Route, allowed: () => boolean | Promise<boolean>) {
	let route = start;
	return {
		get route() {
			return route;
		},
		async call<T>(request: (route: Route) => Promise<T>): Promise<T> {
			try {
				return await request(route);
			} catch (e) {
				if (route !== 'main' || !(e instanceof SyncError) || e.code !== 'network' || !hasMirror()) throw e;
				if (!(await allowed())) throw new NeedsConsent();
				route = 'ru';
				return request(route);
			}
		}
	};
}

/** Сначала основной; запасной — только с согласия, данного при защите не сильнее этой */
const consentedRoute = (...protection: Level[]) => routed('main', () => protection.every((p) => consentCovers(config.value.consent, p)));

/** Согласие на запасной адрес при нынешней защите */
function consentMirror() {
	config.patch({ consent: levelOf(config.value.protection) });
}

/** Сервер не узнаёт токен — хранить его незачем: следующий вход выдаст новый. `true`, если дело в этом */
function dropRejectedToken(e: unknown): boolean {
	if (!(e instanceof SyncError && e.code === 'auth')) return false;
	sourceStorage.removeToken(SYNC_SOURCE_ID);
	return true;
}

function problemOf(e: unknown): Problem | null {
	if (e instanceof SyncStop) {
		if (e.reason === 'session') return null;
		if (e.reason === 'reconnect') return { reason: 'needs-reconnect', message: 'Нужно подключиться заново' };
		return { reason: e.reason, message: MESSAGES[e.reason], ...e.details };
	}
	if (e instanceof NeedsConsent) return { reason: 'consent', message: e.message };
	if (dropRejectedToken(e)) return { reason: 'needs-reconnect', message: errorMessage(e) };
	if (e instanceof SyncCryptoError && e.code === 'key') return { reason: 'password', message: e.message };
	if (!(e instanceof SyncError || e instanceof SyncCryptoError)) console.error('[sync]', e);
	return { reason: 'error', message: errorMessage(e, 'Что-то пошло не так') };
}

async function keysFor(userId: number): Promise<DataKey[]> {
	const { keyId } = config.value.protection;
	if (keyId && key?.id !== keyId) key = (await loadKey(userId)) ?? key;
	return key ? [key] : [];
}

async function keepKey(userId: number, next: DataKey, remember: boolean) {
	key = next;
	if (remember) await saveKey(userId, next);
	else await forgetKey();
}

type RunKind = 'auto' | 'manual' | 'reseal';

/** Названия изменившегося на устройстве: для итога после прогона */
function titlesOf(changed: CycleResult['changed']): string[] {
	const titles: string[] = GROUPS.filter((g) => changed.includes(g.id)).map((g) => g.title);
	return changed.includes('secrets') ? [...titles, 'Токены и ключи'] : titles;
}

/**
 * Записать итог прогона. Прогон по кнопке отмечает время. Всё, о чём просил пользователь (и смена защиты), называет
 * изменившееся и даёт отмену вместо прежней. Отмена действительна, пока база прогона остаётся актуальной
 */
function remember(result: CycleResult, route: Route, kind: RunKind) {
	const previous = { base: base.value, secretsBase: secretsBase.value };
	if (kind !== 'auto' || !undo || !same(previous.base, result.base)) base.value = result.base;
	if (result.secretsBase !== undefined) secretsBase.value = result.secretsBase && { ...result.secretsBase, userId: result.base.userId };
	config.patch({ protection: result.protection, ...(kind === 'manual' && { lastSync: { at: Date.now(), route } }) });
	// Прогон части групп может пройти там, где замер полный, поэтому вопрос о согласии остаётся
	if (kind === 'manual' || problem?.reason !== 'consent') problem = null;
	if (kind === 'auto') return;
	updated = titlesOf(result.changed);
	const revert = result.undo;
	// Вместе с данными возвращается прежняя база: иначе следующий прогон принял бы отмену за удаление и разнёс её.
	// После подключения прежней базы нет, и синхронизация снова ждёт окна подключения
	undo = revert
		? {
				after: result.base,
				apply() {
					revert();
					base.value = previous.base;
					secretsBase.value = previous.secretsBase;
				}
			}
		: null;
}

interface RunOptions {
	kind: RunKind;
	/** Что пользователь меняет в защите: включает шифрование или перенос ключей, меняет фразу */
	change?: Partial<Protection>;
	newKey?: DataKey;
	acceptedRemovals?: readonly Removal[];
	takeSecrets?: boolean;
	statsOnly?: boolean;
}

const ASKS_USER: ProblemReason[] = ['needs-reconnect', 'rollback', 'deleted', 'weaker', 'password', 'mass-delete'];

/** `true` — прогон прошёл. Причина неудачи остаётся в `problem` */
function run({ kind, change, newKey, acceptedRemovals, takeSecrets, statsOnly }: RunOptions): Promise<boolean> {
	return locked(async () => {
		const { enabled, userId, groups, protection } = config.value;
		if (!enabled || !authStorage.isAuthenticated) return false;
		const enabledNow = enabledGroups(groups);
		const automatic: readonly GroupId[] = statsOnly ? ['stats'] : AUTO_GROUPS;
		const selected = kind === 'manual' ? enabledNow : kind === 'auto' ? automatic.filter((id) => groups[id]) : [];
		if (kind === 'auto') {
			if (!selected.length || (problem && ASKS_USER.includes(problem.reason))) return false;
			if (!statsOnly) {
				const at = Date.now();
				// Модуль разности: часы могли перевести назад
				if (Math.abs(at - lastRun.value) < AUTO_INTERVAL_MS) return false;
				lastRun.value = at;
			}
		}
		const generation = authStorage.generation;
		const current = () => authStorage.generation === generation && config.value.enabled && config.value.userId === userId;
		busy = true;
		try {
			const token = syncToken(userId);
			const last = base.value;
			if (!token || !last || last.userId !== userId) throw new SyncStop('reconnect');
			if ((await api.getMe())?.id !== userId) return false;
			const keys = [...(await keysFor(userId)), ...(newKey ? [newKey] : [])];
			const via = consentedRoute(protection, ...(change ? [{ ...protection, ...change }] : []));
			const state = await via.call((route) => getSnapshot(route, token));
			const secrets = secretsBase.value?.userId === userId ? secretsBase.value : undefined;
			const result = await runCycle({
				userId,
				device: deviceLabel(),
				first: state,
				put: (upload) => via.call((route) => putSnapshot(route, token, upload)),
				groups: selected,
				enabled: enabledNow,
				expected: protection,
				change,
				keys,
				base: last,
				secretsBase: secrets,
				secrets: takeSecrets ? 'take' : kind === 'auto' ? 'pass' : 'merge',
				acceptedRemovals,
				onLocalChange: kind === 'auto' ? () => (undo = null) : undefined,
				current
			});
			if (!current()) return false;
			remember(result, via.route, kind);
			return true;
		} catch (e) {
			problem = problemOf(e) ?? problem;
			return false;
		} finally {
			busy = false;
		}
	});
}

/** Синхронизировать всё включённое: кнопка на странице */
const now = (options: Omit<RunOptions, 'kind'> = {}) => {
	lastRun.value = Date.now();
	return run({ kind: 'manual', ...options });
};

/** После явного сброса отправляется только статистика, без ожидания расписания */
async function auto(statsOnly = false): Promise<void> {
	if (!syncAvailable() || (busy && !statsOnly)) return;
	await run({ kind: 'auto', statsOnly });
}

/** Разрешить то, из-за чего синхронизация ждёт: согласие, ослабление защиты или массовое удаление */
async function allow(): Promise<boolean> {
	const waiting = problem;
	if (!waiting) return now();
	if (waiting.reason === 'weaker' && waiting.meta) {
		const { encrypted, secrets, keyId, wraps } = waiting.meta;
		config.patch({ protection: { encrypted, secrets, keyId, wraps } });
		if (!secrets) secretsBase.value = null;
	}
	if (waiting.reason === 'consent') consentMirror();
	problem = null;
	return now({ acceptedRemovals: waiting.removals });
}

/** Открыть данные фразой: её сменили на другом устройстве или на этом не запоминали. Неверная фраза бросает ошибку */
async function unlock(phrase: string, rememberKey: boolean): Promise<boolean> {
	const meta = problem?.meta ?? metaOf(config.value.protection);
	await keepKey(config.value.userId, await openKey(meta, phrase), rememberKey);
	problem = null;
	return now();
}

/** Изменить защиту вместе с новым ключом. Запоминается он, когда сервер уже принял данные */
async function resealWithNewKey(change: Partial<Level>, phrase: string, rememberKey: boolean): Promise<boolean> {
	const { userId } = config.value;
	const created = await createKey(phrase);
	const done = await run({ kind: 'reseal', change: { ...change, keyId: created.key.id, wraps: [created.wrap] }, newKey: created.key });
	if (done) await keepKey(userId, created.key, rememberKey);
	return done;
}

/**
 * Включить или выключить «Шифровать всё» или перенос токенов и ключей; в `change` — только то, что переключили.
 * `phrase` нужна, если защита появляется впервые
 */
async function protect(change: Partial<Level>, phrase: string, rememberKey: boolean): Promise<boolean> {
	if (!config.value.protection.keyId && (change.encrypted || change.secrets)) return resealWithNewKey(change, phrase, rememberKey);
	const done = await run({ kind: 'reseal', change });
	if (done && !config.value.protection.keyId) await forgetKey();
	return done;
}

/** Новая фраза — это и новый ключ данных: запомненный на потерянном устройстве перестаёт подходить */
const changePhrase = (phrase: string, rememberKey: boolean) => resealWithNewKey({}, phrase, rememberKey);

/** Прежнее состояние (другой аккаунт, отключение, потерянная база) не должно влиять на дальнейшее */
function forgetState() {
	base.value = null;
	secretsBase.value = null;
	problem = null;
	undo = null;
	updated = [];
}

/** Отключить это устройство. Данные здесь и на сервере остаются */
async function disconnect(): Promise<void> {
	const token = savedSyncToken();
	if (token) await revokeToken('main', token).catch((e) => console.warn('[sync] Токен не отозван:', e));
	await forgetDevice();
}

/** Забыть на устройстве всё, что связано с подключением */
function forgetDevice(): Promise<void> {
	return locked(async () => {
		sourceStorage.removeToken(SYNC_SOURCE_ID);
		await forgetKey();
		key = undefined;
		forgetState();
		config.value = { ...NEW_CONFIG, userId: config.value.userId };
	});
}

/** Действие на сервере вне прогона: тот же порядок адресов и то же согласие, что у синхронизации */
async function onServer(request: (route: Route, token: string) => Promise<void>): Promise<void> {
	const token = syncToken(config.value.userId);
	if (!token) throw new Error('Нужно подключиться заново');
	const via = consentedRoute(config.value.protection);
	try {
		await via.call((route) => request(route, token));
	} catch (e) {
		let found = problemOf(e);
		// Удаление и «выйти везде» отзывают и свой токен: если ответ потерялся, повтор получит отказ уже после успеха
		if (found?.reason === 'needs-reconnect') {
			found = { ...found, message: `${found.message}. Если перед этим обрывалась связь, действие могло уже выполниться` };
		}
		// Дальше без согласия на запасной адрес или нового входа не пройти: карточка состояния предложит нужное
		if (found?.reason === 'consent' || found?.reason === 'needs-reconnect') problem = found;
		throw new Error(found?.message ?? 'Не получилось');
	}
}

/** Стирает данные на сервере и отключает все устройства. Локальные данные не трогаются */
async function deleteServerData(): Promise<void> {
	await onServer(deleteSnapshot);
	// Удаление уже отозвало токены всех устройств: отзывать свой незачем
	await forgetDevice();
}

/**
 * Выйти на всех устройствах. С шифрованием сначала меняется ключ данных (потерянное устройство могло его запомнить),
 * для этого нужна нынешняя фраза. Бросает ошибку, если не получилось
 */
async function signOutEverywhere(phrase: string, rememberKey: boolean): Promise<void> {
	const { protection } = config.value;
	if (protection.keyId) {
		await openKey(metaOf(protection), phrase);
		if (!(await changePhrase(phrase, rememberKey))) throw new Error(problem?.message ?? 'Не удалось сменить ключ');
	}
	await onServer((route, token) => revokeToken(route, token, true));
	sourceStorage.removeToken(SYNC_SOURCE_ID);
	problem = null;
}

/** Явный выход из аккаунта DTF: токен отзывается и забывается вместе с ключом, выбор и база остаются */
async function logout(): Promise<void> {
	const token = savedSyncToken();
	if (token) void revokeToken('main', token, false, true).catch((e) => console.warn('[sync] Токен не отозван:', e));
	sourceStorage.removeToken(SYNC_SOURCE_ID);
	key = undefined;
	problem = null;
	await forgetKey();
}

// --- Подключение ---

export type Preview = { userId: number; route: Route; state: ServerState } & (
	| { locked: Meta; remote?: undefined }
	| { locked?: undefined; remote: RemoteData }
);

/** Что на сервере у вошедшего пользователя. `locked` — зашифровано, а подходящего ключа нет */
async function preview(route: Route): Promise<Preview> {
	const userId = (await api.getMe())?.id;
	const token = syncToken(userId);
	if (!userId || !token) throw new SyncError('auth', 'Вход не сохранился. Войдите ещё раз');
	let state: ServerState;
	try {
		state = await getSnapshot(route, token);
	} catch (e) {
		dropRejectedToken(e);
		throw e;
	}
	const known = (await loadKey(userId)) ?? key;
	try {
		const remote = await openRemote(state, userId, known ? [known] : []);
		if (known && remote.meta?.keyId === known.id) key = known;
		return { userId, route, state, remote };
	} catch (e) {
		if (e instanceof SyncStop && e.reason === 'password') return { userId, route, state, locked: e.details.meta! };
		throw e;
	}
}

/** Открыть найденное на сервере фразой. Неверная фраза бросает ошибку */
async function unlockPreview(found: Preview, phrase: string, rememberKey: boolean): Promise<Preview> {
	const meta = found.locked!;
	const opened = await openKey(meta, phrase);
	const remote = await openRemote(found.state, found.userId, [opened]);
	await keepKey(found.userId, opened, rememberKey);
	return { userId: found.userId, route: found.route, state: found.state, remote };
}

export interface ConnectPlan {
	userId: number;
	route: Route;
	/** Группы, которых здесь нет, не синхронизируются */
	actions: Partial<Record<GroupId, GroupAction>>;
	/** Защита для пустого сервера; на непустом остаётся серверная */
	create?: Level & { phrase: string; remember: boolean };
	/** Взять токены и ключи с сервера */
	takeSecrets: boolean;
}

/** Окно предлагало заполнить пустой сервер, а там уже чужая запись: выбирать нужно заново, по тому, что лежит */
export class ServerFilled extends Error {
	constructor() {
		super('Пока вы выбирали, на сервере появились данные с другого устройства. Проверьте выбор ещё раз: пока ничего не отправлено');
	}
}

/**
 * Записано с той защитой, что выбрана сейчас, и этим же ключом. Так узнаётся своя запись, ответ на которую потерялся.
 * Открытую от чужой открытой не отличить, но и защиту объединение с ней не меняет
 */
function writtenAs(meta: Meta, create: Level): boolean {
	return meta.encrypted === create.encrypted && meta.secrets === create.secrets && (!meta.keyId || meta.keyId === key?.id);
}

/**
 * Первое подключение по выбору из окна. Бросает ошибку; до успеха синхронизация не включается. `allowMirror` — основной
 * адрес перестал отвечать посреди подключения: окно спрашивает согласие на запасной, и тот же прогон идёт дальше
 */
function connect(plan: ConnectPlan, allowMirror: () => Promise<boolean> = async () => false): Promise<void> {
	return locked(async () => {
		const { userId, actions } = plan;
		const via = routed(plan.route, allowMirror);
		const token = syncToken(userId);
		if (!token) throw new Error('Вход не сохранился. Войдите ещё раз');
		busy = true;
		try {
			const groups = Object.keys(actions) as GroupId[];
			const state = await via.call((route) => getSnapshot(route, token));
			if (plan.create && state.snapshot && !writtenAs(parseMeta(state.snapshot.meta), plan.create)) throw new ServerFilled();
			let change: Protection | undefined;
			if (!state.snapshot) {
				const create = plan.create;
				change = OPEN;
				if (create && (create.encrypted || create.secrets)) {
					const created = await createKey(create.phrase);
					// В памяти ключ нужен сразу: если ответ на отправку потеряется, повтор откроет записанное им
					key = created.key;
					change = { encrypted: create.encrypted, secrets: create.secrets, keyId: created.key.id, wraps: [created.wrap] };
				}
			}
			const generation = authStorage.generation;
			const input: CycleInput = {
				userId,
				device: deviceLabel(),
				first: state,
				put: (upload) => via.call((route) => putSnapshot(route, token, upload)),
				groups,
				enabled: groups,
				expected: OPEN,
				change,
				keys: key ? [key] : [],
				actions,
				secrets: plan.takeSecrets ? 'take' : 'merge',
				current: () => authStorage.generation === generation
			};
			const result = await runCycle(input);
			if (plan.create && key && key.id === result.protection.keyId) await keepKey(userId, key, plan.create.remember);
			const consent = via.route === 'ru' ? levelOf(result.protection) : null;
			forgetState();
			config.value = {
				enabled: true,
				userId,
				groups: Object.fromEntries(groups.map((id) => [id, true])),
				protection: result.protection,
				consent,
				lastSync: null
			};
			remember(result, via.route, 'manual');
			lastRun.value = Date.now();
		} catch (e) {
			dropRejectedToken(e);
			// В окне подключения нужен понятный текст, а не причина остановки
			throw e instanceof SyncStop ? new Error(problemOf(e)?.message ?? 'Подключение прервано') : e;
		} finally {
			busy = false;
		}
	});
}

/**
 * Можно ли после нового входа просто синхронизировать по прежней базе: тот же аккаунт и на сервере есть данные.
 * Так удалённое здесь и там не возвращается, и выбирать группы заново не нужно
 */
const canResume = (found: Preview) =>
	config.value.enabled && config.value.userId === found.userId && base.value?.userId === found.userId && !!found.state.snapshot;

export const sync = {
	get config() {
		return config.value;
	},
	get status(): SyncStatus {
		if (!syncAvailable()) return 'unavailable';
		const { enabled, userId } = config.value;
		if (!enabled) return 'off';
		if (busy) return 'syncing';
		const me = currentUser.value?.id;
		if (!authStorage.isAuthenticated || (me !== undefined && me !== userId)) return 'paused';
		if (!syncToken(userId) || base.value?.userId !== userId) return 'needs-reconnect';
		return problem?.reason ?? 'idle';
	},
	get problem() {
		return problem;
	},
	/** Группы, изменившиеся на этом устройстве при последнем прогоне по кнопке */
	get updated() {
		return updated;
	},
	get canUndo() {
		return !!undo && undo.after === base.value;
	},
	/** Сколько токенов и ключей на сервере отличаются от здешних или отсутствуют здесь */
	get held() {
		return config.value.protection.secrets ? heldCount(secretsBase.value ?? undefined) : 0;
	},
	/** Синхронизируется ли статистика: от этого зависит, на сколько устройств действует сброс */
	get syncsStats() {
		return syncAvailable() && config.value.enabled && !!config.value.groups.stats;
	},

	setGroup(id: GroupId, on: boolean) {
		config.patch({ groups: { ...config.value.groups, [id]: on } });
	},
	now,
	auto: () => auto(),
	flushStats: () => auto(true),
	allow,
	/** Согласие, данное в окне подключения: прогон по прежней базе из него пойдёт и запасным адресом */
	consentMirror,
	unlock,
	protect,
	changePhrase,
	takeSecrets: () => now({ takeSecrets: true }),
	/** Вернуть на устройстве то, что изменил последний прогон по кнопке */
	undo() {
		if (undo && undo.after === base.value) undo.apply();
		undo = null;
		updated = [];
	},
	disconnect,
	deleteServerData,
	signOutEverywhere,
	logout,
	preview,
	unlockPreview,
	canResume,
	connect
};
