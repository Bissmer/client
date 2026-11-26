<script lang="ts">
	import { resolve } from '$app/paths';
	import { api } from '$lib/api/index.svelte';
	import type { Comment } from '$lib/api/types';
	import { getLeonardoUrl } from '$lib/api/utils';
	import { REACTIONS } from '$lib/config/reactions';
	import { openTop } from '$lib/navigation';
	import { votesOf } from '$lib/reactions';
	import { isUserHidden, matchCommentFilter } from '$lib/storage/filter.svelte';
	import { parseCommentText } from '../../dtf2022/comments/commentText';
	import { formatDonation } from '../../dtf2022/comments/donation';
	import { formatNumber } from '../../dtf2022/format';
	import { themeSettings } from '../themeSettings.svelte';
	import BlogRow from './BlogRow.svelte';
	import LiveWidget from './LiveWidget.svelte';
	import RailComment from './RailComment.svelte';
	import { stickyPosition } from './stickyColumn';
	import Widget from './Widget.svelte';

	/*
	 * Правая колонка redtf: выбранные в настройках блоки. Если они выше окна, при прокрутке вниз колонка прилипает низом,
	 * при прокрутке вверх — верхом под шапкой: `top`/`bottom` пересчитываются по направлению прокрутки, а распорка
	 * держит колонку на месте при смене прилипания.
	 */
	let { topBlogs, popularComments, live }: { topBlogs: boolean; popularComments: boolean; live: boolean } = $props();

	const TOP_SHOWN = 3;

	let root = $state<HTMLElement>();
	let inner = $state<HTMLElement>();
	let position = $state<{ top?: string; bottom?: string }>({ top: 'var(--header-height)' });
	let spacer = $state(0);

	/** В узкой колонке заглушкам «Показать» не место: скрытое и отфильтрованное не показывается совсем */
	const visible = (comments: Comment[]) =>
		comments.filter((comment) => !comment.isRemoved && !comment.isIgnored && !isUserHidden(comment.author.id) && !matchCommentFilter(comment));

	const text = (comment: Comment) =>
		parseCommentText(comment.content)
			.flatMap((paragraph) => paragraph.lines.map((line) => line.map((part) => (part.type === 'text' ? part.text : part.type === 'mention' ? `@${part.name}` : part.url)).join('')))
			.join('\n');

	const thumbs = (comment: Comment) =>
		(comment.media ?? [])
			.filter((media) => (media.type === 'image' || media.type === 'movie') && media.data.uuid)
			.slice(0, 3)
			.map((media) => getLeonardoUrl(media.data.uuid, { scale_crop: '80x80', format: 'jpg' }));

	$effect(() => {
		const column = inner;
		const area = root;
		if (!column || !area) return;
		let lastY = window.scrollY;
		let direction: 'down' | 'up' | undefined;
		let frame = 0;

		const update = () => {
			frame = 0;
			// Шапка стоит перед каркасом, поэтому верх колонки в документе и есть её высота
			const header = area.getBoundingClientRect().top + window.scrollY;
			const height = column.offsetHeight;
			const next = window.scrollY > lastY ? 'down' : window.scrollY < lastY ? 'up' : direction;
			lastY = window.scrollY;
			if (height <= window.innerHeight - header) {
				direction = undefined;
				spacer = 0;
				position = stickyPosition(height, window.innerHeight, header, 'up');
				return;
			}
			if (next === direction) return;
			direction = next ?? 'down';
			// Где колонка стоит сейчас, там она и остаётся, пока прокрутка не дойдёт до нового прилипания
			spacer = Math.max(0, column.getBoundingClientRect().top - area.getBoundingClientRect().top);
			position = stickyPosition(height, window.innerHeight, header, direction);
		};
		const schedule = () => (frame ||= requestAnimationFrame(update));
		// Поменялись окно или содержимое: направление забывается, прилипание считается заново
		const reset = () => {
			direction = undefined;
			schedule();
		};

		const observer = new ResizeObserver(reset);
		observer.observe(column);
		window.addEventListener('scroll', schedule, { passive: true });
		window.addEventListener('resize', reset);
		schedule();
		return () => {
			observer.disconnect();
			window.removeEventListener('scroll', schedule);
			window.removeEventListener('resize', reset);
			cancelAnimationFrame(frame);
		};
	});
</script>

<aside class="right-bar" bind:this={root}>
	<div style:height="{spacer}px"></div>
	<div class="right-bar__stack" bind:this={inner} style:top={position.top} style:bottom={position.bottom}>
		{#if topBlogs}
			<Widget title="Топ блогов" load={() => api.getTopBlogs()}>
				{#snippet children(blogs)}
					<div class="right-bar__list">
						{#each blogs.slice(0, TOP_SHOWN) as blog (blog.id)}
							<BlogRow {blog} />
						{/each}
					</div>
				{/snippet}
				{#snippet footer()}
					<a class="right-bar__more" href={resolve('/discovery/blogs')} onclick={openTop}>Весь топ</a>
				{/snippet}
			</Widget>
		{/if}

		{#if popularComments}
			<Widget title="Популярные комментарии" load={() => api.getPopularComments()}>
				{#snippet children(comments)}
					<div class="right-bar__list right-bar__list--comments">
						{#each visible(comments) as comment (comment.id)}
							<RailComment
								author={comment.author}
								date={comment.createdAt}
								post={{ id: comment.postId, sourceId: comment.sourceId }}
								commentId={comment.id}
								postTitle={comment.postTitle}
								text={text(comment)}
								donation={comment.donation ? formatDonation(comment.donation) : undefined}
								thumbs={thumbs(comment)}
							>
								{#snippet votes()}
									{@render score(comment)}
								{/snippet}
							</RailComment>
						{:else}
							<p class="right-bar__empty">Пока нечего показать</p>
						{/each}
					</div>
				{/snippet}
			</Widget>
		{/if}

		{#if live}
			<LiveWidget />
		{/if}
	</div>
</aside>

<!-- Оценка комментария в виде, выбранном в настройках: реакции, лайки или рейтинг -->
{#snippet score(comment: Comment)}
	{@const votes = votesOf(comment)}
	{#if themeSettings.votes === 'reactions'}
		{@const reactions = (comment.reactions?.counters ?? []).filter((counter) => counter.count > 0 && REACTIONS[counter.id]).toSorted((a, b) => b.count - a.count)}
		{@const total = reactions.reduce((sum, counter) => sum + counter.count, 0)}
		{#if total}
			<span class="right-bar__score">
				{#each reactions.slice(0, 3) as counter (counter.id)}
					<img src={REACTIONS[counter.id].url} alt={REACTIONS[counter.id].name} width="16" height="16" />
				{/each}
				{formatNumber(total)}
			</span>
		{/if}
	{:else if themeSettings.votes === 'likes'}
		{#if votes.up}
			<span class="right-bar__score" aria-label="Лайки: {votes.up}">
				<svg class="icon" width="16" height="16" aria-hidden="true"><use href="#v_like"></use></svg>
				{formatNumber(votes.up)}
			</span>
		{/if}
	{:else if votes.up !== votes.down}
		{@const rating = votes.up - votes.down}
		<span class={['right-bar__score', rating > 0 ? 'right-bar__score--up' : 'right-bar__score--down']}>
			{rating > 0 ? '+' : '−'}{formatNumber(Math.abs(rating))}
		</span>
	{/if}
{/snippet}

<style>
	.right-bar {
		min-width: 0;
		padding-right: var(--page-gutter);
	}

	.right-bar__stack {
		position: sticky;
		display: flex;
		flex-direction: column;
		gap: 16px;
		padding: 16px 0 24px;
	}

	.right-bar__list {
		display: flex;
		flex-direction: column;
		gap: 16px;
	}

	.right-bar__list--comments {
		gap: 20px;
	}

	.right-bar__more {
		align-self: flex-start;
		margin-top: 16px;
		color: var(--text-link);
	}

	.right-bar__empty {
		margin: 0;
		color: var(--text-muted);
		font-size: 14px;
		line-height: 20px;
	}

	.right-bar__score {
		flex: none;
		display: inline-flex;
		align-items: center;
		gap: 2px;
		color: var(--text-muted);
		font-size: 13px;
		line-height: 18px;
		font-weight: 500;
		font-variant-numeric: tabular-nums;
	}

	.right-bar__score img:last-of-type {
		margin-right: 2px;
	}

	.right-bar__score .icon {
		margin-right: 2px;
		fill: none;
		stroke: currentColor;
	}

	.right-bar__score--up {
		color: var(--color-positive);
	}

	.right-bar__score--down {
		color: var(--color-negative);
	}

	@media (hover: hover) {
		.right-bar__more:hover {
			color: var(--color-danger);
		}
	}
</style>
