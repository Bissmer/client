/*
 * Сжатие и шифрование снимка синхронизации и файла резервной копии. Только встроенное: WebCrypto,
 * CompressionStream и base64 из atob/btoa, чтобы одинаково работать в браузере, WebView и Node.
 *
 * Содержимое шифруется случайным ключом данных (AES-GCM 256). Сам ключ хранится в `meta.wraps` закрытым
 * ключом из пароля (PBKDF2-SHA-256); пасскей позже добавит запись своего вида. Всё, что пришло извне
 * (`meta`, блоки), — недоверенный ввод и проверяется строго.
 */

import { isObject } from '$lib/isObject';

export const FORMAT_VERSION = 1;
export const MIN_PASSWORD_LENGTH = 10;
/** Больше этого не распаковываем и не упаковываем: защита от бомбы распаковки */
export const MAX_BYTES = 8 * 1024 * 1024;

const ITERATIONS = 600_000;
// Верхняя граница не даёт подвесить вкладку подменённым `iterations`
const MAX_ITERATIONS = 5_000_000;
const SALT_BYTES = 16;
const IV_BYTES = 12;
const KEY_BYTES = 32;
const TAG_BYTES = 16;

export interface PasswordWrap {
	type: 'password';
	salt: string;
	iterations: number;
	iv: string;
	/** Ключ данных, зашифрованный ключом из пароля */
	key: string;
}

/** Запись незнакомого вида (из более новой версии) сохраняется как есть и не мешает открыть ключ паролем */
export type Wrap = PasswordWrap | { type: string; [field: string]: unknown };

export interface Meta {
	formatVersion: typeof FORMAT_VERSION;
	encrypted: boolean;
	secrets: boolean;
	/** Есть вместе с `wraps`, когда зашифровано хоть что-то. По нему видно, что ключ сменили на другом устройстве */
	keyId?: string;
	wraps?: Wrap[];
}

/** Ключ данных. `key` неизвлекаемый: его можно положить в IndexedDB, но нельзя выгрузить */
export interface DataKey {
	id: string;
	key: CryptoKey;
}

/** Где лежит блок: снимок на сервере (под тем `rev`, который должен получиться) или файл копии */
export type Place = 'backup' | { userId: number; rev: number };

/** Блок секретов привязан к открытому `data` снимка (у файла — к `JSON.stringify(keys)` или `data`) */
export type Context = { meta: Meta; place: Place } & ({ block: 'data' } | { block: 'secrets'; data: string });

/**
 * - `password` — неверная кодовая фраза (или подменена сама запись ключа: AES-GCM их не различает);
 * - `key` — блок зашифрован другим ключом данных: скорее всего, фразу сменили на другом устройстве;
 * - `corrupt` — данные повреждены, подменены или взяты из другого снимка (это тоже не различить);
 * - `too-large` — больше `MAX_BYTES` после распаковки;
 * - `unsupported` — формат из более новой версии или нет знакомого способа открыть ключ;
 * - `weak-password` — новый пароль короче `MIN_PASSWORD_LENGTH`.
 */
export type CryptoErrorCode = 'password' | 'key' | 'corrupt' | 'too-large' | 'unsupported' | 'weak-password';

const MESSAGES: Record<CryptoErrorCode, string> = {
	password: 'Неверная кодовая фраза',
	key: 'Данные зашифрованы другим ключом: возможно, кодовую фразу сменили на другом устройстве. Введите нынешнюю',
	corrupt: 'Данные повреждены или подменены',
	'too-large': 'Данные слишком большие',
	unsupported: 'Данные из более новой версии приложения: обновите reDTF',
	'weak-password': `Кодовая фраза должна быть не короче ${MIN_PASSWORD_LENGTH} символов`
};

export class SyncCryptoError extends Error {
	constructor(readonly code: CryptoErrorCode) {
		super(MESSAGES[code]);
		this.name = 'SyncCryptoError';
	}
}

const fail = (code: CryptoErrorCode) => new SyncCryptoError(code);
const subtle = () => globalThis.crypto.subtle;
const random = (n: number) => globalThis.crypto.getRandomValues(new Uint8Array(n));
const utf8 = (s: string) => new TextEncoder().encode(s);

/** SHA-256 строки в hex: отпечаток снимка на сервере и сверка частей */
export async function sha256Hex(text: string): Promise<string> {
	const bytes = new Uint8Array(await subtle().digest('SHA-256', utf8(text)));
	return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function toBase64(bytes: Uint8Array): string {
	let binary = '';
	// Кусками: String.fromCharCode(...) на мегабайте переполнит стек
	for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
	return btoa(binary);
}

/** Только каноничный base64: atob прощает пробелы и пропущенный `=`, обратное кодирование это ловит */
function fromBase64(s: unknown, length?: number): Uint8Array<ArrayBuffer> {
	if (typeof s !== 'string') throw fail('corrupt');
	if (s.length > (MAX_BYTES / 3) * 4 + 64) throw fail('too-large');
	let binary: string;
	try {
		binary = atob(s);
	} catch {
		throw fail('corrupt');
	}
	if (btoa(binary) !== s || (length !== undefined && binary.length !== length)) throw fail('corrupt');
	return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

/**
 * Один и тот же пароль с разных клавиатур и ОС должен давать один ключ: как в профиле OpaqueString (RFC 8265),
 * любые пробелы — обычный пробел, затем NFC (macOS и вставка из файлов дают «й» и «ё» из двух символов)
 */
const normalizePassword = (password: string) => password.replace(/\p{Zs}/gu, ' ').normalize('NFC');

async function passwordKey(password: string, salt: Uint8Array<ArrayBuffer>, iterations: number, usage: KeyUsage) {
	const base = await subtle().importKey('raw', utf8(normalizePassword(password)), 'PBKDF2', false, ['deriveKey']);
	return subtle().deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, base, { name: 'AES-GCM', length: 256 }, false, [usage]);
}

/*
 * AAD — массив фиксированной длины в JSON: позиции не сдвигаются, строки экранированы, типы различимы,
 * поэтому разные контексты не дают одинаковых байтов. `wraps` в AAD блоков не входят: запись ключа
 * проверяет себя сама, а добавление пасскея не должно требовать перешифровки
 */
async function contextAad(ctx: Context): Promise<Uint8Array<ArrayBuffer>> {
	const { meta, place } = ctx;
	const snapshot = place !== 'backup';
	if (snapshot && !(Number.isSafeInteger(place.userId) && Number.isSafeInteger(place.rev))) throw fail('corrupt');
	const dataHash =
		ctx.block === 'secrets' ? toBase64(new Uint8Array(await subtle().digest('SHA-256', utf8(ctx.data)))) : null;
	return utf8(
		JSON.stringify([
			'redtf',
			meta.formatVersion,
			snapshot ? 'snapshot' : 'backup',
			ctx.block,
			meta.encrypted,
			meta.secrets,
			snapshot ? place.userId : null,
			snapshot ? place.rev : null,
			dataHash
		])
	);
}

const wrapAad = (keyId: string) => utf8(JSON.stringify(['redtf', FORMAT_VERSION, 'wrap', 'password', keyId]));

function parseWrap(raw: unknown): Wrap {
	if (!isObject(raw) || typeof raw.type !== 'string') throw fail('corrupt');
	if (raw.type !== 'password') return raw as Wrap;
	const { salt, iterations, iv, key } = raw;
	fromBase64(salt, SALT_BYTES);
	fromBase64(iv, IV_BYTES);
	fromBase64(key, KEY_BYTES + TAG_BYTES);
	if (!Number.isSafeInteger(iterations) || (iterations as number) < ITERATIONS || (iterations as number) > MAX_ITERATIONS) {
		throw fail('corrupt');
	}
	return { type: 'password', salt, iterations, iv, key } as PasswordWrap;
}

/** Проверяет `meta` из снимка или файла. Лишние поля отбрасываются, записи ключа незнакомого вида остаются */
export function parseMeta(raw: unknown): Meta {
	if (!isObject(raw) || !Number.isSafeInteger(raw.formatVersion) || (raw.formatVersion as number) < 1) throw fail('corrupt');
	if (raw.formatVersion !== FORMAT_VERSION) throw fail('unsupported');
	const { encrypted, secrets, keyId, wraps } = raw;
	if (typeof encrypted !== 'boolean' || typeof secrets !== 'boolean') throw fail('corrupt');
	if (!encrypted && !secrets) {
		if (keyId !== undefined || wraps !== undefined) throw fail('corrupt');
		return { formatVersion: FORMAT_VERSION, encrypted, secrets };
	}
	fromBase64(keyId, 16);
	// ponytail: 16 записей с запасом; пароль и пасскеи нескольких устройств столько не наберут
	if (!Array.isArray(wraps) || wraps.length === 0 || wraps.length > 16) throw fail('corrupt');
	return { formatVersion: FORMAT_VERSION, encrypted, secrets, keyId: keyId as string, wraps: wraps.map(parseWrap) };
}

/** Новый ключ данных и его запись для `meta.wraps`. Смена пароля — тоже новый ключ */
export async function createKey(password: string): Promise<{ key: DataKey; wrap: PasswordWrap }> {
	if ([...normalizePassword(password)].length < MIN_PASSWORD_LENGTH) throw fail('weak-password');
	const id = toBase64(random(16));
	const salt = random(SALT_BYTES);
	const iv = random(IV_BYTES);
	const raw = random(KEY_BYTES);
	const kek = await passwordKey(password, salt, ITERATIONS, 'encrypt');
	const wrapped = await subtle().encrypt({ name: 'AES-GCM', iv, additionalData: wrapAad(id) }, kek, raw);
	const key = await subtle().importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
	raw.fill(0);
	const wrap: PasswordWrap = { type: 'password', salt: toBase64(salt), iterations: ITERATIONS, iv: toBase64(iv), key: toBase64(new Uint8Array(wrapped)) };
	return { key: { id, key }, wrap };
}

/** Открывает ключ данных паролем. `meta` — уже из `parseMeta` */
export async function openKey(meta: Meta, password: string): Promise<DataKey> {
	const wrap = meta.wraps?.find((w): w is PasswordWrap => w.type === 'password');
	if (!wrap || !meta.keyId) throw fail('unsupported');
	const kek = await passwordKey(password, fromBase64(wrap.salt), wrap.iterations, 'unwrapKey');
	try {
		// unwrapKey сразу даёт неизвлекаемый ключ: сырые байты в JS не появляются
		const key = await subtle().unwrapKey(
			'raw',
			fromBase64(wrap.key),
			kek,
			{ name: 'AES-GCM', iv: fromBase64(wrap.iv), additionalData: wrapAad(meta.keyId) },
			'AES-GCM',
			false,
			['encrypt', 'decrypt']
		);
		return { id: meta.keyId, key };
	} catch {
		throw fail('password');
	}
}

async function gzip(value: unknown): Promise<Uint8Array<ArrayBuffer>> {
	const json = utf8(JSON.stringify(value));
	// Не пишем то, что потом сами не распакуем
	if (json.length > MAX_BYTES) throw fail('too-large');
	const stream = new Blob([json]).stream().pipeThrough(new CompressionStream('gzip'));
	return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Распаковка с подсчётом байтов на выходе: бомба прерывается на `MAX_BYTES`, а не после чтения целиком */
async function gunzip(bytes: Uint8Array<ArrayBuffer>): Promise<unknown> {
	const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
	const chunks: Uint8Array<ArrayBuffer>[] = [];
	let size = 0;
	try {
		for (;;) {
			const { done, value } = await reader.read();
			if (done) break;
			size += value.length;
			if (size > MAX_BYTES) {
				reader.cancel().catch(() => {});
				throw fail('too-large');
			}
			chunks.push(value);
		}
		return JSON.parse(await new Blob(chunks).text());
	} catch (e) {
		throw e instanceof SyncCryptoError ? e : fail('corrupt');
	}
}

/** Открытый блок: base64(gzip(JSON)) */
export async function packJson(value: unknown): Promise<string> {
	return toBase64(await gzip(value));
}

export async function unpackJson(data: unknown): Promise<unknown> {
	return gunzip(fromBase64(data));
}

/** Зашифрованный блок: base64(IV 12 байт ‖ AES-GCM(gzip(JSON)) с тегом), IV свежий на каждый вызов */
export async function sealJson(key: DataKey, value: unknown, ctx: Context): Promise<string> {
	if (ctx.meta.keyId !== key.id) throw fail('key');
	const iv = random(IV_BYTES);
	const sealed = await subtle().encrypt({ name: 'AES-GCM', iv, additionalData: await contextAad(ctx) }, key.key, await gzip(value));
	const out = new Uint8Array(IV_BYTES + sealed.byteLength);
	out.set(iv);
	out.set(new Uint8Array(sealed), IV_BYTES);
	return toBase64(out);
}

export async function openJson(key: DataKey, data: unknown, ctx: Context): Promise<unknown> {
	if (ctx.meta.keyId !== key.id) throw fail('key');
	const bytes = fromBase64(data);
	if (bytes.length < IV_BYTES + TAG_BYTES) throw fail('corrupt');
	let plain: ArrayBuffer;
	try {
		plain = await subtle().decrypt(
			{ name: 'AES-GCM', iv: bytes.subarray(0, IV_BYTES), additionalData: await contextAad(ctx) },
			key.key,
			bytes.subarray(IV_BYTES)
		);
	} catch (e) {
		throw e instanceof SyncCryptoError ? e : fail('corrupt');
	}
	return gunzip(new Uint8Array(plain));
}
