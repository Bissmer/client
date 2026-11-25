<script lang="ts">
	import { scrollBehavior } from '$lib/motion';
	import type { Post } from '$lib/api/types';
	import { reactToPost, sharePost, toggleFavoritePost, votePost, withActions } from '../actions.svelte';
	import { votesOf } from '$lib/reactions';
	import { intelligence } from '$lib/storage/intelligence.svelte';
	import { themeSettings } from '../themeSettings.svelte';
	import { formatNumber, plural } from '../format';
	import PostHeader from './PostHeader.svelte';
	import PostBlocks from './PostBlocks.svelte';
	import PostButton from './PostButton.svelte';
	import PostCard from './PostCard.svelte';
	import RepostLabel from './RepostLabel.svelte';
	import RepostButton from './RepostButton.svelte';
	import Rating from './Rating.svelte';
	import Reactions from './Reactions.svelte';
	import AuthorCard from './AuthorCard.svelte';
	import PostSummary from './PostSummary.svelte';

	// `authorCard` выключает карточку автора внизу: она грузит профиль, а образцу в редакторе настроек сеть не нужна
	let { post: source, evictMedia = false, authorCard = true }: { post: Post; evictMedia?: boolean; authorCard?: boolean } = $props();

	let post = $derived(withActions(source));
	let score = $derived(votesOf(post));

	let blocks = $derived(post.blocks);
	// Панель «комментарии / закладки / просмотры» стоит после лида — первого текстового блока обложки
	let leadEnd = $derived.by(() => {
		const index = blocks.findIndex((b) => b.type === 'text');
		return index >= 0 && blocks[index].cover ? index + 1 : 0;
	});
	// У DTF панель есть только у постов от 8 блоков (проверено по архиву и API); в коротких она дублирует нижнюю
	let showActions = $derived(blocks.length >= 8);
	let votes = $derived(themeSettings.votes);
	// Стрелочная оценка — осень 2022: иконки крупнее (22px), отступы между кнопками 33px, есть «Поделиться»
	let arrows = $derived(votes === 'rating');
	let arrowsLeft = $derived(arrows && themeSettings.arrowsSide === 'left');
	let iconSize = $derived(arrows ? 22 : 20);
	let onreact = $derived(post.sourceId === 'dtf' ? (id: number) => reactToPost(post, id) : undefined);
	// Черновик открывается по id, пока сессия авторизована, но оценки, закладки и репосты сервер на нём не принимает
	let draft = $derived(post.isDraft === true);
	let summaryOpen = $state(false);

	function scrollToComments(e: MouseEvent) {
		e.preventDefault();
		document.getElementById('comments')?.scrollIntoView({ behavior: scrollBehavior() });
	}
</script>

<div class="post-page">
	<div class="post-container">
		{#if post.repost}
			<RepostLabel variant="page" />
		{/if}

		<PostHeader {post} variant="page" onsummary={intelligence.enabled ? () => (summaryOpen = !summaryOpen) : undefined} {summaryOpen} />

		<div class="post-content">
			<PostBlocks title={post.title} editorial={post.isEditorial} warning={post.warning} blocks={blocks.slice(0, leadEnd)} variant="page" postId={post.id} sourceId={post.sourceId} {evictMedia} />

			{#if summaryOpen && intelligence.enabled}
				<PostSummary {post} onclose={() => (summaryOpen = false)} />
			{/if}

			{#if showActions}
				<div class={['post-actions', { 'post-actions--arrows': arrows, 'post-inactive': draft }]} inert={draft}>
					{#if !post.commentsDisabled}
						<PostButton kind="comments" title="Комментарии" href="#comments" {iconSize} value={post.commentsCount} onclick={scrollToComments} />
					{/if}
					<PostButton kind="bookmark" title="В закладки" {iconSize} active={post.isFavorited} onclick={() => toggleFavoritePost(post)} />
					{#if arrows}
						<span class="post-actions__share"><PostButton kind="share" title="Поделиться" {iconSize} onclick={() => sharePost(post)} /></span>
					{/if}
					{#if post.viewsCount}
						<div class="post-actions__views">
							{formatNumber(post.viewsCount)}
							{plural(post.viewsCount, ['просмотр', 'просмотра', 'просмотров'])}
						</div>
					{/if}
				</div>
			{/if}

			<PostBlocks blocks={blocks.slice(leadEnd)} updating={post.isStillUpdating} variant="page" postId={post.id} sourceId={post.sourceId} {evictMedia} />

			{#if post.repost?.original}
				<PostCard post={post.repost.original} embed />
			{/if}

			{#if votes === 'reactions'}
				<div class={{ 'post-inactive': draft }} inert={draft}>
					<Reactions reactions={post.reactions} {onreact} />
				</div>
			{/if}

			<div class={['post-footer', { 'post-footer--arrows': arrows, 'post-footer--arrows-left': arrowsLeft, 'post-inactive': draft }]} inert={draft}>
				<div class="post-footer__controls">
					{#if votes === 'likes'}
						<PostButton
							kind="like"
							title="Лайк"
							value={score.up || undefined}
							active={score.myVote === 1}
							reactions={post.reactions}
							{onreact}
							onclick={() => votePost(post, 1)}
						/>
					{/if}
					{#if !post.commentsDisabled}
						<PostButton kind="comments" title="Комментарии" href="#comments" {iconSize} value={post.commentsCount} onclick={scrollToComments} />
					{/if}
					<RepostButton {post} {iconSize} />
					<PostButton kind="bookmark" title="В закладки" {iconSize} active={post.isFavorited} onclick={() => toggleFavoritePost(post)} />
					{#if arrows}
						<PostButton kind="share" title="Поделиться" {iconSize} onclick={() => sharePost(post)} />
					{/if}
				</div>

				{#if votes === 'likes'}
					<PostButton
						kind="dislike"
						title="Дизлайк"
						right
						value={score.down || undefined}
						active={score.myVote === -1}
						reactions={post.reactions}
						onclick={() => votePost(post, -1)}
					/>
				{:else if votes === 'rating'}
					<div class="post-footer__rating">
						<Rating
							value={score.up - score.down}
							myVote={score.myVote}
							reactions={post.reactions}
							onvote={(sign) => votePost(post, sign)}
							{onreact}
						/>
					</div>
				{/if}
			</div>

			{#if authorCard}
				<AuthorCard author={post.author} />
			{/if}
		</div>
	</div>

</div>

<style>
	.post-page {
		display: flex;
		justify-content: center;
		width: 100%;
		max-width: 1020px;
		/* внутри обёртки PostContent (блок, а не flex) — центрируем сами */
		margin: 0 auto;
		padding-top: 24px;
		padding-bottom: 30px;
		background-color: var(--bg-card);
		/* медиа на всю ширину страницы: width: 100cqw */
		container-type: inline-size;
	}

	/* Колонка текста: --inner-content-width, но не шире белого блока за вычетом полей --text-gap */
	.post-container {
		width: 100%;
		max-width: min(var(--inner-content-width), calc(100% - 2 * var(--text-gap, 0px)));
	}

	.post-content {
		position: relative;
		font-size: 17px;
		line-height: 26px;
		overflow-wrap: break-word;
	}

	/* Текст под панелью — на 12px, картинка — на свои 24px (отступы схлопываются, берётся большой) */
	.post-actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 32px;
		margin-bottom: 12px;
		color: var(--text-muted);
		font-size: 15px;
		line-height: 22px;
	}

	.post-actions__views {
		margin-left: auto;
	}

	.post-inactive {
		opacity: 0.4;
	}

	.post-footer {
		display: flex;
		align-items: center;
		margin-top: 24px;
		font-size: 15px;
	}

	.post-actions--arrows {
		--post-button-value-gap: 4px;
	}

	.post-footer__controls {
		display: flex;
		gap: 20px;
	}

	.post-footer--arrows .post-footer__controls {
		--post-button-value-gap: 4px;
		gap: 33px;
	}

	/* Стрелки справа — прижаты к краю; слева — первым элементом футера, кнопки идут плотнее */
	.post-footer__rating {
		display: flex;
		margin-left: auto;
	}

	.post-footer--arrows-left .post-footer__controls {
		gap: 20px;
	}

	.post-footer--arrows-left .post-footer__rating {
		order: -1;
		margin: 0 20px 0 0;
	}

	@media (min-width: 640px) {
		.post-page {
			border-radius: 0 0 8px 8px;
		}
	}

	@media (max-width: 859px) {
		.post-page {
			padding-top: 16px;
			padding-bottom: 16px;
		}

		.post-actions {
			gap: 24px;
		}

		/* «Поделиться» наверху на мобильном не показывается (lm-hidden у DTF) */
		.post-actions__share {
			display: none;
		}

		.post-footer {
			margin-top: 12px;
		}
	}

	@media (max-width: 639px) {
		.post-container {
			padding-left: 16px;
			padding-right: 16px;
		}
	}
</style>
