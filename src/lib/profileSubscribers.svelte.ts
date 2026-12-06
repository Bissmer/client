import type { CursorData, ProfileListItem } from '$lib/api/types';
import { api } from '$lib/api/index.svelte';
import { appendUnique } from '$lib/api/utils';

/**
 * Подписчики профиля порциями: DTF отдаёт их постранично, список листается по мере прокрутки.
 * Общий для «Подробнее» всех тем: тема только рисует `items` и зовёт `load`, когда конец списка виден.
 */
export function createSubscribersList(profileId: () => number) {
	let items = $state.raw<ProfileListItem[]>([]);
	let cursor: CursorData | undefined;
	let hasMore = $state(true);
	let loading = $state(false);
	let error = $state<string | null>(null);

	async function load() {
		if (loading || !hasMore) return;
		loading = true;
		error = null;
		try {
			const result = await api.getProfileSubscribers(profileId(), cursor);
			items = appendUnique(items, result.items, (u) => u.id);
			hasMore = result.items.length > 0 && result.lastId !== undefined;
			cursor = hasMore ? { lastId: result.lastId!, lastSortingValue: result.lastSortingValue ?? 0 } : undefined;
		} catch (e) {
			error = (e as Error).message;
			hasMore = false;
		} finally {
			loading = false;
		}
	}

	return {
		get items() { return items; },
		get hasMore() { return hasMore; },
		get loading() { return loading; },
		get error() { return error; },
		load
	};
}
