import type { ReactionAsset } from '$lib/api/types';
import { REACTIONS } from '$lib/config/reactions';

let entries = $state.raw<ReactionAsset[]>([]);
let byId = $derived(new Map(entries.map((asset) => [asset.id, asset])));
let request: Promise<void> | undefined;

export const reactionCatalog = {
	get entries() { return entries; },

	load() {
		// Фасад сам использует реакции для сортировки, поэтому вызываем его после монтирования.
		return request ??= import('$lib/api/index.svelte')
			.then(({ api }) => api.getReactionCatalog())
			.then((assets) => { entries = assets; })
			.catch(() => { request = undefined; });
	}
};

export function reactionAsset(id: number): { url: string; animatedUrl?: string; name: string } | undefined {
	if (REACTIONS[id]) return REACTIONS[id];
	const asset = byId.get(id);
	if (!asset) return undefined;
	return {
		url: asset.url,
		animatedUrl: asset.animatedUrl,
		name: asset.tags.slice(0, 3).join(', ') || `Реакция #${id}`
	};
}
