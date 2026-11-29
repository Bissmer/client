/*
 * Запросы к серверу синхронизации. Адреса берутся только из сборки; токен синхронизации уходит только на них.
 * Крупный снимок идёт частями в обе стороны, на обоих адресах одинаково. Контракт — README репозитория reDTF-sync.
 */
import { SYNC_SOURCE_ID, type SourceState } from '$lib/api/sources/types';
import { isObject } from '$lib/isObject';
import { isSecureUrl } from '$lib/secureUrl';
import { sourceStorage } from '$lib/storage/sources.svelte';
import { sha256Hex, type Meta } from './crypto';

/** `ru` — запасной адрес (шлюз Яндекса). Он видит токен и тела запросов, поэтому идёт только с согласия пользователя */
export type Route = 'main' | 'ru';

/** Адрес из сборки или `''`. Без основного адреса синхронизации в приложении нет */
export function syncUrl(route: Route): string {
	const url = route === 'main' ? import.meta.env.VITE_SYNC_URL : import.meta.env.VITE_SYNC_URL_RU;
	return typeof url === 'string' && isSecureUrl(url) ? url.replace(/\/+$/, '') : '';
}

export const syncAvailable = () => !!syncUrl('main');
export const hasMirror = () => !!syncUrl('ru');
/** Имя сервера для текста на странице: у форка своё */
export const syncHost = () => (syncAvailable() ? new URL(syncUrl('main')).host : '');

/** Встроенный «источник» для re:connect. В список источников не устанавливается, разрешений у него нет */
export function syncSource(route: Route): SourceState {
	return {
		manifestUrl: '',
		enabled: true,
		isBuiltin: true,
		grantedPermissions: [],
		addedAt: 0,
		lastUpdated: 0,
		manifest: {
			manifestVersion: 1,
			id: SYNC_SOURCE_ID,
			name: 'Синхронизация reDTF',
			description: '',
			version: '1.0.0',
			author: { name: 'reDTF' },
			api: { baseUrl: syncUrl(route) },
			auth: {
				type: 'bio_verification',
				bioVerification: {
					challengeEndpoint: '/auth/challenge',
					challengeMethod: 'POST',
					verifyEndpoint: '/auth/verify',
					verifyMethod: 'POST',
					tokenHeader: 'Authorization',
					tokenPrefix: 'Bearer '
				}
			},
			permissions: [],
			endpoints: {},
			responseFormat: 'redtf-native',
			responseMapping: null
		}
	};
}

/** Токен один на оба адреса: выдан он основным или запасным, оба из этой сборки */
const saved = () => sourceStorage.syncToken([syncUrl('main'), syncUrl('ru')]);

/** Сохранённый токен, чей бы он ни был: только чтобы его отозвать */
export const savedSyncToken = () => saved()?.token;

/** Токен этого аккаунта DTF. С чужим запросы ушли бы в синхронизацию другого аккаунта */
export function syncToken(userId: number | undefined): string | undefined {
	const found = saved();
	return userId && found?.userId === userId ? found.token : undefined;
}

/**
 * - `network` — до сервера не достучаться: единственный случай, когда уместен запасной адрес;
 * - `auth` — токен отозван или просрочен, нужен новый вход;
 * - `rate`, `too-large`, `server` — ответ сервера, повтор через другой адрес не поможет.
 */
export type SyncErrorCode = 'network' | 'auth' | 'rate' | 'too-large' | 'server';

export class SyncError extends Error {
	constructor(
		readonly code: SyncErrorCode,
		message: string
	) {
		super(message);
		this.name = 'SyncError';
	}
}

/** Снимок так, как он лежит на сервере. `meta` и блоки ещё не проверены */
export interface ServerSnapshot {
	meta: unknown;
	data: string;
	secrets?: string;
	device: string | null;
	updatedAt: number;
}

/** `snapshot: null` — на сервере пусто. `rev` есть всегда: с него и пишут */
export interface ServerState {
	rev: number;
	snapshot: ServerSnapshot | null;
}

const TIMEOUT_MS = 20_000;
const HEALTH_TIMEOUT_MS = 8000;

/** Тело с данными снимка, запроса и ответа, не больше этого вместе с JSON-обвязкой. То же число на сервере */
export const PART_BYTES = 12 * 1024;
/** Место в теле части под всё, кроме самого куска */
const PART_ENVELOPE = 256;
/** Больше сервер не примет: такое и отправлять не стоит */
const MAX_UPLOAD_BYTES = 1024 * 1024;
/** Столько частей клиент согласен скачать: самый большой снимок сервера — около ста */
const MAX_DOWNLOAD_PARTS = 256;
const PARALLEL = 3;
/** На один запрос части; всего с повтором — столько же, сколько на обычный запрос */
const PART_TIMEOUT_MS = 10_000;
const PART_ATTEMPTS = 2;
/** Сколько раз начинать скачивание заново, если снимок меняется, пока идут части */
const DOWNLOAD_ATTEMPTS = 3;

const broken = () => new SyncError('server', 'Сервер синхронизации прислал непонятный ответ. Попробуйте позже');

function parseObject(text: string): Record<string, unknown> {
	try {
		const json: unknown = JSON.parse(text);
		return isObject(json) ? json : {};
	} catch {
		return {};
	}
}

interface RequestOptions {
	/** `X-Sync-Part` у `GET /snapshot`: `0` — клиент понимает части, дальше — какую из них прислать */
	part?: string;
	timeout?: number;
	keepalive?: boolean;
}

async function request(route: Route, method: string, path: string, token: string, body?: unknown, { part, timeout = TIMEOUT_MS, keepalive = false }: RequestOptions = {}) {
	let status: number;
	let text: string;
	try {
		const response = await fetch(syncUrl(route) + path, {
			method,
			headers: {
				Authorization: `Bearer ${token}`,
				...(body !== undefined && { 'Content-Type': 'application/json' }),
				...(part !== undefined && { 'X-Sync-Part': part })
			},
			...(body !== undefined && { body: JSON.stringify(body) }),
			// Токен не должен уйти по переадресации на другой сервер, а старый снимок — прийти из кэша
			redirect: 'error',
			cache: 'no-store',
			credentials: 'omit',
			keepalive,
			signal: AbortSignal.timeout(timeout)
		});
		status = response.status;
		// Соединение может замереть и посреди тела ответа: это та же недоступная сеть, а не «непонятный ответ»
		text = await response.text();
	} catch {
		throw new SyncError('network', 'Не удалось связаться с сервером синхронизации. Проверьте интернет');
	}
	return { status, json: parseObject(text) };
}

/** Запрос одной части: свой тайм-аут и повтор при сетевой ошибке или сбое сервера, пока вся передача ещё нужна */
async function partRequest(route: Route, method: 'GET' | 'PUT', token: string, body: unknown, part: string | undefined, wanted: () => boolean) {
	for (let attempt = 1; ; attempt++) {
		const last = () => attempt >= PART_ATTEMPTS || !wanted();
		try {
			const result = await request(route, method, '/snapshot', token, body, { part, timeout: PART_TIMEOUT_MS });
			if (result.status < 500 || last()) return result;
		} catch (e) {
			if (last()) throw e;
		}
	}
}

/** Номера от `from` до `to`, не больше `PARALLEL` разом. После первой неудачи новые части и повторы не начинаются */
async function inParallel(from: number, to: number, job: (index: number, wanted: () => boolean) => Promise<void>) {
	let next = from;
	let failed = false;
	const worker = async () => {
		while (!failed && next < to) {
			try {
				await job(next++, () => !failed);
			} catch (e) {
				failed = true;
				throw e;
			}
		}
	};
	await Promise.all(Array.from({ length: Math.min(PARALLEL, to - from) }, worker));
}

/** Всё не из ASCII — как `\uXXXX`. Для JSON это тот же текст, зато символы равны байтам и резать можно где угодно */
const asciiJson = (text: string) => text.replace(/[\u0080-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);

/** Куски ASCII-JSON, каждый из которых даже с экранированием внутри строки JSON занимает не больше `room` байт */
function splitParts(text: string, room: number): string[] {
	const parts: string[] = [];
	for (let at = 0; at < text.length; ) {
		let chunk = text.slice(at, at + room);
		// Каждый убранный символ уменьшает закодированную длину хотя бы на 1. Но когда экранируется почти всё, вычитание
		// убрало бы кусок целиком, и цикл не двигался бы (в `meta` есть записи ключа с сервера). Половина room помещается
		// всегда: печатный ASCII в строке JSON — не больше двух байт на символ
		const over = JSON.stringify(chunk).length - 2 - room;
		if (over > 0) chunk = chunk.slice(0, Math.max(room >> 1, chunk.length - over));
		parts.push(chunk);
		at += chunk.length;
	}
	return parts;
}

function fail(status: number, json: Record<string, unknown>): SyncError {
	if (status === 401) return new SyncError('auth', 'Сервер больше не узнаёт это устройство. Войдите ещё раз');
	// У предела незавершённых отправок своё объяснение: там ждать не минуту
	if (status === 429 && json.error !== 'upload_limit') return new SyncError('rate', 'Слишком много запросов. Попробуйте через минуту');
	if (status === 413) return new SyncError('too-large', 'Данных больше, чем принимает сервер. Выключите самую большую группу, например журнал прочитанного');
	// Объяснение сервера понятнее кода. Чужой текст — не длиннее строки-двух
	const message = typeof json.message === 'string' ? json.message.slice(0, 200) : `код ответа ${status}`;
	return new SyncError('server', `Сервер синхронизации ответил ошибкой: ${message}`);
}

const isRev = (rev: unknown): rev is number => Number.isSafeInteger(rev) && (rev as number) >= 0;

function parseSnapshot(raw: unknown): ServerSnapshot {
	if (!isObject(raw) || typeof raw.data !== 'string' || (raw.secrets !== undefined && typeof raw.secrets !== 'string')) throw broken();
	return {
		meta: raw.meta,
		data: raw.data,
		...(typeof raw.secrets === 'string' && { secrets: raw.secrets }),
		device: typeof raw.device === 'string' ? raw.device.slice(0, 64) : null,
		updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : 0
	};
}

/** Достижим ли адрес: до входа, чтобы знать, через какой входить. Запрос без токена */
export async function reachable(route: Route): Promise<boolean> {
	try {
		const response = await fetch(`${syncUrl(route)}/health`, { redirect: 'error', cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS) });
		return response.ok;
	} catch {
		return false;
	}
}

/**
 * Один заход за снимком. Крупный приходит частями одной версии; склеенное сверяется с хэшем и разбирается целиком.
 * `null` — снимок сменился, пока скачивались части: начинать заново, куски разных версий не складываются
 */
async function download(route: Route, token: string): Promise<ServerState | null> {
	const { status, json } = await partRequest(route, 'GET', token, undefined, '0', () => true);
	if (status === 404 && json.error === 'empty' && isRev(json.rev)) return { rev: json.rev, snapshot: null };
	if (status !== 200) throw fail(status, json);
	const { rev, parts, sha256, chunk } = json;
	if (!isRev(rev)) throw broken();
	// Помещается в одну часть — пришёл целиком, обычным ответом
	if (chunk === undefined) return { rev, snapshot: parseSnapshot(json) };
	if (typeof chunk !== 'string' || !isRev(parts) || parts < 1 || parts > MAX_DOWNLOAD_PARTS) throw broken();

	const chunks = [chunk];
	let changed = false;
	try {
		await inParallel(1, parts, async (index, wanted) => {
			const next = await partRequest(route, 'GET', token, undefined, `${index}@${rev}`, wanted);
			if (next.status === 409 && next.json.error === 'changed') {
				changed = true;
				throw broken();
			}
			if (next.status !== 200) throw fail(next.status, next.json);
			if (next.json.rev !== rev || next.json.index !== index || typeof next.json.chunk !== 'string') throw broken();
			chunks[index] = next.json.chunk;
		});
	} catch (e) {
		if (changed) return null;
		throw e;
	}
	const text = chunks.join('');
	if ((await sha256Hex(text)) !== sha256) throw broken();
	const whole = parseObject(text);
	if (whole.rev !== rev) throw broken();
	return { rev, snapshot: parseSnapshot(whole) };
}

export async function getSnapshot(route: Route, token: string): Promise<ServerState> {
	for (let attempt = 1; attempt <= DOWNLOAD_ATTEMPTS; attempt++) {
		const state = await download(route, token);
		if (state) return state;
	}
	throw new SyncError('server', 'Данные прямо сейчас меняются на другом устройстве. Попробуйте чуть позже');
}

export interface Upload {
	baseRev: number;
	device: string;
	meta: Meta;
	data: string;
	secrets?: string;
}

export type PutResult = { saved: true } | ({ saved: false } & ServerState);

/** Отправляет тело частями и возвращает тело сборки. До сборки снимок на сервере не меняется */
async function sendParts(route: Route, token: string, body: string) {
	const text = asciiJson(body);
	if (text.length > MAX_UPLOAD_BYTES) throw fail(413, {});
	const chunks = splitParts(text, PART_BYTES - PART_ENVELOPE);
	// Хэш всего тела: по нему сервер сверяет сборку, а повтор того же тела (и другим адресом) пишет поверх своих же частей
	const upload = await sha256Hex(text);
	await inParallel(0, chunks.length, async (index, wanted) => {
		const part = { upload, index, parts: chunks.length, chunk: chunks[index] };
		const { status, json } = await partRequest(route, 'PUT', token, part, undefined, wanted);
		if (status !== 204) throw fail(status, json);
	});
	return { upload, parts: chunks.length };
}

/**
 * Не помещающийся в одну часть снимок идёт частями. Принятая запись получает ровно `baseRev + 1`: под этот номер
 * данные и зашифрованы. Запись и сборка не повторяются: если ответ потерялся, повтор получит конфликт
 */
export async function putSnapshot(route: Route, token: string, upload: Upload): Promise<PutResult> {
	const body = JSON.stringify(upload);
	const fits = new TextEncoder().encode(body).length <= PART_BYTES;
	const { status, json } = await request(route, 'PUT', '/snapshot', token, fits ? upload : await sendParts(route, token, body));
	// Самого снимка в конфликте нет: он забирается отдельно, при нужде частями
	if (status === 409 && json.error === 'conflict') return { saved: false, ...(await getSnapshot(route, token)) };
	if (status !== 200) throw fail(status, json);
	// Номер входит в то, чем зашифрованы данные: с другим их не открыть
	if (json.rev !== upload.baseRev + 1) throw broken();
	return { saved: true };
}

/** Стирает данные на сервере и отзывает токены всех устройств */
export async function deleteSnapshot(route: Route, token: string): Promise<void> {
	const { status, json } = await request(route, 'DELETE', '/snapshot', token);
	if (status !== 204) throw fail(status, json);
}

/** `all` — отозвать токены всех устройств. `keepalive` — запрос переживёт закрытие страницы */
export async function revokeToken(route: Route, token: string, all = false, keepalive = false): Promise<void> {
	const { status, json } = await request(route, 'POST', '/auth/revoke', token, { all }, { keepalive });
	if (status !== 204) throw fail(status, json);
}
