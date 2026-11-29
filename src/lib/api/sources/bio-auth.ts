import { api } from '../index.svelte';
import { ApiError } from '../errors';
import { createLock } from '$lib/createLock';
import { sourceStorage } from '$lib/storage/sources.svelte';
import { authStorage } from '$lib/storage/auth.svelte';
import { originOf } from '$lib/secureUrl';
import { resolveSourceUrl, SYNC_SOURCE_ID } from './types';
import type { SourceState } from './types';

export const BIO_CLEANUP_TTL_MS = 10 * 60000; // 10 minutes
export const BIO_VERIFY_MAX_ATTEMPTS = 5;
export const BIO_VERIFY_RETRY_DELAY_MS = 10000;
/** Пауза перед повторным чтением профиля, если кода в нём не нашлось */
const BIO_RECHECK_DELAY_MS = 3000;

const BIO_CODE_RE = /^[A-Za-z0-9:_-]{6,64}$/;

const SYNC_CODE_PREFIX = 'redtf-sync-';

/** Сервер, выдающий и проверяющий код, не ответил вовсе: это сеть, а не отказ. Окну это повод предложить другой адрес */
export class BioNetworkError extends Error {}

const NO_ANSWER = 'Не удалось начать проверку: сервер не отвечает. Проверьте интернет и попробуйте снова.';

/** Тело ответа не JSON — `fallback`; оборвалось или замерло посреди передачи — ошибка идёт дальше */
const readJson = (res: Response, fallback: unknown) =>
	res.json().catch((e) => {
		if (e instanceof SyntaxError) return fallback;
		throw e;
	});

/** Ответы verify, после которых повтор бесполезен: этот код или секрет сервер уже не примет */
const FINAL_VERIFY_ERRORS: Record<string, string> = {
	bad_secret: 'Сервер не принял эту проверку. Нужен новый код.',
	expired: 'Код устарел. Нужен новый.',
	too_many_attempts: 'Этот код проверяли слишком много раз. Нужен новый.'
};

/** Отмена прерывает паузу: пока идёт проверка, замок занят, и очистка «О себе» ждёт её конца */
const sleep = (ms: number, signal?: AbortSignal) =>
	new Promise<void>((resolve) => {
		if (signal?.aborted) return resolve();
		const done = () => {
			clearTimeout(timer);
			signal?.removeEventListener('abort', done);
			resolve();
		};
		const timer = setTimeout(done, ms);
		signal?.addEventListener('abort', done);
	});

/**
 * Чтение и запись «О себе» и записи о проверке идут по одному, в том числе между вкладками. Проверка держит замок
 * от записи кода до конца повторов verify: очистка (отмена, запуск другой вкладки, новая проверка) ждёт её, а не
 * читает профиль до записи кода и не убирает код из-под идущей проверки
 */
const withBioLock = createLock('redtf:bio-verification');

/** Свежий профиль: getMe склеивает вызовы в полёте и может отдать профиль, прочитанный до записи кода */
async function readProfile() {
	const { id, description } = await api.getAccountSettings();
	if (!id) throw new Error('DTF не отдал ваш профиль');
	return { id, description: description || '' };
}

// Секрет из challenge: без него код из публичного «О себе» не годится для verify.
// Живёт только в памяти вкладки (не в хранилище, не в профиле, не в логах); после перезагрузки его нет
let pendingSecret: { code: string; secret: string } | null = null;

/** Забывает проверку с этим кодом, если её уже не сменила новая */
function forgetPending(code: string) {
	if (sourceStorage.pendingBioCleanup?.code === code) sourceStorage.pendingBioCleanup = null;
	if (pendingSecret?.code === code) pendingSecret = null;
}

/** Допустимый код подтверждения: короткий токен без пробелов, URL, переносов и спецсимволов */
export function isValidBioCode(code: unknown): code is string {
	return typeof code === 'string' && BIO_CODE_RE.test(code);
}

function escapeRegExp(string: string) {
	return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function getBioInjection(code: string): string {
	if (!isValidBioCode(code)) {
		throw new Error('Источник вернул некорректный код подтверждения');
	}
	return `\n\n[${code}]\nЭто токен авторизации re:connect (reDTF).\nУдалите его, если он не удалился автоматически.`;
}

/**
 * Этап входа для окна: только то, что происходит на самом деле.
 * - `adding` — готовим код и записываем его в «О себе»;
 * - `checking` — ушёл запрос проверки, код уже в профиле;
 * - `waiting` — пауза перед следующей попыткой;
 * - `removing` — вход подтверждён, убираем код. При неудачной проверке не сообщается: она не пройдена
 */
export type BioStage = 'adding' | 'checking' | 'waiting' | 'removing';

async function start(source: SourceState, signal?: AbortSignal): Promise<void> {
	if (source.manifest.auth.type !== 'bio_verification' || !source.manifest.auth.bioVerification) {
		throw new Error('Этот источник не поддерживает вход через «О себе»');
	}

	// Wait for any previous pending cleanup to finish
	if (sourceStorage.pendingBioCleanup) {
		await cleanup();
		const left = sourceStorage.pendingBioCleanup;
		// Код, которого не видно в профиле, новому входу не мешает: убирать нечего
		if (left?.unseen) forgetPending(left.code);
		else if (left) {
			throw new Error('От прошлого входа в «О себе» мог остаться код, и убрать его не получилось. Удалите его вручную или попробуйте позже.');
		}
	}

	const session = authStorage.session;
	if (!session || !authStorage.dtfToken) {
		throw new Error('Вы не вошли в DTF. Войдите и попробуйте снова.');
	}

	let me;
	try {
		me = await readProfile();
	} catch (e: any) {
		throw new Error('Не удалось открыть ваш профиль DTF: ' + e.message);
	}

	const dtfUserId = me.id;
	const originalBio = me.description;

	const bioAuth = source.manifest.auth.bioVerification;
	const challengeUrl = resolveSourceUrl(source.manifest.api.baseUrl, bioAuth.challengeEndpoint);

	const headers = new Headers(source.manifest.api.defaultHeaders || {});
	const init: RequestInit = {
		method: bioAuth.challengeMethod,
		headers,
		signal: AbortSignal.timeout(5000)
	};

	if (bioAuth.challengeMethod === 'POST') {
		init.body = JSON.stringify({ dtfUserId });
		headers.set('Content-Type', 'application/json');
	}

	const urlStr = bioAuth.challengeMethod === 'GET'
		? (() => { const u = new URL(challengeUrl); u.searchParams.set('dtfUserId', dtfUserId.toString()); return u.toString(); })()
		: challengeUrl;

	let res: Response;
	try {
		res = await fetch(urlStr, init);
	} catch {
		// Сообщения браузера о сети и тайм-ауте английские и пользователю ничего не говорят
		throw new BioNetworkError(NO_ANSWER);
	}
	if (!res.ok) {
		// Объяснение сервера понятнее кода ответа, например при лимите запросов. Чужой текст — не длиннее строки-двух
		const { message } = (await res.json().catch(() => null)) ?? {};
		throw new Error('Не удалось начать проверку: ' + (typeof message === 'string' && message ? message.slice(0, 200) : `сервер ответил ошибкой ${res.status}`));
	}
	// Не JSON — то же, что негодный код: проверка ниже его не пропустит
	const challengeResponse = await readJson(res, null).catch(() => {
		throw new BioNetworkError(NO_ANSWER);
	});

	const code = challengeResponse?.code;
	if (!isValidBioCode(code)) throw new Error('Сервер прислал неподходящий код, поэтому вход остановлен.');
	// Иначе сторонний источник мог бы взять код у сервера синхронизации, выдать за свой и получить её токен
	if (source.manifest.id !== SYNC_SOURCE_ID && code.toLowerCase().startsWith(SYNC_CODE_PREFIX)) {
		throw new Error('Источник прислал код синхронизации reDTF. С ним он получил бы доступ к вашим синхронизируемым данным, поэтому вход остановлен.');
	}
	// Старые серверы секрет не выдают: с ними проверка идёт как раньше
	const secret = typeof challengeResponse.secret === 'string' && challengeResponse.secret ? challengeResponse.secret : undefined;

	if (signal?.aborted) {
		throw new Error('Вход отменён');
	}

	pendingSecret = secret ? { code, secret } : null;
	// Save to local storage
	sourceStorage.pendingBioCleanup = {
		originalBio,
		sourceId: source.manifest.id,
		code,
		timestamp: Date.now(),
		dtfUserId,
		hasSecret: !!secret,
		origin: originOf(source.manifest.api.baseUrl)
	};

	// Сервер синхронизации ищет только [код]. Оставляем место для собственного описания пользователя.
	const bioAddition = source.manifest.id === SYNC_SOURCE_ID
		? `${originalBio ? ' ' : ''}[${code}]`
		: getBioInjection(code);
	const newBio = originalBio + bioAddition;

	try {
		await api.updateBio(newBio, dtfUserId);
	} catch (e) {
		const message = e instanceof Error ? e.message : 'Неизвестная ошибка';
		// При сетевом сбое DTF мог успеть записать код. Очищаем запись только при явном отказе.
		if (e instanceof ApiError && (e.status === 422 || e.status === 400)) {
			forgetPending(code);
			throw new Error(`DTF не сохранил «О себе»: ${message}. Проверьте, хватает ли там места для кода.`);
		}
		throw new Error(`Не удалось добавить код в «О себе»: ${message}`);
	}
}

/**
 * Можно ли продолжить начатую проверку источника, а не начинать заново: тот же пользователь DTF
 * и секрет не потерян. Сервер без секрета (hasSecret: false) после перезагрузки продолжает как раньше
 */
export async function canResumeBioVerification(sourceId: string): Promise<boolean> {
	const cleanup = sourceStorage.pendingBioCleanup;
	// После очистки, не нашедшей код, проверять нечего: нужен новый
	if (!cleanup || cleanup.sourceId !== sourceId || cleanup.unseen) return false;
	if (cleanup.hasSecret && pendingSecret?.code !== cleanup.code) return false;
	try {
		const me = await api.getMe();
		return !!(me && me.id === cleanup.dtfUserId);
	} catch {
		return false;
	}
}

/** Убирает из «О себе» код висящей проверки (используется в +layout.svelte); без force — только просроченный */
export function cleanupHangingBio(force: boolean = false): Promise<void> {
	return withBioLock(async () => {
		const record = sourceStorage.pendingBioCleanup;
		if (record && (force || Date.now() - record.timestamp > BIO_CLEANUP_TTL_MS)) await cleanup();
	});
}

function markUnseen(code: string, unseen: boolean) {
	const record = sourceStorage.pendingBioCleanup;
	if (record?.code === code && !!record.unseen !== unseen) sourceStorage.pendingBioCleanup = { ...record, unseen };
}

/** Очистка под уже взятым замком. Запись снимает, только когда код убран, срок записи вышел или профиль чужой */
async function cleanup(): Promise<void> {
	const record = sourceStorage.pendingBioCleanup;
	if (!record) return;
	try {
		markUnseen(record.code, false);
		let me = await readProfile();
		// Профиль другого пользователя менять нельзя, но запись снимаем, чтобы не запереть нынешнего
		if (me.id === record.dtfUserId && isValidBioCode(record.code)) {
			const marker = `\\[${escapeRegExp(record.code)}\\]`;
			// Длинная форма могла остаться после обновления со старой версии клиента.
			const full = `(?:\\n\\n)?${marker}\\s*Это токен авторизации re:connect \\(reDTF\\)\\.\\s*Удалите его, если он не удалился автоматически\\.`;
			const injection = new RegExp(record.sourceId === SYNC_SOURCE_ID ? `${full}| ?${marker}` : full);
			if (!injection.test(me.description)) {
				// ponytail: один повтор покрывает обычное отставание REST DTF (у комментариев замеряли до 1,5 с)
				await sleep(BIO_RECHECK_DELAY_MS);
				me = await readProfile();
			}
			if (me.id === record.dtfUserId) {
				if (injection.test(me.description)) {
					await api.updateBio(me.description.replace(injection, ''), record.dtfUserId);
				} else if (Date.now() - record.timestamp <= BIO_CLEANUP_TTL_MS) {
					// Код записывали, но его не видно: профиль мог отстать. До конца срока запись остаётся и проверяется снова
					markUnseen(record.code, true);
					return;
				}
			}
		}
		forgetPending(record.code);
	} catch {
		// Повторится при следующем запуске или новой проверке
	}
}

interface BioRun {
	signal?: AbortSignal;
	/** Перед каждой попыткой verify; `true` прерывает проверку */
	onProgress?: (attempt: number, max: number) => boolean;
	/** Смена этапа: только для показа, на ход проверки не влияет */
	onStage?: (stage: BioStage) => void;
}

/**
 * Вход: начатую проверку продолжает, если это возможно, иначе начинает заново. Всё идёт под одним замком: освободись
 * он между записью кода и verify, очистка при запуске другой вкладки убрала бы только что записанный код
 */
export function runBioVerification(source: SourceState, { signal, onProgress, onStage }: BioRun = {}): Promise<void> {
	return withBioLock(async () => {
		if (!(await canResumeBioVerification(source.manifest.id))) {
			onStage?.('adding');
			await start(source, signal);
		}
		await verify(source, onProgress, signal, onStage);
	});
}

async function verify(source: SourceState, onProgress?: BioRun['onProgress'], signal?: AbortSignal, onStage?: BioRun['onStage']): Promise<void> {
	const record = sourceStorage.pendingBioCleanup;
	if (!record) throw new Error('Проверку нужно начать заново.');
	if (record.sourceId !== source.manifest.id) throw new Error('Уже идёт вход для другого источника. Начните заново.');
	if (Date.now() - record.timestamp > BIO_CLEANUP_TTL_MS) {
		await cleanup();
		throw new Error(FINAL_VERIFY_ERRORS.expired);
	}

	const bioAuth = source.manifest.auth.bioVerification;
	if (!bioAuth) throw new Error('Этот источник не поддерживает вход через «О себе»');
	// Адрес источника может смениться, пока идёт проверка (обновление манифеста, копия, синхронизация).
	// Кто получит код и секрет, тот и получит токен аккаунта
	if (record.origin !== undefined && record.origin !== originOf(source.manifest.api.baseUrl)) {
		await cleanup();
		throw new Error('Адрес источника сменился во время проверки. Начните заново.');
	}

	const verifyUrl = resolveSourceUrl(source.manifest.api.baseUrl, bioAuth.verifyEndpoint);
	const secret = pendingSecret?.code === record.code ? pendingSecret.secret : undefined;
	/** Хоть раз пришёл ответ целиком */
	let answered = false;

	for (let attempt = 1; attempt <= BIO_VERIFY_MAX_ATTEMPTS; attempt++) {
		if (signal?.aborted || onProgress?.(attempt, BIO_VERIFY_MAX_ATTEMPTS)) throw new Error('Вход прерван');
		onStage?.('checking');
		const headers = new Headers(source.manifest.api.defaultHeaders || {});
		const init: RequestInit = {
			method: bioAuth.verifyMethod,
			headers,
			signal: AbortSignal.timeout(5000),
			// Секрет не должен уйти по переадресации на другой сервер
			...(secret && { redirect: 'error' as const })
		};

		if (bioAuth.verifyMethod === 'POST') {
			init.body = JSON.stringify({
				dtfUserId: record.dtfUserId,
				code: record.code,
				secret
			});
			headers.set('Content-Type', 'application/json');
		}

		const urlStr = bioAuth.verifyMethod === 'GET'
			? (() => {
				const u = new URL(verifyUrl);
				u.searchParams.set('dtfUserId', record.dtfUserId.toString());
				u.searchParams.set('code', record.code);
				if (secret) u.searchParams.set('secret', secret);
				return u.toString();
			})()
			: verifyUrl;

		let res: Response | undefined;
		let data: any = {};
		try {
			res = await fetch(urlStr, init);
			data = await readJson(res, {});
			answered = true;
		} catch {
			// Сетевая ошибка, продолжаем ретраи
		}

		if (res?.ok && data?.token) {
			// Успешная авторизация
			let expiresAt: number | undefined;
			if (data.expiresAt) {
				const parsed = typeof data.expiresAt === 'number'
					? data.expiresAt
					: new Date(data.expiresAt).getTime();
				if (!Number.isNaN(parsed)) expiresAt = parsed;
			}

			sourceStorage.setToken(source, data.token, expiresAt, record.dtfUserId);
			onStage?.('removing');
			await cleanup();
			return;
		}

		// Прерываемся только на однозначно окончательных кодах. Прочие ответы (кода в профиле пока нет, лимиты,
		// коды старых серверов) повторяем
		const final = res && !res.ok && typeof data?.error === 'string' ? FINAL_VERIFY_ERRORS[data.error] : undefined;
		if (final) {
			await cleanup();
			throw new Error(final);
		}

		if (attempt < BIO_VERIFY_MAX_ATTEMPTS) {
			onStage?.('waiting');
			await sleep(BIO_VERIFY_RETRY_DELAY_MS, signal);
		}
	}

	throw new (answered ? Error : BioNetworkError)('Сервер так и не подтвердил код. Попробуйте ещё раз.');
}
