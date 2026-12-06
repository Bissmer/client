<script lang="ts">
	import type { Attachment } from 'svelte/attachments';
	import { REACTIONS } from '$lib/config/reactions';
	import { reactionAnimationMode } from '$lib/dataSaver.svelte';
	import { reactionAsset, reactionCatalog } from '$lib/reactionCatalog.svelte';

	let { id, size, labeled = false, lazy = false, deferAnimation = false }: {
		id: number;
		size: number;
		labeled?: boolean;
		lazy?: boolean;
		/** Отложить загрузку анимации до наведения в режиме «Авто» (например, в пикере) */
		deferAnimation?: boolean;
	} = $props();

	let asset = $derived(reactionAsset(id));
	let hovered = $state(false);
	let animMode = $derived(asset?.animatedUrl ? reactionAnimationMode(undefined, deferAnimation) : 'off');
	let animated = $derived(animMode === 'animate' || (animMode === 'hover' && hovered));

	$effect(() => {
		if (!REACTIONS[id]) void reactionCatalog.load();
	});

	const hoverAttachment: Attachment<HTMLElement> = (node) => {
		const target = (node.closest('a, button') as HTMLElement) ?? node;
		let timer: ReturnType<typeof setTimeout> | undefined;
		const onEnter = (e: PointerEvent) => {
			if (e.pointerType === 'touch') return;
			clearTimeout(timer);
			timer = setTimeout(() => {
				hovered = true;
			}, 80);
		};
		const onLeave = (e: PointerEvent) => {
			if (e.pointerType === 'touch') return;
			clearTimeout(timer);
			hovered = false;
		};
		target.addEventListener('pointerenter', onEnter);
		target.addEventListener('pointerleave', onLeave);
		return () => {
			clearTimeout(timer);
			hovered = false;
			target.removeEventListener('pointerenter', onEnter);
			target.removeEventListener('pointerleave', onLeave);
		};
	};
</script>

{#if asset}
	<img src={animated && asset.animatedUrl ? asset.animatedUrl : asset.url} width={size} height={size}
		alt={labeled ? asset.name : ''} loading={lazy ? 'lazy' : undefined} decoding={lazy ? 'async' : undefined}
		{@attach animMode === 'hover' ? hoverAttachment : undefined} />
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
