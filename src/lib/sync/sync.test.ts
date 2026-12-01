import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/*
 * Синхронизация целиком на нескольких «устройствах»: у каждого своё хранилище, клиент для него грузится заново
 * (как после перезапуска приложения). Сервер поддельный, с правилами `rev` настоящего.
 */
const disk = vi.hoisted(() => {
	const disk = { data: new Map<string, string>() };
	Object.defineProperty(globalThis, 'localStorage', {
		value: {
			getItem: (key: string) => disk.data.get(key) ?? null,
			setItem: (key: string, value: string) => void disk.data.set(key, String(value)),
			removeItem: (key: string) => void disk.data.delete(key),
			key: (index: number) => [...disk.data.keys()][index] ?? null,
			get length() {
				return disk.data.size;
			},
			clear: () => disk.data.clear()
		},
		writable: true
	});
	return disk;
});

const me = vi.hoisted(() => ({ id: 7 }));
// Модули грузятся заново для каждого устройства, а настоящий Capacitor ругается на повторную регистрацию плагинов
vi.mock('@capacitor/core', async (original) => ({ ...(await original<object>()), registerPlugin: () => ({}) }));
vi.mock('$lib/api/index.svelte', () => ({ api: { getMe: async () => ({ id: me.id }) } }));
vi.mock('$lib/api/currentUser.svelte', () => ({
	currentUser: {
		get value() {
			return { id: me.id };
		}
	}
}));

interface Stored {
	meta: Record<string, unknown>;
	data: string;
	secrets?: string;
}

const server = {
	rev: 0,
	snapshot: null as Stored | null,
	requests: [] as string[],
	beforePut: null as null | (() => void),
	mainDown: false,
	/** Основной адрес «замирает» на этих запросах: остальные проходят */
	stalls: null as null | ((method: string, part: string | null, body: any) => boolean),
	uploads: new Map<string, string[]>(),
	/** Самое большое тело с данными снимка, отправленное или полученное частями */
	biggestPart: 0
};

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');
/** Кусок поддельного ответа: с запасом на экранирование, точный предел проверяют тесты настоящего сервера */
const CHUNK = 6000;

function serve() {
	vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
		const { host, pathname } = new URL(url);
		const method = init.method ?? 'GET';
		const part = (init.headers as Record<string, string> | undefined)?.['X-Sync-Part'] ?? null;
		const sent = init.body ? JSON.parse(init.body as string) : undefined;
		const kind = sent?.chunk !== undefined ? ' часть' : sent?.upload ? ' сборка' : method === 'GET' && part && part !== '0' ? ' часть' : '';
		server.requests.push(`${method} ${host}${pathname}${kind}`);
		if (server.mainDown && host === 'sync.test') throw new TypeError('offline');
		if (host === 'sync.test' && server.stalls?.(method, part, sent)) throw new TypeError('stalled');
		if (pathname === '/auth/revoke') return new Response(null, { status: 204 });
		const current = () => (server.snapshot ? { rev: server.rev, ...server.snapshot, device: 'тест', updatedAt: 1 } : null);
		const measure = (text: string) => (server.biggestPart = Math.max(server.biggestPart, Buffer.byteLength(text)));
		if (method === 'GET') {
			if (!server.snapshot) return Response.json({ error: 'empty', rev: server.rev }, { status: 404 });
			const whole = JSON.stringify(current()).replace(/[\u0080-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
			if (!part || (part === '0' && whole.length <= CHUNK)) return Response.json(current());
			const [index, rev] = part.split('@').map(Number);
			if (index && rev !== server.rev) return Response.json({ error: 'changed', rev: server.rev }, { status: 409 });
			const answer = JSON.stringify({
				rev: server.rev,
				index,
				parts: Math.ceil(whole.length / CHUNK),
				...(index === 0 && { sha256: sha256(whole) }),
				chunk: whole.slice(index * CHUNK, (index + 1) * CHUNK)
			});
			measure(answer);
			return new Response(answer);
		}
		if (method === 'DELETE') {
			server.rev++;
			server.snapshot = null;
			server.uploads.clear();
			return new Response(null, { status: 204 });
		}
		let body = sent;
		if (sent.chunk !== undefined) {
			measure(init.body as string);
			const chunks = server.uploads.get(sent.upload) ?? [];
			chunks[sent.index] = sent.chunk;
			server.uploads.set(sent.upload, chunks);
			return new Response(null, { status: 204 });
		}
		if (sent.upload) {
			const text = (server.uploads.get(sent.upload) ?? []).join('');
			if (sha256(text) !== sent.upload) return Response.json({ error: 'incomplete', message: 'не целиком' }, { status: 409 });
			server.uploads.delete(sent.upload);
			body = JSON.parse(text);
		}
		server.beforePut?.();
		if (body.baseRev !== server.rev) {
			return Response.json({ error: 'conflict', rev: server.rev }, { status: 409 });
		}
		server.rev++;
		server.snapshot = { meta: body.meta, data: body.data, ...(body.secrets && { secrets: body.secrets }) };
		return Response.json({ rev: server.rev, updatedAt: 1 });
	});
}

async function load() {
	const [{ sync }, client, remarksModule, persisted, sources, stats, intelligenceModule, auth, crypto] = await Promise.all([
		import('./sync.svelte'),
		import('./client'),
		import('$lib/storage/remarks.svelte'),
		import('$lib/storage/persisted.svelte'),
		import('$lib/storage/sources.svelte'),
		import('$lib/storage/stats.svelte'),
		import('$lib/storage/intelligence.svelte'),
		import('$lib/storage/auth.svelte'),
		import('./crypto')
	]);
	return { sync, client, persisted, sources, stats, crypto, auth, remarks: remarksModule.remarks, intelligence: intelligenceModule.intelligence };
}

type Device = Awaited<ReturnType<typeof load>>;

const disks = new Map<string, Map<string, string>>();

/** «Запустить приложение» на устройстве: его хранилище и свежие модули. Прежнее устройство замирает */
async function open(name: string): Promise<Device> {
	if (!disks.has(name)) disks.set(name, new Map());
	disk.data = disks.get(name)!;
	vi.resetModules();
	const device = await load();
	device.auth.authStorage.session = { type: 'x', accessToken: 'dtf', refreshToken: 'r', accessExpTimestamp: 0, refreshExpTimestamp: 0 };
	return device;
}

/** Вход через «О себе» уже пройден: у устройства есть токен */
const signIn = (d: Device, route: 'main' | 'ru' = 'main') => d.sources.sourceStorage.setToken(d.client.syncSource(route), 'token', undefined, me.id);

const note = (text: string) => ({ text, name: 'n', updatedAt: '' });
const notes = (d: Device) =>
	Object.values(d.remarks.value)
		.map((n) => n.text)
		.sort();
const addNote = (d: Device, id: number, text: string) => (d.remarks.value = { ...d.remarks.value, [id]: note(text) });
const dropNote = (d: Device, id: number) => {
	const { [id]: _, ...rest } = d.remarks.value;
	d.remarks.value = rest;
};

const GROUPS = ['app', 'remarks', 'stats'] as const;
const FILTERS = 'redtf:settings:filter';
const SEEN = 'redtf:data:seen-posts';
const HIDDEN = 'redtf:data:hidden-posts';
const SOURCES = 'redtf:data:sources';
const LAST_RUN = 'redtf:cache:sync-auto';

const source = (id: string) => ({
	manifestUrl: `https://m.test/${id}.json`,
	manifest: {
		manifestVersion: 1,
		id,
		name: id,
		description: '',
		version: '1.0.0',
		author: { name: 'a' },
		api: { baseUrl: 'https://api.test' },
		auth: { type: 'none' },
		permissions: [],
		endpoints: {},
		responseFormat: 'redtf-native',
		responseMapping: null
	},
	enabled: false,
	grantedPermissions: [],
	addedAt: 1,
	lastUpdated: 2,
	isBuiltin: false
});

async function runScheduled(d: Device) {
	d.persisted.writeRaw(LAST_RUN, { v: 1, d: 0 });
	await d.sync.auto();
}

async function connect(d: Device, options: { actions?: Record<string, 'merge' | 'server' | 'local'>; create?: { encrypted: boolean; secrets: boolean }; takeSecrets?: boolean } = {}) {
	signIn(d);
	await d.sync.connect({
		userId: 7,
		route: 'main',
		actions: options.actions ?? Object.fromEntries(GROUPS.map((id) => [id, 'merge'])),
		...(options.create && { create: { ...options.create, phrase: PHRASE, remember: true } }),
		takeSecrets: options.takeSecrets ?? false
	});
}

const PHRASE = 'длинная кодовая фраза';

beforeEach(() => {
	disks.clear();
	Object.assign(server, { rev: 0, snapshot: null, requests: [], beforePut: null, mainDown: false, stalls: null, uploads: new Map(), biggestPart: 0 });
	me.id = 7;
	vi.stubEnv('VITE_SYNC_URL', 'https://sync.test');
	vi.stubEnv('VITE_SYNC_URL_RU', '');
	serve();
});

afterEach(() => {
	// Подменённая запись в хранилище не должна пережить упавший тест
	vi.restoreAllMocks();
	vi.unstubAllEnvs();
	vi.unstubAllGlobals();
});

describe('синхронизация двух устройств', { timeout: 60_000 }, () => {
	it('объединяет заметки, а удалённое на одном не воскресает с другого', async () => {
		let a = await open('a');
		addNote(a, 1, 'с компьютера');
		await connect(a);

		let b = await open('b');
		addNote(b, 2, 'с телефона');
		await connect(b);
		expect(notes(b)).toEqual(['с компьютера', 'с телефона']);

		a = await open('a');
		expect(await a.sync.now()).toBe(true);
		expect(notes(a)).toEqual(['с компьютера', 'с телефона']);
		dropNote(a, 1);
		await a.sync.now();

		b = await open('b');
		await b.sync.now();
		expect(notes(b)).toEqual(['с телефона']);
		await b.sync.now();
		a = await open('a');
		await a.sync.now();
		expect(notes(a)).toEqual(['с телефона']);
	});

	it('сброс статистики отправляет только статистику и не стирает базу остальных групп', async () => {
		let a = await open('a');
		addNote(a, 1, 'старая');
		await connect(a);
		let b = await open('b');
		await connect(b);

		a = await open('a');
		dropNote(a, 1);
		await a.sync.now();

		b = await open('b');
		addNote(b, 2, 'новая, ещё не отправленная');
		b.stats.tick({ area: 'feed', theme: 't' });
		const asked = b.sync.config.lastSync;
		b.persisted.writeRaw(LAST_RUN, { v: 1, d: 0 });
		await b.sync.flushStats();
		// Ремарки дождутся обычного прогона, а время ручной синхронизации не меняется
		expect(notes(b)).toEqual(['новая, ещё не отправленная', 'старая']);
		expect(b.sync.config.lastSync).toEqual(asked);

		await b.sync.auto();
		expect(notes(b)).toEqual(['новая, ещё не отправленная']);
		a = await open('a');
		await a.sync.now();
		expect(notes(a)).toEqual(['новая, ещё не отправленная']);
		expect(a.stats.statsStore.value.seconds).toBe(1);
	});

	it('по расписанию объединяет прочитанное, скрытые посты, заметки и фильтры даже без статистики', async () => {
		const options = { actions: { seen: 'merge', hidden: 'merge', remarks: 'merge', filters: 'merge', sources: 'merge' } as const };
		let a = await open('a');
		addNote(a, 1, 'старая');
		await connect(a, options);
		let b = await open('b');
		await connect(b, options);

		a = await open('a');
		dropNote(a, 1);
		addNote(a, 2, 'с компьютера');
		a.persisted.writeRaw(SEEN, { v: 1, d: ['dtf_1', 'dtf_2'] });
		a.persisted.writeRaw(HIDDEN, { v: 1, d: [{ id: 1, hiddenAt: '2026-01-01T00:00:00.000Z' }] });
		a.persisted.writeRaw(FILTERS, { v: 1, d: { tags: ['игры'], keywords: ['розыгрыш'], users: [{ id: 1, name: 'А' }] } });
		a.persisted.writeRaw(SOURCES, { v: 1, d: [source('s1')] });
		const lastManual = a.sync.config.lastSync;
		await runScheduled(a);
		expect(a.sync.config.lastSync).toEqual(lastManual);

		b = await open('b');
		addNote(b, 3, 'с телефона');
		b.persisted.writeRaw(SEEN, { v: 1, d: ['dtf_2', 'dtf_3'] });
		b.persisted.writeRaw(HIDDEN, { v: 1, d: [{ id: 2, hiddenAt: '2026-01-02T00:00:00.000Z' }] });
		b.persisted.writeRaw(FILTERS, { v: 1, d: { tags: ['кино'], keywords: ['анонс'], users: [{ id: 2, name: 'Б' }] } });
		await runScheduled(b);
		expect(notes(b)).toEqual(['с компьютера', 'с телефона']);
		expect(b.persisted.readRaw(SEEN)?.d).toEqual(['dtf_2', 'dtf_3', 'dtf_1']);
		expect(b.persisted.readRaw(HIDDEN)?.d).toEqual([
			{ id: 2, hiddenAt: '2026-01-02T00:00:00.000Z' },
			{ id: 1, hiddenAt: '2026-01-01T00:00:00.000Z' }
		]);
		expect(b.persisted.readRaw(FILTERS)?.d).toMatchObject({
			tags: ['кино', 'игры'], keywords: ['анонс', 'розыгрыш'], users: [{ id: 2, name: 'Б' }, { id: 1, name: 'А' }]
		});
		expect(b.persisted.readRaw(SOURCES)?.d ?? []).toEqual([]);

		a = await open('a');
		await runScheduled(a);
		expect(notes(a)).toEqual(notes(b));
		await a.sync.now();
		b = await open('b');
		await b.sync.now();
		expect((b.persisted.readRaw(SOURCES)?.d as { manifest: { id: string } }[]).map((s) => s.manifest.id)).toEqual(['s1']);
	});

	it('не принимает старый снимок и подмену под тем же номером', async () => {
		const a = await open('a');
		addNote(a, 1, 'раз');
		await connect(a);
		const old = { rev: server.rev, snapshot: server.snapshot };
		addNote(a, 2, 'два');
		await a.sync.now();
		const puts = () => server.requests.filter((r) => r.startsWith('PUT')).length;
		const sent = puts();

		Object.assign(server, old);
		expect(await a.sync.now()).toBe(false);
		expect(a.sync.status).toBe('rollback');
		expect(notes(a)).toEqual(['два', 'раз']);

		server.rev = old.rev + 1;
		expect(await a.sync.now()).toBe(false);
		expect(a.sync.problem?.reason).toBe('rollback');
		expect(puts()).toBe(sent);
	});

	it('массовое удаление спрашивает, а отмена возвращает записи и не разносит их удаление', async () => {
		let a = await open('a');
		for (let id = 1; id <= 30; id++) addNote(a, id, `з${id}`);
		await connect(a);
		let b = await open('b');
		await connect(b);

		a = await open('a');
		a.remarks.value = {};
		await a.sync.now();

		b = await open('b');
		await runScheduled(b);
		expect(b.sync.status).toBe('mass-delete');
		expect(b.sync.problem?.removals).toEqual([{ group: 'remarks', count: 30, total: 30 }]);
		expect(notes(b)).toHaveLength(30);
		// Пока вопрос не решён, сама синхронизация ничего не делает
		const before = server.requests.length;
		await runScheduled(b);
		expect(server.requests.length).toBe(before);

		expect(await b.sync.allow()).toBe(true);
		expect(notes(b)).toHaveLength(0);
		expect(b.sync.canUndo).toBe(true);
		b.sync.undo();
		expect(notes(b)).toHaveLength(30);
		// Отмена вернула и базу: следующий прогон снова спрашивает, а не отправляет «восстановленное» как удаление
		expect(await b.sync.now()).toBe(false);
		expect(b.sync.status).toBe('mass-delete');
	});

	it('подтверждение фонового удаления не разрешает удаление в ручной группе', async () => {
		const options = { actions: { remarks: 'merge', sources: 'merge' } as const };
		let a = await open('a');
		for (let id = 1; id <= 30; id++) addNote(a, id, `з${id}`);
		a.persisted.writeRaw(SOURCES, { v: 1, d: Array.from({ length: 30 }, (_, id) => source(`s${id + 1}`)) });
		await connect(a, options);
		let b = await open('b');
		await connect(b, options);

		a = await open('a');
		a.remarks.value = {};
		a.persisted.writeRaw(SOURCES, { v: 1, d: [] });
		await a.sync.now();

		b = await open('b');
		await runScheduled(b);
		expect(b.sync.problem?.removals?.map((r) => r.group)).toEqual(['remarks']);
		expect(await b.sync.allow()).toBe(false);
		expect(notes(b)).toHaveLength(30);
		expect(b.persisted.readRaw(SOURCES)?.d).toHaveLength(30);
		expect(b.sync.problem?.removals?.map((r) => r.group)).toEqual(['remarks', 'sources']);
		expect(await b.sync.allow()).toBe(true);
		expect(notes(b)).toHaveLength(0);
		expect(b.persisted.readRaw(SOURCES)?.d).toHaveLength(0);
	});

	it('прогон, остановленный вопросом об удалении, не обнуляет и статистику', async () => {
		let a = await open('a');
		for (let id = 1; id <= 40; id++) addNote(a, id, `n${id}`);
		a.stats.trackComment();
		await connect(a);
		let b = await open('b');
		await connect(b);
		b.remarks.value = {};
		b.stats.statsStore.reset(true);
		await b.sync.now();

		a = await open('a');
		const before = a.stats.ownStats();
		expect(await a.sync.now()).toBe(false);

		expect(a.sync.status).toBe('mass-delete');
		expect(a.stats.ownStats()).toEqual(before);
		// После согласия сброс доходит и сюда
		expect(await a.sync.allow()).toBe(true);
		expect(a.stats.statsStore.value.commentsWritten).toBe(0);
	});

	it('отмена возвращает только принесённое прогоном: правки после него остаются, и в ключах, которых он не менял', async () => {
		const both = { actions: { remarks: 'merge', filters: 'merge' } as const };
		const tags = (d: Device) => (d.persisted.readRaw('redtf:settings:filter')!.d as { tags: string[] }).tags;
		const setTags = (d: Device, next: string[]) => d.persisted.writeRaw('redtf:settings:filter', { v: 1, d: { tags: next, keywords: [], users: [] } });
		let a = await open('a');
		addNote(a, 1, 'своя');
		setTags(a, ['было']);
		await connect(a, both);
		const b = await open('b');
		await connect(b, both);
		addNote(b, 2, 'с телефона');
		await b.sync.now();

		a = await open('a');
		await a.sync.now();
		await runScheduled(a);
		expect(a.sync.canUndo).toBe(true);
		addNote(a, 3, 'после прогона');
		setTags(a, ['было', 'после прогона']);
		a.sync.undo();

		expect(notes(a)).toEqual(['после прогона', 'своя']);
		expect(tags(a)).toEqual(['было', 'после прогона']);
	});

	it('не возвращает старую базу отменой после фоновой отправки новых данных', async () => {
		let a = await open('a');
		await connect(a);
		const b = await open('b');
		await connect(b);
		addNote(b, 1, 'с телефона');
		await b.sync.now();

		a = await open('a');
		await a.sync.now();
		expect(a.sync.canUndo).toBe(true);
		addNote(a, 2, 'с компьютера');
		await runScheduled(a);
		expect(a.sync.canUndo).toBe(false);
		a.sync.undo();
		expect(notes(a)).toEqual(['с компьютера', 'с телефона']);
	});

	it('сбрасывает отмену при фоновом получении данных, даже если отправка оборвалась', async () => {
		let a = await open('a');
		await connect(a);
		let b = await open('b');
		await connect(b);
		addNote(b, 1, 'первая с телефона');
		await b.sync.now();

		a = await open('a');
		await a.sync.now();
		expect(a.sync.canUndo).toBe(true);

		b = await open('b');
		addNote(b, 2, 'вторая с телефона');
		await b.sync.now();

		// Возвращаемся к тому же запуску устройства A, не сбрасывая его отмену в памяти
		disk.data = disks.get('a')!;
		expect(a.sync.canUndo).toBe(true);
		addNote(a, 3, 'своя с компьютера');
		server.stalls = (method) => method === 'PUT';
		await runScheduled(a);
		expect(a.sync.canUndo).toBe(false);
		a.sync.undo();
		expect(notes(a)).toEqual(['вторая с телефона', 'первая с телефона', 'своя с компьютера']);
	});

	it('отвергнутый при подключении токен забывается: окно предложит войти заново', async () => {
		const a = await open('a');
		signIn(a);
		vi.stubGlobal('fetch', async () => Response.json({ error: 'unauthorized' }, { status: 401 }));

		await expect(a.sync.connect({ userId: 7, route: 'main', actions: { remarks: 'merge' }, takeSecrets: false })).rejects.toThrow();

		expect(a.client.savedSyncToken()).toBeUndefined();
	});

	it('после удаления данных с другого устройства сама ничего не отправляет', async () => {
		let a = await open('a');
		addNote(a, 1, 'раз');
		await connect(a);
		let b = await open('b');
		await connect(b);
		await b.sync.deleteServerData();
		expect(b.sync.status).toBe('off');

		a = await open('a');
		expect(await a.sync.now()).toBe(false);
		expect(a.sync.status).toBe('deleted');
		expect(server.snapshot).toBeNull();
		expect(notes(a)).toEqual(['раз']);

		// Залить обратно можно только через окно подключения
		await connect(a);
		expect(server.snapshot).not.toBeNull();
		expect(a.sync.status).toBe('idle');
	});

	it('фоновый прогон после конфликта записи сливает свежий снимок и повторяет', async () => {
		let a = await open('a');
		await connect(a);
		let b = await open('b');
		await connect(b);
		addNote(b, 2, 'пока A отправлял');
		await b.sync.now();
		const winner = { rev: server.rev, snapshot: server.snapshot };

		a = await open('a');
		await a.sync.now();
		addNote(a, 1, 'своя');
		let raced = false;
		server.beforePut = () => {
			if (raced) return;
			raced = true;
			// Кто-то записал снимок между чтением и записью
			server.rev = winner.rev + 5;
		};
		await runScheduled(a);
		expect(a.sync.status).toBe('idle');
		expect(notes(a)).toEqual(['пока A отправлял', 'своя']);
		expect(server.rev).toBe(winner.rev + 6);
	});

	it('«взять с сервера» и «оставить моё» при подключении', async () => {
		const a = await open('a');
		addNote(a, 1, 'серверная');
		await connect(a);

		const b = await open('b');
		addNote(b, 1, 'местная той же записи');
		addNote(b, 2, 'только местная');
		await connect(b, { actions: { remarks: 'server' } });
		expect(notes(b)).toEqual(['серверная']);

		const c = await open('c');
		addNote(c, 3, 'моя');
		await connect(c, { actions: { remarks: 'local' } });
		expect(notes(c)).toEqual(['моя']);
		const d = await open('d');
		await connect(d, { actions: { remarks: 'server' } });
		expect(notes(d)).toEqual(['моя']);
	});

	it('первая отправка на пустой сервер ничего на устройстве не меняет, и отменять нечего', async () => {
		const a = await open('a');
		addNote(a, 1, 'раз');
		// С накопленной статистикой: под статистику других устройств появляется пустой ключ
		a.stats.tick({ area: 'feed', theme: 't' });
		await connect(a);

		expect(a.sync.updated).toEqual([]);
		expect(a.sync.canUndo).toBe(false);
	});

	it('отмена подключения не отправляет возвращённое как удаление на сервере', async () => {
		const a = await open('a');
		addNote(a, 1, 'серверная');
		await connect(a);
		const sent = server.snapshot;

		const b = await open('b');
		addNote(b, 2, 'местная');
		await connect(b, { actions: { remarks: 'server' } });
		b.sync.undo();

		expect(notes(b)).toEqual(['местная']);
		// Без прежней базы синхронизировать нечем: снова окно подключения с выбором
		expect(b.sync.status).toBe('needs-reconnect');
		expect(await b.sync.now()).toBe(false);
		expect(server.snapshot).toBe(sent);
	});

	it('запомненный ключ переживает перезапуск и при повторном подключении', async () => {
		vi.doMock('./keyStore', () => {
			const saved = new Map<Map<string, string>, unknown>();
			return {
				saveKey: async (_: number, key: unknown) => void saved.set(disk.data, key),
				loadKey: async () => saved.get(disk.data),
				forgetKey: async () => void saved.delete(disk.data)
			};
		});
		try {
			let a = await open('a');
			addNote(a, 1, 'раз');
			await connect(a, { create: { encrypted: true, secrets: false } });

			a = await open('a');
			expect(await a.sync.now()).toBe(true);

			a = await open('a');
			const found = await a.sync.preview('main');
			expect(found.locked).toBeUndefined();
			await connect(a);
			expect(notes(a)).toEqual(['раз']);
		} finally {
			vi.doUnmock('./keyStore');
		}
	});

	it('не синхронизирует после смены аккаунта', async () => {
		const a = await open('a');
		await connect(a);
		me.id = 8;
		const before = server.requests.length;

		expect(a.sync.status).toBe('paused');
		expect(await a.sync.now()).toBe(false);
		expect(server.requests.length).toBe(before);
	});

	it('токен прежнего аккаунта новому не достаётся: ни одного запроса с ним', async () => {
		const a = await open('a');
		await connect(a);
		me.id = 8;
		server.requests = [];

		expect(a.client.syncToken(8)).toBeUndefined();
		await expect(a.sync.preview('main')).rejects.toThrow('Вход не сохранился');
		expect(server.requests).toEqual([]);
	});

	it('явный выход забывает токен и тогда, когда после входа так и не подключились', async () => {
		const a = await open('a');
		signIn(a);
		const { syncLogout } = await import('./autoSync');

		syncLogout();

		await vi.waitFor(() => expect(a.sources.sourceStorage.hasToken('redtf-sync')).toBe(false));
	});

	it('перезапуск и вход в синхронизацию не считаются изменением переносимых токенов', async () => {
		let a = await open('a');
		a.sources.sourceStorage.setToken({ manifest: { id: 'src', api: { baseUrl: 'https://src.test' } } } as never, 'token');
		const changed = a.persisted.changedAt('redtf:secrets:source-tokens');
		await new Promise((resolve) => setTimeout(resolve, 10));

		a = await open('a');
		signIn(a);
		a.sources.sourceStorage.removeToken('redtf-sync');

		expect(a.persisted.changedAt('redtf:secrets:source-tokens')).toBe(changed);
	});

	it('интервал автоматического прогона переживает перезапуск', async () => {
		let a = await open('a');
		await connect(a);

		a = await open('a');
		server.requests = [];
		await a.sync.auto();

		expect(server.requests).toEqual([]);
		await runScheduled(a);
		expect(server.requests).not.toEqual([]);
	});

	it('отозванный токен переводит в «подключиться заново», а новый вход продолжает по прежней базе', async () => {
		const a = await open('a');
		addNote(a, 1, 'раз');
		await connect(a);
		await a.sync.logout();
		expect(a.sync.status).toBe('needs-reconnect');

		signIn(a);
		const found = await a.sync.preview('main');
		expect(a.sync.canResume(found)).toBe(true);
	});

	it('запасной адрес — только с согласия, и согласие не переживает ослабления защиты', async () => {
		vi.stubEnv('VITE_SYNC_URL_RU', 'https://mirror.test');
		const a = await open('a');
		await connect(a);
		server.mainDown = true;
		server.requests = [];

		expect(await a.sync.now()).toBe(false);
		expect(a.sync.status).toBe('consent');
		await a.sync.flushStats();
		expect(server.requests.some((r) => r.includes('mirror.test'))).toBe(false);

		expect(await a.sync.allow()).toBe(true);
		expect(server.requests.some((r) => r.includes('mirror.test'))).toBe(true);
		expect(a.sync.config.lastSync?.route).toBe('ru');
		expect(a.sync.config.consent).toEqual({ encrypted: false, secrets: false });

		const { consentCovers } = await import('./sync.svelte');
		expect(consentCovers({ encrypted: true, secrets: false }, { encrypted: false, secrets: false })).toBe(false);
		expect(consentCovers({ encrypted: false, secrets: false }, { encrypted: true, secrets: true })).toBe(true);
	});
});

describe('крупный снимок и замирающий основной адрес', { timeout: 60_000 }, () => {
	/** Заметки со случайным текстом: сжатие их почти не уменьшает, и снимок не помещается в одну часть */
	const fill = (d: Device, from = 100, count = 120) => {
		for (let id = from; id < from + count; id++) addNote(d, id, btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(150)))));
	};
	const sentTo = (host: string, what: string) => server.requests.filter((r) => r === `${what.split(' ')[0]} ${host}/snapshot${what.slice(what.indexOf(' '))}`).length;
	const mirror = () => server.requests.filter((r) => r.includes('mirror.test'));
	/** Мелкое проходит, а передача крупного замирает: отправка частей */
	const stallUpload = (_: string, __: string | null, body: any) => body?.chunk !== undefined;

	it('ездит частями в обе стороны и под шифрованием, ни одно тело не больше предела', async () => {
		let a = await open('a');
		fill(a);
		await connect(a, { create: { encrypted: true, secrets: false } });
		expect(sentTo('sync.test', 'PUT часть')).toBeGreaterThan(1);

		const b = await open('b');
		signIn(b);
		await b.sync.unlockPreview(await b.sync.preview('main'), PHRASE, true);
		expect(sentTo('sync.test', 'GET часть')).toBeGreaterThan(1);
		await connect(b);
		expect(notes(b)).toHaveLength(120);
		addNote(b, 1, 'со второго');
		expect(await b.sync.now()).toBe(true);

		a = await open('a');
		await a.sync.unlock(PHRASE, true);
		expect(notes(a)).toHaveLength(121);
		const { PART_BYTES } = await import('./client');
		expect(server.biggestPart).toBeGreaterThan(CHUNK);
		expect(server.biggestPart).toBeLessThanOrEqual(PART_BYTES);
	});

	it('конфликт при отправке частями: забирает свежий снимок, сливает и повторяет', async () => {
		let a = await open('a');
		await connect(a);
		const b = await open('b');
		await connect(b);
		fill(b);
		await b.sync.now();
		const winner = { rev: server.rev, snapshot: server.snapshot };

		a = await open('a');
		await a.sync.now();
		fill(a, 500, 10);
		let raced = false;
		server.beforePut = () => {
			if (raced) return;
			raced = true;
			// Кто-то записал снимок, пока шли части
			server.rev = winner.rev + 5;
		};
		expect(await a.sync.now()).toBe(true);
		expect(notes(a)).toHaveLength(130);
		expect(server.rev).toBe(winner.rev + 6);
	});

	it.each([
		['отправке частей', stallUpload],
		['сборке', (_: string, __: string | null, body: any) => !!body?.upload && body.chunk === undefined],
		['скачивании частей', (method: string, part: string | null) => method === 'GET' && !!part && part !== '0']
	])('основной замирает на %s: только с согласия идёт запасной, и прогон проходит', async (_, stalls) => {
		vi.stubEnv('VITE_SYNC_URL_RU', 'https://mirror.test');
		const a = await open('a');
		fill(a);
		await connect(a);
		const rev = server.rev;
		fill(a, 500, 5);
		server.stalls = stalls;
		server.requests = [];

		expect(await a.sync.now()).toBe(false);
		expect(a.sync.status).toBe('consent');
		// Прогон статистики мелкий и может пройти по основному, но вопрос о согласии не снимает
		await a.sync.flushStats();
		expect(a.sync.status).toBe('consent');
		expect(mirror()).toEqual([]);
		expect(server.rev).toBe(rev);

		expect(await a.sync.allow()).toBe(true);
		expect(server.rev).toBe(rev + 1);
		expect(a.sync.config.lastSync?.route).toBe('ru');
		expect(mirror().length).toBeGreaterThan(0);
		expect(notes(a)).toHaveLength(125);
	});

	it('маленький снимок, замерший на записи, тоже уходит запасным; без запасного — обычная ошибка сети', async () => {
		const a = await open('a');
		await connect(a);
		addNote(a, 1, 'раз');
		server.stalls = (method) => method === 'PUT';
		server.requests = [];
		expect(await a.sync.now()).toBe(false);
		expect(a.sync.problem).toMatchObject({ reason: 'error', message: expect.stringContaining('связаться') });
		expect(sentTo('sync.test', 'PUT /snapshot')).toBeLessThanOrEqual(1);

		vi.stubEnv('VITE_SYNC_URL_RU', 'https://mirror.test');
		signIn(a);
		expect(await a.sync.now()).toBe(false);
		expect(a.sync.status).toBe('consent');
		expect(await a.sync.allow()).toBe(true);
		expect(a.sync.config.lastSync?.route).toBe('ru');
	});

	it('подключение: основной замер на отправке — согласие спрашивается внутри того же прогона, и отмена цела', async () => {
		vi.stubEnv('VITE_SYNC_URL_RU', 'https://mirror.test');
		const a = await open('a');
		fill(a);
		await connect(a);
		const rev = server.rev;

		const b = await open('b');
		addNote(b, 1, 'местная');
		signIn(b);
		server.stalls = stallUpload;
		server.requests = [];
		const plan = { userId: 7, route: 'main' as const, actions: { remarks: 'merge' as const }, takeSecrets: false };

		await expect(b.sync.connect(plan, async () => false)).rejects.toThrow('согласия');
		expect(b.sync.config.enabled).toBe(false);
		expect(mirror()).toEqual([]);
		expect(server.rev).toBe(rev);

		const c = await open('c');
		addNote(c, 2, 'с третьего');
		signIn(c);
		const asked = vi.fn(async () => true);
		await c.sync.connect(plan, asked);
		expect(asked).toHaveBeenCalledOnce();
		expect(server.rev).toBe(rev + 1);
		expect(c.sync.config.lastSync?.route).toBe('ru');
		expect(c.sync.config.consent).toEqual({ encrypted: false, secrets: false });
		// Прогон один: то, что он принёс на устройство, названо и отменяется
		expect(c.sync.updated).toContain('Заметки о пользователях');
		c.sync.undo();
		expect(notes(c)).toEqual(['с третьего']);
	});

	it('согласие из окна подключения действует и на прогон по прежней базе', async () => {
		vi.stubEnv('VITE_SYNC_URL_RU', 'https://mirror.test');
		const a = await open('a');
		await connect(a);
		addNote(a, 1, 'раз');
		server.mainDown = true;
		a.sync.consentMirror();
		expect(await a.sync.now()).toBe(true);
		expect(a.sync.config.lastSync?.route).toBe('ru');
	});

	it('удаление данных: замершее после проверки связи уходит запасным с тем же согласием', async () => {
		vi.stubEnv('VITE_SYNC_URL_RU', 'https://mirror.test');
		const a = await open('a');
		await connect(a);
		server.stalls = (method) => method === 'DELETE';
		await expect(a.sync.deleteServerData()).rejects.toThrow('согласия');
		expect(server.snapshot).not.toBeNull();
		expect(a.sync.status).toBe('consent');

		a.sync.consentMirror();
		await a.sync.deleteServerData();
		expect(server.snapshot).toBeNull();
		expect(a.sync.status).toBe('off');
	});

	it('ответ на удаление потерялся, а повтор получил отказ: не выдаётся за неудачу удаления', async () => {
		vi.stubEnv('VITE_SYNC_URL_RU', 'https://mirror.test');
		const a = await open('a');
		await connect(a);
		a.sync.consentMirror();
		const real = globalThis.fetch;
		// Основной удаление выполнил и отозвал токен, но ответ не дошёл
		vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
			if (init.method !== 'DELETE') return real(url, init);
			if (new URL(url).host !== 'sync.test') return Response.json({ error: 'bad_token' }, { status: 401 });
			await real(url, init);
			throw new TypeError('lost');
		});

		await expect(a.sync.deleteServerData()).rejects.toThrow('могло уже выполниться');

		expect(server.snapshot).toBeNull();
		expect(a.sync.status).toBe('needs-reconnect');
		expect(a.client.savedSyncToken()).toBeUndefined();
	});
});

describe('шифрование', { timeout: 60_000 }, () => {
	it('второе устройство открывает только фразой; сменённую фразу спрашивают заново', async () => {
		let a = await open('a');
		addNote(a, 1, 'секретная заметка');
		await connect(a, { create: { encrypted: true, secrets: false } });
		expect(atob(server.snapshot!.data)).not.toContain('секретная');

		let b = await open('b');
		signIn(b);
		const found = await b.sync.preview('main');
		expect(found.locked?.encrypted).toBe(true);
		await expect(b.sync.unlockPreview(found, 'не та фраза вовсе', true)).rejects.toThrow('Неверная');
		const opened = await b.sync.unlockPreview(found, PHRASE, true);
		expect(opened.remote).toBeDefined();
		await connect(b);
		expect(notes(b)).toEqual(['секретная заметка']);

		a = await open('a');
		// Без IndexedDB ключ не пережил перезапуск
		expect(await a.sync.now()).toBe(false);
		expect(a.sync.status).toBe('password');
		expect(await a.sync.unlock(PHRASE, true)).toBe(true);
		expect(await a.sync.changePhrase('совсем новая фраза', true)).toBe(true);
		const afterChange = server.snapshot;

		b = await open('b');
		expect(await b.sync.now()).toBe(false);
		expect(b.sync.status).toBe('password');
		await expect(b.sync.unlock(PHRASE, true)).rejects.toThrow('Неверная');
		expect(server.snapshot).toBe(afterChange);
		expect(await b.sync.unlock('совсем новая фраза', true)).toBe(true);
	});

	/** A включил перенос ключей, B — ещё и «Шифровать всё», а A об этом пока не знает */
	async function staleDevice() {
		let a = await open('a');
		a.intelligence.importKeys({ google: { key: 'k-google', origin: 'https://generativelanguage.googleapis.com' } });
		await connect(a, { create: { encrypted: false, secrets: true } });
		const b = await open('b');
		signIn(b);
		await b.sync.unlockPreview(await b.sync.preview('main'), PHRASE, true);
		await connect(b, { takeSecrets: true });
		expect(await b.sync.protect({ encrypted: true }, '', true)).toBe(true);
		// Заодно B удаляет ключ: A узнает об этом при следующем прогоне
		b.intelligence.removeKey('google');
		await b.sync.now();

		a = await open('a');
		await a.sync.unlockPreview(await a.sync.preview('main'), PHRASE, true);
		expect(a.sync.config.protection.encrypted).toBe(false);
		return a;
	}

	it('смена фразы на отставшем устройстве не снимает «Шифровать всё», включённое на другом', async () => {
		const a = await staleDevice();

		expect(await a.sync.changePhrase('другая длинная фраза', true)).toBe(true);

		expect(server.snapshot!.meta).toMatchObject({ encrypted: true, secrets: true });
	});

	it('и выключение переноса ключей на нём тоже', async () => {
		const a = await staleDevice();

		expect(await a.sync.protect({ secrets: false }, '', true)).toBe(true);

		expect(server.snapshot!.meta).toMatchObject({ encrypted: true, secrets: false });
		expect(a.sync.config.protection).toMatchObject({ encrypted: true, secrets: false });
	});

	it('смена защиты называет удалённые здесь ключи и даёт их вернуть', async () => {
		const a = await staleDevice();

		expect(await a.sync.changePhrase('другая длинная фраза', true)).toBe(true);

		expect(Object.keys(a.intelligence.exportKeys())).toEqual([]);
		expect(a.sync.updated).toEqual(['Токены и ключи']);
		a.sync.undo();
		expect(Object.keys(a.intelligence.exportKeys())).toEqual(['google']);
	});

	it('не принимает ослабление защиты без подтверждения', async () => {
		const a = await open('a');
		addNote(a, 1, 'раз');
		await connect(a, { create: { encrypted: true, secrets: false } });
		const plain = await a.crypto.packJson({ keys: { 'redtf:data:remarks': { v: 1, d: {} } } });
		server.rev++;
		server.snapshot = { meta: { formatVersion: 1, encrypted: false, secrets: false }, data: plain };

		expect(await a.sync.now()).toBe(false);
		expect(a.sync.status).toBe('weaker');
		expect(notes(a)).toEqual(['раз']);
		expect(a.sync.config.protection.encrypted).toBe(true);

		await a.sync.allow();
		expect(a.sync.config.protection.encrypted).toBe(false);
	});

	it('токены и ключи: берутся по просьбе, а без неё не берутся и не стираются с сервера', async () => {
		let a = await open('a');
		a.intelligence.setKey('key-a');
		await connect(a, { create: { encrypted: false, secrets: true } });
		expect(server.snapshot!.secrets).toBeDefined();

		let skip = await open('skip');
		signIn(skip);
		await skip.sync.unlockPreview(await skip.sync.preview('main'), PHRASE, true);
		await connect(skip);
		expect(skip.intelligence.exportKeys()).toEqual({});
		expect(skip.sync.held).toBe(1);
		await skip.sync.now();
		expect(skip.intelligence.exportKeys()).toEqual({});

		let b = await open('b');
		signIn(b);
		await b.sync.unlockPreview(await b.sync.preview('main'), PHRASE, true);
		await connect(b, { takeSecrets: true });
		expect(b.intelligence.exportKeys().google?.key).toBe('key-a');

		// Ключ удалили из-за утечки: он уходит отовсюду, где был, и не возвращается
		a = await open('a');
		await a.sync.unlock(PHRASE, true);
		expect(a.intelligence.exportKeys().google?.key).toBe('key-a');
		a.intelligence.setKey('');
		await a.sync.now();

		b = await open('b');
		await b.sync.unlock(PHRASE, true);
		expect(b.intelligence.exportKeys()).toEqual({});
	});

	it('включённый на другом устройстве перенос не стирает чужие ключи устройством без своих', async () => {
		let a = await open('a');
		await connect(a);
		let b = await open('b');
		await connect(b);

		a = await open('a');
		a.intelligence.setKey('key-a');
		expect(await a.sync.protect({ encrypted: false, secrets: true }, PHRASE, true)).toBe(true);

		b = await open('b');
		expect(await b.sync.now()).toBe(false);
		expect(await b.sync.unlock(PHRASE, true)).toBe(true);
		await b.sync.now();

		a = await open('a');
		await a.sync.unlock(PHRASE, true);
		expect(a.intelligence.exportKeys().google?.key).toBe('key-a');
		b = await open('b');
		await b.sync.unlock(PHRASE, true);
		expect(await b.sync.takeSecrets()).toBe(true);
		expect(b.intelligence.exportKeys().google?.key).toBe('key-a');
	});

	const OWNER = { manifest: { id: 'src', api: { baseUrl: 'https://src.test' } } } as never;
	const setSourceToken = (d: Device, token: string) => d.sources.sourceStorage.setToken(OWNER, token);
	const sourceToken = (d: Device) => d.sources.sourceStorage.getToken(OWNER);
	/** Времена изменения различаются хотя бы на миллисекунды */
	const later = () => new Promise((resolve) => setTimeout(resolve, 15));

	/** A переносит токен источника, B подключён и взял его */
	async function sharedToken() {
		const a = await open('a');
		setSourceToken(a, 'v1');
		await connect(a, { create: { encrypted: false, secrets: true } });
		const b = await open('b');
		signIn(b);
		await b.sync.unlockPreview(await b.sync.preview('main'), PHRASE, true);
		await connect(b, { takeSecrets: true });
		expect(sourceToken(b)).toBe('v1');
	}

	it('незаписавшийся токен не считается своим и не стирается потом с сервера', async () => {
		await sharedToken();
		let a = await open('a');
		await a.sync.unlock(PHRASE, true);
		await later();
		setSourceToken(a, 'v2');
		await a.sync.now();

		let b = await open('b');
		const write = globalThis.localStorage.setItem;
		const full = vi.spyOn(globalThis.localStorage, 'setItem').mockImplementation((key, value) => {
			if (key === 'redtf:secrets:source-tokens') throw new Error('QuotaExceededError');
			write(key, value);
		});
		expect(await b.sync.unlock(PHRASE, true)).toBe(false);
		expect(b.sync.problem?.message).toContain('нет места');
		expect(sourceToken(b)).toBe('v1');
		full.mockRestore();

		b = await open('b');
		expect(await b.sync.unlock(PHRASE, true)).toBe(true);
		expect(sourceToken(b)).toBe('v2');
		a = await open('a');
		await a.sync.unlock(PHRASE, true);
		expect(sourceToken(a)).toBe('v2');
	});

	it('повтор после конфликта не возвращает токен, принесённый первой попыткой', async () => {
		await sharedToken();
		const a = await open('a');
		await a.sync.unlock(PHRASE, true);
		await later();
		setSourceToken(a, 'v2');
		await a.sync.now();
		const second = { rev: server.rev, snapshot: server.snapshot };
		await later();
		setSourceToken(a, 'v3');
		await a.sync.now();
		const third = { rev: server.rev, snapshot: server.snapshot };

		// B начинает со снимка с v2, а пока отправляет своё, на сервере оказывается v3
		Object.assign(server, second);
		const b = await open('b');
		await later();
		// Своя правка другого секрета, сделанная позже v3, спора за токен не выигрывает
		b.intelligence.setKey('key-b');
		server.beforePut = () => {
			server.beforePut = null;
			Object.assign(server, third);
		};
		expect(await b.sync.unlock(PHRASE, true)).toBe(true);

		expect(sourceToken(b)).toBe('v3');
		expect(b.intelligence.exportKeys().google?.key).toBe('key-b');
		const again = await open('a');
		await again.sync.unlock(PHRASE, true);
		expect(sourceToken(again)).toBe('v3');
		expect(again.intelligence.exportKeys().google?.key).toBe('key-b');
	});

	it('пустой сервер заполнили, пока выбирали защиту: ничего не отправляется', async () => {
		await connect(await open('a'));
		const filled = server.snapshot;
		const b = await open('b');
		addNote(b, 1, 'только под шифром');

		await expect(connect(b, { create: { encrypted: true, secrets: false } })).rejects.toThrow('появились данные');

		expect(server.snapshot).toBe(filled);
		expect(b.sync.status).toBe('off');
	});

	it('повтор после потерянного ответа не принимает свою запись за чужую', async () => {
		const a = await open('a');
		const respond = globalThis.fetch;
		let lose = true;
		vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
			const response = await respond(url, init);
			if (lose && init.method === 'PUT' && response.ok) {
				lose = false;
				throw new TypeError('lost');
			}
			return response;
		});
		await expect(connect(a, { create: { encrypted: true, secrets: false } })).rejects.toThrow();

		await connect(a, { create: { encrypted: true, secrets: false } });

		expect(a.sync.status).toBe('idle');
		expect(server.snapshot!.meta.encrypted).toBe(true);
	});
});

describe('сброс статистики при синхронизации', { timeout: 60_000 }, () => {
	const watch = (d: Device, seconds: number) => {
		for (let i = 0; i < seconds; i++) d.stats.tick({ area: 'feed', theme: 't' });
		d.stats.flush();
	};
	const seconds = (d: Device) => d.stats.statsStore.value.seconds;

	it('действует на все устройства, а впервые подключённое сохраняет своё', async () => {
		let a = await open('a');
		watch(a, 5);
		await connect(a);
		let b = await open('b');
		watch(b, 3);
		await connect(b);
		expect(seconds(b)).toBe(8);

		a = await open('a');
		await a.sync.now();
		a.stats.statsStore.reset(true);
		await a.sync.flushStats();
		expect(seconds(a)).toBe(0);

		b = await open('b');
		watch(b, 2);
		await b.sync.flushStats();
		expect(seconds(b)).toBe(0);
		watch(b, 4);
		await b.sync.flushStats();
		expect(seconds(b)).toBe(4);

		// Новый телефон с накопленным не стирается из-за давнего сброса
		const c = await open('c');
		watch(c, 10);
		await connect(c);
		expect(seconds(c)).toBe(14);

		a = await open('a');
		await a.sync.flushStats();
		expect(seconds(a)).toBe(14);
	});

	it('сбросы до подключения не стирают данные сервера', async () => {
		let a = await open('a');
		watch(a, 5);
		await connect(a);

		const b = await open('b');
		watch(b, 1);
		b.stats.statsStore.reset(true);
		b.stats.statsStore.reset(true);
		watch(b, 2);
		await connect(b);
		expect(seconds(b)).toBe(7);

		a = await open('a');
		await a.sync.flushStats();
		expect(seconds(a)).toBe(7);
	});
});
