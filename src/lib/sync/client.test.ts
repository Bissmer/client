import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
	const data = new Map<string, string>();
	Object.defineProperty(globalThis, 'localStorage', {
		value: {
			getItem: (key: string) => data.get(key) ?? null,
			setItem: (key: string, value: string) => void data.set(key, String(value)),
			removeItem: (key: string) => void data.delete(key),
			key: (index: number) => [...data.keys()][index] ?? null,
			get length() {
				return data.size;
			},
			clear: () => data.clear()
		},
		writable: true
	});
});

import { sourceStorage } from '$lib/storage/sources.svelte';
import { getSnapshot, PART_BYTES, putSnapshot, syncSource, syncToken, SyncError, type Upload } from './client';

const upload: Upload = { baseRev: 3, device: 'тест', meta: { formatVersion: 1, encrypted: false, secrets: false }, data: 'aGVsbG8=' };
let calls: { url: string; init: RequestInit }[];

function serve(status: number, body: unknown) {
	vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
		calls.push({ url, init });
		return status === 204 ? new Response(null, { status }) : Response.json(body, { status });
	});
}

const code = (promise: Promise<unknown>) =>
	promise.then(
		() => 'нет ошибки',
		(e) => (e as SyncError).code
	);

beforeEach(() => {
	calls = [];
	vi.stubEnv('VITE_SYNC_URL', 'https://sync.test/');
	vi.stubEnv('VITE_SYNC_URL_RU', 'https://mirror.test');
	sourceStorage.removeToken('redtf-sync');
});

afterEach(() => {
	vi.unstubAllEnvs();
	vi.unstubAllGlobals();
});

describe('клиент синхронизации', () => {
	it('токен один на оба адреса из сборки и не отдаётся, если выдан другим сервером', () => {
		sourceStorage.setToken(syncSource('ru'), 'token', undefined, 7);
		expect(syncToken(7)).toBe('token');

		vi.stubEnv('VITE_SYNC_URL_RU', 'https://other.test');
		expect(syncToken(7)).toBeUndefined();

		sourceStorage.setToken(syncSource('main'), 'token-2', undefined, 7);
		expect(syncToken(7)).toBe('token-2');
		vi.stubEnv('VITE_SYNC_URL', 'https://evil.test');
		expect(syncToken(7)).toBeUndefined();
	});

	it('не принимает адрес без HTTPS, кроме этого же компьютера', () => {
		vi.stubEnv('VITE_SYNC_URL', 'http://sync.test');
		expect(syncSource('main').manifest.api.baseUrl).toBe('');
		vi.stubEnv('VITE_SYNC_URL', 'http://localhost:8791');
		expect(syncSource('main').manifest.api.baseUrl).toBe('http://localhost:8791');
	});

	it('запрос с токеном не идёт по переадресации и мимо кэша', async () => {
		serve(404, { error: 'empty', rev: 5 });

		expect(await getSnapshot('main', 'token')).toEqual({ rev: 5, snapshot: null });
		expect(calls[0].url).toBe('https://sync.test/snapshot');
		expect(calls[0].init).toMatchObject({ redirect: 'error', cache: 'no-store', headers: { Authorization: 'Bearer token' } });
	});

	it('принятая запись обязана получить следующий номер', async () => {
		serve(200, { rev: 4 });
		expect(await putSnapshot('main', 't', upload)).toEqual({ saved: true });

		serve(200, { rev: 9 });
		expect(await code(putSnapshot('main', 't', upload))).toBe('server');
	});

	it('после конфликта забирает нынешний снимок; после удаления на сервере — пустой', async () => {
		let stored: Response;
		vi.stubGlobal('fetch', async (_url: string, init: RequestInit) =>
			init.method === 'PUT' ? Response.json({ error: 'conflict', rev: 7 }, { status: 409 }) : stored
		);

		stored = Response.json({ rev: 7, meta: {}, data: 'x', device: 'телефон', updatedAt: 1 });
		expect(await putSnapshot('main', 't', upload)).toEqual({
			saved: false,
			rev: 7,
			snapshot: { meta: {}, data: 'x', device: 'телефон', updatedAt: 1 }
		});

		stored = Response.json({ error: 'empty', rev: 8 }, { status: 404 });
		expect(await putSnapshot('main', 't', upload)).toEqual({ saved: false, rev: 8, snapshot: null });
	});

	it('тайм-аут посреди тела ответа — та же недоступная сеть, а не непонятный ответ', async () => {
		vi.stubGlobal('fetch', async () => new Response(new ReadableStream({ start: (c) => c.error(new DOMException('timeout', 'TimeoutError')) })));
		expect(await code(getSnapshot('main', 't'))).toBe('network');
		expect(await code(putSnapshot('main', 't', upload))).toBe('network');
	});

	it('различает отозванный токен, лимит, размер и недоступную сеть', async () => {
		for (const [status, expected] of [[401, 'auth'], [429, 'rate'], [413, 'too-large'], [500, 'server']] as const) {
			serve(status, { error: 'x' });
			expect(await code(getSnapshot('main', 't'))).toBe(expected);
		}
		vi.stubGlobal('fetch', async () => Promise.reject(new TypeError('offline')));
		expect(await code(getSnapshot('main', 't'))).toBe('network');
	});
});

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');
const bytes = (text: string) => Buffer.byteLength(text, 'utf8');

/** Настоящая meta не из ASCII не бывает, но протокол обязан пережить и её: размеры считаются в байтах */
const big: Upload = {
	baseRev: 3,
	device: 'Android · приложение 📱',
	meta: { formatVersion: 1, encrypted: false, secrets: false, note: 'ё"\\'.repeat(900) } as Upload['meta'],
	data: 'QUJD'.repeat(20_000)
};

interface Sent {
	method: string;
	part: string | null;
	body: Record<string, any> | undefined;
	size: number;
}

/** Сервер, отвечающий функцией на каждый запрос; запоминает тела и сколько запросов шло разом */
function serveWith(answer: (sent: Sent, count: number) => Response | Promise<Response>) {
	const log = { sent: [] as Sent[], peak: 0, active: 0 };
	vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
		const text = init.body as string | undefined;
		const headers = init.headers as Record<string, string>;
		const sent: Sent = { method: init.method!, part: headers['X-Sync-Part'] ?? null, body: text ? JSON.parse(text) : undefined, size: bytes(text ?? '') };
		log.sent.push(sent);
		log.peak = Math.max(log.peak, ++log.active);
		await new Promise((resolve) => setTimeout(resolve, 2));
		try {
			return await answer(sent, log.sent.length);
		} finally {
			log.active--;
		}
	});
	return log;
}

const accepted = () => new Response(null, { status: 204 });

/** Ответы GET частями для снимка такой версии; куски по `size` символов */
function pieces(rev: number, data: string, size = 4000) {
	const text = JSON.stringify({ rev, updatedAt: 1, device: null, meta: { formatVersion: 1, encrypted: false }, data });
	const chunks = Array.from({ length: Math.ceil(text.length / size) }, (_, i) => text.slice(i * size, (i + 1) * size));
	return {
		count: chunks.length,
		at: (index: number) => Response.json({ rev, index, parts: chunks.length, ...(index === 0 && { sha256: sha256(text) }), chunk: chunks[index] })
	};
}

const indexOf = (sent: Sent) => Number(sent.part!.split('@')[0]);

describe('передача частями', () => {
	it('маленький снимок уходит одним запросом', async () => {
		const log = serveWith(() => Response.json({ rev: 4 }));
		expect(await putSnapshot('main', 't', upload)).toEqual({ saved: true });
		expect(log.sent).toEqual([{ method: 'PUT', part: null, body: upload, size: bytes(JSON.stringify(upload)) }]);
	});

	it('нарезка движется вперёд, даже когда в meta экранируется почти всё', async () => {
		const log = serveWith((sent) => (sent.body?.chunk !== undefined ? accepted() : Response.json({ rev: 4 })));
		// Записи ключа неизвестного вида приходят с сервера и уезжают обратно как есть
		const escaped = { ...upload, meta: { ...upload.meta, note: '\\'.repeat(20_000) } as Upload['meta'] };

		expect(await putSnapshot('main', 't', escaped)).toEqual({ saved: true });

		const parts = log.sent.slice(0, -1);
		expect(Math.max(...parts.map((s) => s.size))).toBeLessThanOrEqual(PART_BYTES);
		const text = [...parts].sort((a, b) => a.body!.index - b.body!.index).map((s) => s.body!.chunk).join('');
		expect(JSON.parse(text)).toEqual(escaped);
	});

	it('крупный — частями не больше предела, не больше трёх разом, и только потом сборка', async () => {
		const log = serveWith((sent) => (sent.body?.chunk !== undefined ? accepted() : Response.json({ rev: 4 })));
		expect(await putSnapshot('main', 't', big)).toEqual({ saved: true });

		const parts = log.sent.slice(0, -1);
		const commit = log.sent.at(-1)!;
		expect(parts.length).toBeGreaterThan(6);
		expect(Math.max(...log.sent.map((s) => s.size))).toBeLessThanOrEqual(PART_BYTES);
		expect(log.peak).toBe(3);
		const text = [...parts].sort((a, b) => a.body!.index - b.body!.index).map((s) => s.body!.chunk).join('');
		expect(JSON.parse(text)).toEqual(big);
		expect(/^[\x20-\x7f]*$/.test(text)).toBe(true);
		expect(commit.body).toEqual({ upload: sha256(text), parts: parts.length });
		expect(parts.every((s) => s.body!.upload === sha256(text) && s.body!.parts === parts.length)).toBe(true);
	});

	it('часть повторяется один раз после сбоя сети или сервера', async () => {
		const failed = new Set<number>();
		const log = serveWith((sent) => {
			if (sent.body?.chunk === undefined) return Response.json({ rev: 4 });
			const index = sent.body.index as number;
			if ((index === 1 || index === 2) && !failed.has(index)) {
				failed.add(index);
				if (index === 1) throw new TypeError('offline');
				return Response.json({ error: 'x' }, { status: 503 });
			}
			return accepted();
		});
		expect(await putSnapshot('main', 't', big)).toEqual({ saved: true });
		for (const index of [1, 2]) expect(log.sent.filter((s) => s.body?.index === index)).toHaveLength(2);
	});

	it('если часть так и не прошла, сборки нет, новые части не начинаются и повторы кончаются', async () => {
		const log = serveWith((sent) => {
			if (sent.body?.index === 0) throw new TypeError('stalled');
			return accepted();
		});
		expect(await code(putSnapshot('main', 't', big))).toBe('network');
		await new Promise((resolve) => setTimeout(resolve, 30));
		const total = log.sent.length;
		await new Promise((resolve) => setTimeout(resolve, 30));
		expect(log.sent.length).toBe(total);
		expect(log.sent.filter((s) => s.body?.index === 0)).toHaveLength(2);
		expect(log.sent.some((s) => s.body && s.body.chunk === undefined)).toBe(false);

		// Всё замерло: по два запроса на каждую из трёх начатых частей, и всё
		const dead = serveWith(() => {
			throw new TypeError('stalled');
		});
		expect(await code(putSnapshot('main', 't', big))).toBe('network');
		await new Promise((resolve) => setTimeout(resolve, 30));
		expect(dead.sent.length).toBeLessThanOrEqual(6);
	});

	it('отказ сервера по части не повторяется, а предел незавершённых отправок объясняет сам', async () => {
		const log = serveWith(() => Response.json({ error: 'upload_limit', message: 'Скопились отправки' }, { status: 429 }));
		await expect(putSnapshot('main', 't', big)).rejects.toThrow('Скопились отправки');
		expect(log.sent.length).toBeLessThanOrEqual(3);
		serveWith(() => Response.json({ error: 'rate_limited' }, { status: 429 }));
		expect(await code(putSnapshot('main', 't', big))).toBe('rate');
	});

	it('больше предела сервера не отправляет вовсе', async () => {
		const log = serveWith(accepted);
		expect(await code(putSnapshot('main', 't', { ...big, data: 'A'.repeat(1024 * 1024) }))).toBe('too-large');
		expect(log.sent).toHaveLength(0);
	});

	it('крупный ответ скачивается частями одной версии и сверяется с хэшем', async () => {
		const server = pieces(9, 'QUJD'.repeat(10_000));
		const log = serveWith((sent) => server.at(indexOf(sent)));
		const state = await getSnapshot('main', 't');
		expect(state.rev).toBe(9);
		expect(state.snapshot!.data).toBe('QUJD'.repeat(10_000));
		expect(log.sent.map((s) => s.part).sort()).toEqual(['0', ...Array.from({ length: server.count - 1 }, (_, i) => `${i + 1}@9`)].sort());
		expect(log.peak).toBe(3);
	});

	it('снимок сменился посреди скачивания — начинает заново и не склеивает куски разных версий', async () => {
		const [before, after] = [pieces(9, 'AAAA'.repeat(10_000)), pieces(10, 'BBBB'.repeat(10_000))];
		let changed = false;
		const log = serveWith((sent, count) => {
			if (count > 4) changed = true;
			if (!changed) return before.at(indexOf(sent));
			if (sent.part !== '0' && sent.part!.endsWith('@9')) return Response.json({ error: 'changed', rev: 10 }, { status: 409 });
			return after.at(indexOf(sent));
		});
		const state = await getSnapshot('main', 't');
		expect(state).toMatchObject({ rev: 10, snapshot: { data: 'BBBB'.repeat(10_000) } });
		expect(log.sent.filter((s) => s.part === '0')).toHaveLength(2);

		// Меняется всё время — три захода и понятная ошибка
		const endless = serveWith((sent) => (sent.part === '0' ? before.at(0) : Response.json({ error: 'changed', rev: 11 }, { status: 409 })));
		await expect(getSnapshot('main', 't')).rejects.toThrow('меняются');
		expect(endless.sent.filter((s) => s.part === '0')).toHaveLength(3);
		expect(endless.sent.length).toBeLessThanOrEqual(12);
	});

	it('испорченные, перепутанные и чужие части не принимаются', async () => {
		const [mine, other] = [pieces(9, 'AAAA'.repeat(10_000)), pieces(9, 'BBBB'.repeat(10_000))];
		const wrongAnswers: ((index: number) => Response)[] = [
			// Кусок другого содержимого под тем же rev ловит только хэш
			(index) => (index === 2 ? other : mine).at(index),
			// Ответ не на тот номер, например из кэша, не различающего заголовок
			(index) => mine.at(index === 2 ? 1 : index),
			(index) => (index === 2 ? pieces(8, 'AAAA'.repeat(10_000)).at(2) : mine.at(index)),
			(index) => (index === 0 ? Response.json({ rev: 9, index: 0, parts: 100_000, sha256: 'x', chunk: 'x' }) : mine.at(index))
		];
		for (const answer of wrongAnswers) {
			serveWith((sent) => answer(indexOf(sent)));
			expect(await code(getSnapshot('main', 't'))).toBe('server');
		}
	});

	it('конфликт без снимка забирает его отдельно, частями', async () => {
		const server = pieces(7, 'QUJD'.repeat(10_000));
		const log = serveWith((sent) => {
			if (sent.method === 'GET') return server.at(indexOf(sent));
			if (sent.body?.chunk !== undefined) return accepted();
			return Response.json({ error: 'conflict', rev: 7 }, { status: 409 });
		});
		expect(await putSnapshot('main', 't', big)).toMatchObject({ saved: false, rev: 7, snapshot: { data: 'QUJD'.repeat(10_000) } });
		expect(log.sent.filter((s) => s.method === 'GET')).toHaveLength(server.count);
	});

	it('несобранная отправка — ошибка, а не конфликт', async () => {
		serveWith((sent) => (sent.body?.chunk !== undefined ? accepted() : Response.json({ error: 'incomplete', message: 'Дошла не целиком' }, { status: 409 })));
		await expect(putSnapshot('main', 't', big)).rejects.toThrow('Дошла не целиком');
	});
});
