<script lang="ts">
	import { resolve } from '$app/paths';
	import { currentUser } from '$lib/api/currentUser.svelte';
	import type { ProfileListItem } from '$lib/api/types';
	import { animatedAvatar } from '$lib/actions/animatedAvatar.svelte';
	import { haptics } from '$lib/haptics';
	import { getProfilePath, openProfile } from '$lib/navigation';
	import { createSubscribersList } from '$lib/profileSubscribers.svelte';
	import { cssUrl } from '$lib/sanitize';
	import type { ThemeComponents } from '../contract';
	import { profileContextMenu, subscriptions } from '../dtf2022/actions.svelte';
	import { formatDate, formatNumber, formatRating, plural } from '../dtf2022/format';
	import { loadOnVisible } from '../dtf2022/loadOnVisible';
	import Preloader from '../dtf2022/ui/Preloader.svelte';
	import UserBadge, { hasUserBadge } from '../dtf2022/ui/UserBadge.svelte';

	/*
	 * «Подробнее» профиля страницей на телефоне: карточка человека с цифрами, описание, превью подписчиков и подписок.
	 * Полные списки — отдельные страницы поверх этой (`onNavigate`), у каждой своя панель и переход, как у любого экрана.
	 */
	let { profile, page, subscribersPromise, subscriptionsPromise, onNavigate }: ThemeComponents['ProfileDetails'] = $props();

	const PREVIEW = 5;
	// Строки каждой порции входят каскадом, но не дольше десяти шагов: длинный список не должен показываться долго
	const BATCH = 20;

	let isMe = $derived(profile.id === currentUser.value?.id);
	const subscribers = createSubscribersList(() => profile.id);

	$effect(() => {
		if (currentUser.value?.id) subscriptions.loadMine(currentUser.value.id);
	});

	let stats = $derived([
		profile.rating !== undefined
			? { key: 'rating', value: formatRating(profile.rating), label: 'рейтинг', positive: profile.rating > 0 }
			: undefined,
		profile.subscribersCount !== undefined
			? { key: 'subscribers', value: formatNumber(profile.subscribersCount), label: plural(profile.subscribersCount, ['подписчик', 'подписчика', 'подписчиков']) }
			: undefined,
		profile.subscriptionsCount !== undefined
			? { key: 'subscriptions', value: formatNumber(profile.subscriptionsCount), label: plural(profile.subscriptionsCount, ['подписка', 'подписки', 'подписок']) }
			: undefined
	].filter((item) => item !== undefined));

	function open(e: MouseEvent, id: number) {
		haptics.tick();
		openProfile(e, id);
	}

	function more(target: 'subscribers' | 'subscriptions') {
		haptics.tick();
		onNavigate(target);
	}
</script>

{#snippet person(item: ProfileListItem, index: number, mine: boolean)}
	<div class="row" style:--i={index % BATCH}>
		<a class="person" href={resolve(getProfilePath(item.id) as any)} data-haptic onclick={(e) => open(e, item.id)} {@attach profileContextMenu(item)}>
			<span class="avatar" style:background-image={cssUrl(item.avatarUrl)} {@attach animatedAvatar(item.avatarUrl)}></span>
			<span class="name">{item.name}</span>
		</a>
		{#if item.id !== currentUser.value?.id}
			<!-- В чужих списках DTF присылает isSubscribed не про зрителя, поэтому верим только списку своих подписок -->
			{@const on = subscriptions.isSubscribed(item.id, mine)}
			<button type="button" class={['follow', { 'follow--on': on }]} aria-pressed={on} data-haptic="false" onclick={() => subscriptions.toggle(item.id, mine)}>
				{on ? 'Подписан' : 'Подписаться'}
			</button>
		{/if}
	</div>
{/snippet}

{#snippet preview(title: string, count: number | undefined, promise: Promise<ProfileListItem[]>, target: 'subscribers' | 'subscriptions', mine: boolean, order: number)}
	{#await promise then items}
		{#if items.length > 0}
			<section class="block" style:--i={order}>
				<h2 class="title">{title}{#if count}<span class="count">{formatNumber(count)}</span>{/if}</h2>
				<div class="card">
					{#each items.slice(0, PREVIEW) as item, index (item.id)}
						{@render person(item, index, mine)}
					{/each}
					<button type="button" class="all" data-haptic onclick={() => more(target)}>
						<span>{target === 'subscribers' ? 'Показать всех' : 'Показать все'}</span>
						<svg class="icon" width="16" height="16" aria-hidden="true"><use href="#v_chevron_right"></use></svg>
					</button>
				</div>
			</section>
		{/if}
	{/await}
{/snippet}

<div class="details">
	{#if page === 'all'}
		<section class="card hero" style:--i="0">
			<span class="hero__avatar" style:background-image={cssUrl(profile.avatarUrl)} {@attach animatedAvatar(profile.avatarUrl, true)}></span>
			<h1 class="hero__name">
				<span class="hero__text">{profile.name}</span>
				{#if hasUserBadge(profile)}<UserBadge author={profile} size={20} />{/if}
			</h1>
			{#if profile.createdAt}
				<p class="hero__since">На проекте с {formatDate(profile.createdAt)}</p>
			{/if}
			{#if stats.length}
				<div class="stats">
					{#each stats as stat (stat.key)}
						<div class="stat">
							<span class={['stat__value', { 'stat__value--positive': stat.positive }]}>{stat.value}</span>
							<span class="stat__label">{stat.label}</span>
						</div>
					{/each}
				</div>
			{/if}
		</section>

		{#if profile.description}
			<section class="block" style:--i="1">
				<h2 class="title">Описание</h2>
				<div class="card"><p class="description">{profile.description}</p></div>
			</section>
		{/if}

		{@render preview('Подписчики', profile.subscribersCount, subscribersPromise, 'subscribers', false, 2)}
		{@render preview('Подписки', profile.subscriptionsCount, subscriptionsPromise, 'subscriptions', isMe, 3)}
	{:else if page === 'subscribers'}
		<section class="block" style:--i="0">
			{#if profile.subscribersCount}
				<h2 class="title">{formatNumber(profile.subscribersCount)} {plural(profile.subscribersCount, ['подписчик', 'подписчика', 'подписчиков'])}</h2>
			{/if}
			{#if subscribers.items.length}
				<div class="card">
					{#each subscribers.items as item, index (item.id)}
						{@render person(item, index, false)}
					{/each}
				</div>
			{/if}
			{#if subscribers.error}
				<p class="status">{subscribers.error}</p>
			{:else if !subscribers.hasMore && !subscribers.loading && subscribers.items.length === 0}
				<p class="status">Подписчиков пока нет</p>
			{/if}
			{#if subscribers.hasMore}
				<div class="more" {@attach loadOnVisible(subscribers.load)}>
					{#if subscribers.loading}<Preloader />{/if}
				</div>
			{/if}
		</section>
	{:else}
		<section class="block" style:--i="0">
			{#if profile.subscriptionsCount}
				<h2 class="title">{formatNumber(profile.subscriptionsCount)} {plural(profile.subscriptionsCount, ['подписка', 'подписки', 'подписок'])}</h2>
			{/if}
			{#await subscriptionsPromise}
				<div class="more"><Preloader /></div>
			{:then items}
				{#if items.length}
					<div class="card">
						{#each items as item, index (item.id)}
							{@render person(item, index, isMe)}
						{/each}
					</div>
				{:else}
					<p class="status">Подписок пока нет</p>
				{/if}
			{/await}
		</section>
	{/if}
</div>

<style>
	.details {
		--radius: 16px;
		display: flex;
		flex-direction: column;
		gap: 16px;
		width: 100%;
		padding: 12px 12px 24px;
		color: var(--text-primary);
	}

	/* Блоки поднимаются каскадом: порядок задаёт --i */
	.block,
	.hero {
		animation: rise 0.45s cubic-bezier(0.165, 0.84, 0.44, 1) backwards;
		animation-delay: calc(var(--i, 0) * 55ms);
	}

	.card {
		overflow: hidden;
		border-radius: var(--radius);
		background: var(--bg-card);
		box-shadow: var(--shadow-card);
	}

	.title {
		display: flex;
		align-items: baseline;
		gap: 8px;
		padding: 0 16px 8px;
		color: var(--text-caption);
		font-size: 14px;
		line-height: 20px;
		font-weight: 500;
	}

	.count {
		font-variant-numeric: tabular-nums;
	}

	/* --- Карточка человека --- */
	.hero {
		display: flex;
		flex-direction: column;
		align-items: center;
		padding: 24px 16px 8px;
		text-align: center;
	}

	.hero__avatar {
		width: 88px;
		height: 88px;
		border-radius: 50%;
		background: var(--bg-secondary) no-repeat 50% 50% / cover;
		box-shadow:
			0 0 0 4px var(--bg-card),
			0 6px 18px rgba(0, 0, 0, 0.18);
	}

	.hero__name {
		display: flex;
		align-items: center;
		gap: 6px;
		max-width: 100%;
		margin-top: 14px;
		font-size: 22px;
		line-height: 28px;
		font-weight: 600;
	}

	.hero__text {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.hero__since {
		margin-top: 2px;
		color: var(--text-caption);
		font-size: 14px;
		line-height: 20px;
	}

	.stats {
		display: flex;
		gap: 4px;
		width: 100%;
		margin-top: 16px;
		padding: 12px 0;
		border-top: 1px solid var(--border-subtle);
	}

	.stat {
		display: flex;
		flex: 1;
		flex-direction: column;
		align-items: center;
		min-width: 0;
		padding: 2px 4px;
	}

	.stat + .stat {
		border-left: 1px solid var(--border-subtle);
	}

	.stat__value {
		font-size: 17px;
		line-height: 22px;
		font-weight: 600;
		font-variant-numeric: tabular-nums;
	}

	.stat__value--positive {
		color: var(--color-positive);
	}

	.stat__label {
		color: var(--text-caption);
		font-size: 13px;
		line-height: 18px;
	}

	.description {
		padding: 14px 16px;
		overflow-wrap: break-word;
		white-space: pre-wrap;
		font-size: 16px;
		line-height: 22px;
	}

	/* --- Строки людей --- */
	.row {
		position: relative;
		display: flex;
		align-items: center;
		gap: 8px;
		min-height: 60px;
		padding-right: 14px;
		animation: fade-in 0.3s ease backwards;
		animation-delay: calc(min(var(--i, 0), 10) * 25ms);
	}

	/* Разделитель от текста, а не от края, как в системных списках */
	.row + .row::before,
	.row + .all::before {
		content: '';
		position: absolute;
		top: 0;
		left: 68px;
		right: 0;
		border-top: 1px solid var(--border-subtle);
	}

	.person {
		display: flex;
		flex: 1;
		align-items: center;
		gap: 12px;
		align-self: stretch;
		min-width: 0;
		padding: 8px 0 8px 14px;
		color: inherit;
		transition: background-color 0.15s ease;
	}

	.person:active {
		background: var(--bg-card-active);
	}

	@media (hover: hover) {
		.person:hover {
			background: var(--bg-card-hover);
		}
	}

	.avatar {
		flex-shrink: 0;
		width: 40px;
		height: 40px;
		border-radius: 50%;
		background: var(--bg-secondary) no-repeat 50% 50% / cover;
		box-shadow: inset 0 0 0 1px var(--border-avatar);
	}

	.name {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-size: 16px;
		line-height: 22px;
		font-weight: 500;
	}

	.follow {
		flex-shrink: 0;
		height: 32px;
		padding: 0 14px;
		border-radius: 16px;
		background: var(--bg-submit-button);
		color: var(--text-submit-button);
		font: inherit;
		font-size: 14px;
		font-weight: 500;
		cursor: pointer;
		transition:
			background-color 0.2s ease,
			color 0.2s ease,
			scale 0.15s cubic-bezier(0.165, 0.84, 0.44, 1);
	}

	.follow--on {
		background: var(--bg-secondary);
		color: var(--text-caption);
	}

	.follow:active {
		scale: 0.95;
	}

	.all {
		position: relative;
		display: flex;
		align-items: center;
		justify-content: space-between;
		width: 100%;
		min-height: 48px;
		padding: 0 14px 0 16px;
		color: var(--color-blue);
		font: inherit;
		font-size: 16px;
		cursor: pointer;
		transition: background-color 0.15s ease;
	}

	.all:active {
		background: var(--bg-card-active);
	}

	.all .icon {
		color: var(--text-placeholder);
	}

	.status {
		padding: 24px 0 8px;
		color: var(--text-caption);
		text-align: center;
	}

	.more {
		display: flex;
		justify-content: center;
		min-height: 24px;
		padding-top: 16px;
	}

	@keyframes rise {
		from {
			opacity: 0;
			transform: translateY(10px);
		}
	}

	@keyframes fade-in {
		from {
			opacity: 0;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.block,
		.hero,
		.row {
			animation: none;
		}
	}
</style>
