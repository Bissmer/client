import { beforeEach, describe, expect, it, vi } from 'vitest';
import { announcements, parseAnnouncements, SNOOZE_FOR } from './announcements.svelte';
import { settings } from './storage/settings.svelte';

let now = Date.parse('2026-12-26T12:00:00Z');

/** Загрузить файл с таким содержимым: время сдвигается, чтобы прошлый ответ устарел */
async function serve(file: unknown) {
	now += 60 * 60_000;
	vi.setSystemTime(now);
	vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(file))));
	await announcements.load();
}
const ids = () => announcements.important.map((item) => item.id);

beforeEach(() => {
	vi.useFakeTimers({ toFake: ['Date'], now });
	settings.patch({ announcements: true });
});

describe('announcements', () => {
	it('отбрасывает негодные записи и опасные ссылки', () => {
		const file = parseAnnouncements({
			important: [{ id: 'a', title: 'Сбой', link: 'javascript:alert(1)', until: 'завтра' }, { title: 'без id' }, { id: 'b' }, { id: 'a', title: 'Повтор id' }, null],
			posts: [{ id: 'c', postId: 42 }, { id: 'd', postId: '42' }]
		});
		expect(file.important).toHaveLength(1);
		expect(file.important).toMatchObject([{ id: 'a', title: 'Сбой' }]);
		expect(file.important[0].link).toBeUndefined();
		expect(file.important[0].until).toBeUndefined();
		expect(file.posts).toMatchObject([{ id: 'c', postId: 42 }]);
		expect(() => parseAnnouncements([])).toThrow();
	});

	it('важное скрывается только на время, остальные остаются', async () => {
		await serve({ important: [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }] });
		announcements.snooze('a');
		expect(ids()).toEqual(['b']);
		settings.patch({ announcements: false });
		expect(ids()).toEqual(['b']);
		vi.setSystemTime(now + SNOOZE_FOR);
		expect(ids()).toEqual(['a', 'b']);
	});

	it('истёкшее не показывается', async () => {
		await serve({ important: [{ id: 'old', title: 'A', until: '2026-01-01' }], posts: [{ id: 'old', title: 'A', until: '2026-01-01' }, { id: 'older', title: 'B' }] });
		expect(ids()).toEqual([]);
		expect(announcements.post).toBeUndefined();
	});

	it('анонс скрывается до следующего и выключается настройкой', async () => {
		const first = { id: 'one', title: 'Первый' };
		await serve({ posts: [first] });
		expect(announcements.post?.id).toBe('one');
		announcements.hidePost('one');
		expect(announcements.post).toBeUndefined();
		await serve({ posts: [{ id: 'two', title: 'Второй' }, first] });
		expect(announcements.post?.id).toBe('two');
		// Прежний анонс не всплывает вместо скрытого
		announcements.hidePost('two');
		expect(announcements.post).toBeUndefined();
		await serve({ posts: [{ id: 'three', title: 'Третий' }] });
		settings.patch({ announcements: false });
		expect(announcements.post).toBeUndefined();
	});

	it('отставшее зеркало не возвращает прежний файл', async () => {
		await serve({ updatedAt: '2026-12-26T12:00:00Z', important: [{ id: 'new', title: 'A' }] });
		await serve({ updatedAt: '2026-12-25T12:00:00Z', important: [{ id: 'gone', title: 'B' }] });
		expect(ids()).toEqual(['new']);
		await serve({ updatedAt: '2026-12-27T12:00:00Z', important: [] });
		expect(ids()).toEqual([]);
	});

	it('при сбое остаётся прошлый ответ, свежий не перечитывается', async () => {
		await serve({ important: [{ id: 'a1', title: 'A' }] });
		const fetchMock = vi.fn(async () => { throw new Error('Нет сети'); });
		vi.stubGlobal('fetch', fetchMock);
		await announcements.load();
		expect(fetchMock).not.toHaveBeenCalled();
		vi.setSystemTime(now += 60 * 60_000);
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		await announcements.load();
		expect(fetchMock).toHaveBeenCalledTimes(2);
		expect(ids()).toEqual(['a1']);
	});
});
