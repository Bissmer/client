<script lang="ts">
	import { untrack } from 'svelte';
	import { cubicOut } from 'svelte/easing';
	import { slide } from 'svelte/transition';
	import { reducedMotion } from '$lib/motion';
	import { formatDonation } from '../../dtf2022/comments/donation';
	import { liveFeed } from '../../dtf2022/live/live.svelte';
	import { shorten, type LiveItem } from '../../dtf2022/live/liveModel';
	import Preloader from '../../dtf2022/ui/Preloader.svelte';
	import RailComment from './RailComment.svelte';
	import Widget from './Widget.svelte';

	/*
	 * Живая лента комментариев всего сайта в языке redtf: остров высотой в окно с прокруткой внутри.
	 * Новые комментарии выезжают сверху; пока курсор над лентой, она замирает, чтобы было что дочитать.
	 */
	const mountedAt = Date.now();
	let now = $state(mountedAt);
	let held = $state.raw<LiveItem[]>();
	let list = $derived(liveFeed.visible('comments'));
	let shown = $derived(held ?? list);

	$effect(() => untrack(() => liveFeed.connect()));

	// «N минут назад» пересчитывается раз в полминуты
	$effect(() => {
		const timer = setInterval(() => (now = Date.now()), 30_000);
		return () => clearInterval(timer);
	});

	const thumbs = (item: LiveItem) =>
		(item.media ?? []).filter((media) => media.type === 'image' || media.type === 'video' || media.type === 'movie').slice(0, 3).map((media) => media.value);
</script>

<Widget title="Комментарии">
	{#snippet children()}
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div
			class="live"
			onpointerenter={(e) => {
				if (e.pointerType === 'mouse' && list.length) held ??= list;
			}}
			onpointerleave={() => (held = undefined)}
		>
			{#each shown as item (item.hash)}
				<!-- Пачка из REST при открытии появляется сразу, выезжают только пришедшие потом -->
				<div class="live__item" in:slide={{ duration: item.date > mountedAt && !reducedMotion() ? 300 : 0, easing: cubicOut }}>
					<RailComment
						author={item.user}
						date={new Date(item.date).toISOString()}
						{now}
						post={{ id: item.postId, sourceId: 'dtf' }}
						commentId={item.commentId ?? 0}
						postTitle={item.postTitle}
						text={shorten(item.text)}
						donation={item.donate ? formatDonation(item.donate) : undefined}
						thumbs={thumbs(item)}
					/>
				</div>
			{:else}
				<div class="live__empty"><Preloader /></div>
			{/each}
		</div>
	{/snippet}
</Widget>

<style>
	/* Остров вместе с отступами колонки ровно в окно: отступы, поля острова и заголовок — 92px */
	.live {
		overflow-y: auto;
		overscroll-behavior: contain;
		max-height: calc(100dvh - var(--header-height) - 92px);
		margin: 0 -20px -16px;
		padding: 0 20px 16px;
		scrollbar-width: thin;
	}

	.live__item {
		padding-bottom: 20px;
	}

	.live__item:last-child {
		padding-bottom: 0;
	}

	.live__empty {
		display: flex;
		align-items: center;
		justify-content: center;
		min-height: 96px;
	}
</style>
