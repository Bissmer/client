<script lang="ts">
	import { REACTIONS } from '$lib/config/reactions';
	import { reactionAsset, reactionCatalog } from '$lib/reactionCatalog.svelte';

	let { id, size, labeled = false, lazy = false }: {
		id: number;
		size: number;
		labeled?: boolean;
		lazy?: boolean;
	} = $props();

	let asset = $derived(reactionAsset(id));
	$effect(() => {
		if (!REACTIONS[id]) void reactionCatalog.load();
	});
</script>

{#if asset}
	<img src={asset.url} width={size} height={size} alt={labeled ? asset.name : ''}
		loading={lazy ? 'lazy' : undefined} decoding={lazy ? 'async' : undefined} />
{:else}
	<span class="reaction-icon-placeholder" style:--reaction-size={`${size}px`}
		role="img" aria-label={`Реакция #${id}`} aria-hidden={!labeled}>?</span>
{/if}

<style>
	img {
		display: block;
		object-fit: contain;
		pointer-events: none;
	}

	.reaction-icon-placeholder {
		display: inline-grid;
		place-items: center;
		flex: none;
		width: var(--reaction-size);
		height: var(--reaction-size);
		font-size: 0.8em;
	}
</style>
