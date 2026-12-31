<script lang="ts">
	import { tick, type Snippet } from 'svelte';
	import { resolve } from '$app/paths';
	import { authStorage } from '$lib/storage/auth.svelte';
	import { cssUrl } from '$lib/sanitize';
	import { getProfilePath, openFeed, openOverlay, openProfile } from '$lib/navigation';
	import { clickOnKey } from './a11y';
	import AccountMenu from './AccountMenu.svelte';
	import CreateButton from './CreateButton.svelte';
	import SearchBar from './SearchBar.svelte';
	import { currentUser } from '$lib/api/currentUser.svelte';
	import { notifications } from '$lib/api/notifications.svelte';
	import { messenger } from '$lib/api/messenger.svelte';
	import NotificationsPanel from './NotificationsPanel.svelte';
	import MessengerPanel from './MessengerPanel.svelte';
	import { sidebar } from './sidebar.svelte';
	import { subscriptions } from './actions.svelte';
	import { themeSettings } from './themeSettings.svelte';
	import { appear, disappear } from '$lib/themes/appear';
	import { animatedAvatar } from '$lib/actions/animatedAvatar.svelte';
	import { radio } from '$lib/radio/player.svelte';

	let {
		avatarOpensMenu: avatarOpensMenuProp,
		createButtonPos: createButtonPosProp,
		searchBarMode: searchBarModeProp,
		messengerPos: messengerPosProp,
		backdrop,
		logoDecor
	}: {
		avatarOpensMenu?: boolean;
		createButtonPos?: 'top' | 'sidebar';
		searchBarMode?: 'always' | 'button';
		messengerPos?: 'header' | 'sidebar' | 'menu';
		/** Для форков: слой под содержимым шапки и накладка поверх знака внутри ссылки-логотипа */
		backdrop?: Snippet;
		logoDecor?: Snippet;
	} = $props();

	let avatarOpensMenu = $derived(avatarOpensMenuProp ?? themeSettings.avatarOpensMenu);
	let createButtonPos = $derived(createButtonPosProp ?? themeSettings.createButtonPos);
	let searchBarMode = $derived(searchBarModeProp ?? themeSettings.searchBarMode);
	let messengerPos = $derived(messengerPosProp ?? themeSettings.messengerPos);

	let openMenu = $state<'notifications' | 'messenger' | 'account' | null>(null);
	let isSearchExpanded = $state(false);
	let centerSearch = $state<{ focus: () => void }>();
	let userNode = $state<HTMLElement>();
	let user = $derived(currentUser.value);

	$effect(() => {
		if (!authStorage.isAuthenticated) {
			subscriptions.clear();
			if (openMenu === 'account' || openMenu === 'messenger') openMenu = null;
		}
	});

	function openLogin() {
		openOverlay({ type: 'login' });
	}

	function toggleDesktopSearch(e?: Event) {
		e?.stopPropagation();
		isSearchExpanded = !isSearchExpanded;
		if (isSearchExpanded) {
			tick().then(() => centerSearch?.focus());
		}
	}

	function closeOnOutsideClick(e: MouseEvent) {
		if (openMenu === 'notifications' && !(e.target as Element).closest('[data-notifications]')) {
			openMenu = null;
		}
		if (openMenu === 'messenger' && !(e.target as Element).closest('[data-messenger]')) {
			openMenu = null;
		}
		if (openMenu === 'account' && !userNode?.contains(e.target as Node)) {
			openMenu = null;
		}
		if (
			isSearchExpanded &&
			searchBarMode === 'button' &&
			!(e.target as Element).closest('.header-search--column') &&
			!(e.target as Element).closest('.header-search-toggle')
		) {
			isSearchExpanded = false;
		}
	}
</script>

<svelte:window
	onclick={closeOnOutsideClick}
	onkeydown={(e) => {
		if (e.key === 'Escape') {
			openMenu = null;
			if (isSearchExpanded && searchBarMode === 'button') {
				isSearchExpanded = false;
			}
		}
	}}
/>

<header
	class={[
		'header',
		{
			'header--create-sidebar': createButtonPos === 'sidebar'
		}
	]}
>
	{@render backdrop?.()}
	<div class="header-container">
		<div class="header-left">
			<div
				class="header-menu"
				aria-label="Открыть меню"
				aria-expanded={sidebar.open}
				role="button"
				tabindex="0"
				onclick={() => sidebar.toggle()}
				onkeydown={clickOnKey}
			>
				<svg class="icon" width="24" height="24" aria-hidden="true">
					<use href="#v_menu"></use>
				</svg>
			</div>
			<a href={resolve('/')} class="header-logo" aria-label="re:DTF — на главную" onclick={openFeed}>
				<svg class="icon" height="50" width="128" aria-hidden="true">
					<use href="#redtf_logo"></use>
				</svg>
				{@render logoDecor?.()}
			</a>
		</div>

		<!-- Поиск и (от 1180px) кнопка «Создать» стоят в колонке текста: поиск у левого края, кнопка у правого.
		     Уже 1180px кнопка уходит влево от колокольчика, уже 860px поиск становится значком -->
		<div class="header-center">
			<div class="header-column">
				<div
					class={[
						'header-search header-search--column',
						{
							'header-search--collapsed': searchBarMode === 'button' && !isSearchExpanded,
							'header-search--expanded': searchBarMode === 'button' && isSearchExpanded
						}
					]}
				>
					<SearchBar
						bind:this={centerSearch}
						autofocus={searchBarMode === 'button' && isSearchExpanded}
						onclose={() => (isSearchExpanded = false)}
					/>
				</div>
				<div class="header-create header-create--column">
					<CreateButton />
				</div>
			</div>
		</div>

		<div class="header-right">
			<div class="header-search header-search--side">
				<SearchBar />
			</div>

			<div class="header-create header-create--side">
				<CreateButton />
			</div>

			{#if searchBarMode === 'button'}
				<div
					class={['header-search-toggle', { 'header-search-toggle--active': isSearchExpanded }]}
					aria-label="Поиск"
					aria-expanded={isSearchExpanded}
					role="button"
					tabindex="0"
					onclick={toggleDesktopSearch}
					onkeydown={clickOnKey}
				>
					<svg class="icon" width="28" height="28" aria-hidden="true">
						<use href="#v_search"></use>
					</svg>
				</div>
			{/if}

			<button
				type="button"
				class={['header-radio', { 'header-radio--active': radio.isPlaying || radio.modalOpen }]}
				aria-label={radio.isPlaying ? `Радио: ${radio.station.name}` : 'Интернет-радио'}
				title={radio.isPlaying ? (radio.nowPlayingText ? `${radio.station.name} · ${radio.nowPlayingText}` : `В эфире: ${radio.station.name}`) : 'Интернет-радио'}
				onclick={() => {
					openMenu = null;
					radio.openModal();
				}}
			>
				<svg class="icon" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<path d="M4.9 19.1C1 15.2 1 8.8 4.9 4.9" />
					<path d="M7.8 16.2c-2.3-2.3-2.3-6.1 0-8.5" />
					<circle cx="12" cy="12" r="2" fill="currentColor" stroke="none" />
					<path d="M16.2 7.8c2.3 2.3 2.3 6.1 0 8.5" />
					<path d="M19.1 4.9C23 8.8 23 15.1 19.1 19" />
				</svg>
				{#if radio.isPlaying}
					<span class="header-radio__dot" aria-hidden="true"></span>
				{/if}
			</button>

			{#if authStorage.isAuthenticated && messengerPos === 'header'}
				<div
					class={['header-messenger', { 'header-messenger--active': openMenu === 'messenger' }]}
					data-messenger
				>
					<div
						class="messenger-trigger"
						aria-label="Сообщения"
						aria-expanded={openMenu === 'messenger'}
						role="button"
						tabindex="0"
						onclick={() => (openMenu = openMenu === 'messenger' ? null : 'messenger')}
						onkeydown={clickOnKey}
					>
						<svg class="icon" width="28" height="28" aria-hidden="true">
							<use href="#v_messenger"></use>
						</svg>
						{#if messenger.unread > 0}
							<span class={['header-notifications__badge', themeSettings.messengerCanon && 'header-notifications__badge--blue']}>{messenger.unread}</span>
						{/if}
					</div>

					{#if openMenu === 'messenger'}
						<div class={['messenger-dropdown', themeSettings.messengerCanon && 'messenger-dropdown--canon']} {@attach appear('popoverIn')} out:disappear|global={'popoverOut'}>
							<MessengerPanel
								onselect={(id) => {
									openMenu = null;
									messenger.openFloating(id);
								}}
								onclose={() => (openMenu = null)}
							/>
						</div>
					{/if}
				</div>
			{/if}

			<div
				class={['header-notifications', { 'header-notifications--active': openMenu === 'notifications' }]}
				data-notifications
			>
				<div
					class="bell"
					aria-label="Уведомления"
					aria-expanded={openMenu === 'notifications'}
					role="button"
					tabindex="0"
					onclick={() => (openMenu = openMenu === 'notifications' ? null : 'notifications')}
					onkeydown={clickOnKey}
				>
					<svg class="icon" width="28" height="28" aria-hidden="true">
						<use href="#v_bell"></use>
					</svg>
					{#if notifications.unread > 0}
						<span class="header-notifications__badge">{notifications.unread}</span>
					{/if}
				</div>

				{#if openMenu === 'notifications'}
					<div class="notifications-panel" {@attach appear('popoverIn')} out:disappear|global={'popoverOut'}>
						<NotificationsPanel onclose={() => (openMenu = null)} />
					</div>
				{/if}
			</div>

			{#if authStorage.isAuthenticated}
				<div class="header-profile" bind:this={userNode}>
					{#if avatarOpensMenu}
						<button
							type="button"
							class="header-profile__btn"
							aria-label="Меню профиля"
							aria-haspopup="menu"
							aria-expanded={openMenu === 'account'}
							onclick={() => (openMenu = openMenu === 'account' ? null : 'account')}
						>
							<div class="header-profile__avatar-image" style:background-image={cssUrl(user?.avatarUrl)} {@attach animatedAvatar(user?.avatarUrl)}></div>
							<span class={['header-profile__arrow', { 'header-profile__arrow--open': openMenu === 'account' }]}>
								<svg class="icon" width="20" height="20" aria-hidden="true">
									<use href="#v_chevron_down"></use>
								</svg>
							</span>
						</button>
					{:else}
						<!-- Как у DTF: аватар ведёт в профиль, меню открывает стрелка с отступом справа -->
						<a
							class="header-profile__avatar"
							href={user ? resolve(getProfilePath(user.id) as any) : undefined}
							aria-label="Мой профиль"
							onclick={(e) => {
								openMenu = null;
								if (user) openProfile(e, user.id);
							}}
						>
							<div class="header-profile__avatar-image" style:background-image={cssUrl(user?.avatarUrl)} {@attach animatedAvatar(user?.avatarUrl)}></div>
						</a>
						<button
							type="button"
							class="header-profile__toggle"
							aria-label="Меню профиля"
							aria-haspopup="menu"
							aria-expanded={openMenu === 'account'}
							onclick={() => (openMenu = openMenu === 'account' ? null : 'account')}
						>
							<svg class="icon" width="20" height="20" aria-hidden="true">
								<use href="#v_chevron_down"></use>
							</svg>
						</button>
					{/if}

					{#if openMenu === 'account'}
						<div class="header-profile__menu" role="menu" {@attach appear('menuIn')} out:disappear|global={'popoverOut'}>
							<AccountMenu {user} onclose={() => (openMenu = null)} />
						</div>
					{/if}
				</div>
			{:else}
				<div class="header-user" aria-label="Войти" role="button" tabindex="0" onclick={openLogin} onkeydown={clickOnKey}>
					<div class="login">
						<svg class="icon" width="28" height="28" aria-hidden="true">
							<use href="#v_login"></use>
						</svg>
						<span class="login__label">Войти</span>
					</div>
				</div>
			{/if}
		</div>
	</div>
</header>

<style>
	.header {
		position: sticky;
		top: 0;
		left: 0;
		width: 100%;
		max-width: 100vw;
		height: var(--header-height);
		padding-top: env(safe-area-inset-top, 0px);
		box-sizing: border-box;
		background-color: var(--bg-header);
		z-index: 100;
		display: flex;
		flex-direction: column;
		justify-content: flex-end;
	}

	.header-container {
		position: relative;
		display: grid;
		grid-template-columns: var(--sidebar-left-width) 1fr var(--sidebar-right-width);
		height: var(--header-height-raw, 60px);
		width: 100%;
	}

	.header-left,
	.header-right {
		display: flex;
		align-items: center;
		height: 100%;
	}

	.header-right {
		justify-content: flex-end;
	}

	.header-center {
		display: flex;
		align-items: center;
		justify-content: center;
		height: 100%;
	}

	.header-create {
		display: flex;
		align-items: center;
	}

	.header-column {
		display: flex;
		align-items: center;
		width: 100%;
		max-width: var(--content-width);
		height: 100%;
	}

	.header-search {
		display: flex;
		align-items: center;
		height: 100%;
	}

	.header-search--column {
		flex: 1 1 0;
		min-width: 0;
	}

	.header-search--side {
		display: none;
	}

	.header-create--column {
		margin-left: auto;
		padding-left: 20px;
	}

	@media (max-width: 859px) {
		.header-search--column {
			display: none;
		}

		.header-search--side {
			display: flex;
		}
	}

	.header-create--side {
		margin-right: 16px;
	}

	@media (min-width: 1180px) {
		.header-create--side {
			display: none;
		}
	}

	@media (max-width: 1179px) {
		.header-create--column {
			display: none;
		}
	}

	@media (min-width: 860px) {
		.header--create-sidebar .header-create--column,
		.header--create-sidebar .header-create--side {
			display: none !important;
		}

		.header-search--collapsed {
			display: none;
		}
	}

	.header-search--expanded {
		animation: header-search-in 0.15s cubic-bezier(0.165, 0.84, 0.44, 1);
	}

	@keyframes header-search-in {
		from {
			opacity: 0;
			transform: scale(0.98);
		}
		to {
			opacity: 1;
			transform: none;
		}
	}

	.header-search-toggle {
		display: flex;
		align-items: center;
		padding: 0 16px;
		cursor: pointer;
		height: 100%;
		color: inherit;
	}

	.header-search-toggle:hover .icon,
	.header-search-toggle--active .icon {
		fill: var(--color-accent);
	}

	@media (max-width: 859px) {
		.header-search-toggle {
			display: none;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.header-search--expanded {
			animation: none;
		}
	}

	.header-menu {
		width: 24px;
		height: 24px;
		padding-left: 20px;
		box-sizing: content-box;
		cursor: pointer;
	}

	.header-menu:hover {
		opacity: 0.6;
	}

	.header-logo {
		position: relative;
		padding-left: 15px;
		display: flex;
	}

	/* Мессенджер в шапке (как в DTF 2022–2023: слева от колокольчика, выпадашка с диалогами) */
	.header-messenger {
		display: flex;
		position: relative;
		align-self: stretch;
	}

	.header-messenger:hover .icon,
	.header-messenger--active .icon {
		fill: var(--color-accent);
	}

	.header-messenger--active .messenger-trigger::after {
		content: '';
		position: absolute;
		bottom: 0;
		left: 50%;
		margin-left: -8px;
		border-left: 7px solid transparent;
		border-right: 7px solid transparent;
		border-bottom: 7px solid var(--bg-card);
	}

	.messenger-trigger {
		display: flex;
		align-items: center;
		padding: 0 12px;
		cursor: pointer;
	}

	.messenger-dropdown {
		position: absolute;
		top: 100%;
		right: -5px;
		width: 390px;
		background: var(--bg-card);
		color: var(--text-primary);
		box-shadow: var(--shadow-popup);
		transform-origin: top right;
		z-index: 2;
		font-size: 13px;
	}

	/* Выпадашка мессенджера DTF: .messenger-panel__down */
	.messenger-dropdown--canon {
		right: 0;
		width: 375px;
	}

	/* Радио */
	.header-radio {
		position: relative;
		display: flex;
		align-items: center;
		align-self: stretch;
		padding: 0 12px;
		color: var(--text-primary);
		cursor: pointer;
	}

	.header-radio:hover,
	.header-radio--active {
		color: var(--color-accent);
	}

	.header-radio__dot {
		position: absolute;
		top: 16px;
		right: 9px;
		width: 7px;
		height: 7px;
		border-radius: 50%;
		background: var(--color-accent);
		box-shadow: 0 0 0 2px var(--bg-header);
	}

	/* Уведомления */
	.header-notifications {
		display: flex;
		position: relative;
		align-self: stretch;
	}

	.header-notifications:hover .icon {
		fill: var(--color-accent);
	}

	.header-notifications--active .icon {
		transform: rotate(10deg);
		fill: var(--color-accent);
	}

	.header-notifications--active .bell::after {
		content: '';
		position: absolute;
		bottom: 0;
		left: 50%;
		margin-left: -8px;
		border-left: 7px solid transparent;
		border-right: 7px solid transparent;
		border-bottom: 7px solid var(--bg-card);
	}

	.bell {
		display: flex;
		align-items: center;
		padding: 0 16px;
		cursor: pointer;
	}

	.header-notifications__badge {
		position: absolute;
		left: 50%;
		top: 15%;
		min-width: 12px;
		padding: 3px 5px;
		border-radius: 4px;
		background-color: var(--color-badge);
		color: var(--text-on-accent);
		font-size: 12px;
		line-height: 1em;
	}

	.header-notifications__badge--blue {
		background-color: var(--color-blue);
	}

	.notifications-panel {
		position: absolute;
		top: 100%;
		right: -5px;
		width: 430px;
		background: var(--bg-card);
		color: var(--text-primary);
		box-shadow: var(--shadow-popup);
		transform-origin: top right;
		z-index: 2;
		font-size: 13px;
	}

	/* Вход */
	.header-user {
		display: flex;
		position: relative;
		cursor: pointer;
		align-self: stretch;
		margin-right: 40px;
		padding-left: 16px;
	}

	.header-user:hover {
		fill: var(--color-accent);
		color: var(--color-accent);
	}

	/* Профиль: аватар и стрелка меню (navigation-user-profile) */
	.header-profile {
		--offset-left: 16px;
		--offset-right: 40px;

		display: flex;
		position: relative;
		align-self: stretch;
	}

	/* Единая кнопка профиля: аватар + стрелка без зазоров */
	.header-profile__btn {
		display: flex;
		align-items: center;
		height: 100%;
		padding-left: var(--offset-left);
		padding-right: var(--offset-right);
		cursor: pointer;
		user-select: none;
	}

	.header-profile__btn:hover .header-profile__avatar-image {
		opacity: 0.9;
	}

	.header-profile__btn:hover .header-profile__arrow {
		opacity: 0.6;
	}

	.header-profile__arrow {
		display: flex;
		align-items: center;
		justify-content: center;
		margin-left: 4px;
		width: 20px;
		height: 20px;
		transition: transform 0.2s ease, opacity 0.2s ease;
	}

	.header-profile__arrow--open {
		transform: rotate(180deg);
	}

	.header-profile__avatar {
		display: flex;
		align-items: center;
		padding-left: var(--offset-left);
		cursor: pointer;
	}

	.header-profile__avatar-image {
		width: 40px;
		height: 40px;
		border-radius: 50%;
		background: var(--border-color) 50% 50% / cover no-repeat;
		box-shadow: inset 0 0 0 1px var(--border-avatar);
	}

	.header-profile__avatar:hover .header-profile__avatar-image {
		opacity: 0.9;
	}

	/* Кликабельна и стрелка, и отступ справа от неё */
	.header-profile__toggle {
		display: flex;
		align-items: center;
		padding-left: 4px;
		padding-right: var(--offset-right);
		cursor: pointer;
	}

	.header-profile__toggle:hover {
		opacity: 0.6;
	}

	.header-profile__menu {
		position: absolute;
		top: calc(100% - 2px);
		right: var(--offset-right);
		width: 300px;
		max-height: calc(100vh - var(--header-height) - 12px);
		overflow-y: auto;
		border-radius: 8px;
		box-shadow: var(--shadow-dropdown);
		transform-origin: top right;
	}

	@media (max-width: 859px) {
		.header-profile {
			--offset-right: 20px;
		}
	}

	.login {
		display: flex;
		align-items: center;
		gap: 8px;
	}

	.login__label {
		font-weight: 500;
		font-size: 16px;
		line-height: 16px;
	}

	@media (max-width: 768px) {
		.header-container {
			display: flex;
			justify-content: space-between;
			align-items: center;
			height: var(--header-height-raw, 60px);
		}

		.header-center {
			display: none;
		}
	}

	@media (max-width: 719px) {
		.header-menu,
		.header-logo {
			padding-left: 16px;
		}

		.header-logo .icon {
			width: 95px;
		}

		/* Сообщения, колокольчик и профиль уходят в мобильную строку, «Создать» и «Радио» остаются значками */
		.header-radio {
			padding: 0 14px;
		}

		.header-radio__dot {
			top: 14px;
			right: 10px;
		}

		.header-messenger,
		.header-notifications,
		.header-profile,
		.header-user {
			display: none;
		}
	}
</style>
