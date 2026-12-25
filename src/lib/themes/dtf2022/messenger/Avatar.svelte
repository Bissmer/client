<script lang="ts">
	import { animatedAvatar } from '$lib/actions/animatedAvatar.svelte';

	/** Цвета букв вместо аватара в мессенджере DTF */
	const COLORS = ['#613dc1', '#ee7674', '#f08700', '#00a6a6', '#efca08', '#d33f49', '#266dd3', '#c64191'];

	/** Аватар диалога или автора; без картинки — первая буква имени. `seed` (id) — на цветном фоне, как у DTF */
	let { url, title, size, seed }: { url?: string; title?: string; size: number; seed?: string } = $props();

	let color = $derived(url || !seed ? undefined : COLORS[(parseInt(seed.slice(-1), 16) || 0) >> 1]);
</script>

<span
	class="avatar"
	style:width="{size}px"
	style:height="{size}px"
	style:font-size="{Math.round(size * (color ? 0.52 : 0.4))}px"
	style:background={color}
	style:color={color && '#fff'}
>
	{#if url}
		<img src={url} alt="" loading="lazy" {@attach animatedAvatar(url)} />
	{:else}
		<span aria-hidden="true">{(title?.trim()[0] || '?').toUpperCase()}</span>
	{/if}
</span>

<style>
	.avatar {
		position: relative;
		display: flex;
		align-items: center;
		justify-content: center;
		flex-shrink: 0;
		overflow: hidden;
		border-radius: 50%;
		background: var(--border-color);
		color: var(--text-secondary);
		font-weight: 500;
		line-height: 1;
	}

	/* Обводка поверх картинки, а не под ней */
	.avatar::after {
		content: '';
		position: absolute;
		inset: 0;
		border-radius: inherit;
		box-shadow: inset 0 0 0 1px var(--border-avatar);
	}

	.avatar img {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}
</style>
