import { beforeEach, describe, expect, it, vi } from 'vitest';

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
// Настоящий Capacitor ругается на регистрацию плагинов вне приложения
vi.mock('@capacitor/core', async (original) => ({ ...(await original<object>()), registerPlugin: () => ({}) }));

import { SEEN_LIMIT } from '$lib/storage/seen.svelte';
import { createKey, FORMAT_VERSION, packJson, sealJson, type Meta } from './crypto';
import { metaOf, OPEN, runCycle, SyncStop } from './cycle';
import type { GroupId } from './groups';

const SEEN = 'redtf:data:seen-posts';
const ids = (prefix: string, from: number, to: number) => Array.from({ length: to - from }, (_, i) => `${prefix}_${from + i}`);

/** Прогон устройства, у которого после прошлой синхронизации ключ не менялся, а на сервере теперь `theirs` */
async function runAgainst(mine: unknown, theirs: unknown, key = SEEN, group: GroupId = 'seen', version = 1) {
	localStorage.setItem(key, JSON.stringify({ v: 1, d: mine }));
	const data = await packJson({ keys: { [key]: { v: version, d: theirs, t: 1 } } });
	return runCycle({
		userId: 7,
		device: 'тест',
		first: { rev: 2, snapshot: { meta: { formatVersion: FORMAT_VERSION, encrypted: false, secrets: false }, data, device: null, updatedAt: 1 } },
		put: async () => ({ saved: true }),
		groups: [group],
		enabled: [group],
		expected: OPEN,
		keys: [],
		base: { userId: 7, rev: 1, digest: '', keys: { [key]: { v: 1, d: mine } } },
		secrets: 'merge',
		current: () => true
	});
}

describe('записи ключа', () => {
	beforeEach(() => localStorage.clear());

	it('фраза остаётся своей, а запись из более новой версии с сервера не теряется', async () => {
		const { key, wrap } = await createKey('длинная кодовая фраза');
		const expected = { encrypted: true, secrets: false, keyId: key.id, wraps: [wrap] };
		const newer = { type: 'passkey', credential: 'x' };
		// Сервер подменил запись с фразой и держит запись, которой эта версия не знает
		const meta: Meta = { ...metaOf(expected), wraps: [{ ...wrap, iterations: wrap.iterations + 1 }, newer] };
		const data = await sealJson(key, { keys: {} }, { meta, place: { userId: 7, rev: 1 }, block: 'data' });
		localStorage.setItem(SEEN, JSON.stringify({ v: 1, d: ['dtf_1'] }));
		let sent: Meta | undefined;

		await runCycle({
			userId: 7,
			device: 'тест',
			first: { rev: 1, snapshot: { meta, data, device: null, updatedAt: 1 } },
			put: async (upload) => ((sent = upload.meta), { saved: true }),
			groups: ['seen'],
			enabled: ['seen'],
			expected,
			keys: [key],
			secrets: 'merge',
			current: () => true
		});

		expect(sent?.wraps).toEqual([wrap, newer]);
	});
});

const stored = (): string[] => JSON.parse(localStorage.getItem(SEEN)!).d;

describe('массовое удаление и журнал с пределом', () => {
	beforeEach(() => localStorage.clear());

	it('вытеснение старых записей новыми — не удаление', async () => {
		const full = ids('dtf', 0, SEEN_LIMIT);
		const theirs = [...full.slice(3000), ...ids('new', 0, 3000)];

		await runAgainst(full, theirs);

		expect(stored()).toEqual(theirs);
	});

	it('и когда неполный журнал заменяется заполненным', async () => {
		await runAgainst(ids('dtf', 0, 100), ids('new', 0, SEEN_LIMIT));

		expect(stored()).toHaveLength(SEEN_LIMIT);
	});

	it('очищенный на другом устройстве журнал по-прежнему останавливает прогон', async () => {
		const full = ids('dtf', 0, SEEN_LIMIT);

		const stop = await runAgainst(full, ids('new', 0, 10)).catch((e: unknown) => e);

		expect(stop).toBeInstanceOf(SyncStop);
		expect((stop as SyncStop).details.removals).toEqual([{ group: 'seen', count: SEEN_LIMIT, total: SEEN_LIMIT }]);
		expect(stored()).toEqual(full);
	});
});

describe('массовое удаление: считается то, что останется на устройстве', () => {
	beforeEach(() => localStorage.clear());

	const REMARKS = 'redtf:data:remarks';
	const remarks = Object.fromEntries(Array.from({ length: 30 }, (_, id) => [id + 1, { text: 'т', name: 'n', updatedAt: '' }]));
	const kept = () => JSON.parse(localStorage.getItem(REMARKS)!).d;

	it('негодные значения под прежними id — тоже удаление', async () => {
		const broken = Object.fromEntries(Object.keys(remarks).map((id) => [id, null]));

		const stop = await runAgainst(remarks, broken, REMARKS, 'remarks').catch((e: unknown) => e);

		expect((stop as SyncStop).details?.removals).toEqual([{ group: 'remarks', count: 30, total: 30 }]);
		expect(kept()).toEqual(remarks);
	});

	it('ключ из более новой версии не применяется и удалением не считается', async () => {
		await runAgainst(remarks, { future: true }, REMARKS, 'remarks', 99);

		expect(kept()).toEqual(remarks);
	});
});
