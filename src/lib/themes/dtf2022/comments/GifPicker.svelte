<script lang="ts">
	import { onMount } from 'svelte';
	import { fromAction } from 'svelte/attachments';
	import type { GifResult } from '$lib/api/types';
	import { api } from '$lib/api/index.svelte';
	import { lazyVideo } from '$lib/actions/lazyVideo';
	import { mediaContextMenu } from '$lib/actions/mediaContextMenu';
	import { loadOnVisible } from '../loadOnVisible';
	import Popup from '../ui/Popup.svelte';
	import Preloader from '../ui/Preloader.svelte';
	import { notify } from '../ui/notify.svelte';

	/** Выбор гифки для комментария: сначала избранные, дальше поиск. Список ищет через 750 мс после ввода. */
	let {
		onpick,
		onclose
	}: {
		onpick: (gif: GifResult) => void;
		onclose: () => void;
	} = $props();

	let query = $state('');
	let gifs = $state.raw<GifResult[]>([]);
	let cursor = $state<string>();
	let loading = $state(false);
	let loaded = $state(false);
	let timer: ReturnType<typeof setTimeout> | undefined;
	let searchedQuery = $state('');

	async function load(more = false) {
		if (loading) return;
		const q = query.trim();
		loading = true;
		try {
			if (q) {
				const result = await api.searchGifs(q, more ? cursor : '');
				gifs = more ? [...gifs, ...result.items] : result.items;
				cursor = result.cursor;
			} else {
				gifs = await api.getFavoriteGifs();
				cursor = undefined;
			}
			searchedQuery = q;
		} catch (e) {
			notify.error((e as Error).message);
		} finally {
			loading = false;
			loaded = true;
		}
	}

	async function removeFavorite(uuid: string) {
		const prev = gifs;
		gifs = gifs.filter((item) => item.media.data.uuid !== uuid);
		try {
			await api.removeFavoriteGif(uuid);
			notify.success('GIF удалена из избранного');
		} catch (e) {
			gifs = prev;
			notify.error((e as Error).message || 'Не удалось удалить гифку из избранного');
		}
	}

	function onInput() {
		clearTimeout(timer);
		if (!query.trim()) {
			if (searchedQuery) void load();
			return;
		}
		timer = setTimeout(() => query.trim() !== searchedQuery && load(), 750);
	}

	// Первая загрузка — избранное
	onMount(() => {
		load();
		return () => clearTimeout(timer);
	});
</script>

<Popup title="GIF" width={520} {onclose}>
	<div class="gif-picker">
		<label class="gif-picker__search">
			<svg class="icon gif-picker__search-icon" width="20" height="20" aria-hidden="true">
				<use href="#v_search"></use>
			</svg>
			<input type="search" placeholder="Поиск гифок" aria-label="Поиск гифок" bind:value={query} oninput={onInput} />
		</label>

		{#if !searchedQuery && gifs.length > 0}
			<p class="gif-picker__title">Избранное</p>
		{/if}

		<div class="gif-picker__grid">
			{#each gifs as gif (gif.media.data.uuid)}
				<button
					type="button"
					class="gif-picker__item"
					onclick={() => onpick(gif)}
					{@attach mediaContextMenu({
						...gif.media.data,
						kind: 'gif',
						onRemoveFavorite: searchedQuery ? undefined : () => removeFavorite(gif.media.data.uuid)
					})}
				>
					{#if gif.previewUrl.includes('/format/mp4')}
						<video src={gif.previewUrl} muted loop playsinline {@attach fromAction(lazyVideo)}></video>
					{:else}
						<img src={gif.previewUrl} alt="" loading="lazy" />
					{/if}
				</button>
			{/each}
		</div>

		{#if loading}
			<div class="gif-picker__status"><Preloader /></div>
		{:else if loaded && gifs.length === 0}
			<p class="gif-picker__status">{searchedQuery ? 'Ничего не найдено' : 'В избранном пока ничего нет'}</p>
		{:else if cursor}
			<div class="gif-picker__more" {@attach loadOnVisible(() => load(true))}></div>
		{/if}
	</div>
</Popup>

<style>
	.gif-picker {
		max-height: 60vh;
		margin: -8px -12px;
		padding: 8px 12px;
		overflow-y: auto;
		overscroll-behavior: contain;
	}

	.gif-picker__search {
		position: relative;
		display: block;
	}

	.gif-picker__search input {
		width: 100%;
		height: 38px;
		box-sizing: border-box;
		padding: 0 11px 0 41px;
		border: 1px solid var(--border-input);
		border-radius: 8px;
		background-color: var(--bg-secondary);
		font: inherit;
		font-size: 16px;
		transition: background-color 0.1s linear, border-color 0.1s linear, box-shadow 0.1s linear;
	}

	.gif-picker__search input:focus {
		border-color: var(--color-blue);
		background-color: var(--bg-card);
		outline: 0;
		box-shadow: var(--focus-ring);
	}

	.gif-picker__search-icon {
		position: absolute;
		top: 9px;
		left: 10px;
		color: var(--text-subtle);
		pointer-events: none;
	}

	.gif-picker__title {
		margin: 16px 0 8px;
		color: var(--text-muted);
		font-size: 14px;
		line-height: 20px;
	}

	.gif-picker__grid {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: 8px;
		margin-top: 12px;
	}

	.gif-picker__title + .gif-picker__grid {
		margin-top: 0;
	}

	.gif-picker__item {
		aspect-ratio: 1;
		overflow: hidden;
		border-radius: 8px;
		background-color: var(--bg-secondary);
		cursor: pointer;
	}

	.gif-picker__item :is(img, video) {
		display: block;
		width: 100%;
		height: 100%;
		object-fit: cover;
	}

	.gif-picker__status {
		display: flex;
		justify-content: center;
		margin: 16px 0 0;
		color: var(--text-muted);
		font-size: 15px;
	}

	.gif-picker__more {
		height: 1px;
	}
</style>
