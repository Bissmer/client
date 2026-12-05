<script lang="ts">
	import { page } from '$app/state';
	import { api } from '$lib/api/index.svelte';
	import type { Post } from '$lib/api/types';
	import Reveal from './Reveal.svelte';
	import ScreenBar from './ScreenBar.svelte';
	import NetworkErrorState from './NetworkErrorState.svelte';
	import ThemeLoader, { hasThemeComponent } from '$lib/themes/ThemeLoader.svelte';
	import { activeTheme } from '$lib/themes/index.svelte';
	import { markCommentsStart, trackPostClosed, trackPostLoaded } from '$lib/storage/stats.svelte';
	import { hidesSeenIn, trackFullRead, trackOpen } from '$lib/storage/seen.svelte';
	import type { SeenFeed } from '$lib/storage/settings.svelte';
	import { nextPaint } from '$lib/ready';
	import { appear } from '$lib/themes/appear';
	import { scrollBehavior } from '$lib/motion';
	import { safeDecode } from '$lib/dtfLinks';
	import { pullRefresh } from '$lib/pullRefresh';
	import { onDestroy, tick, type Snippet } from 'svelte';

	let {
		postId,
		sourceId = 'dtf',
		commentId,
		focusNonce,
		toComments,
		anchor,
		depth = 0,
		seenFeed,
		onLoaded,
		backButton
	}: {
		postId: number;
		sourceId?: string;
		/** Комментарий, к которому прокрутить (из уведомления) */
		commentId?: number;
		focusNonce?: number;
		depth?: number;
		seenFeed?: SeenFeed;
		/** Прокрутить сразу к комментариям после загрузки */
		toComments?: boolean;
		/** Якорь в посте, к которому прокрутить */
		anchor?: string;
		onLoaded?: (title: string) => void;
		backButton?: Snippet;
	} = $props();

	// svelte-ignore state_referenced_locally
	const cached = api.peekPost(postId, sourceId);
	// svelte-ignore state_referenced_locally
	let post = $state.raw<Post | undefined>(cached);
	let error = $state<string>();

	// svelte-ignore state_referenced_locally
	let postPromise = $state.raw(api.getPost(postId, sourceId));
	let commentsRefresh: (() => Promise<unknown>) | undefined;

	function retryLoad() {
		error = undefined;
		postPromise = api.getPost(postId, sourceId, true);
	}

	function onTop() {
		if (depth > 0) return false;
		const top = page.state.overlays?.at(-1);
		if (!top) return page.route?.id === '/post/[id]';
		return top.type === 'post' && top.data.postId === postId && (top.data.sourceId ?? 'dtf') === sourceId;
	}

	async function refresh() {
		const fresh = api.getPost(postId, sourceId, true);
		postPromise = fresh;
		await Promise.allSettled([fresh, commentsRefresh?.()]);
	}

	const pull = pullRefresh({
		enabled: onTop,
		refresh
	});
	// Комментарии рисуются после кадра с постом: тысячи их узлов иначе задерживают и сам пост
	// svelte-ignore state_referenced_locally
	const commentsTurn = (cached ? Promise.resolve() : postPromise).then(nextPaint, () => {});

	// Комментарии (тысячи узлов) строятся, когда пост уже показан и его анимация закончилась
	let postShown = $state(false);
	let pendingRefresh: Post | undefined;
	let commentsBox = $state<HTMLElement>();
	let lastCommentsHeight = $state<number>(0);

	$effect(() => {
		if (!commentsBox || depth > 1) return;
		const box = commentsBox;
		const sync = () => {
			const h = box.offsetHeight;
			if (h > 0) lastCommentsHeight = h;
		};
		sync();
		if (typeof ResizeObserver === 'undefined') return;
		const ro = new ResizeObserver(sync);
		ro.observe(box);
		return () => ro.disconnect();
	});

	function scrollToAnchor(targetAnchor: string, attempts = 5) {
		const decoded = safeDecode(targetAnchor);
		const el =
			document.getElementById(targetAnchor) ||
			document.getElementById(decoded) ||
			document.getElementById(decoded.toLowerCase());
		if (el) {
			el.scrollIntoView({ block: 'start', behavior: scrollBehavior() });
			return;
		}
		if (attempts > 0) {
			requestAnimationFrame(() => scrollToAnchor(targetAnchor, attempts - 1));
		}
	}

	// Кадром позже конца анимации: уборка перехода и монтирование комментариев в одной задаче рвали её последний кадр
	function onReveal() {
		nextPaint().then(() => {
			postShown = true;
			if (pendingRefresh && pendingRefresh !== post) {
				post = pendingRefresh;
				pendingRefresh = undefined;
			}
		});
	}

	let commentsTarget = $derived(
		commentId !== undefined
			? `c:${commentId}:${focusNonce ?? 0}`
			: toComments
				? `all:${focusNonce ?? 0}`
				: ''
	);
	let lastCommentsTarget = '';
	let focusedCommentTarget = '';

	/** Пост виден сверху (и в оверлее, и на прямом маршруте /post/[id]) */
	let isActive = $derived.by(() => {
		if (depth > 0) return false;
		const top = page.state.overlays?.findLast((o) => o.presentation === 'page');
		if (!top) return true;
		return top.type === 'post' && top.data.postId === postId && (top.data.sourceId ?? 'dtf') === sourceId;
	});

	$effect(() => {
		const target = commentsTarget;
		if (!target) {
			lastCommentsTarget = '';
			return;
		}
		if (!postShown || !commentsBox || post?.isDraft || post?.commentsDisabled) return;
		if (target === lastCommentsTarget) return;
		lastCommentsTarget = target;
		const box = commentsBox;
		tick().then(() => {
			requestAnimationFrame(() => {
				// Если Comments уже нашёл комментарий (например, из кэша) и запустил переход, не перебиваем его прокруткой к шапке
				if (commentsTarget !== target || focusedCommentTarget === target) return;
				box.scrollIntoView({ block: 'start', behavior: scrollBehavior() });
			});
		});
	});

	let lastAnchorNonce = 0;
	let lastAnchorScrolled = '';
	$effect(() => {
		if (!anchor || !post) return;
		const nonce = focusNonce ?? 0;
		if (postShown && (nonce !== lastAnchorNonce || anchor !== lastAnchorScrolled)) {
			lastAnchorNonce = nonce;
			lastAnchorScrolled = anchor;
			tick().then(() => {
				requestAnimationFrame(() => {
					scrollToAnchor(anchor);
				});
			});
		}
	});

	let cachedHandled = false;
	$effect(() => {
		if (cached && !cachedHandled) {
			cachedHandled = true;
			trackPostLoaded(cached);
			onLoaded?.(cached.title);
		}
		const current = postPromise;
		current
			.then((loaded) => {
				if (postPromise !== current) return;
				error = undefined;
				if (cached && !postShown) {
					if (loaded !== post) pendingRefresh = loaded;
				} else {
					post = loaded;
				}
				trackPostLoaded(loaded);
				onLoaded?.(loaded.title);
			})
			.catch((e) => {
				if (postPromise !== current) return;
				if (!post) {
					error = e.message;
					onLoaded?.('Ошибка');
				}
			});
	});

	onDestroy(() => {
		postPromise.then(trackPostClosed, () => {});
	});
</script>

<div class="post-screen" {@attach activeTheme.gestures ? pull : undefined} {@attach (el) => post && trackOpen(el, post, seenFeed)}>
	<ScreenBar screen="post" {post} />
	<Reveal ready={post !== undefined || error !== undefined} anim="contentIn" onreveal={onReveal}>
		{#snippet children()}
			{#if post}
				{@const loaded = post}
				<ThemeLoader componentName="Post" post={loaded} preview={false} evictMedia={depth >= 3} />
				{#if !loaded.isDraft}
					<!-- Конец поста для журнала прочитанного -->
					<div {@attach (el) => trackFullRead(el, loaded, seenFeed)}></div>
				{/if}
				{#if !loaded.isDraft && !loaded.commentsDisabled}
					<!-- Граница поста и комментариев для статистики: сколько времени пользователь в комментариях -->
					<div {@attach (el) => markCommentsStart(loaded, el)}></div>
				{/if}
				{#if backButton}
					<div class="actions">
						{@render backButton()}
					</div>
				{/if}
			{:else}
				<NetworkErrorState {error} title="Не удалось загрузить пост" onretry={retryLoad} />
			{/if}
		{/snippet}
	</Reveal>

	{#if post && postShown}
		{@const loaded = post}
		{#if loaded.isDraft}
			<!-- У черновика нет комментариев и рекомендаций: сервер на них отвечает ошибкой -->
		{:else if depth <= 1}
			{#await commentsTurn then}
				<div class="comments-container" bind:this={commentsBox} {@attach (commentId === undefined && !toComments ? appear('feedIn') : undefined)}>
					{#if !loaded.commentsDisabled}
						<ThemeLoader
							componentName="Comments"
							postId={loaded.id}
							sourceId={loaded.sourceId}
							commentsCount={loaded.commentsCount}
							subscribed={loaded.isSubscribedToComments}
							postAuthorId={loaded.author.id}
							postTitle={loaded.title}
							commentEditor={loaded.commentEditor}
							focusCommentId={commentId}
							{focusNonce}
							active={isActive}
							onfocused={() => {
								if (commentId !== undefined) focusedCommentTarget = commentsTarget;
							}}
							onCountChange={(delta) => {
								if (post && post.id === postId && post.sourceId === sourceId) {
									post = { ...post, commentsCount: Math.max(0, (post.commentsCount ?? 0) + delta) };
								}
							}}
							onReconnect={() => {
								api.getPost(postId, sourceId, true)
									.then((fresh) => {
										if (post && post.id === postId && post.sourceId === sourceId) {
											post = { ...post, commentsCount: fresh.commentsCount };
										}
									})
									.catch(() => {});
							}}
							onRefreshReady={(fn) => (commentsRefresh = fn)}
						/>
					{/if}
					{#if loaded.sourceId === 'dtf' && hasThemeComponent(activeTheme.chain, 'Recommendations')}
						{#key hidesSeenIn('recommendations')}
							<ThemeLoader componentName="Recommendations" postId={loaded.id} />
						{/key}
					{/if}
				</div>
			{/await}
		{:else if lastCommentsHeight > 0}
			<div class="comments-container comments-container--placeholder" style="height: {lastCommentsHeight}px;"></div>
		{/if}
	{/if}
</div>

<style>
	/* Темы подстраивают обёртку через CSS-переменные (см. dtf2022/theme.css) */
	.post-screen {
		width: 100%;
		max-width: var(--post-screen-max-width, 800px);
		margin: 0 auto;
		padding: var(--post-screen-padding, 20px 0);
	}
	.comments-container {
		scroll-margin-top: calc(var(--header-height, 60px) + 8px);
	}
	.actions {
		display: var(--post-screen-actions-display, block);
		margin-top: 20px;
	}
</style>
