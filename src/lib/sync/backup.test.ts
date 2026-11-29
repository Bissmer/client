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

import { intelligence } from '$lib/storage/intelligence.svelte';
import { readRaw, writeRaw } from '$lib/storage/persisted.svelte';
import { remarks } from '$lib/storage/remarks.svelte';
import { settings } from '$lib/storage/settings.svelte';
import { sourceStorage } from '$lib/storage/sources.svelte';
import { DEVICES_KEY, emptyStats, flush, STATS_KEY, STATS_VERSION, statsStore, tick, type Stats } from '$lib/storage/stats.svelte';
import { backupGroups, backupReview, createBackup, openBackup, readBackup, restoreBackup, type BackupOptions } from './backup';
import type { GroupId } from './groups';

const PASSWORD = 'correct horse battery';
const GROUPS: GroupId[] = ['app', 'remarks', 'proxies'];
const source = { manifest: { id: 'src', api: { baseUrl: 'https://src.test' } } } as never;
const make = (options: Partial<BackupOptions> = {}) =>
	createBackup({ groups: GROUPS, encrypt: false, secrets: false, password: PASSWORD, app: '1', ...options });
const note = (text: string) => ({ text, name: 'n', updatedAt: '' });

beforeEach(() => {
	remarks.value = { 1: note('из копии') };
	settings.patch({ watermark: false });
	intelligence.setProvider('google');
	intelligence.setKey('ai-secret');
	sourceStorage.importTokens({ src: { token: 'source-secret', origin: 'https://src.test' } });
});

// Подменённая запись в хранилище не должна пережить упавший тест
afterEach(() => void vi.restoreAllMocks());

// PBKDF2 медленный намеренно: под нагрузкой всего набора тесты с паролем не укладываются в 5 с
describe('резервная копия', { timeout: 30_000 }, () => {
	it('без переключателей открыта, без пароля и без секретов', async () => {
		const text = await make();

		expect(text).toContain('из копии');
		expect(text).not.toContain('ai-secret');
		expect(text).not.toContain('source-secret');
		expect(readBackup(text).meta.wraps).toBeUndefined();
	});

	it('секреты шифруются, даже когда остальное открыто, и открываются только паролем', async () => {
		const text = await make({ secrets: true });

		expect(text).toContain('из копии');
		expect(text).not.toContain('ai-secret');
		expect(text).not.toContain('source-secret');
		await expect(openBackup(readBackup(text), 'wrong password!')).rejects.toThrow('Неверная кодовая фраза');
		expect((await openBackup(readBackup(text), PASSWORD)).secrets).toMatchObject({
			sources: { src: { token: 'source-secret', origin: 'https://src.test' } }
		});
	});

	it('«Шифровать всё» прячет и содержимое', async () => {
		const text = await make({ encrypt: true });

		expect(text).not.toContain('из копии');
		expect((await openBackup(readBackup(text), PASSWORD)).snapshot.keys['redtf:data:remarks'].d).toEqual({ 1: note('из копии') });
	});

	it('подмена открытой части не даёт открыть секреты', async () => {
		const file = JSON.parse(await make({ secrets: true }));
		file.keys['redtf:settings'].d.watermark = true;

		await expect(openBackup(readBackup(JSON.stringify(file)), PASSWORD)).rejects.toThrow('повреждены или подменены');
	});

	it('загрузка заменяет выбранное, возвращает секреты, а отмена ставит всё как было', async () => {
		const content = await openBackup(readBackup(await make({ secrets: true })), PASSWORD);
		remarks.value = { 2: note('местная') };
		settings.patch({ watermark: true });
		intelligence.setKey('new-key');
		sourceStorage.removeToken('src');

		const undo = restoreBackup(content, ['remarks'], true);
		expect(Object.keys(remarks.value)).toEqual(['1']);
		expect(settings.value.watermark).toBe(true);
		expect(intelligence.endpoint.apiKey).toBe('ai-secret');
		expect(sourceStorage.getToken(source)).toBe('source-secret');

		undo();
		expect(Object.keys(remarks.value)).toEqual(['2']);
		expect(intelligence.endpoint.apiKey).toBe('new-key');
		expect(sourceStorage.getToken(source)).toBeUndefined();
	});

	it('отмена не трогает токен, полученный после загрузки, и оставляет ему его адрес', async () => {
		const content = await openBackup(readBackup(await make({ secrets: true })), PASSWORD);
		sourceStorage.importTokens({ src: { token: 'old', origin: 'https://old.test' } });
		const undo = restoreBackup(content, ['remarks'], true);
		sourceStorage.setToken(source, 'relogin');

		undo();

		expect(sourceStorage.getToken(source)).toBe('relogin');
	});

	it('незаписавшийся ключ отменяет всю загрузку, в том числе в памяти', async () => {
		const content = await openBackup(readBackup(await make({ secrets: true })), PASSWORD);
		remarks.value = { 2: note('местная') };
		intelligence.setKey('mine');
		sourceStorage.importTokens({ src: { token: 'mine', origin: 'https://src.test' } });
		const write = localStorage.setItem;
		const full = vi.spyOn(localStorage, 'setItem').mockImplementation((key, value) => {
			if (key === 'redtf:secrets:intelligence-keys') throw new Error('QuotaExceededError');
			write(key, value);
		});

		expect(() => restoreBackup(content, ['remarks'], true)).toThrow('нет места');
		full.mockRestore();

		expect(Object.keys(remarks.value)).toEqual(['2']);
		expect(intelligence.endpoint.apiKey).toBe('mine');
		expect(sourceStorage.getToken(source)).toBe('mine');
	});

	it('истёкший токен из копии не заменяет рабочий', () => {
		sourceStorage.importTokens({ src: { token: 'old', origin: 'https://src.test', expiresAt: 1 } });

		expect(sourceStorage.getToken(source)).toBe('source-secret');
	});

	it('показывает источник, у которого сменился только адрес обновлений', async () => {
		const manifest = { id: 'moved', name: 'M', api: { baseUrl: 'https://m.test' } };
		const own = { manifestUrl: 'https://m.test/manifest.json', manifest, grantedPermissions: [] };
		sourceStorage.sources = [own as never];
		const content = await openBackup(readBackup(await make()));
		content.snapshot.keys['redtf:data:sources'] = { v: 2, d: [{ ...own, manifestUrl: 'https://other.test/manifest.json' }] };

		expect(backupReview(content, ['sources']).sources).toEqual([
			{ name: 'M', address: 'https://m.test', updatesFrom: 'https://other.test/manifest.json', permissions: [] }
		]);
		sourceStorage.sources = [];
	});

	it('без согласия на секреты они не загружаются', async () => {
		const content = await openBackup(readBackup(await make({ secrets: true })), PASSWORD);
		intelligence.setKey('mine');

		restoreBackup(content, GROUPS, false);

		expect(intelligence.endpoint.apiKey).toBe('mine');
	});

	it('статистика из копии заменяет свою и чужую без удвоения, а отмена возвращает обе', async () => {
		const listen = () => tick({ area: 'feed', theme: 'redtf' });
		const others = () => Object.keys((readRaw(DEVICES_KEY)?.d ?? {}) as object);
		const foreign = (id: string, seconds: number) => ({ [id]: { ...emptyStats(), seconds, device: id, updated: 1 } });
		statsStore.reset();
		for (let i = 0; i < 7; i++) listen();
		writeRaw(DEVICES_KEY, { v: STATS_VERSION, d: foreign('copied', 100) });
		const content = await openBackup(readBackup(await make({ groups: ['stats'] })));

		// Сбросили, поработали ещё, появилось новое чужое устройство — и загрузили копию
		statsStore.reset();
		for (let i = 0; i < 3; i++) listen();
		flush();
		writeRaw(DEVICES_KEY, { v: STATS_VERSION, d: foreign('later', 1000) });
		const saved = Date.now();

		const undo = restoreBackup(content, ['stats'], false);
		expect(statsStore.value.seconds).toBe(107);
		expect(others()).toEqual(['copied']);
		// Свежее время изменения: иначе синхронизация вернула бы статистику, что была до загрузки
		expect((readRaw(STATS_KEY)!.d as Stats).updated).toBeGreaterThanOrEqual(saved);
		restoreBackup(content, ['stats'], false);
		expect(statsStore.value.seconds).toBe(107);

		undo();
		expect(statsStore.value.seconds).toBe(1003);
		expect(others()).toEqual(['later']);
	});

	it('статистика из файла другого устройства прибавляется к своей', async () => {
		statsStore.reset();
		tick({ area: 'feed', theme: 'redtf' });
		flush();
		const content = await openBackup(readBackup(await make({ groups: ['stats'] })));
		content.snapshot.keys[DEVICES_KEY].d = { another: { ...emptyStats(), seconds: 40 } };

		restoreBackup(content, ['stats'], false);

		expect(statsStore.value.seconds).toBe(41);
	});

	it('отмена не трогает то, что не загружали', async () => {
		const content = await openBackup(readBackup(await make()));
		const undo = restoreBackup(content, ['app'], false);
		remarks.value = { 3: note('после загрузки') };

		undo();

		expect(Object.keys(remarks.value)).toEqual(['3']);
	});

	it('отмена убирает то, что принесла загрузка, а сделанное после неё оставляет', async () => {
		const content = await openBackup(readBackup(await make()));
		remarks.value = { 3: note('до загрузки') };
		const undo = restoreBackup(content, ['remarks'], false);
		remarks.value = { ...remarks.value, 4: note('после загрузки') };

		undo();

		expect(Object.values(remarks.value).map((r) => r.text)).toEqual(['до загрузки', 'после загрузки']);
	});

	it('отмена убирает ключ, которого до загрузки не было', async () => {
		const content = await openBackup(readBackup(await make()));
		localStorage.removeItem('redtf:data:remarks');

		restoreBackup(content, ['remarks'], false)();

		expect(readRaw('redtf:data:remarks')).toBeUndefined();
	});

	it('перечисляет группы файла и показывает новые адреса', async () => {
		const content = await openBackup(readBackup(await make()));
		content.snapshot.keys['redtf:data:sources'] = {
			v: 2,
			d: [{ manifest: { id: 'x', name: 'X', api: { baseUrl: 'https://x.test' } }, grantedPermissions: ['write:comments'] }]
		};
		content.snapshot.keys['redtf:settings'] = { v: 7, d: { proxies: [{ id: 'p', name: 'P', url: 'https://p.test' }] } };

		expect(backupGroups(content).find((g) => g.id === 'remarks')).toMatchObject({ count: 1 });
		expect(backupReview(content, ['sources', 'proxies'])).toEqual({
			sources: [{ name: 'X', address: 'https://x.test', permissions: [{ id: 'write:comments', description: 'write:comments' }] }],
			proxies: [{ name: 'P', url: 'https://p.test' }],
			addresses: []
		});
	});

	it('отклоняет чужой файл и файл из более новой версии', async () => {
		expect(() => readBackup('{}')).toThrow('не резервная копия');
		expect(() => readBackup('не json')).toThrow('не резервная копия');

		const file = JSON.parse(await make());
		file.keys['redtf:data:remarks'].v = 99;
		await expect(openBackup(readBackup(JSON.stringify(file)))).rejects.toThrow('более новой версии');
	});
});
