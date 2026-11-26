import { api } from '$lib/api/index.svelte';
import type { LiveEvent } from './liveModel';

/**
 * Единственное место, где колонка Live получает события: сразу забирает последние 20 комментариев через REST
 * и подписывается на канал `live` (при переподключении добирает пропущенное, не откатывая правки из сокета).
 */
export function connectLive(push: (events: LiveEvent[]) => void, knownHashes: () => ReadonlySet<string>): () => void {
	let stopped = false;

	async function sync(onlyMissing: boolean) {
		try {
			const fetched = await api.getLiveComments();
			if (stopped) return;
			const known = onlyMissing ? knownHashes() : undefined;
			// REST отдаёт новые первыми, а applyEvents держит хвост slice(-LIVE_LIMIT): кладём старые первыми
			const events: LiveEvent[] = fetched
				.toReversed()
				.filter((item) => !known?.has(item.hash))
				.map((item) => ({ type: 'comment_add', ...item }));
			if (events.length) push(events);
		} catch {
			// При сбое REST колонка всё равно наполнится свежими событиями из сокета
		}
	}

	void sync(false);
	const stop = api.subscribeLiveComments(
		(event) => {
			if (stopped) return;
			if (event.type === 'comment_add') push([{ type: 'comment_add', ...event.item }]);
			else push([event]);
		},
		{
			onReady: ({ reconnected }) => {
				if (reconnected) void sync(true);
			}
		}
	);

	return () => {
		stopped = true;
		stop();
	};
}
