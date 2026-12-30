<script lang="ts">
	import type { Comment, CursorData, Post, Profile, ProfileListItem, ProfileSorting as Sorting, SearchSorting } from '$lib/api/types';
	import { api } from '$lib/api/index.svelte';
	import { cssUrl } from '$lib/sanitize';
	import { SEARCH_DEBOUNCE, searchableQuery } from '$lib/search';
	import { activeTheme } from '$lib/themes/index.svelte';
	import ProfileSearch from './ProfileSearch.svelte';
	import { currentUser } from '$lib/api/currentUser.svelte';
	import { messenger } from '$lib/api/messenger.svelte';
	import { authStorage } from '$lib/storage/auth.svelte';
	import { themeSettings } from './themeSettings.svelte';
	import { pinnedSubsites, pinSubsite, unpinSubsite } from '$lib/storage/pinnedSubsites.svelte';
	import { resolve } from '$app/paths';
	import { getProfilePath, isNewTabClick, openLightbox, openOverlay, openProfile, openProfileDetails, preloadLightbox } from '$lib/navigation';
	import { isPostHidden, profileActionItems, profileContextMenu, profileExternalUrl, runProfileAction, subscriptions } from './actions.svelte';
	import { loadOnVisible } from './loadOnVisible';
	import { formatDate, formatNumber, formatRating, plural } from './format';
	import PostCard from './post/PostCard.svelte';
	import ProfileComment from './ProfileComment.svelte';
	import ProfileDetails, { type DetailsPage } from './ProfileDetails.svelte';
	import ProfileAnalysis from './ProfileAnalysis.svelte';
	import Button from './ui/Button.svelte';
	import Popover from './ui/Popover.svelte';
	import Preloader from './ui/Preloader.svelte';
	import UserBadge, { hasUserBadge } from './ui/UserBadge.svelte';
	import Remark from './ui/Remark.svelte';
	import { notify } from './ui/notify.svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import { fromAction } from 'svelte/attachments';
	import { lazyVideo } from '$lib/actions/lazyVideo';
	import { animatedAvatar } from '$lib/actions/animatedAvatar.svelte';
	import { appendUnique, getAnimatedVideoUrl } from '$lib/api/utils';

	let {
		profile,
		posts,
		sorting,
		hasMore,
		loadingPosts,
		postsError,
		subscribersPromise,
		subscriptionsPromise,
		onSortingChange,
		loadMore,
		onProfileUpdate,
		onSearch,
		commentCard: CommentCard = ProfileComment
	}: {
		profile: Profile;
		posts: Post[];
		sorting: Sorting;
		hasMore: boolean;
		loadingPosts: boolean;
		postsError: string | null;
		subscribersPromise: Promise<ProfileListItem[]>;
		subscriptionsPromise: Promise<ProfileListItem[]>;
		onSortingChange: (sorting: Sorting) => void;
		loadMore: () => void;
		onProfileUpdate?: (profile: Profile) => void;
		onSearch?: (query: string, sorting: SearchSorting) => void;
		/** Карточка комментария на вкладке «Комментарии»: форк темы подставляет свою */
		commentCard?: typeof ProfileComment;
	} = $props();

	const SORTINGS: { value: Sorting; label: string }[] = [
		{ value: 'popular', label: 'Популярное' },
		{ value: 'new', label: 'Свежее' }
	];
	const SEARCH_SORTINGS: { value: SearchSorting; label: string }[] = [
		{ value: 'relevance', label: 'По релевантности' },
		{ value: 'date', label: 'Новые' }
	];

	// Ссылки на подробности и «Открыть на DTF» ведут на DTF; обычный клик по подробностям открывает вкладку у нас
	let externalUrl = $derived(profileExternalUrl(profile));

	let isMe = $derived(profile.id === currentUser.value?.id);
	// Без входа DTF присылает isSubscribed не про зрителя, поэтому верим флагам только после входа
	let wasSubscribed = $derived(!!currentUser.value && !!profile.isSubscribed);
	let wasNotified = $derived(!!currentUser.value && !!profile.isSubscribedToNewPosts);
	let subscribed = $derived(subscriptions.isSubscribed(profile.id, wasSubscribed));
	let notified = $derived(subscriptions.isNotified(profile.id, wasNotified));
	// Меню «⋯» профиля: открыть на DTF, у чужого также закрепление, скрыть у себя и заблокировать (флаг верен только после входа)
	let menuOpen = $state(false);
	let pinned = $derived(pinnedSubsites.value.items.some((item) => item.id === profile.id));
	let profileMenuItems = $derived(
		profileActionItems(profile, {
			isMe,
			extra: isMe ? [] : [{ value: 'toggle_pin' as const, label: pinned ? 'Открепить' : 'Закрепить', icon: pinned ? 'ui_pin' : 'ui_pin_stroked', group: 'content' }]
		})
	);

	function togglePin() {
		if (pinned) {
			unpinSubsite(profile.id);
			notify.success('Откреплено от бокового меню');
		} else if (pinSubsite(profile)) {
			notify.success('Закреплено в боковом меню');
		} else {
			notify.error('Открепите подсайт в настройках, чтобы добавить другой.');
		}
	}

	/** Настройки аккаунта открываются окном re:DTF; Ctrl/Cmd-клик по ссылке открывает отдельную страницу настроек */
	function openAccountSettings(e?: MouseEvent) {
		if (e && isNewTabClick(e)) return;
		e?.preventDefault();
		openOverlay({ type: 'settings', data: { page: 'account' } });
	}

	// Свой профиль: смена аватарки и обложки (как у DTF: файл, «Настроить» двигает обложку по вертикали)
	let busy = $state(false);
	let editingCover = $state(false);
	let coverY = $state(0);
	let coverInput = $state<HTMLInputElement>();
	let avatarInput = $state<HTMLInputElement>();
	let coverDrag: { startY: number; startValue: number; height: number } | undefined;

	/** Выполняет изменение и перечитывает профиль; при ошибке показывает тост */
	async function changeImages(task: () => Promise<void>, failure: string) {
		busy = true;
		try {
			await task();
			onProfileUpdate?.(await api.getProfile(profile.id));
			currentUser.refresh();
		} catch (e) {
			notify.error(`${failure} (${(e as Error).message})`);
		} finally {
			busy = false;
		}
	}

	function pickImage(kind: 'avatar' | 'cover') {
		return (e: Event & { currentTarget: HTMLInputElement }) => {
			const file = e.currentTarget.files?.[0];
			e.currentTarget.value = '';
			if (!file) return;
			if (kind === 'avatar' && !/^image\/(png|jpeg)$/.test(file.type)) {
				notify.error('Неверный формат изображения. Попробуйте загрузить картинку в .jpg или .png');
				return;
			}
			changeImages(() => api.setProfileImage(profile.id, kind, file), kind === 'cover' ? 'Не удалось загрузить обложку' : 'Не удалось загрузить фотографию');
		};
	}

	function startCoverEdit() {
		coverY = profile.coverY ?? 50;
		editingCover = true;
	}

	async function saveCoverPosition() {
		await changeImages(() => api.setProfileCoverPosition(profile.id, profile.coverRaw, coverY), 'Не удалось сохранить позицию');
		editingCover = false;
	}

	function removeCover() {
		changeImages(() => api.removeProfileCover(profile.id), 'Не удалось удалить обложку');
	}

	function dragStart(e: PointerEvent) {
		// Нажатие на кнопку («Сохранить», «Закрыть») — не перетаскивание: захват указателя съел бы её клик
		if (!editingCover || (e.target as Element).closest('button')) return;
		const layer = e.currentTarget as HTMLElement;
		layer.setPointerCapture(e.pointerId);
		coverDrag = { startY: e.clientY, startValue: coverY, height: layer.getBoundingClientRect().height };
	}

	function dragMove(e: PointerEvent) {
		if (!coverDrag) return;
		const shift = Math.round(((e.clientY - coverDrag.startY) / coverDrag.height) * 100);
		coverY = Math.min(100, Math.max(0, coverDrag.startValue - shift));
	}

	// Вкладка «Комментарии»: грузится при первом открытии, дальше подгружается по мере прокрутки
	let tab = $state<'posts' | 'comments' | 'details'>('posts');
	let detailsPage = $state<DetailsPage>('all');
	// Не $state.raw: переключение закладки меняет комментарий на месте (comments/votes.svelte.ts)
	let comments = $state<Comment[]>([]);
	let commentsSorting = $state<Sorting>('new');
	let commentsCursor: CursorData | undefined;
	let commentsLoaded = $state(false);
	let commentsHasMore = $state(true);
	let loadingComments = $state(false);
	let commentsError = $state<string | null>(null);
	let commentsRequestId = 0;
	// У поиска по комментариям страницы нумеруются с единицы, курсора нет
	let commentsPage = 0;

	async function loadComments(reset = false) {
		if (!reset && (loadingComments || !commentsHasMore)) return;
		const requestId = ++commentsRequestId;
		if (reset) {
			comments = [];
			commentsCursor = undefined;
			commentsPage = 0;
			commentsHasMore = true;
			commentsLoaded = false;
		}
		loadingComments = true;
		commentsError = null;
		const sortingForRequest = commentsSorting;
		try {
			if (query) {
				const result = await api.searchComments({ query, sorting: searchSorting, authorId: profile.id, page: commentsPage + 1 });
				if (requestId !== commentsRequestId) return;
				commentsPage++;
				comments = appendUnique(comments, result.items, (c) => c.id);
				commentsHasMore = result.hasMore;
				return;
			}
			const result = await api.getProfileComments(profile.id, sortingForRequest, commentsCursor);
			if (requestId !== commentsRequestId) return;
			comments = appendUnique(comments, result.items, (c) => c.id);
			commentsHasMore = result.items.length > 0 && result.lastId !== undefined;
			commentsCursor = commentsHasMore ? { lastId: result.lastId!, lastSortingValue: result.lastSortingValue ?? 0 } : undefined;
		} catch (e) {
			if (requestId !== commentsRequestId) return;
			commentsError = (e as Error).message;
			commentsHasMore = false;
		} finally {
			if (requestId === commentsRequestId) {
				loadingComments = false;
				commentsLoaded = true;
			}
		}
	}

	function onCommentsSortingChange(next: Sorting) {
		if (commentsSorting === next) return;
		commentsSorting = next;
		loadComments(true);
	}

	/*
	 * Поиск по записям и комментариям профиля. Лупа в строке сортировки превращает её в поле; запрос уходит
	 * после паузы в наборе или сразу по Enter. Пока запрос не пуст, порядок выдачи — «По релевантности / Новые».
	 */
	let searchOpen = $state(false);
	let draft = $state('');
	let query = $state('');
	let searchSorting = $state<SearchSorting>('relevance');
	let searchTimer: ReturnType<typeof setTimeout> | undefined;
	$effect(() => () => clearTimeout(searchTimer));

	function applySearch(nextQuery: string, nextSorting: SearchSorting) {
		clearTimeout(searchTimer);
		if (nextQuery === query && nextSorting === searchSorting) return;
		query = nextQuery;
		searchSorting = nextSorting;
		onSearch?.(nextQuery, nextSorting);
		// Комментарии, найденные по прежнему запросу, устарели: открытую вкладку грузим заново, закрытую — при открытии
		if (tab === 'comments') loadComments(true);
		else {
			commentsRequestId++;
			commentsLoaded = false;
			loadingComments = false;
		}
	}

	function onSearchInput() {
		clearTimeout(searchTimer);
		const next = searchableQuery(draft);
		if (next === query) return;
		if (!next) applySearch('', 'relevance');
		else searchTimer = setTimeout(() => applySearch(next, searchSorting), SEARCH_DEBOUNCE);
	}

	function closeSearch() {
		searchOpen = false;
		draft = '';
		applySearch('', 'relevance');
	}

	function openTab(next: 'posts' | 'comments' | 'details') {
		tab = next;
		if (next === 'comments' && !commentsLoaded) loadComments();
	}

	// На узком экране «Подробнее» — отдельная страница поверх профиля (со своим переходом, «Назад» и свайпом), на широком — вкладка
	const narrow = new MediaQuery('max-width: 999px');
	const mobile = new MediaQuery('max-width: 719px');
	const tiny = new MediaQuery('max-width: 359px');
	let canMessage = $derived(authStorage.isAuthenticated && !isMe && !profile.isCommunity);
	// Как в DTF 2023 (vue-chunk.subsite-header): при активной подписке «Подписаться» сжимается в иконку,
	// а «Написать» становится главной синей; иначе на мобильном «Написать» — только иконка, на ≤359px — всегда квадрат
	let subscribeShort = $derived(canMessage && subscribed);
	let messageShort = $derived(tiny.current || (mobile.current && !subscribed));

	function openDirectMessage() {
		const id = String(profile.id);
		if (!mobile.current && themeSettings.messengerPos === 'header') {
			messenger.openFloating(id);
		} else {
			openOverlay({ type: 'messages', data: { channelId: id } });
		}
	}

	function openDetails(page: DetailsPage, e?: MouseEvent) {
		if (e && narrow.current) return openProfileDetails(e, profile.id, page === 'all' ? undefined : page);
		detailsPage = page;
		openTab('details');
		window.scrollTo(0, 0);
	}

	/** Ссылка на подробности: обычный клик открывает вкладку, Ctrl/Cmd/Shift и средняя кнопка — DTF в новой вкладке */
	function detailsLink(page: DetailsPage) {
		return (e: MouseEvent) => {
			if (isNewTabClick(e)) return;
			e.preventDefault();
			openDetails(page, e);
		};
	}
</script>

{#snippet plate(label: string, active: boolean, pick: () => void)}
	<button type="button" class={['profile-feed-sorting__button', { 'profile-feed-sorting__button--active': active }]} aria-pressed={active} onclick={pick}>
		{label}
	</button>
{/snippet}

{#snippet sidebarBlock(title: string, count: number | undefined, promise: Promise<ProfileListItem[]>, grid: boolean, limit: number, showAll: string, showAllUrl: string, target: DetailsPage)}
	{#await promise then items}
		{#if items.length > 0}
			<div class="profile-sidebar-block">
				<div class="profile-sidebar-block__title">
					<span>{title}</span>
					{#if count}
						<span class="profile-sidebar-block__counter">{formatNumber(count)}</span>
					{/if}
				</div>

				<div class={['profile-sidebar-list', { 'profile-sidebar-list--grid': grid }]}>
					{#each items.slice(0, limit) as item (item.id)}
						<a
							href={resolve(getProfilePath(item.id) as any)}
							class="profile-sidebar-list__item"
							title={grid ? item.name : undefined}
							onclick={(e) => openProfile(e, item.id)}
							{@attach profileContextMenu(item)}
						>
							<img src={item.avatarUrl} class="profile-sidebar-list__image" loading="lazy" alt={grid ? item.name : ''} {@attach animatedAvatar(item.avatarUrl)} />
							{#if !grid}
								<div class="profile-sidebar-list__label">{item.name}</div>
							{/if}
						</a>
					{/each}
				</div>

				<a href={showAllUrl} target="_blank" rel="noreferrer" class="profile-sidebar-block__show-all" onclick={detailsLink(target)}>{showAll}</a>
			</div>
		{/if}
	{/await}
{/snippet}

<div class="profile-section">
	{#if isMe}
		<!-- Скрытые поля выбора файла: кнопки обложки и аватарки открывают их -->
		<input bind:this={coverInput} type="file" accept="image/*, video/mp4, .webp" hidden onchange={pickImage('cover')} />
		<input bind:this={avatarInput} type="file" accept="image/png, image/jpeg, image/gif, image/webp, video/mp4" hidden onchange={pickImage('avatar')} />

		{#if !profile.coverUrl}
			<div class="profile-cover-upload">
				<Button icon="ui_image" iconSize={16} label="Добавить обложку" disabled={busy} onclick={() => coverInput?.click()} />
			</div>
		{/if}
	{/if}

	<div class="profile-head">
		<div
			class="profile-head__cover"
			style:background-image={cssUrl(profile.coverUrl)}
			style:background-position="50% {editingCover ? coverY : (profile.coverY ?? 50)}%"
		>
			{#if getAnimatedVideoUrl(profile.coverUrl)}
				<video
					class="profile-head__cover-video"
					src={getAnimatedVideoUrl(profile.coverUrl)}
					poster={profile.coverUrl}
					style:object-position="50% {editingCover ? coverY : (profile.coverY ?? 50)}%"
					muted
					loop
					playsinline
					{@attach fromAction(lazyVideo)}
				></video>
			{/if}
			{#if isMe && profile.coverUrl}
				<!-- svelte-ignore a11y_no_static_element_interactions -->
				<div
					class={['cover-manage', { 'cover-manage--edit': editingCover }]}
					onpointerdown={dragStart}
					onpointermove={dragMove}
					onpointerup={() => (coverDrag = undefined)}
					onpointercancel={() => (coverDrag = undefined)}
				>
					{#if editingCover}
						<Button icon="writing-save" iconSize={16} label="Сохранить" disabled={busy} onclick={saveCoverPosition} />
						<Button icon="ui_close" iconSize={12} label="Закрыть" disabled={busy} onclick={() => (editingCover = false)} />
					{:else}
						<Button icon="ui_image" iconSize={16} label="Сменить обложку" disabled={busy} onclick={() => coverInput?.click()} />
						<Button icon="v_gear" iconSize={18} label="Настроить" disabled={busy} onclick={startCoverEdit} />
						<Button icon="ui_close" iconSize={12} label="Удалить" disabled={busy} onclick={removeCover} />
					{/if}
				</div>
			{/if}
		</div>

		<div class="profile-head__avatar">
			<div class="profile-avatar-wrap">
				<button
					type="button"
					class="profile-avatar"
					style:background-image={cssUrl(profile.avatarUrl)}
					aria-label="Открыть аватарку"
					disabled={!profile.avatarMedia} onpointerenter={() => profile.avatarMedia && preloadLightbox()}
					onclick={() => profile.avatarMedia && openLightbox([{ ...profile.avatarMedia, gif: profile.avatarMedia.video }], 0)}
					{@attach animatedAvatar(profile.avatarUrl, true)}
				></button>
				{#if isMe}
					<button type="button" class="profile-avatar-change" title="Сменить фото" aria-label="Сменить фото" disabled={busy} onclick={() => avatarInput?.click()}>
						<svg height="16" width="16" class="icon" aria-hidden="true"><use href="#ui_photo"></use></svg>
					</button>
				{/if}
			</div>
		</div>

		<div class="profile-head__title">
			<h1 class="profile-title">
				<span class="profile-title__name">{profile.name}</span>
				{#if hasUserBadge(profile)}
					<span class="profile-title__badge">
						<UserBadge author={profile} size={24} />
					</span>
				{/if}
			</h1>
			{#if !isMe}
				<div class="profile-title__remark"><Remark user={profile} /></div>
			{/if}
		</div>

		{#if profile.description || isMe}
			<div class="profile-head__description">
				{#if profile.description}
					<div class="profile-description">{profile.description}</div>
				{/if}
				{#if isMe}
					<a class="profile-description__edit" href={resolve('/settings')} onclick={openAccountSettings}>Редактировать профиль</a>
				{/if}
			</div>
		{/if}

		{#if !isMe || profileMenuItems.length > 0}
			<div class={['profile-head__actions', { 'profile-head__actions--own': isMe }]}>
				{#if !isMe}
					<Button
						variant={subscribed ? 'default' : 'blue'}
						icon="v_follow"
						label={subscribeShort ? '' : subscribed ? 'Вы подписаны' : 'Подписаться'}
						title={subscribeShort ? 'Вы подписаны' : undefined}
						aria-label={subscribeShort ? 'Вы подписаны' : undefined}
						onclick={() => subscriptions.toggle(profile.id, wasSubscribed)}
					/>
					<!-- Колокольчик виден только после подписки -->
					{#if subscribed}
						<Button
							icon={notified ? 'bell_solid' : 'v_bell'}
							title={notified ? 'Не уведомлять о новых постах' : 'Уведомлять о новых постах'}
							aria-label="Уведомления о новых постах"
							aria-pressed={notified}
							onclick={() => subscriptions.toggleNotifications(profile.id, wasNotified)}
						/>
					{/if}
					{#if canMessage}
						<Button
							variant={subscribed ? 'blue' : 'default'}
							icon="icon-messenger"
							iconSize={20}
							label={messageShort ? '' : 'Написать'}
							title={messageShort ? 'Написать' : undefined}
							aria-label={messageShort ? 'Написать' : undefined}
							onclick={openDirectMessage}
						/>
					{/if}
				{/if}
				{#if profileMenuItems.length > 0}
					<Popover
						bind:open={menuOpen}
						items={profileMenuItems}
						onselect={(action) => (action === 'toggle_pin' ? togglePin() : runProfileAction(action, profile))}
						width="max-content"
						align={isMe && narrow.current ? 'left' : 'right'}
						label="Действия с профилем"
					>
						<Button icon="v_etc" iconSize={20} title="Больше" aria-label="Больше" aria-expanded={menuOpen} onclick={() => (menuOpen = !menuOpen)} />
					</Popover>
				{/if}
			</div>
		{/if}

		<div class="profile-head__stats profile-stats">
			<div class="profile-stats__row">
				{#if profile.rating}
					<div class={['profile-stats__change', { 'profile-stats__change--positive': profile.rating > 0 }]}>
						{formatRating(profile.rating)}
					</div>
				{/if}
				{#if profile.subscribersCount !== undefined}
					<a href="{externalUrl}/details/subscribers" target="_blank" rel="noreferrer" class="profile-stats__link" onclick={detailsLink('subscribers')}>
						{formatNumber(profile.subscribersCount)}
						{plural(profile.subscribersCount, ['подписчик', 'подписчика', 'подписчиков'])}
					</a>
				{/if}
			</div>
			{#if profile.createdAt}
				<div class="profile-stats__date">На проекте с {formatDate(profile.createdAt)}</div>
			{/if}
			<a href="{externalUrl}/details" target="_blank" rel="noreferrer" class="profile-stats__details-link" onclick={detailsLink('all')}>
				<svg height="16" width="16" class="icon" aria-hidden="true">
					<use href="#ui_info"></use>
				</svg>
				<span>Узнать подробнее</span>
			</a>
		</div>

		<nav class="profile-head__tabs profile-tabs" aria-label="Разделы профиля">
			<div class="profile-tabs__scroll">
				<div class="profile-tabs__content">
					<button type="button" class={['profile-tabs__item', { 'profile-tabs__item--active': tab === 'posts' }]} aria-current={tab === 'posts' ? 'page' : undefined} onclick={() => openTab('posts')}>
						<span class="profile-tabs__label">Статьи</span>
					</button>
					<button type="button" class={['profile-tabs__item', { 'profile-tabs__item--active': tab === 'comments' }]} aria-current={tab === 'comments' ? 'page' : undefined} onclick={() => openTab('comments')}>
						<span class="profile-tabs__label">Комментарии</span>
					</button>
					<button type="button" class={['profile-tabs__item profile-tabs__details', { 'profile-tabs__item--active': tab === 'details' }]} aria-current={tab === 'details' ? 'page' : undefined} onclick={() => openDetails('all')}>
						<span class="profile-tabs__label">Подробнее</span>
					</button>
				</div>
			</div>
		</nav>
	</div>

	{#if tab !== 'details'}<ProfileAnalysis {profile} />{/if}

	{#if tab === 'details'}
		<ProfileDetails
			{profile}
			page={detailsPage}
			{subscribersPromise}
			{subscriptionsPromise}
			onNavigate={openDetails}
			onClose={() => openTab('posts')}
		/>
	{:else}
		{@const activeSorting = tab === 'posts' ? sorting : commentsSorting}
		{@const setActiveSorting = tab === 'posts' ? onSortingChange : onCommentsSortingChange}
		<div class="profile-feed">
			<div class={['profile-feed-sorting', { 'profile-feed-sorting--search': searchOpen }]}>
				{#if searchOpen}
					<ProfileSearch
						bind:value={draft}
						label={tab === 'posts' ? 'Поиск по статьям' : 'Поиск по комментариям'}
						oninput={onSearchInput}
						onsubmit={() => applySearch(searchableQuery(draft), searchSorting)}
						onclose={closeSearch}
					/>
					{#if query}
						{#each SEARCH_SORTINGS as item (item.value)}
							{@render plate(item.label, searchSorting === item.value, () => applySearch(query, item.value))}
						{/each}
					{/if}
				{:else}
					{#each SORTINGS as item (item.value)}
						{@render plate(item.label, activeSorting === item.value, () => setActiveSorting(item.value))}
					{/each}
					{#if activeTheme.profileSearch}
						<button type="button" class="profile-feed-sorting__search" aria-label="Поиск" onclick={() => (searchOpen = true)}>
							<svg class="icon" width="20" height="20" aria-hidden="true"><use href="#v_search"></use></svg>
						</button>
					{/if}
				{/if}
			</div>

			{#if tab === 'posts'}
				<div class="profile-feed__posts">
					{#each posts as post (post.sourceId + '_' + post.id)}
						{#if !isPostHidden(post)}
							<PostCard {post} subscribe={false} />
						{/if}
					{/each}
				</div>

				{#if postsError}
					<p class="profile-feed__status">{postsError}</p>
				{:else if !loadingPosts && posts.length === 0}
					<p class="profile-feed__status">{query ? 'Ничего не найдено' : 'Постов пока нет'}</p>
				{/if}

				{#if hasMore}
					<div class="profile-feed__more" {@attach loadOnVisible(loadMore)}>
						{#if loadingPosts}<Preloader />{/if}
					</div>
				{/if}
			{:else}
				<div class={['profile-comments', { 'profile-comments--cards': CommentCard !== ProfileComment }]}>
					{#each comments as comment (comment.id)}
						<CommentCard {comment} />
					{/each}
				</div>

				{#if commentsError}
					<p class="profile-feed__status">{commentsError}</p>
				{:else if commentsLoaded && !loadingComments && comments.length === 0}
					<p class="profile-feed__status">{query ? 'Ничего не найдено' : 'Комментариев пока нет'}</p>
				{/if}

				{#if commentsHasMore}
					<div class="profile-feed__more" {@attach loadOnVisible(() => loadComments())}>
						{#if loadingComments}<Preloader />{/if}
					</div>
				{/if}
			{/if}
		</div>

		<aside class="profile-sidebar">
			{@render sidebarBlock('Подписчики', profile.subscribersCount, subscribersPromise, true, 12, 'Показать всех', `${externalUrl}/details/subscribers`, 'subscribers')}
			{@render sidebarBlock('Подписки', profile.subscriptionsCount, subscriptionsPromise, false, 5, 'Показать все', `${externalUrl}/details/subscriptions`, 'subscriptions')}
		</aside>
	{/if}
</div>

<style>
	.profile-section {
		--page-sidebar-offset-top: 44px;
		display: grid;
		gap: 32px 20px;
		width: 100%;
		max-width: calc(var(--content-width) + 320px);
		margin: 0 auto;
		margin-bottom: 12px;
	}

	/* Шапка профиля */
	.profile-head {
		--border-radius: 8px;
		--offset-x: var(--island-offset-x, 20px);
		--offset-y: 24px;
		grid-template-columns: 1fr auto;
		min-width: 0;
		padding: var(--offset-y) var(--offset-x);
		border-radius: var(--border-radius);
		background-color: var(--bg-card);
		font-size: 16px;
		line-height: 1.5em;
	}

	.profile-head > * {
		grid-column: span 2;
		min-width: 0;
	}

	.profile-head__cover {
		position: relative;
		height: 280px;
		margin-top: calc(var(--offset-y) * -1);
		margin-left: calc(var(--offset-x) * -1);
		margin-right: calc(var(--offset-x) * -1);
		background: var(--border-color) no-repeat 50% 50% / cover;
	}

	.profile-head__cover-video {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		object-fit: cover;
		pointer-events: none;
	}

	.profile-head__avatar {
		display: flex;
		margin-top: -88px;
	}

	/* Свой профиль: управление обложкой (по наведению) и камера на аватарке */
	.profile-cover-upload {
		--btn-height: 40px;
		--btn-icon-margin-left: 12px;
		--btn-icon-margin-right: -8px;
		display: flex;
		margin-bottom: -8px;
		padding: 12px 16px;
		border-radius: 8px;
		background-color: var(--bg-card);
	}

	.cover-manage {
		--btn-height: 40px;
		--btn-icon-margin-left: 12px;
		--btn-icon-margin-right: -8px;
		position: absolute;
		inset: 0;
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 8px;
		visibility: hidden;
		opacity: 0;
		transform: translateY(2px);
		transition: all 0.1s;
		user-select: none;
	}

	.profile-head__cover:hover .cover-manage,
	.cover-manage--edit {
		visibility: visible;
		opacity: 1;
		transform: none;
	}

	.cover-manage--edit {
		background-color: var(--bg-cover-button);
		cursor: move;
		touch-action: none;
	}

	/* На телефоне наведения нет: кнопки обложки всегда на виду, только иконки */
	@media (hover: none) {
		.cover-manage {
			visibility: visible;
			opacity: 1;
			transform: none;
		}
	}

	.profile-avatar-wrap {
		position: relative;
		z-index: 1;
		flex-shrink: 0;
	}

	.profile-avatar-change {
		position: absolute;
		right: 4px;
		bottom: 4px;
		z-index: 2;
		display: flex;
		align-items: center;
		justify-content: center;
		width: 28px;
		height: 24px;
		padding: 0;
		border: 1px solid var(--border-avatar);
		border-radius: 4px;
		background-color: var(--bg-card);
		box-shadow: var(--shadow-avatar-change);
		color: var(--text-subtle);
		cursor: pointer;
		visibility: hidden;
		opacity: 0;
		transform: translateY(2px);
		transition: all 0.1s;
	}

	.profile-avatar-wrap:hover .profile-avatar-change,
	.profile-avatar-change:focus-visible {
		visibility: visible;
		opacity: 1;
		transform: none;
	}

	@media (hover: none) {
		.profile-avatar-change {
			visibility: visible;
			opacity: 1;
			transform: none;
		}
	}

	.profile-avatar {
		--size: 112px;
		--border-width: 4px;
		position: relative;
		z-index: 1;
		flex-shrink: 0;
		width: var(--size);
		padding: 0;
		border: 0;
		overflow: hidden;
		border-radius: 6px;
		background: var(--border-color) no-repeat 50% 50% / cover;
		box-shadow: 0 0 0 var(--border-width) var(--bg-card), inset 0 0 0 1px var(--border-avatar);
		cursor: zoom-in;
	}

	.profile-avatar:disabled {
		cursor: default;
	}

	.profile-avatar::before {
		content: '';
		display: block;
		padding-top: 100%;
	}

	.profile-head__title {
		margin-top: 8px;
		font-size: 36px;
		line-height: 1.46em;
		font-weight: 700;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.profile-title {
		display: flex;
		align-items: center;
		width: 100%;
		min-width: 0;
		font: inherit;
	}

	.profile-title__name {
		flex-shrink: 1;
		min-width: 0;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.profile-title__name:not(:last-child) {
		margin-right: 9px;
	}

	/* Заметка под именем: обычный размер текста, а не размер заголовка */
	.profile-title__remark {
		display: flex;
		margin-top: 2px;
		font-size: 14px;
		line-height: 20px;
	}

	.profile-title__badge {
		display: flex;
		align-items: center;
		margin-top: 4px;
	}

	.profile-head__description {
		margin-top: 4px;
	}

	.profile-description {
		--line-height: 24px;
		--lines-limit: 2;
		max-height: calc(var(--line-height) * var(--lines-limit));
		overflow: hidden;
		overflow-wrap: break-word;
		white-space: pre-wrap;
	}

	.profile-description__edit {
		display: block;
		width: fit-content;
		color: var(--text-link);
	}

	.profile-description + .profile-description__edit {
		margin-top: 8px;
	}

	.profile-description__edit:hover {
		color: var(--color-danger);
	}

	/* Кнопки действий: подписка, колокольчик и меню «⋯» */
	.profile-head__actions {
		--btn-height: 40px;
		--btn-icon-margin-left: 12px;
		--btn-icon-margin-right: -8px;
		display: flex;
		align-items: center;
		gap: 8px;
		margin-top: 12px;
	}

	/* Статистика */
	.profile-head__stats {
		margin-top: 11px;
	}

	.profile-stats {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 8px;
		/* у DTF у каждой строки статистики отступ снизу 8px */
		padding-bottom: 8px;
	}

	.profile-stats__row {
		display: flex;
		align-items: center;
		gap: 16px;
	}

	.profile-stats__change {
		font-weight: 500;
	}

	.profile-stats__change--positive {
		color: var(--color-positive);
	}

	.profile-stats__details-link {
		display: none;
		align-items: center;
		color: var(--text-link);
		font-size: 14px;
		line-height: 1.43em;
		font-weight: 500;
	}

	.profile-stats__details-link .icon {
		flex-shrink: 0;
		margin-top: -1px;
		margin-right: 8px;
	}

	/* Вкладки */
	.profile-head__tabs {
		margin-top: 4px;
		margin-bottom: calc(var(--offset-y) * -1);
		margin-left: calc(var(--offset-x) * -1);
		margin-right: calc(var(--offset-x) * -1);
	}

	.profile-tabs {
		--height: 63px;
		--tab-offset: 12px;
		position: relative;
		height: var(--height);
		font-size: 17px;
	}

	.profile-tabs__scroll {
		overflow: hidden;
		border-radius: 8px;
		white-space: nowrap;
	}

	.profile-tabs__content {
		display: inline-flex;
		vertical-align: top;
		padding-left: var(--offset-x);
		padding-right: var(--offset-x);
	}

	.profile-tabs__item {
		flex-shrink: 0;
		border: 0;
		background: none;
		font: inherit;
		padding: 0 var(--tab-offset);
		color: var(--text-tab);
		cursor: pointer;
	}

	.profile-tabs__item:first-child {
		padding-left: 0;
	}

	.profile-tabs__item--active {
		color: var(--text-primary);
		pointer-events: none;
	}

	.profile-tabs__label {
		display: flex;
		align-items: baseline;
		height: var(--height);
		line-height: calc(var(--height) + 1px);
	}

	.profile-tabs__item--active .profile-tabs__label {
		position: relative;
	}

	.profile-tabs__item--active .profile-tabs__label::after {
		content: '';
		position: absolute;
		bottom: 0;
		left: 0;
		width: 100%;
		height: 3px;
		background-color: var(--color-blue);
	}

	.profile-tabs__item:hover {
		color: var(--color-blue);
	}

	/* Лента профиля */
	.profile-feed {
		min-width: 0;
	}

	.profile-comments--cards {
		display: flex;
		flex-direction: column;
		gap: 16px;
		margin-bottom: 28px;
	}

	@media (max-width: 859px) {
		.profile-comments--cards {
			gap: 12px;
			margin-bottom: 20px;
		}
	}

	.profile-feed-sorting {
		display: flex;
		gap: 4px;
		margin-bottom: 12px;
	}

	.profile-feed-sorting__button {
		display: flex;
		align-items: center;
		padding: 4px 12px;
		border-radius: 20px;
		color: inherit;
		font: inherit;
		font-size: 16px;
		line-height: 24px;
		white-space: nowrap;
		cursor: pointer;
	}

	.profile-feed-sorting__button--active {
		background: var(--bg-card);
		box-shadow: var(--shadow-sorting-button);
	}

	.profile-feed-sorting__button:hover {
		background: var(--bg-card);
	}

	/* Лупа прижата вправо и по размеру равна плашке; с поиском строка переносится: на телефоне поле на всю ширину, плашки под ним */
	.profile-feed-sorting__search {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 32px;
		height: 32px;
		margin-left: auto;
		padding: 0;
		border-radius: 20px;
		color: inherit;
		cursor: pointer;
	}

	.profile-feed-sorting__search:hover {
		background: var(--bg-card);
		color: var(--color-accent);
	}

	.profile-feed-sorting--search {
		flex-wrap: wrap;
		gap: 8px 4px;
	}

	/* Первая карточка — сразу под сортировкой, между карточками — как в ленте */
	.profile-feed__posts > :global(.feed-item:first-child) {
		margin-top: 0;
	}

	.profile-feed__status {
		padding: 24px 0;
		color: var(--text-muted);
		text-align: center;
	}

	.profile-feed__more {
		display: flex;
		justify-content: center;
		min-height: 24px;
		padding-top: 16px;
	}

	/* Сайдбар */
	.profile-sidebar {
		position: relative;
		display: flex;
		flex-direction: column;
		justify-content: flex-start;
		gap: 20px;
		margin-top: var(--page-sidebar-offset-top);
	}

	.profile-sidebar-block {
		padding: 15px 20px 16px;
		background-color: var(--bg-card);
		font-size: 16px;
		line-height: 1.5em;
	}

	.profile-sidebar-block__title {
		display: flex;
		align-items: baseline;
		gap: 8px;
		margin-top: -3px;
		margin-bottom: 16px;
		font-weight: 500;
	}

	.profile-sidebar-block__counter {
		flex-shrink: 0;
		color: var(--text-muted);
		font-size: 14px;
		line-height: 1.43em;
		white-space: nowrap;
	}

	.profile-sidebar-block__show-all {
		display: block;
		margin-top: 16px;
		margin-bottom: -4px;
		color: var(--text-link);
		user-select: none;
	}

	.profile-sidebar-block__show-all:hover {
		color: var(--color-danger);
	}

	.profile-sidebar-list {
		display: grid;
		gap: 16px;
	}

	.profile-sidebar-list--grid {
		grid-template-columns: repeat(auto-fill, 32px);
		justify-content: space-between;
		gap: 12px;
	}

	.profile-sidebar-list__item {
		display: flex;
		align-items: center;
		gap: 12px;
		min-width: 0;
		word-break: break-word;
	}

	.profile-sidebar-list__image {
		flex-shrink: 0;
		width: 24px;
		height: 24px;
		border: 1px solid var(--border-avatar);
		border-radius: 6px;
		background-color: var(--border-color);
		object-fit: cover;
	}

	.profile-sidebar-list--grid .profile-sidebar-list__image {
		width: 32px;
		height: 32px;
		border-radius: 8px;
	}

	.profile-sidebar-list__label {
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	@media (min-width: 640px) {
		.profile-sidebar-block {
			border-radius: 8px;
		}
	}

	@media (min-width: 1000px) {
		.profile-section {
			grid-template-columns: 1fr 300px;
		}

		.profile-cover-upload {
			grid-column: span 2;
			margin-bottom: -20px;
		}

		.profile-head {
			display: grid;
			grid-column: span 2;
		}

		.profile-feed {
			grid-column: 1;
		}

		.profile-sidebar {
			grid-column: 2;
		}

		.profile-head__stats {
			margin-top: 20px;
		}

		/* Кнопки стоят справа в строке заголовка */
		.profile-head__title {
			grid-column: 1;
			margin-right: 20px;
		}

		.profile-head__actions {
			grid-column: 2;
			grid-row: 3;
			align-self: start;
			margin-top: -4px;
		}
	}

	@media (max-width: 999px) {
		.profile-section {
			gap: 20px;
			max-width: var(--content-width);
			margin: 0 auto;
		}

		.profile-head {
			--offset-x: var(--island-offset-x, 16px);
			--offset-y: 16px;
		}

		.profile-head__cover {
			height: auto;
		}

		.profile-head__cover::before {
			content: '';
			display: block;
			padding-top: 32.8125%;
		}

		.profile-head__avatar {
			margin-top: -52px;
		}

		.profile-avatar {
			--size: 72px;
			--border-width: 2px;
		}

		.profile-head__title {
			font-size: 24px;
			line-height: 1.5em;
		}

		.profile-head__description {
			margin-top: 8px;
		}

		.profile-head__stats {
			margin-top: 17px;
			/* на телефоне последняя строка («Узнать подробнее») видна, и отступа под ней нет */
			padding-bottom: 0;
			font-size: 14px;
			line-height: 1.43em;
		}

		.profile-stats__details-link {
			display: flex;
		}

		.profile-tabs__details {
			display: none;
		}
	}

	@media (max-width: 859px) {
		.profile-feed-sorting {
			padding: 0 20px;
		}
	}

	@media (max-width: 639px) {
		.profile-head {
			--border-radius: 0;
		}

		.cover-manage :global(.btn__label) {
			display: none;
		}

		.cover-manage :global(.btn__icon) {
			margin: 0;
		}

		.profile-head__cover::before {
			padding-top: 40%;
		}
	}
</style>
