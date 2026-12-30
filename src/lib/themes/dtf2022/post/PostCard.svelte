<script lang="ts">
	import type { Attachment } from 'svelte/attachments';
	import type { Post } from '$lib/api/types';
	import { resolve } from '$app/paths';
	import { getPostPath, openOverlay, openPost } from '$lib/navigation';
	import { preloadIntent } from '$lib/actions/preloadIntent';
	import { nearViewport } from '$lib/actions/nearViewport';
	import { nsfwBlur } from '$lib/nsfwBlur.svelte';
	import { authStorage } from '$lib/storage/auth.svelte';
	import { Button } from '../ui';
	import { toasts } from '../ui/notify.svelte';
	import { reactToPost, sharePost, toggleFavoritePost, votePost, withActions } from '../actions.svelte';
	import { votesOf } from '$lib/reactions';
	import { themeSettings } from '../themeSettings.svelte';
	import PostHeader, { type ExtraMenuItem } from './PostHeader.svelte';
	import PostBlocks from './PostBlocks.svelte';
	import PostButton from './PostButton.svelte';
	import PostCard from './PostCard.svelte';
	import RepostLabel from './RepostLabel.svelte';
	import RepostButton from './RepostButton.svelte';
	import Rating from './Rating.svelte';
	import Reactions from './Reactions.svelte';

	let {
		post: source,
		embed = false,
		subscribe = !embed,
		showRepost = true,
		menu,
		onoverlaychange,
		onedit,
		ondelete
	}: {
		post: Post;
		/** Встроенный пост на странице другого поста — без футера */
		embed?: boolean;
		/** Кнопка «Подписаться» в шапке (в профиле не нужна) */
		subscribe?: boolean;
		/** Пометка «Репост» и вложенный оригинал: на странице репостов они не нужны */
		showRepost?: boolean;
		/** Дополнительные пункты меню «⋯» */
		menu?: ExtraMenuItem[];
		onoverlaychange?: (open: boolean) => void;
		/** Для черновика: открыть в редакторе (кнопка «Редактировать») */
		onedit?: (post: Post) => void;
		/** Для черновика: удалить черновик (кнопка «Удалить») */
		ondelete?: (post: Post) => void;
	} = $props();

	let post = $derived(withActions(source));
	let score = $derived(votesOf(post));
	// Черновик: карточка как у поста, но неактивная. Сервер не принимает реакции, закладки и жалобы на неопубликованное
	let draft = $derived(post.isDraft === true && !embed);
	let draftActions = $derived(draft && Boolean(onedit || ondelete));
	// Обложка у черновика может быть не размечена (её ставит сервер при публикации): тогда показываем первый блок
	let blocks = $derived.by(() => {
		const cover = post.blocks.filter((b) => b.cover);
		return draft && cover.length === 0 ? post.blocks.slice(0, 1) : cover;
	});
	let votes = $derived(themeSettings.votes);
	// Стрелочная оценка — осень 2022: иконки футера крупнее (22px)
	let arrows = $derived(votes === 'rating');
	let arrowsLeft = $derived(arrows && themeSettings.arrowsSide === 'left');
	let iconSize = $derived(arrows ? 22 : 20);
	let postPath = $derived(resolve(getPostPath(post) as any));
	let commentsPath = $derived(resolve(getPostPath(post, 'comments') as any));
	let onreact = $derived(post.sourceId === 'dtf' ? (id: number) => reactToPost(post, id) : undefined);
	let showReposts = $state(false);
	let headerOverlay = $state(false);
	let openPickers = $state(0);
	const onopenchange = (open: boolean) => { openPickers += open ? 1 : -1; };
	let embedOverlay = $state(false);
	// Карточка далеко от экрана: картинки и видео сняты, заглушка держит место
	let near = $state(true);

	// Запись 18+ в карточке, репосте и встроенном посте закрыта размытием, пока её не откроют
	let revealed = $state(false);
	let blurred = $derived(!revealed && nsfwBlur.isBlurred(post));
	$effect(() => {
		if (post.isBlur) nsfwBlur.ensure();
	});

	async function revealAlways() {
		revealed = true;
		try {
			await nsfwBlur.disable();
		} catch (e) {
			toasts.add('error', (e as Error).message || 'Не удалось сохранить настройку');
		}
	}
</script>

{#snippet postLink(contextMenu?: Attachment<HTMLElement>)}
	<a
		class={['post-link', { 'post-link--media': contextMenu }]}
		href={postPath}
		aria-label={post.title || undefined}
		tabindex={contextMenu ? -1 : undefined}
		onclick={(e) => openPost(e, post)}
		use:preloadIntent={post}
		{@attach contextMenu}
	></a>
{/snippet}

<article
	class={['feed-item', { 'feed-item--embed': embed, 'feed-item--elevated': !embed && (headerOverlay || openPickers > 0 || embedOverlay || showReposts) }]}
	{@attach embed ? undefined : nearViewport((value) => (near = value))}
>
	<div class={['post-card', { 'post-card--embed': embed }]}>
		{#if post.repost && showRepost && !embed}
			<RepostLabel />
		{/if}

		<PostHeader {post} variant="card" subscribe={subscribe && !draft} extraMenu={menu} onoverlaychange={(v) => { headerOverlay = v; if (embed) onoverlaychange?.(v); }} />

		<div class={['post-content', { 'post-content--blur': blurred }]}>
			<PostBlocks title={post.title} editorial={post.isEditorial} {blocks} variant={embed ? 'embed' : 'card'} postId={post.id} sourceId={post.sourceId} evictMedia={!near} mediaLink={draftActions ? undefined : postLink} inert={blurred} />
			{#if blurred}
				<div class="post-adult">
					<div class="post-adult__text">
						Контент для взрослых
						{#if !authStorage.isAuthenticated}<span class="post-adult__confirm">Подтвердите возраст.</span>{/if}
					</div>
					<div class="post-adult__buttons">
						{#if authStorage.isAuthenticated}
							<Button label="Показать" onclick={() => (revealed = true)} />
							<Button label="Показывать всегда" onclick={revealAlways} />
						{:else}
							<Button label="Мне есть 18 лет" onclick={() => nsfwBlur.confirmAge()} />
						{/if}
					</div>
				</div>
			{/if}
			<!-- Ссылка поверх превью: клик в любом месте открывает пост -->
			{#if draftActions}
				<div class="post-link"></div>
			{:else}
				{@render postLink()}
			{/if}
		</div>

		{#if post.repost?.original && showRepost && !embed}
			<div class="post-block post-repost">
				<PostCard post={post.repost.original} embed onoverlaychange={(v) => (embedOverlay = v)} />
			</div>
		{/if}

		{#if !embed}
			{#if votes === 'reactions'}
				<div class={['post-block', { 'post-inactive': draft }]} inert={draft}>
					<Reactions reactions={post.reactions} {onreact} {onopenchange} />
				</div>
			{/if}

			<div class={['post-footer post-block', { 'post-footer--arrows': arrows, 'post-footer--arrows-left': arrowsLeft, 'post-inactive': draft }]} inert={draft}>
				<div class="post-footer__controls">
					{#if votes === 'likes'}
						<PostButton
							kind="like"
							title="Лайк"
							value={score.up || undefined}
							active={score.myVote === 1}
							reactions={post.reactions}
							{onreact}
							{onopenchange}
							onclick={() => votePost(post, 1)}
						/>
					{/if}
					{#if !post.commentsDisabled}
						<PostButton
							kind="comments"
							title="Комментарии"
							href={commentsPath}
							{iconSize}
							value={post.commentsCount}
							onclick={(e) => openPost(e, post, { toComments: true })}
						/>
					{/if}
					<!-- Осенью 2022 вместо репоста — «Поделиться», и стоит он после закладки -->
					{#if arrows}
						<PostButton kind="bookmark" title="В закладки" {iconSize} active={post.isFavorited} onclick={() => toggleFavoritePost(post)} />
						<PostButton kind="share" title="Поделиться" {iconSize} onclick={() => sharePost(post)} />
					{:else}
						<RepostButton {post} bind:open={showReposts} />
						<PostButton kind="bookmark" title="В закладки" active={post.isFavorited} onclick={() => toggleFavoritePost(post)} />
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
							{onopenchange}
						/>
					</div>
				{/if}
			</div>

			{#if draftActions}
				<div class="post-block post-draft">
					<Button label="Смотреть" icon="v_eye" iconSize={20} onclick={() => openOverlay({ type: 'post', data: { postId: post.id, sourceId: post.sourceId } })} />
					{#if onedit}
						<Button label="Редактировать" icon="v_pencil" iconSize={20} onclick={() => onedit(post)} />
					{/if}
					{#if ondelete}
						<Button label="Удалить" icon="v_delete" iconSize={20} onclick={() => ondelete(post)} />
					{/if}
				</div>
			{/if}
		{/if}
	</div>

</article>

<style>
	/* Отступы между карточками ленты (в исходной вёрстке — gap у .feed-list) */
	.feed-item {
		width: 100%;
		max-width: var(--content-width);
		margin: 28px auto 0;
		content-visibility: auto;
		contain-intrinsic-size: auto none auto 500px;
	}

	.feed-item--embed {
		max-width: none;
		margin: 24px 0;
		content-visibility: visible;
	}

	/* Класс состояния вместо селектора :has, чтобы браузер не пересматривал все карточки ленты при открытии меню и диалогов */
	.feed-item--elevated {
		content-visibility: visible;
		position: relative;
		z-index: 20;
	}

	.post-card {
		border-radius: 8px;
		background-color: var(--bg-card);
		/* box-shadow: 0 1px 2px rgba(0, 0, 0, 0.04); Оставил для RE тоже, не удалять коммент */
	}

	.post-card--embed {
		position: relative;
		max-width: 600px;
		overflow: hidden;
		box-shadow: 0 0 0 1px var(--border-color);
	}

	.post-content {
		position: relative;
		font-size: 17px;
		line-height: 26px;
		overflow-wrap: break-word;
		/* не даёт margin последнего блока выпасть за карточку */
		border-bottom: 1px solid transparent;
	}

	.post-link {
		position: absolute;
		inset: 0;
	}

	.post-link--media {
		z-index: 2;
	}

	/* Запись 18+ (.content--is-visible-blur из архива): содержимое размыто, поверх — вопрос о возрасте */
	.post-content--blur {
		overflow: hidden;
		min-height: 128px;
		background: rgba(0, 0, 0, 0.2);
	}

	.post-content--blur :global(.post-blocks) {
		filter: blur(35px);
		transform: translate3d(0, 0, 0);
	}

	.post-adult {
		position: absolute;
		inset: 0;
		z-index: 2;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
	}

	.post-adult__text {
		color: #fff;
		font-size: 16px;
		line-height: 24px;
		text-shadow: 0 1px 2px rgba(0, 0, 0, 0.45);
	}

	.post-adult__buttons {
		--btn-height: 40px;
		--btn-offset: 25px;
		display: flex;
		gap: 18px;
		margin-top: 17px;
	}

	@media (max-width: 859px) {
		.post-content--blur {
			min-height: 114px;
		}
	}

	@media (max-width: 399px) {
		.post-adult__text {
			display: flex;
			flex-direction: column;
			align-items: center;
		}

		.post-adult__confirm {
			display: none;
		}
	}

	/* Исходный пост репоста: та же рамка, что у встроенного поста на странице, отступ только сверху */
	.post-repost :global(.feed-item--embed) {
		margin: 12px 0 0;
	}

	.post-block {
		max-width: var(--content-width);
		padding-left: var(--island-offset-x, 16px);
		padding-right: var(--island-offset-x, 16px);
	}

	/* Черновик: кнопки оценок и закладок на виду, но не нажимаются */
	.post-inactive {
		opacity: 0.4;
	}

	/* Кнопки по ширине содержимого: значок слева от подписи, а не поверх неё, как в кнопках на всю ширину */
	.post-draft {
		--btn-height: 40px;
		--btn-offset: 12px;
		--btn-icon-size: 20px;
		--btn-icon-margin-right: 0;
		display: flex;
		flex-wrap: wrap;
		gap: 12px;
		padding-bottom: 16px;
	}

	.post-footer {
		display: flex;
		align-items: center;
		margin-top: 12px;
		padding-bottom: 16px;
		font-size: 15px;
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

	@media (max-width: 859px) {
		.feed-item {
			margin-top: 20px;
		}

		.post-footer {
			margin-top: 6px;
			padding-bottom: 12px;
		}

		.post-footer__controls {
			gap: 16px;
		}

		.post-footer--arrows .post-footer__controls {
			gap: 24px;
		}

		.post-footer--arrows-left .post-footer__controls {
			gap: 16px;
		}
	}

	@media (max-width: 639px) {
		.post-card:not(.post-card--embed) {
			border-radius: 0;
		}

	}
</style>
