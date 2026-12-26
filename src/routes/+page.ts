import type { PageLoad } from './$types';
import { announcements } from '$lib/announcements.svelte';
import { api } from '$lib/api/index.svelte';
import { DEFAULT_FEED, parseFeed } from '$lib/feed.svelte';
import { authStorage } from '$lib/storage/auth.svelte';
import { proxyChangeNotice } from '$lib/storage/settings.svelte';

/** Сколько ждать DTF, когда есть важное объявление, мс */
const URGENT_AFTER = 3000;

/**
 * До конца load страница не рисуется, а DTF при сбое может молчать подолгу. Если есть важное объявление (скорее всего, как раз
 * о сбое), выполняется вскоре, без него не выполняется никогда: тогда лента по умолчанию важнее скорости.
 */
async function urgent(fetcher: typeof fetch): Promise<undefined> {
	const loaded = announcements.load(fetcher);
	await new Promise((done) => setTimeout(done, URGENT_AFTER));
	// Объявление из кэша ответа GitHub не ждёт: тот тоже может быть недоступен
	if (!announcements.important.length) await loaded;
	if (!announcements.important.length) await new Promise(() => {});
}

export const load: PageLoad = async ({ url, fetch }) => {
	// Явная лента и прежние ссылки на периоды популярного важнее настройки аккаунта.
	if (['feed', 'sorting', 'period'].some((key) => url.searchParams.has(key)) || !authStorage.isAuthenticated) {
		return { defaultFeed: DEFAULT_FEED };
	}

	// Пока не выбрано, что делать с новыми адресами прокси, обновление входа стоит на паузе. Ждать настройки здесь
	// нельзя: до конца load страница не нарисуется, а с ней и окно выбора
	if (proxyChangeNotice.items) return { defaultFeed: DEFAULT_FEED };

	const generation = authStorage.generation;
	try {
		const settings = await Promise.race([api.getAccountSettings({ fetch }), urgent(fetch)]);
		return { defaultFeed: settings && generation === authStorage.generation ? parseFeed(settings.defaultFeed) : DEFAULT_FEED };
	} catch {
		// Ошибка настроек не должна мешать открытию самой ленты.
		return { defaultFeed: DEFAULT_FEED };
	}
};
