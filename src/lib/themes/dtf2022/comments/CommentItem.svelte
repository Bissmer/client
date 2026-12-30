<script lang="ts">
	import { scrollBehavior } from '$lib/motion';
	import type { Snippet } from 'svelte';
	import type { Attachment } from 'svelte/attachments';
	import { fromAction } from 'svelte/attachments';
	import { resolve } from '$app/paths';
	import { openExternalUrl } from '$lib/capacitor';
	import { lazyVideo } from '$lib/actions/lazyVideo';
	import MediaGate from '$lib/components/MediaGate.svelte';
	import { haptics } from '$lib/haptics';
	import { animatedAvatar } from '$lib/actions/animatedAvatar.svelte';
	import { mediaContextMenu } from '$lib/actions/mediaContextMenu';
	import { api } from '$lib/api/index.svelte';
	import { getLeonardoUrl, isAnimatedMedia, isGifMedia } from '$lib/api/utils';
	import { getPostPath, getPostShareUrl, getProfilePath, openDtfLink, openLightbox, openProfile, preloadLightbox } from '$lib/navigation';
	import { parseDtfUrl, dtfTargetToPath } from '$lib/dtfLinks';
	import { currentUser } from '$lib/api/currentUser.svelte';
	import { authStorage } from '$lib/storage/auth.svelte';
	import { type AuthorAction, authorMenuItems, ensureLogin, authorZoneMenu, isAnotherDtfUser, isSubsiteMuted, openDtfItem, profileContextMenu, runAuthorAction } from '../actions.svelte';
	import ComplaintDialog from '../ComplaintDialog.svelte';
	import CommentHistory from './CommentHistory.svelte';
	import { activeTheme } from '$lib/themes/index.svelte';
	import { votesOf } from '$lib/reactions';
	import { themeSettings } from '../themeSettings.svelte';
	import { formatFullDate, formatTime, plural } from '../format';
	import Popover from '../ui/Popover.svelte';
	import UserBadge, { hasUserBadge } from '../ui/UserBadge.svelte';
	import Remark from '../ui/Remark.svelte';
	import { notify } from '../ui/notify.svelte';
	import PostButton from '../post/PostButton.svelte';
	import Rating from '../post/Rating.svelte';
	import Reactions from '../post/Reactions.svelte';
	import CommentEmbed from './CommentEmbed.svelte';
	import { COMMENT_MEDIA_MAX_HEIGHT, mediaMaxWidth, mediaPreviewUrl } from '../media';
	import { parseCommentText } from './commentText';
	import { commentKey, type CommentRow } from './flatten';
	import type { CommentUpdate } from '$lib/api/types';
	import { toggleCommentFavorite, toggleCommentReaction, voteComment } from './votes.svelte';
	import { settings } from '$lib/storage/settings.svelte';
	import { getCommentBadge } from '$lib/clientBadge';
	import { filterSettings, matchCommentFilter } from '$lib/storage/filter.svelte';
	import BadgeInfoModal from '../BadgeInfoModal.svelte';
	import { thumbRefs } from '../thumbs';

	// Заглушка аватара удалённого комментария
	const REMOVED_AVATAR = 'https://leonardo.osnova.io/04ee6149-5c89-5a20-846d-be172c424736/-/scale_crop/64x64/';

	let {
		row,
		postAuthorId,
		highlightedLine = -1,
		replying = false,
		canReply = true,
		hiddenReplies = 0,
		headerTap = false,
		measure,
		panObserver,
		onreply,
		onedit,
		onlinehover,
		onlineclick,
		onexpand,
		onparent,
		onpatch,
		editor
	}: {
		row: CommentRow;
		/** Автор поста: его комментарии помечаются плашкой «Автор» */
		postAuthorId?: number;
		/** Индекс подсвеченной линии ветки, -1 — нет */
		highlightedLine?: number;
		replying?: boolean;
		/** Писать нельзя (бан, чёрный список): кнопки «Ответить» нет */
		canReply?: boolean;
		hiddenReplies?: number;
		/** Касание пустого места в шапке сворачивает и разворачивает ответы: линия ветки для пальца узкая */
		headerTap?: boolean;
		/** Замер высоты строки для окна списка */
		measure?: Attachment<HTMLElement>;
		panObserver?: IntersectionObserver;
		onreply: () => void;
		/** Открыть редактор с текстом этого комментария */
		onedit: () => void;
		onlinehover: (line: number | null) => void;
		onlineclick: (owner: string) => void;
		onexpand: () => void;
		/** Переход к родительскому комментарию по стрелке */
		onparent?: (key: string) => void;
		onpatch?: (update: CommentUpdate) => void;
		/** Редактор ответа (один на все комментарии, рендерит родитель) */
		editor: Snippet<[boolean]>;
	} = $props();

	let itemNode = $state<HTMLElement>();

	$effect(() => {
		if (!panObserver || !itemNode) return;
		const node = itemNode;
		panObserver.observe(node);
		return () => panObserver.unobserve(node);
	});

	let comment = $derived(row.comment);
	let isPostAuthor = $derived(postAuthorId !== undefined && comment.author.id === postAuthorId);
	/** Правленый комментарий, прошлые версии которого есть у кого спросить */
	let hasHistory = $derived(activeTheme.commentHistory && api.hasCommentHistory(comment));
	let showingHistory = $state(false);
	let hasRepliesBelow = $derived(comment.children.length > 0 && !hiddenReplies);
	let votes = $derived(themeSettings.votes);
	let arrowsLeft = $derived(themeSettings.arrowsSide === 'left');
	let paragraphs = $derived(parseCommentText(comment.content));

	let revealedRestored = $state(false);
	let isRestoredShown = $derived(
		!!comment.restored &&
		(settings.value.restoreScope !== 'moderator' || comment.removedByModerator) &&
		(settings.value.restoreExpanded || revealedRestored)
	);

	// Настоящий автор из архива подменяет заглушку DTF («Аккаунт заморожен», «Защитный дебаркадер»)
	let restoredAuthor = $derived(isRestoredShown && settings.value.restoreAuthor ? comment.restored?.author : undefined);
	let shownAuthor = $derived(restoredAuthor ?? comment.author);
	let profilePath = $derived(resolve(getProfilePath(shownAuthor.id) as any));

	let activeParagraphs = $derived(isRestoredShown && comment.restored ? parseCommentText(comment.restored.content) : paragraphs);
	let activeMedia = $derived(
		isRestoredShown && comment.restored
			? (comment.restored.media?.length ? comment.restored.media : comment.media)
			: comment.media
	);
	// Галерея просмотра — картинки комментария, видео и гифки в неё не входят
	let images = $derived((activeMedia ?? []).filter((media) => media.type === 'image' && !isAnimatedMedia(media)));
	const thumbs = thumbRefs();

	let score = $derived(votesOf(comment));
	let clientBadge = $derived(getCommentBadge(comment, settings.value.clientBadges));
	let showAuthorBadge = $derived(clientBadge && (clientBadge.type === 'redtf' || settings.value.mobileBadgesPosition === 'author'));
	let showDateBadge = $derived(clientBadge && clientBadge.type !== 'redtf' && settings.value.mobileBadgesPosition === 'date');
	let filterMatch = $derived(matchCommentFilter(comment));
	// Автор в чёрном списке DTF: сервер отдаёт его комментарии с isIgnored и пустым текстом, а свежую блокировку помним сами
	let muted = $derived(isSubsiteMuted(comment.author.id, !!comment.isIgnored));
	let revealed = $state(false);
	let isFiltered = $derived((muted || !!filterMatch) && !revealed);

	// Голос «за» и «против» — выбранные в настройках реакции; false — голос не принят, анимации клика не будет
	const rate = (vote: 1 | -1) => voteComment(comment, vote, onpatch);
	const react = (id: number) => toggleCommentReaction(comment, id, onpatch);

	// Меню комментария: что можно править, сервер говорит при открытии
	let menuOpen = $state(false);
	let openPickers = $state(0);
	const onopenchange = (open: boolean) => { openPickers += open ? 1 : -1; };
	let canEdit = $state(false);
	let menuItems = $derived([
		...(comment.children.length > 0
			? [{ value: 'branch' as const, label: hiddenReplies ? 'Развернуть ветку' : 'Свернуть ветку', icon: hiddenReplies ? 'v_chevron_down' : 'v_chevron_up', group: 'branch' }]
			: []),
		{ value: 'copy' as const, label: 'Копировать ссылку', icon: 'v_link', group: 'content' },
		...openDtfItem(comment.sourceId, 'content'),
		{
			value: 'favorite' as const,
			label: comment.isFavorited ? 'Убрать из закладок' : 'Добавить в закладки',
			icon: comment.isFavorited ? 'v_bookmark_solid' : 'v_bookmark',
			group: 'content'
		},
		...(hasHistory ? [{ value: 'history' as const, label: 'История версий', icon: 'v_history', group: 'content' }] : []),
		...(canEdit ? [{ value: 'edit' as const, label: 'Редактировать', icon: 'v_pen', group: 'content' }] : []),
		...(isAnotherDtfUser(comment.sourceId, comment.author.id) ? authorMenuItems(comment.author, { blocked: !!comment.isIgnored }) : []),
		...(comment.author.id !== currentUser.value?.id ? [{ value: 'complain' as const, label: 'Пожаловаться', icon: 'v_flag', group: 'moderation' }] : [])
	]);
	let complaining = $state(false);
	let showBadgeModal = $state(false);

	function toggleMenu() {
		menuOpen = !menuOpen;
		if (!menuOpen || !authStorage.isAuthenticated) return;
		api.getCommentControls(comment.id).then((controls) => (canEdit = controls.edit)).catch(() => (canEdit = false));
	}

	function toggleBranch() {
		if (hiddenReplies) onexpand();
		else onlineclick(row.key);
	}

	/** Шапка — всё до низа аватара. Имя, время и кнопки в ней остаются собой: считается только сам фон */
	function onHeaderTap(e: MouseEvent & { currentTarget: HTMLElement }) {
		if (e.target !== e.currentTarget || !comment.children.length || menuOpen || openPickers > 0) return;
		const avatar = e.currentTarget.querySelector(':scope > .comment-item__avatar');
		if (!avatar || e.clientY > avatar.getBoundingClientRect().bottom) return;
		// Мышью удобнее линия, а щелчок по фону снимает выделение текста
		if (matchMedia('(pointer: coarse)').matches) toggleBranch();
	}

	function selectMenuItem(item: 'branch' | 'history' | 'edit' | 'open_dtf' | 'copy' | 'favorite' | 'complain' | AuthorAction) {
		if (item.endsWith('_author')) runAuthorAction(item as AuthorAction, comment.author);
		else if (item === 'branch') toggleBranch();
		else if (item === 'history') showingHistory = true;
		else if (item === 'edit') onedit();
		else if (item === 'open_dtf') openExternalUrl(`https://dtf.ru/${comment.postId}?comment=${comment.id}`);
		else if (item === 'copy') copyLink();
		else if (item === 'complain') complaining = ensureLogin();
		else toggleCommentFavorite(comment, onpatch);
	}

	function scrollToParent(e: MouseEvent) {
		e.preventDefault();
		if (!row.parent) return;
		const key = commentKey(row.parent);
		if (onparent) {
			onparent(key);
		} else {
			const node = document.getElementById(`comment-${key}`);
			if (node) {
				for (const anim of node.getAnimations?.() ?? []) anim.cancel();
				node.style.backgroundColor = 'var(--color-blue-tint, var(--bg-highlight, #e8f3ff))';
				node.scrollIntoView({ behavior: scrollBehavior(), block: 'start' });
				node.style.removeProperty('background-color');
				node.animate(
					[{ backgroundColor: 'var(--color-blue-tint, var(--bg-highlight, #e8f3ff))' }, { backgroundColor: 'transparent' }],
					{ duration: 2500, easing: 'ease-out' }
				);
			}
		}
	}

	async function copyLink() {
		const url = getPostShareUrl({ id: comment.postId, sourceId: comment.sourceId }, `comment-${row.key}`);
		try {
			await navigator.clipboard.writeText(url);
			notify.success('Ссылка скопирована');
		} catch {
			notify.error('Не удалось скопировать ссылку');
		}
	}
</script>

{#snippet vote()}
	<div class={['comment-item__vote', { 'comment-item__vote--left': arrowsLeft }]}>
		<Rating
			compact
			value={score.up - score.down}
			myVote={score.myVote}
			reactions={comment.reactions}
			onvote={rate}
			onreact={react}
			{onopenchange}
		/>
	</div>
{/snippet}

{#snippet authorMark()}
	{#if isPostAuthor}
		<span class="comment-item__author-mark">Автор</span>
	{/if}
{/snippet}

{#snippet historyMark()}
	{#if hasHistory}
		<button type="button" class="comment-item__history-mark" title="История версий" onclick={() => (showingHistory = true)}>изменён</button>
	{/if}
{/snippet}

{#snippet repliesAction()}
	{#if hiddenReplies > 0}
		<button class="comment-item__inline-action" onclick={onexpand}>
			{hiddenReplies}&nbsp;{plural(hiddenReplies, ['комментарий', 'комментария', 'комментариев'])}
		</button>
	{/if}
{/snippet}

{#if complaining}
	<ComplaintDialog onsubmit={(reasonId) => api.complain('comment', comment.id, reasonId)} onclose={() => (complaining = false)} />
{/if}

{#if showingHistory}
	<CommentHistory {comment} onclose={() => (showingHistory = false)} />
{/if}

{#if showBadgeModal && clientBadge}
	<BadgeInfoModal badge={clientBadge} onclose={() => (showBadgeModal = false)} />
{/if}

<div
	class={[
		'comment-item',
		{
			'comment-item--reply': row.level > 1,
			'comment-item--pinned': comment.isPinned && themeSettings.pinnedBackground,
			'comment-item--elevated': replying || menuOpen || openPickers > 0
		}
	]}
	style:--level={row.level}
	id="comment-{row.key}"
	data-depth={row.level - 1}
	bind:this={itemNode}
	{@attach measure}
>
	<!--
		линии — div, а не button: у кнопки Chrome центрирует содержимое по вертикали
		и дуга ::before съехала бы. Это дублирующее действие мышью, поэтому без фокуса.
	-->
	<div class="comment-item__threads" aria-hidden="true">
		{#each row.lines as line, i}
			<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
			<div
				class={[
					'comment-item__thread-line',
					{
						'comment-item__thread-line--no-border': !line.border,
						'comment-item__thread-line--empty': !line.border && !line.arc,
						'comment-item__thread-line--max-level': i === row.lines.length - 1 && !line.arc,
						'comment-item__thread-line--highlighted': i === highlightedLine
					}
				]}
				title="Свернуть ветку"
				onpointerenter={(e) => (activeTheme.gestures || e.pointerType !== 'touch') && onlinehover(i)}
				onpointerleave={() => onlinehover(null)}
				onclick={() => {
					if (activeTheme.gestures) haptics.tick();
					onlineclick(line.owner);
				}}
			>
				{#if line.border}
					<span class="comment-item__thread-bar"></span>
				{/if}
			</div>
		{/each}
	</div>

	<!-- То же действие есть в меню комментария, поэтому касание шапки без роли и фокуса -->
	<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
	<div class="comment-item__content" onclick={headerTap ? onHeaderTap : undefined} {@attach authorZoneMenu(() => (comment.isRemoved && !isRestoredShown ? undefined : shownAuthor), '.comment-item__time')}>
		{#if comment.isRemoved && !isRestoredShown}
			<div class="comment-item__avatar">
				<div class="comment-item__avatar-image">
					<img src={REMOVED_AVATAR} alt="" />
				</div>
			</div>

			<div class="comment-item__text comment-item__text--deleted">
				<p>
					{comment.content || (comment.removedByModerator ? 'Комментарий удален модератором' : 'Комментарий удален')}
					{#if comment.restored}
						&nbsp;<button type="button" class="comment-item__reveal-btn" onclick={() => (revealedRestored = true)}>Показать из архива</button>
					{/if}
				</p>
			</div>

			<div class="comment-item__break"></div>
			{@render repliesAction()}
		{:else if isFiltered}
			<div class="comment-item__avatar">
				<div class="comment-item__avatar-image">
					{#if comment.author.avatarUrl}
						<img src={comment.author.avatarUrl} alt="" style="opacity: 0.5;" {@attach animatedAvatar(comment.author.avatarUrl)} />
					{/if}
				</div>
			</div>

			<a class="comment-item__author" href={profilePath} onclick={(e) => openProfile(e, comment.author.id)} style="opacity: 0.7;" {@attach profileContextMenu(comment.author)}>{comment.author.name}</a>
			{#if showAuthorBadge && clientBadge}
				<button
					type="button"
					class="comment-item__badge comment-item__badge--{clientBadge.type}"
					title={clientBadge.title}
					onclick={(e) => {
						e.stopPropagation();
						e.preventDefault();
						showBadgeModal = true;
					}}
				>
					{#if 'icon' in clientBadge}
						<svg class="icon" width="11" height="11" aria-hidden="true">
							<use href="#{clientBadge.icon}"></use>
						</svg>
					{/if}
					<span>{clientBadge.label}</span>
				</button>
			{/if}

			<div class="comment-item__break"></div>

			<a class="comment-item__time" href="#comment-{row.key}">
				<time datetime={comment.createdAt} title={formatFullDate(comment.createdAt)}>{formatTime(comment.createdAt)}</time>
			</a>
			{@render authorMark()}
			{#if showDateBadge && clientBadge && 'icon' in clientBadge}
				<button
					type="button"
					class="comment-item__time-badge"
					title={clientBadge.title}
					onclick={(e) => {
						e.stopPropagation();
						e.preventDefault();
						showBadgeModal = true;
					}}
				>
					<svg class="icon icon--{clientBadge.type}" width="10" height="10" aria-hidden="true">
						<use href="#{clientBadge.icon}"></use>
					</svg>
				</button>
			{/if}

			<div class="comment-item__text comment-item__text--filtered">
				<span>
					{#if muted}
						Комментарий скрыт: автор заблокирован
					{:else if filterMatch?.kind === 'user'}
						Комментарий скрыт: вы скрыли автора
					{:else}
						Комментарий скрыт фильтром ({filterMatch?.rule})
					{/if}
				</span>
				<!-- У комментария заблокированного с сервера текста нет, показывать нечего -->
				{#if muted ? !!comment.content : (filterMatch?.mode ?? filterSettings.value.mode) === 'soft'}
					<button type="button" class="comment-item__reveal-btn" onclick={() => (revealed = true)}>
						{!muted && filterMatch?.kind === 'user' ? 'Показать один раз' : 'Показать'}
					</button>
				{/if}
			</div>

			<div class="comment-item__break"></div>
			{@render repliesAction()}
		{:else}
			<a class="comment-item__avatar" class:comment-item__avatar--restored={restoredAuthor} href={profilePath} tabindex="-1" aria-hidden="true" onclick={(e) => openProfile(e, shownAuthor.id)} {@attach profileContextMenu(shownAuthor)}>
				<div class="comment-item__avatar-image" {@attach animatedAvatar(shownAuthor.avatarUrl)}>
					{#if shownAuthor.avatarUrl}
						<img src={shownAuthor.avatarUrl} alt="" />
					{:else}
						<img src={REMOVED_AVATAR} alt="" />
					{/if}
				</div>
			</a>

			<a class="comment-item__author" href={profilePath} onclick={(e) => openProfile(e, shownAuthor.id)} {@attach profileContextMenu(shownAuthor)}>{shownAuthor.name}</a>
			<!-- У автора из архива статуса Плюса нет -->
			{#if !restoredAuthor && hasUserBadge(comment.author)}
				<span class="comment-item__plus"><UserBadge author={comment.author} /></span>
			{/if}
			{#if restoredAuthor && comment.author.isFrozen}
				<span class="comment-item__frozen" title="Аккаунт автора заморожен">заморожен</span>
			{/if}
			{#if comment.isPinned}
				<span class="comment-item__pin" title="Закреплено">
					<svg class="icon" width="10" height="10" role="img" aria-label="Закреплено">
						<use href="#ui_pin"></use>
					</svg>
				</span>
			{/if}
			{#if showAuthorBadge && clientBadge}
				<button
					type="button"
					class="comment-item__badge comment-item__badge--{clientBadge.type}"
					title={clientBadge.title}
					onclick={(e) => {
						e.stopPropagation();
						e.preventDefault();
						showBadgeModal = true;
					}}
				>
					{#if 'icon' in clientBadge}
						<svg class="icon" width="11" height="11" aria-hidden="true">
							<use href="#{clientBadge.icon}"></use>
						</svg>
					{/if}
					<span>{clientBadge.label}</span>
				</button>
			{/if}
			{#if !restoredAuthor}
				<Remark user={shownAuthor} />
			{/if}

			{#if row.parent}
				<a class="comment-item__icon-action" href="#comment-{commentKey(row.parent)}" title="Ответ для {row.parent.author.name}" onclick={scrollToParent}>
					<svg class="icon" width="14" height="14" aria-hidden="true">
						<use href="#v_arrow_long_up"></use>
					</svg>
				</a>
			{/if}
			<button type="button" class="comment-item__icon-action" title="Скопировать ссылку" onclick={copyLink}>
				<svg class="icon" width="14" height="14" aria-hidden="true">
					<use href="#v_link"></use>
				</svg>
			</button>

			<div class="comment-item__break"></div>

			<a class="comment-item__time" href="#comment-{row.key}">
				<time datetime={comment.createdAt} title={formatFullDate(comment.createdAt)}>{formatTime(comment.createdAt)}</time>
			</a>
			{@render authorMark()}
			{@render historyMark()}
			{#if isRestoredShown && comment.restored}
				<span class="comment-item__author-mark comment-item__author-mark--restored" title="Восстановлено из архива ({comment.restored.sourceId})">из архива</span>
				{#if !settings.value.restoreExpanded}
					<button type="button" class="comment-item__collapse-restored" onclick={() => (revealedRestored = false)}>свернуть</button>
				{/if}
			{/if}
			{#if showDateBadge && clientBadge && 'icon' in clientBadge}
				<button
					type="button"
					class="comment-item__time-badge"
					title={clientBadge.title}
					onclick={(e) => {
						e.stopPropagation();
						e.preventDefault();
						showBadgeModal = true;
					}}
				>
					<svg class="icon icon--{clientBadge.type}" width="10" height="10" aria-hidden="true">
						<use href="#{clientBadge.icon}"></use>
					</svg>
				</button>
			{/if}

			{#if activeParagraphs.length}
				<div class="comment-item__text">
					{#each activeParagraphs as paragraph, p}
						{#snippet lines()}
							{#each paragraph.lines as line, l}
								{#if l > 0}<br />{/if}
								{#each line as part}
									{#if part.type === 'mention'}
										<a href={resolve(getProfilePath(part.id) as any)} onclick={(e) => openProfile(e, part.id)} {@attach profileContextMenu({ id: part.id, name: part.name })}>{part.name}</a>
									{:else if part.type === 'link'}
										{@const dtfTarget = parseDtfUrl(part.url)}
										{#if dtfTarget}
											<a
												href={resolve(dtfTargetToPath(dtfTarget) as any)}
												onclick={(e) => openDtfLink(e, part.url)}
												onauxclick={(e) => openDtfLink(e, part.url)}
											>{part.url}</a>
										{:else}
											<a href={part.url} target="_blank" rel="noopener noreferrer nofollow">{part.url}</a>
										{/if}
									{:else}
										{part.text}
									{/if}
								{/each}
							{/each}
						{/snippet}
						{#if paragraph.quote}
							<span class="comment-item__quote">
								<svg class="icon" width="16" height="12" aria-hidden="true">
									<use href="#comment_quote"></use>
								</svg>
								<span class="comment-item__quote-content">{@render lines()}</span>
							</span>
						{:else}
							<p>
								{@render lines()}
								{#if !isRestoredShown && comment.restored && p === activeParagraphs.length - 1}
									&nbsp;<button type="button" class="comment-item__reveal-btn" onclick={() => (revealedRestored = true)}>Показать из архива</button>
								{/if}
							</p>
						{/if}
					{/each}
				</div>
			{/if}

			{#if activeMedia?.length}
				<div class="comment-item__attaches comment-item__media">
					{#each activeMedia as media}
						{#if media.type === 'image' || media.type === 'movie'}
							<figure class="media-figure">
								<div
									class={['media-placeholder', media.data.base64preview && 'media-placeholder--preview']}
									style:--media-max-w="{mediaMaxWidth(media.data.width, media.data.height, COMMENT_MEDIA_MAX_HEIGHT)}px"
									style:--media-w={media.data.width || 16}
									style:--media-h={media.data.height || 9}
									style:--media-bg={media.data.color ? `#${media.data.color}` : undefined}
									style:--media-preview={mediaPreviewUrl(media.data.base64preview)}
								>
									{#if isAnimatedMedia(media)}
										{@const gif = isGifMedia(media)}
										{@const menu = mediaContextMenu({ ...media.data, kind: gif ? 'gif' : 'video' })}
										<MediaGate media={media.data} kind={gif ? 'gif' : 'video'} fill {menu}>
											<video
												src={getLeonardoUrl(media.data.uuid, { format: 'mp4' })}
												muted
												loop
												playsinline
												controls={!!media.data.has_audio}
												{@attach fromAction(lazyVideo)}
												{@attach menu}
											></video>
										</MediaGate>
									{:else}
										<img {@attach thumbs.track(media.data.uuid)} src={getLeonardoUrl(media.data.uuid, { width: 800 })} alt="" loading="lazy" />
										<button
											type="button"
											class="media-placeholder__zoom"
											aria-label="Открыть изображение"
											onpointerenter={preloadLightbox}
											onclick={() =>
												openLightbox(
													images.map((m) => m.data),
													images.indexOf(media),
													images.map((m) => thumbs.of(m.data.uuid))
												)}
											{@attach mediaContextMenu({ ...media.data, kind: 'image' })}
										></button>
									{/if}
								</div>
							</figure>
						{:else}
							<CommentEmbed {media} postId={comment.postId} commentId={comment.id} sourceId={comment.sourceId} />
						{/if}
					{/each}
				</div>
			{/if}

			<!-- Реакции принимаются у замороженных и скрытых баном, у удалённых сервер отвечает 404 -->
			{#if !comment.isRemoved}
				{#if votes === 'reactions'}
					<Reactions compact reactions={comment.reactions} onreact={react} {onopenchange} />
				{:else if votes === 'likes'}
					<PostButton
						kind="like"
						title="Лайк"
						value={score.up || undefined}
						active={score.myVote === 1}
						reactions={comment.reactions}
						onreact={react}
						{onopenchange}
						onclick={() => rate(1)}
					/>
				{/if}

				{#if votes === 'rating' && arrowsLeft}
					{@render vote()}
				{/if}

				{#if canReply}
					<button type="button" class="comment-item__action" onclick={onreply}>Ответить</button>
				{/if}

				{#if comment.sourceId === 'dtf'}
					<Popover bind:open={menuOpen} items={menuItems} onselect={selectMenuItem} width="max-content" align="left" label="Действия с комментарием">
						<button type="button" class="comment-item__action comment-item__icon-action" title="Больше" aria-expanded={menuOpen} onclick={toggleMenu}>
							<svg class="icon" width="16" height="20" aria-hidden="true">
								<use href="#v_etc"></use>
							</svg>
						</button>
					</Popover>
				{/if}

				<!-- Стрелки стоят в конце строки действий (или перед «Ответить», если слева); на широких экранах поднимаются в строку автора -->
				{#if votes === 'rating' && !arrowsLeft}
					{@render vote()}
				{:else if votes === 'likes'}
					<PostButton
						kind="dislike"
						title="Дизлайк"
						right
						value={score.down || undefined}
						active={score.myVote === -1}
						reactions={comment.reactions}
						onclick={() => rate(-1)}
					/>
				{/if}
			{/if}

			<div class="comment-item__break"></div>
			{@render repliesAction()}

			{#if replying}
				{@render editor(hasRepliesBelow)}
			{/if}
		{/if}
	</div>
</div>

<style>
	.comment-item {
		--offset-right: 0px;
		--size-avatar: 32px;
		--offset-avatar-top: 2px;
		--offset-avatar-right: 10px;
		--content-offset-top: 18px;
		--content-offset-bottom: 3px;
		--gap-details: 5px;
		--gap-footer: 16px;
		--gap-branch: 19px;

		--color-branch-hover: var(--color-blue);
		--color-inline-action: var(--color-blue);
		/* Кнопки лайка в комментарии */
		--post-button-like-margin-right: 16px;
		--post-button-value-weight: 400;

		display: grid;
		grid-template-columns: auto 1fr;
		font-size: 16px;
		line-height: 1.5em;
		/* при прокрутке к комментарию не прятать его под липкой шапкой */
		scroll-margin-top: calc(var(--header-height, 60px) + 8px);
	}

	/* Класс состояния вместо селектора :has, чтобы браузер не пересматривал 1000+ комментариев при открытии редактора или меню */
	.comment-item--elevated {
		position: relative;
		z-index: 20;
	}

	.comment-item--reply {
		--content-offset-top: 20px;
		--content-offset-bottom: 6px;
	}

	/* Подложка закрепа из CSS DTF сентября 2022. Цвет полупрозрачный: сквозь него видна вспышка перехода на самой строке */
	.comment-item--pinned {
		--content-offset-top: 18px;
		--content-offset-bottom: 14px;
		--pin-gap: 28px;
		--pin-bleed: 16px;
		position: relative;
		isolation: isolate;
		/* отступ сверху — padding, а не margin: виртуализация меряет высоту строки без внешних отступов */
		padding-top: var(--pin-gap);
	}

	.comment-item--pinned.comment-item--reply {
		--pin-gap: 0px;
	}

	.comment-item--pinned::before {
		content: '';
		position: absolute;
		inset: var(--pin-gap) calc(var(--pin-bleed) * -1) 0;
		z-index: -1;
		border-radius: 8px;
		background: var(--bg-pinned);
		pointer-events: none;
	}

	/* Кнопки-пустышки наследуют шрифт и цвет; :where — чтобы не перебивать классы ниже */
	:where(.comment-item button) {
		color: inherit;
		font: inherit;
		text-align: inherit;
	}

	/* Ветки */
	.comment-item__threads {
		display: flex;
		width: calc(var(--gap-branch) * (var(--level) - 1));
	}

	.comment-item__thread-line {
		position: relative;
		flex-shrink: 0;
		width: var(--gap-branch, 0);
		cursor: pointer;
		user-select: none;
	}

	/* Вертикальная линия и дуга рисуются от общего left: 0 (без border-left на родителе и margin-left: -1px), чтобы не разъезжаться на 1px при дробном DPR */
	.comment-item__thread-bar {
		position: absolute;
		inset: 0 auto 0 0;
		border-left: 1px solid var(--color-branch);
		pointer-events: none;
	}

	/* Хитбокс для клика/тапа: расширяет область нажатия влево и вправо на половину шага ветки */
	.comment-item__thread-line::after {
		content: '';
		position: absolute;
		top: 0;
		bottom: 0;
		left: calc(var(--gap-branch) * -0.5);
		right: calc(var(--gap-branch) * 0.5);
	}

	/* Дуга от ветки к аватару */
	.comment-item__thread-line:not(.comment-item__thread-line--max-level):last-child::before {
		content: '';
		display: block;
		box-sizing: border-box;
		width: 13px;
		height: calc(var(--content-offset-top) + var(--size-avatar) * 0.5 + var(--offset-avatar-top) + 1px);
		border: solid var(--color-branch);
		border-width: 0 0 1px 1px;
		border-bottom-left-radius: 8px;
	}

	.comment-item__thread-line--empty {
		pointer-events: none;
	}

	/* Без условия на мышь: под пальцем подсветку ставит разметка, пока он на линии, и только в темах с жестами */
	.comment-item__thread-line--highlighted > .comment-item__thread-bar {
		border-color: var(--color-branch-hover);
		border-left-width: 2px;
	}

	.comment-item__thread-line--highlighted:not(.comment-item__thread-line--max-level):last-child::before {
		border-color: var(--color-branch-hover);
		border-width: 0 0 2px 2px;
	}

	/* Содержимое: строки-flex, переносы — через .comment-item__break */
	.comment-item__content {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		flex: 1;
		min-width: 0;
		box-sizing: border-box;
		padding-top: var(--content-offset-top);
		padding-bottom: var(--content-offset-bottom);
	}

	:global(.comments-section.autopan) .comment-item {
		width: max-content;
	}

	:global(.comments-section.autopan) .comment-item__content {
		width: var(--comment-main-width, auto);
		max-width: var(--comment-main-width, 100%);
	}

	.comment-item__avatar,
	.comment-item__avatar img,
	.comment-item__avatar-image {
		flex-shrink: 0;
		width: var(--size-avatar);
		height: var(--size-avatar);
	}

	.comment-item__avatar {
		display: flex;
		align-self: flex-start;
		margin-top: var(--offset-avatar-top);
		margin-right: var(--offset-avatar-right);
		/* аватар занимает две строки: имя и время */
		margin-bottom: calc(var(--size-avatar) * -1);
	}

	.comment-item__avatar-image {
		display: grid;
		overflow: hidden;
		border-radius: 50%;
	}

	.comment-item__avatar img {
		grid-row: 1;
		grid-column: 1;
	}

	.comment-item__author {
		margin-right: var(--gap-details);
		line-height: 20px;
		font-weight: 500;
		white-space: nowrap;
	}

	/* Автор взят из архива, а не из DTF: аватар приглушён */
	.comment-item__avatar--restored img {
		opacity: 0.55;
		filter: grayscale(0.5);
	}

	.comment-item__frozen {
		margin-right: var(--gap-details);
		line-height: 20px;
		font-size: 12px;
		color: var(--text-muted);
	}

	.comment-item__badge {
		position: relative;
		align-self: center;
		display: inline-flex;
		align-items: center;
		gap: 3px;
		height: 16px;
		padding: 0 4px;
		margin-right: var(--gap-details);
		font-size: 11px;
		font-weight: 500;
		line-height: 16px;
		border-radius: 3px;
		user-select: none;
		cursor: pointer;
		white-space: nowrap;
		transition: opacity var(--duration-base, 0.15s);
	}

	.comment-item__badge::after {
		content: '';
		position: absolute;
		top: 50%;
		left: 50%;
		transform: translate(-50%, -50%);
		min-width: max(100%, 24px);
		min-height: 24px;
	}

	.comment-item__badge:hover {
		opacity: 0.85;
	}

	.comment-item__badge .icon {
		display: block;
		flex-shrink: 0;
	}

	.comment-item__badge--redtf {
		font-weight: 700;
		color: var(--color-blue);
		background-color: rgba(70, 131, 217, 0.1);
	}

	.comment-item__badge--android,
	.comment-item__badge--ios {
		color: var(--text-muted);
		background-color: var(--border-subtle, rgba(0, 0, 0, 0.05));
	}

	.comment-item__plus {
		display: flex;
		align-self: center;
		margin-right: var(--gap-details);
	}

	/* Значок закрепа как comment__icon оригинала: в строке автора, после Плюса */
	.comment-item__pin {
		display: flex;
		align-self: center;
		margin-right: 6px;
		color: var(--text-muted);
	}

	.comment-item__pin .icon {
		display: block;
	}

	.comment-item__icon-action {
		position: relative;
		margin-right: 6px;
		color: var(--text-muted);
		cursor: pointer;
	}

	.comment-item__icon-action::after {
		content: '';
		position: absolute;
		top: 50%;
		left: 50%;
		width: 24px;
		height: 28px;
		transform: translate(-50%, -50%);
	}

	.comment-item__vote {
		display: flex;
		margin-left: auto;
	}

	/* На широких экранах стрелки поднимаются в строку автора, к правому краю (как у DTF — через order) */
	@media (min-width: 860px) {
		.comment-item__avatar,
		.comment-item__author,
		.comment-item__content :global(.remark),
		.comment-item__icon-action:not(.comment-item__action) {
			order: -2;
		}

		/* Нулевая высота — как у DTF: стрелки центрируются по строке автора и не раздувают её */
		.comment-item__vote {
			order: -1;
			align-items: center;
			height: 0;
			margin: 0 8px 0 auto;
		}
	}

	/* Слева стрелки стоят в строке действий перед «Ответить» на всех ширинах, без подъёма в строку автора */
	.comment-item__vote--left {
		order: 0;
		height: auto;
		margin: 0 16px 0 0;
	}

	.comment-item__icon-action .icon {
		display: block;
	}

	/* На десктопе иконки-ссылки (к родителю, скопировать) скрыты; «⋯» — обычное действие и видно всегда */
	@media (hover: hover) and (pointer: fine) {
		.comment-item__icon-action:not(.comment-item__action) {
			display: none;
		}

		.comment-item:hover .comment-item__icon-action {
			display: flex;
		}
	}

	@media (min-width: 860px) {
		.comment-item {
			--offset-right: 85px;
			--gap-branch: 21px;
		}

		.comment-item--pinned {
			--pin-bleed: 20px;
		}

		.comment-item__author,
		.comment-item__avatar,
		.comment-item__badge,
		.comment-item__plus,
		.comment-item__pin,
		.comment-item__content :global(.remark),
		.comment-item__icon-action {
			order: -2;
		}
	}

	.comment-item__break {
		flex-basis: 100%;
	}

	.comment-item__break + .comment-item__time {
		margin-left: calc(var(--size-avatar) + var(--offset-avatar-right));
	}

	.comment-item__time {
		margin-right: var(--gap-details);
		color: var(--text-muted);
		font-size: 12px;
		line-height: 16px;
		white-space: nowrap;
		cursor: pointer;
	}

	.comment-item__time + .comment-item__time-badge {
		margin-left: calc(4px - var(--gap-details));
	}

	/* Плашка «Автор» стоит в строке времени, как в оригинале: просто синий текст, не ссылка */
	.comment-item__author-mark {
		margin-left: 3px;
		margin-right: var(--gap-details);
		color: var(--color-blue);
		font-size: 12px;
		line-height: 16px;
		white-space: nowrap;
	}

	.comment-item__history-mark {
		position: relative;
		margin-right: var(--gap-details);
		padding: 0;
		color: var(--text-muted);
		font-size: 12px;
		line-height: 16px;
		white-space: nowrap;
		cursor: pointer;
	}

	.comment-item__history-mark::after {
		content: '';
		position: absolute;
		top: 50%;
		left: 50%;
		transform: translate(-50%, -50%);
		min-width: max(100%, 24px);
		min-height: 24px;
	}

	.comment-item__history-mark:hover {
		text-decoration: underline;
	}

	.comment-item__author-mark--restored {
		color: var(--text-muted);
		opacity: 0.85;
	}

	.comment-item__collapse-restored {
		position: relative;
		background: none;
		border: none;
		padding: 0;
		margin-right: var(--gap-details);
		color: var(--text-muted);
		opacity: 0.65;
		font-size: 12px;
		line-height: 16px;
		cursor: pointer;
		white-space: nowrap;
	}

	.comment-item__collapse-restored::after {
		content: '';
		position: absolute;
		top: 50%;
		left: 50%;
		transform: translate(-50%, -50%);
		min-width: max(100%, 24px);
		min-height: 24px;
	}

	.comment-item__collapse-restored:hover {
		opacity: 1;
		text-decoration: underline;
	}

	.comment-item__time-badge {
		position: relative;
		display: inline-flex;
		align-items: center;
		margin-right: var(--gap-details);
		color: var(--text-muted);
		opacity: 0.55;
		user-select: none;
		cursor: pointer;
		transition: opacity var(--duration-base, 0.15s);
	}

	.comment-item__time-badge::after {
		content: '';
		position: absolute;
		top: 50%;
		left: 50%;
		width: 24px;
		height: 24px;
		transform: translate(-50%, -50%);
	}

	.comment-item__time-badge:hover {
		opacity: 0.9;
	}

	.comment-item__time-badge .icon {
		display: block;
	}

	.comment-item__action,
	.comment-item__author,
	.comment-item__time {
		flex: 1;
		min-width: 0;
		max-width: max-content;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	/* Текст */
	.comment-item__text {
		margin-top: 8px;
		margin-bottom: 8px;
		overflow-wrap: break-word;
	}

	.comment-item__attaches,
	.comment-item__text {
		flex-basis: 100%;
		max-width: 100%;
		padding-right: var(--offset-right);
	}

	/* Пустая строка в тексте — граница абзацев, как в оригинале; без отступа она не видна */
	.comment-item__text p:not(:last-child) {
		margin-bottom: 6px;
	}

	/* В исходной вёрстке у ссылок в комментариях нет стиля — красим как ссылки в постах */
	.comment-item__text a {
		color: var(--text-link);
	}

	.comment-item__quote {
		display: grid;
		grid-template-columns: auto 1fr;
		gap: 10px;
		padding-top: 5px;
		padding-bottom: 7px;
	}

	.comment-item__quote-content {
		min-width: 0;
	}

	.comment-item__text--deleted {
		flex-basis: 0;
		flex-grow: 1;
	}

	.comment-item__text--deleted p {
		color: var(--text-muted);
	}

	.comment-item__text--filtered {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		flex-wrap: wrap;
		overflow-wrap: anywhere;
		color: var(--text-muted);
		font-size: 14px;
	}

	.comment-item__reveal-btn {
		background: none;
		border: none;
		padding: 0;
		color: var(--color-blue, #1976d2);
		font-size: 14px;
		font-weight: 500;
		cursor: pointer;
	}

	.comment-item__reveal-btn:hover {
		text-decoration: underline;
	}

	/* Это для альтернативной темы RE как прошлые 2 коммента, НЕ УДАЛЯТЬ ПРИ ПЕРЕРАБОТКЕ */
	/* .comment-item__text--deleted p {
		color: rgba(0, 0, 0, 0.4);
		font-style: italic;
	} */

	/* Вложения */
	.comment-item__attaches {
		display: grid;
		justify-content: start;
		gap: 4px;
		margin-bottom: 14px;
	}

	.comment-item__media {
		grid-template-columns: minmax(0, 400px);
		margin-top: 14px;
	}

	.comment-item__text ~ .comment-item__media {
		margin-top: 2px;
	}

	.media-figure {
		display: flex;
		flex-direction: column;
	}

	.media-placeholder {
		position: relative;
		width: 100%;
		max-width: var(--media-max-w, 100%);
		aspect-ratio: var(--media-w) / var(--media-h);
		background: var(--media-bg);
		overflow: hidden;
	}

	.media-placeholder :is(img, video) {
		position: absolute;
		top: 0;
		left: 0;
		width: 100%;
		height: 100%;
	}

	.media-placeholder__zoom {
		position: absolute;
		inset: 0;
		cursor: zoom-in;
	}

	/* Действия */
	.comment-item__action {
		position: relative;
		height: 20px;
		margin-right: var(--gap-footer);
		color: var(--text-muted);
		font-size: 15px;
		line-height: 21px;
		white-space: nowrap;
		cursor: pointer;
	}

	.comment-item__action::after {
		content: '';
		position: absolute;
		top: 50%;
		left: 0;
		right: 0;
		height: 28px;
		transform: translateY(-50%);
	}

	/* overflow: hidden у действий (для многоточия) обрезал бы зону нажатия ::after до самой иконки 16×20 */
	.comment-item__action.comment-item__icon-action {
		overflow: visible;
	}

	.comment-item__action.comment-item__icon-action::after {
		left: 50%;
		right: auto;
		width: 32px;
		height: 32px;
		transform: translate(-50%, -50%);
	}

	@media (pointer: coarse), (max-width: 859px) {
		.comment-item__action::after,
		.comment-item__icon-action::after {
			height: 44px;
		}

		.comment-item__action.comment-item__icon-action::after,
		.comment-item__time-badge::after {
			width: 44px;
			height: 44px;
		}
	}

	.comment-item__inline-action {
		display: flex;
		align-items: center;
		margin-top: 11px;
		color: var(--color-inline-action);
		cursor: pointer;
	}
</style>
