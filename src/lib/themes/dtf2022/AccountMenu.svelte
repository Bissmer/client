<script lang="ts">
	import { resolve } from '$app/paths';
	import { logout } from '$lib/push.svelte';
	import { getProfilePath, openOverlay, openProfile } from '$lib/navigation';
	import type { CurrentUser } from '$lib/api/types';
	import { donationAccount } from '$lib/api/donationAccount.svelte';
	import { messenger } from '$lib/api/messenger.svelte';
	import { themeSettings } from './themeSettings.svelte';
	import { donationsNote } from './format';
	import { animatedAvatar } from '$lib/actions/animatedAvatar.svelte';
	import { cssUrl } from '$lib/sanitize';

	let { user, onclose }: { user: CurrentUser | null; onclose: () => void } = $props();

	// Пункты меню DTF на десктопе (default-view.vue → itemGroupsDesktop). «Закладки» — из прежнего меню 2022 года
	// (navigation-user: Черновики, Донаты, Закладки, Настройки, Выйти): в новом их на десктопе не было.
	// «Создать сообщество» не добавлен — в re:DTF нет создания сообществ. Донаты ведут в CloudTips, куда их перенёс DTF
	// (не подключены — на их подключение); баланс — второй строкой пункта (subLabel оригинала), счёт запрашивается при первом открытии меню
	donationAccount.load();

	let donationsSub = $derived(donationsNote(donationAccount.value));

	let items = $derived<{ icon: string; label: string; sub?: string; badge?: number; url?: string; action?: () => void }[]>([
		...(themeSettings.messengerPos === 'menu'
			? [{ icon: 'v_messenger', label: 'Сообщения', badge: messenger.unread, action: () => openOverlay({ type: 'messages' }) }]
			: []),
		{ icon: 'v_pen', label: 'Черновики', action: () => openOverlay({ type: 'drafts' }) },
		{ icon: 'v_rouble', label: 'Донаты', sub: donationsSub ?? '', url: donationAccount.href },
		{ icon: 'v_bookmark', label: 'Закладки', action: () => openOverlay({ type: 'bookmarks' }) },
		{ icon: 'v_gear', label: 'Настройки', action: () => openOverlay({ type: 'settings' }) },
		{ icon: 'v_logout', label: 'Выйти', action: logout }
	]);

	function openMyProfile(e: MouseEvent) {
		if (!user) return;
		openProfile(e, user.id);
		onclose();
	}

	function select(action?: () => void) {
		action?.();
		onclose();
	}
</script>

<div class="account-menu-root">
	<div class="account-menu">
		<p class="account-menu__title">Мой профиль</p>

		{#if user}
			<a class="account-menu__user-card" href={resolve(getProfilePath(user.id) as any)} onclick={openMyProfile}>
				<div class="user-card">
					<div class="user-card__avatar" style:background-image={cssUrl(user.avatarUrl)} {@attach animatedAvatar(user.avatarUrl)}></div>
					<span class="user-card__text">{user.name}</span>
				</div>
			</a>
		{/if}

		<div class="account-menu__items-group">
			{#each items as item (item.label)}
				<div class="account-menu__item-wrapper">
					{#if item.url}
						<a class="account-menu__item" href={item.url} target="_blank" rel="noopener noreferrer" onclick={onclose}>
							<svg class="icon account-menu__item-icon" width="24" height="24" aria-hidden="true">
								<use href="#{item.icon}"></use>
							</svg>
							<div class="account-menu__item-label">
								<span>{item.label}</span>
								{#if item.sub !== undefined}
									<p class="sub" aria-hidden={!item.sub || undefined}>{item.sub || '\u00A0'}</p>
								{/if}
							</div>
						</a>
					{:else}
						<button type="button" class="account-menu__item" onclick={() => select(item.action)}>
							<svg class="icon account-menu__item-icon" width="24" height="24" aria-hidden="true">
								<use href="#{item.icon}"></use>
							</svg>
							<span class="account-menu__item-label">{item.label}</span>
							{#if item.badge && item.badge > 0}
								<span class="account-menu__badge">{item.badge}</span>
							{/if}
						</button>
					{/if}
				</div>
			{/each}
		</div>
	</div>
</div>

<style>
	.account-menu-root {
		background: var(--bg-card);
		color: var(--text-primary);
		font-size: 17px;
		line-height: 26px;
	}

	.account-menu {
		padding: 12px 6px 8px 6px;
	}

	.account-menu__title {
		margin-bottom: 8px;
		padding: 0 10px;
		font-size: 15px;
		line-height: 24px;
		font-weight: 500;
	}

	.account-menu__items-group {
		margin-top: 8px;
	}

	.account-menu__item-wrapper {
		padding: 4px 0;
	}

	.account-menu__user-card,
	.account-menu__item {
		display: block;
		border-radius: 8px;
		color: var(--text-primary);
	}

	.account-menu__item {
		display: flex;
		align-items: center;
		width: 100%;
		padding: 8px 10px;
		/* кнопки («Настройки», «Выйти») по умолчанию не наследуют шрифт — иначе они мельче ссылок */
		font: inherit;
		font-weight: 400;
		cursor: pointer;
	}

	.account-menu__user-card:hover,
	.account-menu__item:hover {
		background: var(--bg-card-hover);
	}

	.account-menu__item-icon {
		flex-shrink: 0;
		margin-right: 16px;
	}

	.account-menu__item-label {
		text-align: left;
	}

	.account-menu__badge {
		margin-left: auto;
		min-width: 20px;
		height: 20px;
		padding: 0 6px;
		border-radius: 10px;
		background: var(--color-badge);
		color: var(--text-on-accent);
		font-size: 12px;
		font-weight: 500;
		line-height: 20px;
		text-align: center;
	}

	.account-menu__item-label .sub {
		color: var(--text-muted);
		font-size: 13px;
		line-height: 18px;
	}

	.user-card {
		display: flex;
		align-items: center;
		padding: 8px 10px;
	}

	.user-card__avatar {
		flex-shrink: 0;
		width: 44px;
		height: 44px;
		margin-right: 12px;
		border-radius: 50%;
		background: var(--bg-card-hover) 50% 50% / cover no-repeat;
		box-shadow: inset 0 0 0 1px var(--border-avatar);
	}

	.user-card__text {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
</style>
