<script lang="ts">
	import type { Profile, ProfileListItem } from '$lib/api/types';
	import { api } from '$lib/api/index.svelte';
	import { closeOverlay, openOverlay } from '$lib/navigation';
	import Reveal from './Reveal.svelte';
	import ScreenBar from './ScreenBar.svelte';
	import NetworkErrorState from './NetworkErrorState.svelte';
	import ThemeLoader from '$lib/themes/ThemeLoader.svelte';
	import { untrack } from 'svelte';

	/*
	 * «Подробнее» профиля страницей: обзор, подписчики или подписки. Профиль и списки грузит сам (профиль под ней
	 * уже открыт, но эта страница живёт и по прямой ссылке), разметку рисует компонент темы ProfileDetails.
	 */
	let {
		profileId,
		page,
		onLoaded
	}: { profileId: number | string; page?: 'subscribers' | 'subscriptions'; onLoaded?: (title: string) => void } = $props();

	const TITLES = { all: 'Подробнее', subscribers: 'Подписчики', subscriptions: 'Подписки' };

	let current = $derived<'all' | 'subscribers' | 'subscriptions'>(page ?? 'all');
	let profile = $state.raw<Profile>();
	let profileError = $state<unknown>();
	let subscribersPromise = $state<Promise<ProfileListItem[]>>(Promise.resolve([]));
	let subscriptionsPromise = $state<Promise<ProfileListItem[]>>(Promise.resolve([]));

	function load() {
		const id = profileId;
		profile = profileError = undefined;
		api.getProfile(id).then(
			(value) => {
				if (id !== profileId) return;
				profile = value;
				subscribersPromise = api.getProfileSubscribers(value.id).then((result) => result.items).catch(() => []);
				subscriptionsPromise = api.getProfileSubscriptions(value.id).catch(() => []);
				onLoaded?.(`${value.name} - ${TITLES[current]}`);
			},
			(e) => {
				if (id !== profileId) return;
				profileError = e;
				onLoaded?.('Ошибка');
			}
		);
	}

	$effect(() => {
		profileId;
		untrack(load);
	});

	/** К обзору возвращает «Назад»: страница обзора уже лежит в стеке под ней; остальные страницы открываются поверх */
	function navigate(next: 'all' | 'subscribers' | 'subscriptions') {
		if (next === 'all') closeOverlay();
		else openOverlay({ type: 'profileDetails', data: { profileId, page: next } });
	}
</script>

<div class="details-screen">
	<ScreenBar screen="profileDetails" title={TITLES[current]} />
	<Reveal ready={profile !== undefined || profileError !== undefined} anim="contentIn">
		{#if profile}
			<ThemeLoader
				componentName="ProfileDetails"
				{profile}
				page={current}
				{subscribersPromise}
				{subscriptionsPromise}
				onNavigate={navigate}
				onClose={closeOverlay}
			/>
		{:else}
			<NetworkErrorState error={profileError} title="Не удалось загрузить профиль" onretry={load} />
		{/if}
	</Reveal>
</div>

<style>
	.details-screen {
		width: 100%;
		max-width: var(--content-width);
		margin: 0 auto;
	}
</style>
