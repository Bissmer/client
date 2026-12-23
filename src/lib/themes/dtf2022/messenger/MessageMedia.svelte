<script lang="ts">
	import type { MessengerMedia } from '$lib/api/types';
	import { openLightbox } from '$lib/navigation';

	let { media }: { media: MessengerMedia[] } = $props();

	const MAX_SIZE = 240;

	/** Место под картинку известно заранее: иначе чат, открытый внизу, уезжает вверх по мере загрузки */
	function widthOf({ width, height }: MessengerMedia): string | undefined {
		return width && height ? `${Math.round(Math.min(MAX_SIZE, width, (MAX_SIZE * width) / height))}px` : undefined;
	}

	function open(e: MouseEvent, { uuid, width = 0, height = 0 }: MessengerMedia) {
		if (uuid) openLightbox([{ uuid, width, height }], 0, (e.currentTarget as HTMLElement).querySelector('img') ?? undefined);
	}
</script>

<div class="message-media">
	{#each media as item, i (item.uuid || item.url || i)}
		{#if item.url && (item.type === 'image' || item.type === 'gif')}
			<button type="button" class="message-media__image" aria-label="Открыть картинку" onclick={(e) => open(e, item)}>
				<img
					src={item.url}
					alt=""
					loading="lazy"
					style:width={widthOf(item)}
					style:aspect-ratio={item.width && item.height ? `${item.width} / ${item.height}` : undefined}
				/>
			</button>
		{:else}
			<span class="message-media__other">Вложение ({item.type})</span>
		{/if}
	{/each}
</div>

<style>
	.message-media {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 4px;
	}

	.message-media__image {
		display: block;
		padding: 0;
		cursor: pointer;
	}

	.message-media__image img {
		display: block;
		max-width: min(240px, 100%);
		max-height: 240px;
		border-radius: 8px;
		object-fit: cover;
	}

	.message-media__other {
		color: var(--text-muted);
	}
</style>
