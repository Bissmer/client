import type { PageLoad } from './$types';
import { api } from '$lib/api/index.svelte';
import { DEFAULT_FEED, parseFeed } from '$lib/feed.svelte';
import { authStorage } from '$lib/storage/auth.svelte';
import { proxyChangeNotice } from '$lib/storage/settings.svelte';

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
		const settings = await api.getAccountSettings({ fetch });
		return { defaultFeed: generation === authStorage.generation ? parseFeed(settings.defaultFeed) : DEFAULT_FEED };
	} catch {
		// Ошибка настроек не должна мешать открытию самой ленты.
		return { defaultFeed: DEFAULT_FEED };
	}
};
