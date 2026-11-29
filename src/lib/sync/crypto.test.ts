import { beforeAll, describe, expect, it } from 'vitest';
import {
	createKey,
	MAX_BYTES,
	openJson,
	openKey,
	packJson,
	parseMeta,
	sealJson,
	unpackJson,
	type Context,
	type CryptoErrorCode,
	type DataKey,
	type Meta,
	type PasswordWrap
} from './crypto';

// PBKDF2 на 600 000 итераций — около 0,2 с, поэтому ключ создаётся один раз, а паролем он открывается дважды
const PASSWORD = 'ёжик в тумане 2026';
let key: DataKey;
let wrap: PasswordWrap;
let meta: Meta;

beforeAll(async () => {
	({ key, wrap } = await createKey(PASSWORD));
	meta = { formatVersion: 1, encrypted: true, secrets: true, keyId: key.id, wraps: [wrap] };
});

async function code(promise: Promise<unknown> | (() => unknown)): Promise<CryptoErrorCode | undefined> {
	try {
		await (typeof promise === 'function' ? promise() : promise);
	} catch (e) {
		return (e as { code?: CryptoErrorCode }).code;
	}
	return undefined;
}

// Открытие паролем под нагрузкой всего набора занимает в разы дольше и не укладывается в 5 с
describe('ключ и пароль', { timeout: 30_000 }, () => {
	it('пароль короче 10 символов не принимается; «й» из двух кодовых точек — один символ', async () => {
		expect(await code(createKey('123456789'))).toBe('weak-password');
		expect(await code(createKey('й'.normalize('NFD').repeat(5)))).toBe('weak-password');
	});

	it('тот же пароль в NFD и с неразрывным пробелом открывает ключ; неверный — нет', async () => {
		const opened = await openKey(parseMeta(meta), PASSWORD.normalize('NFD').replace(/ /g, ' '));
		const sealed = await sealJson(key, { a: 1 }, { meta, place: 'backup', block: 'data' });
		expect(await openJson(opened, sealed, { meta, place: 'backup', block: 'data' })).toEqual({ a: 1 });
		expect(opened.key.extractable).toBe(false);
		expect(key.key.extractable).toBe(false);
		expect(await code(openKey(meta, 'неверный пароль 2026'))).toBe('password');
	});

	it('без знакомой записи ключа — unsupported, незнакомая рядом с паролем не мешает', async () => {
		const passkey = { type: 'passkey', credentialId: 'x' };
		expect(parseMeta({ ...meta, wraps: [passkey, wrap] }).wraps).toEqual([passkey, wrap]);
		expect(await code(openKey(parseMeta({ ...meta, wraps: [passkey] }), PASSWORD))).toBe('unsupported');
	});
});

describe('parseMeta', () => {
	const bad = (patch: Partial<PasswordWrap> | Record<string, unknown>, top: Record<string, unknown> = {}) =>
		code(() => parseMeta({ ...meta, ...top, wraps: [{ ...wrap, ...patch }] }));

	it('принимает своё и отбрасывает лишние поля', () => {
		expect(parseMeta({ ...meta, extra: 1 })).toEqual(meta);
		expect(parseMeta({ formatVersion: 1, encrypted: false, secrets: false })).toEqual({ formatVersion: 1, encrypted: false, secrets: false });
	});

	it('границы iterations, длины соли и IV, строгий base64', async () => {
		expect(await bad({ iterations: 599_999 })).toBe('corrupt');
		expect(await bad({ iterations: 5_000_001 })).toBe('corrupt');
		expect(await bad({ iterations: 600_000.5 })).toBe('corrupt');
		expect(await bad({ salt: btoa('x'.repeat(15)) })).toBe('corrupt');
		expect(await bad({ iv: btoa('x'.repeat(16)) })).toBe('corrupt');
		expect(await bad({ salt: wrap.salt.replace(/=+$/, '') })).toBe('corrupt');
		expect(await bad({ salt: ` ${wrap.salt}` })).toBe('corrupt');
		expect(await bad({ key: 'not base64!' })).toBe('corrupt');
	});

	it('шифрование без wraps, wraps без шифрования, чужие типы и новая версия', async () => {
		expect(await code(() => parseMeta({ ...meta, wraps: [] }))).toBe('corrupt');
		expect(await code(() => parseMeta({ formatVersion: 1, encrypted: true, secrets: false }))).toBe('corrupt');
		expect(await code(() => parseMeta({ ...meta, encrypted: false, secrets: false }))).toBe('corrupt');
		expect(await code(() => parseMeta({ ...meta, encrypted: 'yes' }))).toBe('corrupt');
		expect(await code(() => parseMeta(null))).toBe('corrupt');
		expect(await code(() => parseMeta({ ...meta, formatVersion: 2 }))).toBe('unsupported');
	});
});

describe('блоки', () => {
	const at = { userId: 42, rev: 7 };
	const data = (place: Context['place'] = at, m = meta): Context => ({ meta: m, place, block: 'data' });
	const secrets = (open: string, place: Context['place'] = at): Context => ({ meta, place, block: 'secrets', data: open });

	it('туда и обратно, свежий IV на каждый вызов', async () => {
		const value = { keys: { 'redtf:data:remarks': { v: 1, d: { 1: 'текст' } } } };
		const a = await sealJson(key, value, data());
		const b = await sealJson(key, value, data());
		expect(a.slice(0, 16)).not.toBe(b.slice(0, 16));
		expect(await openJson(key, a, data())).toEqual(value);
		expect(await unpackJson(await packJson(value))).toEqual(value);
	});

	it('блок не открывается в другом контексте', async () => {
		const sealed = await sealJson(key, [1], data());
		expect(await code(openJson(key, sealed, data({ ...at, rev: 6 })))).toBe('corrupt');
		expect(await code(openJson(key, sealed, data({ ...at, userId: 43 })))).toBe('corrupt');
		expect(await code(openJson(key, sealed, data('backup')))).toBe('corrupt');
		expect(await code(openJson(key, sealed, data(at, { ...meta, secrets: false })))).toBe('corrupt');
		expect(await code(openJson(key, sealed, secrets('')))).toBe('corrupt');
		expect(await code(openJson(key, sealed, data(at, { ...meta, keyId: btoa('o'.repeat(16)) })))).toBe('key');

		const fromBackup = await sealJson(key, [1], data('backup'));
		expect(await code(openJson(key, fromBackup, data()))).toBe('corrupt');
	});

	it('секреты привязаны к открытым данным', async () => {
		const open = await packJson({ a: 1 });
		const sealed = await sealJson(key, { sources: {} }, secrets(open));
		expect(await openJson(key, sealed, secrets(open))).toEqual({ sources: {} });
		expect(await code(openJson(key, sealed, secrets(await packJson({ a: 2 }))))).toBe('corrupt');
		expect(await code(openJson(key, sealed, data()))).toBe('corrupt');
	});

	it('испорченный шифртекст, мусор вместо gzip и JSON', async () => {
		const sealed = await sealJson(key, [1], data());
		const flipped = sealed[20] === 'A' ? 'B' : 'A';
		expect(await code(openJson(key, sealed.slice(0, 20) + flipped + sealed.slice(21), data()))).toBe('corrupt');
		expect(await code(openJson(key, btoa('short'), data()))).toBe('corrupt');
		expect(await code(unpackJson(btoa('not gzip at all')))).toBe('corrupt');
		const notJson = new Uint8Array(await new Response(new Blob(['{oops']).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
		expect(await code(unpackJson(btoa(String.fromCharCode(...notJson))))).toBe('corrupt');
	});

	it('бомба распаковки прерывается, слишком большое не упаковывается', async () => {
		const zeros = new Blob([new Uint8Array(MAX_BYTES + 1)]).stream().pipeThrough(new CompressionStream('gzip'));
		const bomb = new Uint8Array(await new Response(zeros).arrayBuffer());
		expect(await code(unpackJson(btoa(String.fromCharCode(...bomb))))).toBe('too-large');
		expect(await code(packJson('x'.repeat(MAX_BYTES)))).toBe('too-large');
		expect(await code(unpackJson('A'.repeat(MAX_BYTES * 2)))).toBe('too-large');
	});
});
