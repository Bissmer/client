<script module lang="ts">
	import type { Checkmark, User } from '$lib/api/types';

	/** Есть ли у имени значок: обёртки с отступом без него не нужны */
	export const hasUserBadge = (user: Pick<User, 'isPlus' | 'checkmark'>) => !!(user.checkmark || user.isPlus);

	// Как у DTF в 2022 году: галочка не нажимается, поясняет её только подсказка
	const CHECKMARKS: Record<Checkmark, { icon: string; title: string }> = {
		verified: { icon: 'ui_verified', title: 'Официальная страница' },
		pro: { icon: 'ui_verified_pro', title: 'Аккаунт DTF Pro' }
	};
</script>

<script lang="ts">
	import { badges } from '$lib/badges.svelte';
	import { settings } from '$lib/storage/settings.svelte';
	import BadgeInfoModal from '../BadgeInfoModal.svelte';

	/** `size` — сторона значка Плюса; круг галочки меньше, чтобы выглядеть с ним одного размера */
	let { author, size = 16 }: { author: Pick<User, 'isPlus' | 'badgeId' | 'checkmark'>; size?: number } = $props();

	let check = $derived(author.checkmark ? CHECKMARKS[author.checkmark] : undefined);
	let checkSize = $derived(Math.max(12, Math.round(size * 0.7)));
	// У аккаунта с галочкой badgeId указывает на неё же, а не на бейдж Плюса
	let customId = $derived(!check && settings.value.plusBadges === 'custom' ? author.badgeId : undefined);
	let customUrl = $derived(customId ? badges.urlOf(customId) : undefined);
	let showModal = $state(false);

	$effect(() => {
		if (customId) void badges.load();
	});
</script>

{#if check}
	<span class="user-check" title={check.title}>
		<svg class="icon" width={checkSize} height={checkSize} role="img" aria-label={check.title}>
			<use href="#{check.icon}"></use>
		</svg>
	</span>
{:else if author.isPlus}
	<button
		type="button"
		class="plus-badge"
		title="Подписка DTF Plus"
		aria-label="Подписка DTF Plus"
		onclick={(e) => {
			e.stopPropagation();
			e.preventDefault();
			showModal = true;
		}}
	>
		{#if customUrl}
			<img src={customUrl} width={size} height={size} alt="" />
		{:else}
			<svg class="icon" width={size} height={size} aria-hidden="true">
				<use href="#ui_badge_plus"></use>
			</svg>
		{/if}
	</button>

	{#if showModal}
		<BadgeInfoModal badge={{ type: 'plus', customUrl }} onclose={() => (showModal = false)} />
	{/if}
{/if}

<style>
	.user-check {
		display: inline-flex;
		flex-shrink: 0;
		line-height: 1;
	}

	.user-check .icon {
		display: block;
	}

	.plus-badge {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		flex-shrink: 0;
		padding: 0;
		margin: 0;
		border: none;
		background: transparent;
		cursor: pointer;
		line-height: 1;
		transition: opacity var(--duration-fast, 0.15s) ease;
	}

	.plus-badge:hover {
		opacity: 0.85;
	}

	.plus-badge :is(img, .icon) {
		display: block;
	}
</style>
