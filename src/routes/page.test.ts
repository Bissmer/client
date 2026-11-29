import { beforeEach, describe, expect, it, vi } from 'vitest';
import { load } from './+page';

const { notice, getAccountSettings } = vi.hoisted(() => ({
	notice: { items: null as unknown[] | null },
	getAccountSettings: vi.fn()
}));

vi.mock('$lib/api/index.svelte', () => ({ api: { getAccountSettings } }));
vi.mock('$lib/storage/auth.svelte', () => ({ authStorage: { isAuthenticated: true, generation: 1 } }));
vi.mock('$lib/storage/settings.svelte', () => ({ proxyChangeNotice: notice }));
vi.mock('$lib/feed.svelte', () => ({ DEFAULT_FEED: 'popular', parseFeed: (value: string) => value }));

const run = () => load({ url: new URL('https://redtf.test/') } as Parameters<typeof load>[0]);

describe('+page.ts: лента по умолчанию', () => {
	beforeEach(() => {
		notice.items = null;
		getAccountSettings.mockReset().mockResolvedValue({ defaultFeed: 'new' });
	});

	it('берётся из настроек аккаунта', async () => {
		expect(await run()).toEqual({ defaultFeed: 'new' });
	});

	it('не спрашивается, пока ждёт выбора окно смены прокси: запрос стоит на паузе, а без загрузки страницы окна не будет', async () => {
		notice.items = [{ id: 'cloudflare' }];
		getAccountSettings.mockReturnValue(new Promise(() => {}));
		expect(await run()).toEqual({ defaultFeed: 'popular' });
		expect(getAccountSettings).not.toHaveBeenCalled();
	});
});
