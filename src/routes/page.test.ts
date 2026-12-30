import { beforeEach, describe, expect, it, vi } from 'vitest';
import { load } from './+page';

const { announcements, notice, getAccountSettings } = vi.hoisted(() => ({
	announcements: { important: [] as unknown[], load: async () => {} },
	notice: { items: null as unknown[] | null },
	getAccountSettings: vi.fn()
}));

vi.mock('$lib/announcements.svelte', () => ({ announcements }));
vi.mock('$lib/api/index.svelte', () => ({ api: { getAccountSettings } }));
vi.mock('$lib/storage/auth.svelte', () => ({ authStorage: { isAuthenticated: true, generation: 1 } }));
vi.mock('$lib/storage/settings.svelte', () => ({ proxyChangeNotice: notice }));
vi.mock('$lib/feed.svelte', () => ({ DEFAULT_FEED: 'popular', parseFeed: (value: string) => value }));

const fetchStub = vi.fn() as unknown as typeof fetch;
const run = () => load({ url: new URL('https://redtf.test/'), fetch: fetchStub } as Parameters<typeof load>[0]);

describe('+page.ts: лента по умолчанию', () => {
	beforeEach(() => {
		notice.items = null;
		announcements.important = [];
		announcements.load = async () => {};
		getAccountSettings.mockReset().mockResolvedValue({ defaultFeed: 'new' });
	});

	it('берётся из настроек аккаунта через fetch из load', async () => {
		expect(await run()).toEqual({ defaultFeed: 'new' });
		expect(getAccountSettings).toHaveBeenCalledWith({ fetch: fetchStub });
	});

	it('не спрашивается, пока ждёт выбора окно смены прокси: запрос стоит на паузе, а без загрузки страницы окна не будет', async () => {
		notice.items = [{ id: 'cloudflare' }];
		getAccountSettings.mockReturnValue(new Promise(() => {}));
		expect(await run()).toEqual({ defaultFeed: 'popular' });
		expect(getAccountSettings).not.toHaveBeenCalled();
	});

	it('DTF молчит: с важным объявлением страница открывается, не дожидаясь его, без объявления — ждёт', async () => {
		vi.useFakeTimers();
		try {
			getAccountSettings.mockReturnValue(new Promise(() => {}));
			const shown = vi.fn();
			void Promise.resolve(run()).then(shown);
			await vi.advanceTimersByTimeAsync(9000);
			expect(shown).not.toHaveBeenCalled();

			// Объявление из кэша не ждёт и GitHub
			announcements.important = [{ id: 'a' }];
			announcements.load = () => new Promise(() => {});
			void Promise.resolve(run()).then(shown);
			await vi.advanceTimersByTimeAsync(3000);
			expect(shown).toHaveBeenCalledExactlyOnceWith({ defaultFeed: 'popular' });
		} finally {
			vi.useRealTimers();
		}
	});
});
