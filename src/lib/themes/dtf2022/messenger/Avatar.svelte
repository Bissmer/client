<script lang="ts">
	import { animatedAvatar } from '$lib/actions/animatedAvatar.svelte';

	/** Аватар диалога или автора; без картинки — первая буква имени */
	let { url, title, size }: { url?: string; title?: string; size: number } = $props();
</script>

<span class="avatar" style:width="{size}px" style:height="{size}px" style:font-size="{Math.round(size * 0.4)}px">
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
