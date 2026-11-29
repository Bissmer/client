import { describe, expect, it } from 'vitest';
import { SETTINGS_KEY, type GroupId } from './groups';
import { merge3, mergeSnapshots, nextBase } from './merge';
import type { Snapshot, SnapshotEntry } from './snapshot';
// Версии ключей берутся из реестра хранилищ
import './snapshot';

const SEEN = 'redtf:data:seen-posts';
const REMARKS = 'redtf:data:remarks';
const HIDDEN = 'redtf:data:hidden-posts';
const FILTER = 'redtf:settings:filter';
const REACTIONS = 'redtf:settings:reactions';
const NOTICE = 'redtf:data:feedNotice';
const ALL: GroupId[] = ['app', 'themes', 'filters', 'proxies', 'remarks', 'hidden', 'seen', 'stats', 'sources'];

const entry = (d: unknown, t = 0, v = 1): SnapshotEntry => ({ v, d, t });
const snap = (keys: Snapshot['keys']): Snapshot => ({ keys });
const merged = (key: string, base: unknown, local: unknown, remote: unknown, times: [number, number] = [0, 0]) =>
	mergeSnapshots(
		base === undefined ? undefined : snap({ [key]: entry(base) }),
		snap({ [key]: entry(local, times[0]) }),
		snap({ [key]: entry(remote, times[1]) }),
		ALL
	).keys[key].d;

describe('merge3', () => {
	it('берёт изменившуюся сторону', () => {
		expect(merge3(1, 1, 2, true)).toBe(2);
		expect(merge3(1, 2, 1, false)).toBe(2);
	});

	it('конфликт скаляра решает время, при равенстве — сервер', () => {
		expect(merged(REACTIONS, { like: 1 }, { like: 2 }, { like: 3 }, [20, 10])).toEqual({ like: 2 });
		expect(merged(REACTIONS, { like: 1 }, { like: 2 }, { like: 3 }, [10, 20])).toEqual({ like: 3 });
		expect(merged(REACTIONS, { like: 1 }, { like: 2 }, { like: 3 }, [10, 10])).toEqual({ like: 3 });
	});

	it('порядок любимых реакций берётся целиком с одной стороны', () => {
		expect(merged(REACTIONS, { favorites: [1] }, { favorites: [2, 1] }, { favorites: [1, 3] }, [2, 1])).toEqual({
			favorites: [2, 1]
		});
	});

	it('удалённая заметка не воскресает, добавленные с обеих сторон остаются', () => {
		const a = { text: 'a' };
		expect(merged(REMARKS, { 1: a, 2: a }, { 2: a, 3: a }, { 1: a, 2: a, 4: a })).toEqual({ 2: a, 3: a, 4: a });
	});

	it('в множестве удаления с обеих сторон убираются, порядок локальный', () => {
		expect(merged(SEEN, ['a', 'b', 'c'], ['b', 'c', 'x'], ['a', 'b', 'y'])).toEqual(['b', 'x', 'y']);
	});

	it('без базы всё считается добавленным: множества объединяются', () => {
		const filter = (tags: string[], users: object[]) => ({ tags, users });
		expect(merged(FILTER, undefined, filter(['a'], [{ id: 1 }]), filter(['b', 'a'], [{ id: 2 }]))).toEqual(
			filter(['a', 'b'], [{ id: 1 }, { id: 2 }])
		);
	});

	it('скрытые посты сортируются по времени и обрезаются', () => {
		const post = (id: number) => ({ id, hiddenAt: new Date(id * 1000).toISOString() });
		const local = Array.from({ length: 300 }, (_, i) => post(i * 2));
		const remote = Array.from({ length: 300 }, (_, i) => post(i * 2 + 1));
		const result = merged(HIDDEN, undefined, local, remote) as { id: number }[];

		expect(result).toHaveLength(500);
		expect(result.slice(0, 2).map((p) => p.id)).toEqual([599, 598]);
	});

	it('журнал прочитанного вытесняет начало массива', () => {
		const keys = (prefix: string) => Array.from({ length: 3000 }, (_, i) => `${prefix}${i}`);
		const result = merged(SEEN, undefined, keys('a'), keys('b')) as string[];

		expect(result).toHaveLength(5000);
		expect(result[0]).toBe('a1000');
		expect(result.at(-1)).toBe('b2999');
	});

	it('плашка в ленте: раннее первое использование, дальний срок, отключение с любой стороны', () => {
		const notice = (firstSeen: number, hiddenUntil: number, dismissed: boolean) => ({ firstSeen, hiddenUntil, dismissed });
		expect(merged(NOTICE, undefined, notice(10, 5, true), notice(7, 9, false))).toEqual(notice(7, 9, true));
	});

	it('повторное слияние слитого ничего не меняет', () => {
		const first = merged(SEEN, undefined, ['a'], ['b']);
		expect(merged(SEEN, first, first, first)).toEqual(first);
	});
});

describe('mergeSnapshots', () => {
	const version = 7;
	const settings = (d: object, t = 0) => entry(d, t, version);

	it('выключенная группа берётся с сервера как есть, в том числе поле настроек', () => {
		const result = mergeSnapshots(
			undefined,
			snap({ [SETTINGS_KEY]: settings({ watermark: false, proxies: [{ id: 'a' }] }, 9), [SEEN]: entry(['local'], 9) }),
			snap({ [SETTINGS_KEY]: settings({ watermark: true, proxies: [{ id: 'b' }] }, 1), [SEEN]: entry(['remote'], 1) }),
			['app']
		);

		expect(result.keys[SETTINGS_KEY].d).toEqual({ watermark: false, proxies: [{ id: 'b' }] });
		expect(result.keys[SEEN].d).toEqual(['remote']);
	});

	it('выключенная группа не добавляется на сервер', () => {
		expect(mergeSnapshots(undefined, snap({ [SEEN]: entry(['a']) }), snap({}), ['app']).keys).toEqual({});
	});

	it('формат из более новой версии и незнакомый ключ не затираются', () => {
		const remote = snap({ [SEEN]: entry({ new: true }, 1, 99), 'redtf:data:future': entry('x') });
		const result = mergeSnapshots(undefined, snap({ [SEEN]: entry(['a'], 9) }), remote, ALL);

		expect(result).toEqual(remote);
	});

	it('ключ или поле настроек, которых нет на одной стороне, не считаются удалёнными', () => {
		const base = snap({ [SEEN]: entry(['a']), [SETTINGS_KEY]: settings({ watermark: true }) });

		expect(mergeSnapshots(base, base, snap({}), ALL)).toEqual(base);
		const result = mergeSnapshots(base, base, snap({ [SETTINGS_KEY]: settings({ hideSeen: true }) }), ALL);
		expect(result.keys[SETTINGS_KEY].d).toEqual({ watermark: true, hideSeen: true });
	});

	it('не падает на чужом виде данных, остальные ключи сливаются', () => {
		const local = snap({ [SETTINGS_KEY]: settings({ watermark: true }), [HIDDEN]: entry([{ id: 1, hiddenAt: 'b' }], 1), [SEEN]: entry(['a'], 1) });
		const remote = snap({ [SETTINGS_KEY]: settings(null as unknown as object), [HIDDEN]: entry([null, { id: 2 }, 5], 2), [SEEN]: entry(['b'], 2) });
		const result = mergeSnapshots(undefined, local, remote, ALL);

		expect(result.keys[SETTINGS_KEY].d).toEqual({ watermark: true });
		expect(result.keys[HIDDEN].d).toEqual(expect.arrayContaining([{ id: 1, hiddenAt: 'b' }]));
		expect(result.keys[SEEN].d).toEqual(['a', 'b']);
	});

	it('нечитаемый старый формат на сервере заменяется локальным', () => {
		const result = mergeSnapshots(undefined, snap({ [SEEN]: entry(['a']) }), snap({ [SEEN]: entry('old', 5, 0) }), ALL);
		expect(result.keys[SEEN].d).toEqual(['a']);
	});
});

describe('nextBase', () => {
	it('берёт применённое, сохраняет прежнее для неприменённого и убирает выключенные группы и поля', () => {
		const base = snap({ [SEEN]: entry(['old']), [REMARKS]: entry({ 1: 'a' }), [SETTINGS_KEY]: entry({ watermark: true, proxies: [] }, 0, 7) });
		const applied = snap({ [SEEN]: entry(['new']), [SETTINGS_KEY]: entry({ watermark: false, proxies: [{ id: 'p' }] }, 0, 7) });

		expect(nextBase(base, applied, ['seen', 'app', 'remarks']).keys).toEqual({
			[SEEN]: entry(['new']),
			[REMARKS]: entry({ 1: 'a' }),
			[SETTINGS_KEY]: entry({ watermark: false }, 0, 7)
		});
		expect(nextBase(base, snap({}), ['app']).keys).toEqual({ [SETTINGS_KEY]: entry({ watermark: true }, 0, 7) });
	});
});
