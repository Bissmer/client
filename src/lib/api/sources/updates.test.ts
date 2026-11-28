import { beforeEach, describe, expect, it, vi } from 'vitest';
import { sourceStorage } from '$lib/storage/sources.svelte';
import { loadManifest } from './manifest-loader';
import type { SourceManifest, SourceState } from './types';
import { sourceUpdates } from './updates.svelte';

vi.mock('./manifest-loader', () => ({ loadManifest: vi.fn(), loadChangelog: vi.fn() }));

const manifest = (version: string, endpoints: string[] = []) =>
	({
		id: 'archive',
		name: 'Архив',
		version,
		permissions: [],
		endpoints: Object.fromEntries(endpoints.map((key) => [key, { path: `/${key}` }]))
	}) as unknown as SourceManifest;

const source = (installed: SourceManifest, enabled = true) =>
	({ manifestUrl: 'https://example.org/source.json', manifest: installed, enabled, grantedPermissions: [] }) as unknown as SourceState;

const DAY = 24 * 60 * 60 * 1000;
let now = 100 * DAY;

describe('подсказка об обновлении источника', () => {
	beforeEach(() => {
		vi.mocked(loadManifest).mockReset();
		sourceUpdates.forget('archive');
		now += 10 * DAY;
	});

	it('сообщает о новой версии один раз и проверяет не чаще раза в сутки', async () => {
		sourceStorage.sources = [source(manifest('1.0.0'))];
		vi.mocked(loadManifest).mockResolvedValue(manifest('1.1.0', ['getCommentHistory']));

		expect(await sourceUpdates.check(now)).toHaveLength(1);
		expect(sourceUpdates.pending(sourceStorage.sources[0])).toBe('1.1.0');
		expect(sourceUpdates.count).toBe(1);

		expect(await sourceUpdates.check(now + 1000)).toEqual([]);
		expect(loadManifest).toHaveBeenCalledTimes(1);

		expect(await sourceUpdates.check(now + 2 * DAY)).toEqual([]);
		expect(sourceUpdates.count).toBe(1);
	});

	it('убирает отметку, когда источник обновили', async () => {
		sourceStorage.sources = [source(manifest('1.0.0'))];
		vi.mocked(loadManifest).mockResolvedValue(manifest('1.1.0'));
		await sourceUpdates.check(now);

		sourceStorage.sources = [source(manifest('1.1.0'))];
		expect(sourceUpdates.count).toBe(0);
	});

	it('замечает изменённые эндпоинты без смены версии', async () => {
		sourceStorage.sources = [source(manifest('1.0.0'))];
		vi.mocked(loadManifest).mockResolvedValue(manifest('1.0.0', ['getComments']));
		expect(await sourceUpdates.check(now)).toHaveLength(1);
	});

	it('не опрашивает выключенные, а после сбоя сети проверяет снова', async () => {
		sourceStorage.sources = [source(manifest('1.0.0'), false)];
		expect(await sourceUpdates.check(now)).toEqual([]);
		expect(loadManifest).not.toHaveBeenCalled();

		sourceStorage.sources = [source(manifest('1.0.0'))];
		vi.mocked(loadManifest).mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValue(manifest('1.1.0'));
		expect(await sourceUpdates.check(now)).toEqual([]);
		expect(await sourceUpdates.check(now + 1000)).toHaveLength(1);
	});
});
