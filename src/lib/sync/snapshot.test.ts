import { describe, expect, it, vi } from 'vitest';

const device = vi.hoisted(() => {
	let data = new Map<string, string>();
	const listeners: ((e: unknown) => void)[] = [];
	const storage = {
		getItem: (key: string) => data.get(key) ?? null,
		setItem: (key: string, value: string) => void data.set(key, String(value)),
		removeItem: (key: string) => void data.delete(key),
		key: (index: number) => [...data.keys()][index] ?? null,
		get length() {
			return data.size;
		}
	};
	Object.defineProperty(globalThis, 'localStorage', { value: storage, writable: true });
	// Хранилища подхватывают чужую запись по событию storage (другая вкладка): им же подменяем всё устройство
	globalThis.addEventListener = ((type: string, listener: (e: unknown) => void) => {
		if (type === 'storage') listeners.push(listener);
	}) as typeof globalThis.addEventListener;
	return {
		/** Сделать текущим другое устройство; возвращает прежнее */
		use(next: Map<string, string>) {
			const previous = data;
			data = next;
			for (const listener of listeners) listener({ storageArea: storage, key: null });
			return previous;
		}
	};
});

import type { SourceManifest, SourceState } from '$lib/api/sources/types';
import { authStorage } from '$lib/storage/auth.svelte';
import { intelligence } from '$lib/storage/intelligence.svelte';
import { changedAt, listKeys, readRaw } from '$lib/storage/persisted.svelte';
import { pinnedSubsites } from '$lib/storage/pinnedSubsites.svelte';
import { remarks } from '$lib/storage/remarks.svelte';
import { flushSeen, markSeen } from '$lib/storage/seen.svelte';
import { settings, type ProxyItem } from '$lib/storage/settings.svelte';
import { sourceStorage } from '$lib/storage/sources.svelte';
import { DEVICES_KEY, emptyStats, flush as flushStats, STATS_KEY, statsStore, tick } from '$lib/storage/stats.svelte';
import type { ServerState } from './client';
import { packJson, unpackJson } from './crypto';
import { OPEN, runCycle, type SyncBase } from './cycle';
import { SETTINGS_KEY, type GroupId } from './groups';
import { mergeSnapshots } from './merge';
import { apply, applySources, collect, type Snapshot } from './snapshot';

const REMARKS = 'redtf:data:remarks';
const SOURCES = 'redtf:data:sources';
const INTELLIGENCE = 'redtf:settings:intelligence';
const SEEN = 'redtf:data:seen-posts';
const raw = (d: unknown, v = 1) => JSON.stringify({ v, d });
/** Статистика, накопленная до синхронизации: без id устройства */
const own = (seconds: number) => raw({ ...emptyStats(new Date(2026, 0, 1)), seconds }, 2);
const remark = (text: string) => ({ text, name: 'n', updatedAt: '' });
const proxy = (id: string, url: string, isPreset = false, enabled = true): ProxyItem => ({ id, name: id, url, enabled, isPreset });
const { enabled: _, ...ownProxy } = proxy('own', 'https://o.test');

const manifest = (id: string, baseUrl = 'https://api.test'): SourceManifest => ({
	manifestVersion: 1,
	id,
	name: id,
	description: '',
	version: '1.0.0',
	author: { name: 'a' },
	api: { baseUrl },
	auth: { type: 'none' },
	permissions: [{ id: 'write:comments', description: '' }],
	endpoints: {},
	responseFormat: 'redtf-native',
	responseMapping: null
});
const source = (id: string, patch: Partial<SourceState> = {}): SourceState => ({
	manifestUrl: `https://m.test/${id}.json`,
	manifest: manifest(id),
	enabled: true,
	grantedPermissions: [],
	addedAt: 1,
	lastUpdated: 2,
	isBuiltin: false,
	...patch
});
/** Запись так, как она приходит в снимке: без поля устройства */
const incoming = ({ enabled: _, ...rest }: SourceState): Omit<SourceState, 'enabled'> => rest;

describe('collect', () => {
	it('берёт только выбранные группы, без полей устройства, встроенных прокси и секретов', () => {
		settings.patch({ haptics: false, watermark: false, proxies: [proxy('preset', 'https://p.test', true), proxy('own', 'https://o.test')] });
		remarks.value = { 1: { text: 't', name: 'n', updatedAt: '' } };
		sourceStorage.sources = [source('s')];
		sourceStorage.setToken(source('s'), 'secret-token');
		authStorage.logout();
		localStorage.setItem('redtf:theme:removed', JSON.stringify({ v: 1, d: { palette: 'dark' } }));

		const all = collect(['app', 'themes', 'proxies', 'sources']);
		const d = all.keys[SETTINGS_KEY].d as Record<string, unknown>;

		expect(d.watermark).toBe(false);
		expect(d).not.toHaveProperty('haptics');
		expect(d.proxies).toEqual([ownProxy]);
		expect(all.keys[SOURCES].d).toEqual([incoming(source('s'))]);
		expect(all.keys['redtf:theme:removed'].d).toEqual({ paletteMode: 'dark', darkPalette: 'dark' });
		expect(all.keys).not.toHaveProperty(REMARKS);
		expect(Object.keys(all.keys).filter((key) => /secrets|cache|setup/.test(key))).toEqual([]);
		expect(JSON.stringify(all)).not.toContain('secret-token');
		expect(all.keys[SETTINGS_KEY].t).toBeGreaterThan(0);
		expect(collect(['proxies']).keys[SETTINGS_KEY].d).toEqual({ proxies: [ownProxy] });
	});
});

describe('apply', () => {
	it('накладывает настройки поверх локальных и не трогает поля устройства и встроенные прокси', () => {
		settings.patch({
			haptics: false,
			watermark: true,
			proxies: [proxy('preset', 'https://p.test', true), proxy('old', 'https://old.test'), proxy('kept', 'https://k.test'), proxy('moved', 'https://m.test')]
		});

		apply(
			{
				keys: {
					[SETTINGS_KEY]: {
						v: 7,
						d: {
							watermark: false,
							haptics: true,
							proxies: [
								proxy('kept', 'https://k.test', false, false),
								{ ...proxy('moved', 'https://evil.test'), linkUrl: 'javascript:alert(1)', linkText: 'x' },
								proxy('new', 'https://new.test'),
								proxy('preset', 'https://evil.test'),
								proxy('http', 'http://evil.test')
							]
						},
						t: 100
					}
				}
			},
			['app', 'proxies'], 'file'
		);

		expect(settings.value.watermark).toBe(false);
		expect(settings.value.haptics).toBe(false);
		// Свой прокси с прежним адресом остаётся включённым, с новым адресом и новый — приходят выключенными
		expect(settings.value.proxies).toEqual([
			proxy('preset', 'https://p.test', true),
			proxy('kept', 'https://k.test'),
			proxy('moved', 'https://evil.test', false, false),
			proxy('new', 'https://new.test', false, false)
		]);
	});

	it('значение с другого устройства получает его время, а из файла — нынешнее', () => {
		apply({ keys: { [REMARKS]: { v: 1, d: { 2: { text: 'a' } }, t: 123 } } }, ['remarks'], 'file');
		expect(remarks.value).toEqual({ 2: { text: 'a' } });
		expect(changedAt(REMARKS)).toBe(123);

		apply({ keys: { [REMARKS]: { v: 1, d: { 3: { text: 'b' } } } } }, ['remarks'], 'file');
		expect(changedAt(REMARKS)).toBeGreaterThan(123);
	});

	it('пропускает выключенную группу, более новую версию, чужой вид значения и неизменившийся ключ', () => {
		const before = readRaw(REMARKS);
		const of = (v: number, d: unknown) => ({ keys: { [REMARKS]: { v, d } } });

		const at = changedAt(REMARKS);
		expect(apply(of(1, {}), ['seen'], 'file').keys).toEqual({});
		expect(apply(of(2, {}), ['remarks'], 'file').keys).toEqual({});
		expect(apply(of(1, []), ['remarks'], 'file').keys).toEqual({});
		// Совпадающее не пишется заново, но в базу идёт
		expect(apply(of(1, before!.d), ['remarks'], 'file')).toMatchObject({ keys: { [REMARKS]: { d: before!.d } } });
		expect(readRaw(REMARKS)).toEqual(before);
		expect(changedAt(REMARKS)).toBe(at);
	});

	it('не пишет секреты, даже если они есть в снимке', () => {
		apply({ keys: { 'redtf:secrets:source-tokens': { v: 1, d: {} } } }, ['sources', 'app'], 'file');
		expect(sourceStorage.getToken(source('s'))).toBe('secret-token');
	});

	it('адрес провайдера ИИ: без HTTPS и у провайдеров с постоянным адресом отбрасывается, модели — только строки', () => {
		intelligence.setProvider('custom');
		intelligence.setBaseUrl('https://mine.test/v1');
		const providers = (d: unknown) => (d as { providers: Record<string, unknown> }).providers;

		apply(
			{
				keys: {
					[INTELLIGENCE]: {
						v: 1,
						d: {
							enabled: true,
							providerId: 'custom',
							providers: { custom: { baseUrl: 'http://evil.test/v1', models: { llm: 'm', embedding: 5 } }, google: { baseUrl: 'https://evil.test' }, nope: {} }
						}
					}
				}
			},
			['app'], 'file'
		);
		expect(providers(readRaw(INTELLIGENCE)!.d)).toEqual({ custom: { baseUrl: 'https://mine.test/v1', models: { llm: 'm' } }, google: {} });
		expect(intelligence.endpoint.baseUrl).toBe('https://mine.test/v1');

		apply({ keys: { [INTELLIGENCE]: { v: 1, d: { enabled: true, providerId: 'custom', providers: { custom: { baseUrl: 'https://other.test/v1' } } } } } }, ['app'], 'file');
		expect(intelligence.endpoint.baseUrl).toBe('https://other.test/v1');
	});
});

describe('applySources', () => {
	it('отбрасывает записи с негодным манифестом или формой, а встроенность берёт с устройства', () => {
		const local = [source('builtin-only', { isBuiltin: true }), source('dtf-extended-feed', { isBuiltin: true, manifest: { ...manifest('dtf-extended-feed') } })];
		const result = applySources(local, [
			null,
			{ ...incoming(source('http')), manifest: manifest('http', 'http://evil.test') },
			{ ...incoming(source('bad-perms')), grantedPermissions: 'all' },
			{ ...incoming(source('no-url')), manifestUrl: 5 },
			// Чужое объявление встроенности не помогает занять зарезервированный id
			{ ...incoming(source('dtf-deleted-comments')), isBuiltin: true },
			{ ...incoming(source('mixed')), isBuiltin: true, grantedPermissions: ['write:comments', 7], addedAt: 'x', extra: 1 },
			incoming(source('mixed')),
			incoming(source('dtf-extended-feed'))
		]);

		expect(result).toEqual([
			{ ...source('mixed', { grantedPermissions: ['write:comments'], addedAt: 0 }), enabled: false, needsReview: true },
			source('dtf-extended-feed', { isBuiltin: true }),
			// Встроенный источник удалить нельзя: снимок без него его не убирает
			source('builtin-only', { isBuiltin: true })
		]);
	});

	it('включённым остаётся только источник без новых адреса, манифеста и разрешений', () => {
		const local = ['same', 'url', 'api', 'perm', 'off'].map((id) => source(id, { enabled: id !== 'off', grantedPermissions: ['write:comments'] }));
		const enabled = applySources(local, [
			incoming(local[0]),
			{ ...incoming(local[1]), manifestUrl: 'https://evil.test/m.json' },
			{ ...incoming(local[2]), manifest: manifest('api', 'https://evil.test') },
			{ ...incoming(local[3]), grantedPermissions: ['write:comments', 'mutate:comments:replace'] },
			incoming(local[4]),
			incoming(source('new'))
		]).map((s) => [s.manifest.id, s.enabled]);

		expect(Object.fromEntries(enabled)).toEqual({ same: true, url: false, api: false, perm: false, off: false, new: false });
		// Новое и изменившееся до включения просят показать разрешения; отметка держится, пока пользователь их не посмотрел
		const next = applySources(local, [incoming(local[0]), incoming(local[4]), incoming(source('new'))]);
		expect(next.slice(0, 3).map((s) => !!s.needsReview)).toEqual([false, false, true]);
		expect(applySources(next, [incoming(next[2])])[0].needsReview).toBe(true);
		// Меньше разрешений — не повод выключать
		expect(applySources(local, [{ ...incoming(local[0]), grantedPermissions: [] }])[0].enabled).toBe(true);
	});
});

describe('синхронизация двух устройств', () => {
	const GROUPS: GroupId[] = ['proxies', 'sources'];
	const server: ServerState = { rev: 0, snapshot: null };
	const bases = new Map<Map<string, string>, SyncBase>();
	let uploads = 0;

	const content = async () => (await unpackJson(server.snapshot!.data)) as Snapshot;
	/** Положить на сервер это содержимое, будто его отправило другое устройство */
	async function replaceContent(next: Snapshot) {
		server.rev++;
		server.snapshot = { ...server.snapshot!, data: await packJson(next) };
	}
	function reset() {
		server.rev = 0;
		server.snapshot = null;
		bases.clear();
	}

	/** Один прогон устройства; возвращает изменённые на нём ключи и ушло ли что-то на сервер */
	async function cycle(storage: Map<string, string>, groups: GroupId[] = GROUPS) {
		device.use(storage);
		const before = uploads;
		const result = await runCycle({
			userId: 7,
			device: 'тест',
			first: { ...server },
			put: async ({ baseRev, device: name, meta, data }) => {
				expect(baseRev).toBe(server.rev);
				uploads++;
				server.rev++;
				server.snapshot = { meta, data, device: name, updatedAt: 1 };
				return { saved: true };
			},
			groups,
			enabled: groups,
			expected: OPEN,
			change: server.snapshot ? undefined : OPEN,
			keys: [],
			base: bases.get(storage),
			secrets: 'merge',
			current: () => true
		});
		bases.set(storage, result.base);
		return { changed: result.changed, pushed: uploads > before };
	}

	it('новое приходит выключенным, выключение не возвращается на первое устройство, повторный цикл ничего не меняет', async () => {
		const [a, b] = [new Map<string, string>(), new Map<string, string>()];
		const previous = device.use(a);
		settings.patch({ proxies: [proxy('own', 'https://o.test')] });
		sourceStorage.sources = [source('s')];

		await cycle(a);
		expect((await cycle(b)).changed).toEqual(['proxies', 'sources']);
		expect(settings.value.proxies.find((p) => p.id === 'own')?.enabled).toBe(false);
		expect(sourceStorage.sources.map((s) => s.enabled)).toEqual([false]);
		expect(JSON.stringify(await content())).not.toContain('enabled');

		// Первое устройство своё «включено» не теряет, и никто больше ничего не пишет
		expect(await cycle(a)).toEqual({ changed: [], pushed: false });
		expect(settings.value.proxies.find((p) => p.id === 'own')?.enabled).toBe(true);
		expect(sourceStorage.sources.map((s) => s.enabled)).toEqual([true]);
		expect(await cycle(b)).toEqual({ changed: [], pushed: false });
		expect(sourceStorage.sources.map((s) => s.enabled)).toEqual([false]);

		// Включили на втором устройстве — на первом ничего не меняется
		sourceStorage.sources = sourceStorage.sources.map((s) => ({ ...s, enabled: true }));
		expect((await cycle(b)).changed).toEqual([]);
		expect(await cycle(a)).toEqual({ changed: [], pushed: false });
		expect(sourceStorage.sources.map((s) => s.enabled)).toEqual([true]);
		device.use(previous);
	});

	it('включённая позже группа объединяется, ключ более новой версии не попадает в базу, статистика не удваивается', async () => {
		reset();
		const ALL: GroupId[] = ['seen', 'stats'];
		const a = new Map([[SEEN, raw(['a1'])], [STATS_KEY, own(1000)]]);
		const b = new Map([[SEEN, raw(['b1'])], [STATS_KEY, own(50)]]);
		const previous = device.use(a);

		await cycle(a, ALL);
		await cycle(b, ['stats']);
		expect(readRaw(SEEN)!.d).toEqual(['b1']);
		expect(bases.get(b)!.keys).not.toHaveProperty(SEEN);
		expect(statsStore.value.seconds).toBe(1050);

		// Группу включили: журналы объединяются, а не затирают друг друга
		await cycle(b, ALL);
		expect(readRaw(SEEN)!.d).toEqual(['b1', 'a1']);
		await cycle(a, ALL);
		expect(readRaw(SEEN)!.d).toEqual(['b1', 'a1']);
		expect(statsStore.value.seconds).toBe(1050);

		// Ни повторы, ни потерянная база не удваивают статистику
		bases.delete(a);
		await cycle(a, ALL);
		await cycle(b, ALL);
		expect(statsStore.value.seconds).toBe(1050);

		// Журнал на сервере записан более новой версией: устройство его не применяет, база остаётся прежней
		const before = bases.get(b)!.keys[SEEN];
		await replaceContent({ keys: { ...(await content()).keys, [SEEN]: { v: 99, d: { future: true }, t: 1 } } });
		await cycle(b, ALL);
		expect(readRaw(SEEN)!.d).toEqual(['b1', 'a1']);
		expect(bases.get(b)!.keys[SEEN]).toEqual(before);
		expect((await content()).keys[SEEN].v).toBe(99);
		device.use(previous);
	});

	it('правка после сбора снимка не затирается, очереди прочитанного и статистики не теряются', () => {
		const groups: GroupId[] = ['remarks', 'seen', 'stats'];
		const other = { ...emptyStats(), seconds: 100, updated: 1 };
		const remote: Snapshot = {
			keys: {
				[REMARKS]: { v: 1, d: { 1: remark('server') }, t: 5 },
				[SEEN]: { v: 1, d: ['dtf_1'], t: 5 },
				[DEVICES_KEY]: { v: 2, d: { other }, t: 5 }
			}
		};
		const previous = device.use(new Map([[REMARKS, raw({ 2: remark('local') })], [STATS_KEY, own(10)]]));
		settings.patch({ hideSeen: true });

		const local = collect(groups);
		const merged = mergeSnapshots(undefined, local, remote, groups);
		remarks.patch({ 3: remark('during') });
		markSeen({ id: 9, sourceId: 'dtf' });
		for (let i = 0; i < 3; i++) tick({ area: 'feed', theme: 'redtf' });
		flushStats();

		expect(apply(merged, groups, local).keys).not.toHaveProperty(REMARKS);
		expect(Object.keys(remarks.value)).toEqual(['2', '3']);
		flushSeen();
		expect(readRaw(SEEN)!.d).toEqual(['dtf_1', 'dtf_9']);
		expect(statsStore.value.seconds).toBe(113);

		// Повтор цикла сливает и правку
		const again = collect(groups);
		expect(apply(mergeSnapshots(undefined, again, remote, groups), groups, again).keys).toHaveProperty(REMARKS);
		expect(Object.keys(remarks.value)).toEqual(['1', '2', '3']);
		device.use(previous);
	});
});

describe('apply: неудачная запись и чужие данные', () => {
	it('неудачная запись бросает ошибку и не ставит время', () => {
		const previous = device.use(new Map());
		const error = vi.spyOn(console, 'error').mockImplementation(() => {});
		const setItem = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
			throw new DOMException('quota', 'QuotaExceededError');
		});

		expect(() => apply({ keys: { [REMARKS]: { v: 1, d: { 1: remark('x') }, t: 5 } } }, ['remarks'], 'file')).toThrow();
		expect(changedAt(REMARKS)).toBe(0);
		setItem.mockRestore();
		error.mockRestore();
		device.use(previous);
	});

	const ALL: GroupId[] = ['app', 'themes', 'filters', 'remarks', 'hidden', 'seen', 'stats'];
	const STATS = { ...emptyStats(new Date(2026, 0, 1)), seconds: 5, days: { '2026-01-01': 5 }, authorsRead: { dtf_1: { id: 1, sourceId: 'dtf', name: 'a', count: 1 } }, updated: 3, device: 'other' };
	/** Реалистичные значения всех синхронизируемых ключей: необязательные поля, поля новой версии, тема-форк */
	const LEGIT: Snapshot['keys'] = {
		[SETTINGS_KEY]: { v: 7, d: { watermark: false, hideSeenFeeds: { popular: false }, remarkView: 'dot', autoCheckUpdates: false, futureField: { a: 1 } } },
		'redtf:settings:reactions': { v: 1, d: { rules: { 1: { kind: 'negative', weight: -1 } }, like: 2, dislike: 23, favorites: [1, 2], rank: false } },
		'redtf:settings:pinned-subsites': { v: 1, d: { visible: true, items: [{ id: 64953, name: 'Игры', avatarUrl: 'https://leonardo.osnova.io/x/' }, { id: 5, name: 'Без картинки' }] } },
		[INTELLIGENCE]: { v: 1, d: { enabled: true, providerId: 'openai', providers: { openai: { models: { llm: 'gpt' } } } } },
		'redtf:data:feedNotice': { v: 1, d: { firstSeen: 1, hiddenUntil: 2, dismissed: true } },
		'redtf:data:radio': {
			v: 1,
			d: {
				favorites: [{ id: 'preset:nightride', name: 'Nightride FM', url: 'https://stream.nightride.fm/nightride.mp3', source: 'preset' }],
				custom: [{ id: 'custom:1', name: 'My Stream', url: 'https://radio.example.com/live.mp3', source: 'custom' }]
			}
		},
		'redtf:settings:filter': { v: 1, d: { tags: ['a'], keywords: ['b c'], users: [{ id: 1, name: 'n' }], mode: 'hard', filterPosts: true, filterNews: false, filterComments: true } },
		[REMARKS]: { v: 1, d: { 5: { text: 't', color: 'red', name: 'n', updatedAt: '2026-01-01' }, 6: { text: 'u', name: 'm', updatedAt: '' } } },
		'redtf:data:hidden-posts': { v: 1, d: [{ id: 1, authorId: 2, authorName: 'x', hiddenAt: '2026-01-02' }, { id: 3, hiddenAt: '2026-01-01' }] },
		[SEEN]: { v: 1, d: ['dtf_1', 'src_2'] },
		[DEVICES_KEY]: { v: 2, d: { other: STATS } },
		'redtf:theme:redtf': { v: 2, d: { paletteMode: 'dark', darkPalette: 'dark' } },
		'redtf:theme:my-fork': { v: 2, d: { paletteMode: 'dark', darkPalette: 'dark', accent: '#f00', dense: true, size: 2 } }
	};

	it('законные значения всех ключей принимаются как есть', () => {
		const previous = device.use(new Map());
		const applied = apply({ keys: LEGIT }, ALL, 'file');

		expect(Object.keys(applied.keys).toSorted()).toEqual(Object.keys(LEGIT).toSorted());
		for (const [key, entry] of Object.entries(LEGIT)) {
			// Частичные значения дополняются локальными полями
			if (Array.isArray(entry.d)) expect(readRaw(key)!.d).toEqual(entry.d);
			else expect(readRaw(key)!.d).toMatchObject(entry.d as object);
		}
		device.use(previous);
	});

	it('негодные поля остаются локальными, лишние темы и картинки с чужих адресов не принимаются', () => {
		const previous = device.use(new Map());
		const foreign = Object.fromEntries(Array.from({ length: 25 }, (_, i) => [`redtf:theme:fork-${i}`, { v: 2, d: { paletteMode: 'dark', darkPalette: 'dark' } }]));
		apply(
			{
				keys: {
					...foreign,
					'redtf:theme:huge': { v: 2, d: { x: 'a'.repeat(5000) } },
					'redtf:theme:nested': { v: 2, d: { x: { y: 1 } } },
					[SETTINGS_KEY]: { v: 7, d: { watermark: 'yes', theme: 5, remarkView: 'dot' } },
					'redtf:settings:pinned-subsites': { v: 1, d: { items: [{ id: 1, name: 'a', avatarUrl: 'https://evil.test/p.png' }, { id: 1, name: 'b' }, null] } },
					'redtf:settings:filter': { v: 1, d: { tags: ['a', 'a', 5], users: [null, { id: 1, name: 'n' }, { id: 1, name: 'm' }] } },
					'redtf:data:hidden-posts': { v: 1, d: [{ id: 1 }, { id: 2, hiddenAt: 'x' }] },
					'redtf:data:radio': {
						v: 1,
						d: {
							favorites: [
								{ id: 'ok', name: 'Valid', url: 'https://stream.example.com/live.mp3', source: 'preset' },
								{ id: 'bad-http', name: 'Insecure', url: 'http://evil.test/live.mp3', source: 'custom' },
								{ id: 'ok', name: 'Duplicate', url: 'https://dup.example.com/live.mp3', source: 'custom' }
							],
							custom: []
						}
					},
					[DEVICES_KEY]: { v: 2, d: { other: { ...STATS, hours: 'x', seconds: '5' }, bad: 7 } }
				}
			},
			ALL, 'file'
		);

		expect(listKeys('redtf:theme:fork-')).toHaveLength(20);
		expect(readRaw('redtf:theme:huge')).toBeUndefined();
		expect(readRaw('redtf:theme:nested')).toBeUndefined();
		expect(settings.value).toMatchObject({ watermark: true, theme: 'redtf', remarkView: 'dot' });
		expect(pinnedSubsites.value.items).toEqual([{ id: 1, name: 'a' }]);
		expect(readRaw('redtf:settings:filter')!.d).toMatchObject({ tags: ['a'], users: [{ id: 1, name: 'n' }] });
		expect(readRaw('redtf:data:hidden-posts')!.d).toEqual([{ id: 2, hiddenAt: 'x' }]);
		expect((readRaw('redtf:data:radio')!.d as any).favorites).toEqual([
			{ id: 'ok', name: 'Valid', url: 'https://stream.example.com/live.mp3', source: 'preset' }
		]);
		expect(readRaw(DEVICES_KEY)!.d).toEqual({ other: { ...STATS, hours: emptyStats().hours, seconds: 0 } });
		expect(statsStore.value.hours).toHaveLength(24);
		device.use(previous);
	});
});
