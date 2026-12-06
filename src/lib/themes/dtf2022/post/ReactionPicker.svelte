<script lang="ts">
	import { tick } from 'svelte';
	import { FREE_REACTION_IDS, PLUS_REACTION_IDS, REACTIONS } from '$lib/config/reactions';
	import { reactionAsset, reactionCatalog } from '$lib/reactionCatalog.svelte';
	import ReactionIcon from './ReactionIcon.svelte';
	import { horizontalWheel } from './reactionScroll';

	let { active, onpick, showFree = true, showCatalog = true }: {
		active?: number;
		onpick: (id: number) => void;
		showFree?: boolean;
		showCatalog?: boolean;
	} = $props();

	let tab = $state('classic');
	let query = $state('');
	let grid = $state<HTMLElement>();
	let searchInput = $state<HTMLInputElement>();
	let paidAssets = $derived(reactionCatalog.entries.filter((asset) => !FREE_REACTION_IDS.includes(asset.id)));
	let categories = $derived.by(() => {
		const groups = new Map<string, { id: string; title: string; ids: number[]; usageIndex: number }>();
		for (const { id, category, usageIndex } of paidAssets) {
			if (!category || category.id === 'base') continue;
			const group = groups.get(category.id) ?? { ...category, ids: [], usageIndex: 0 };
			group.ids.push(id);
			group.usageIndex += usageIndex;
			groups.set(category.id, group);
		}
		return [...groups.values()].sort((a, b) => b.usageIndex - a.usageIndex);
	});
	let catalogIds = $derived.by(() => {
		if (tab === 'classic') return PLUS_REACTION_IDS;
		if (tab === 'popular') {
			return paidAssets.filter(({ usageIndex }) => usageIndex > 0)
				.toSorted((a, b) => b.usageIndex - a.usageIndex).slice(0, 14).map(({ id }) => id);
		}
		if (tab !== 'search') return categories.find(({ id }) => id === tab)?.ids ?? [];
		const term = query.trim().toLowerCase();
		if (!term) return [];
		if (/^#?[0-9]+$/.test(term)) {
			const id = Number(term.replace('#', ''));
			return reactionAsset(id) ? [id] : [];
		}
		const local = Object.keys(REACTIONS).map(Number).filter((id) => REACTIONS[id].name.toLowerCase().includes(term));
		const remote = reactionCatalog.entries.filter(({ tags, category }) =>
			tags.some((tag) => tag.toLowerCase().includes(term)) || category?.title.toLowerCase().includes(term)
		);
		return [...new Set([...local, ...remote.map(({ id }) => id)])];
	});

	async function selectTab(id: string) {
		tab = id;
		grid?.scrollTo(0, 0);
		if (id !== 'classic') void reactionCatalog.load();
		if (id === 'search') {
			await tick();
			searchInput?.focus({ preventScroll: true });
		}
	}

	$effect(() => {
		if (showCatalog) void reactionCatalog.load();
	});
</script>

{#snippet choices(ids: readonly number[], lazy = false)}
	{#each ids as id (id)}
		{@const label = reactionAsset(id)?.name ?? `Реакция #${id}`}
		<button type="button" class="reaction-choice" aria-pressed={id === active} aria-disabled={!REACTIONS[id]}
			aria-label={label} title={label} data-haptic onclick={() => { if (REACTIONS[id]) onpick(id); }}>
			<ReactionIcon {id} size={24} {lazy} deferAnimation />
		</button>
	{/each}
{/snippet}

{#if showFree}
	<div class={['reaction-choices', { 'reaction-choices--inline': !showCatalog }]}>
		{@render choices(FREE_REACTION_IDS)}
	</div>
{/if}

{#if showCatalog}
	<div class="reaction-picker__catalog">
		<div class="reaction-picker__divider" role="separator"></div>
		<div class="reaction-picker__tabs" role="group" aria-label="Категории реакций" {@attach horizontalWheel}>
			<button type="button" aria-label="Поиск реакций" title="Поиск реакций" aria-pressed={tab === 'search'}
				data-haptic onclick={() => selectTab('search')}>
				<svg class="icon" width="16" height="16" aria-hidden="true"><use href="#v_search"></use></svg>
			</button>
			<button type="button" aria-pressed={tab === 'classic'} data-haptic onclick={() => selectTab('classic')}>Классические</button>
			<button type="button" aria-pressed={tab === 'popular'} data-haptic onclick={() => selectTab('popular')}>Популярные</button>
			{#each categories as category (category.id)}
				<button type="button" aria-pressed={tab === category.id} data-haptic onclick={() => selectTab(category.id)}>{category.title}</button>
			{/each}
		</div>
		{#if tab === 'search'}
			<input type="search" class="reaction-picker__search" aria-label="Поиск по реакциям" placeholder="Название или #ID"
				bind:this={searchInput} bind:value={query} oninput={() => grid?.scrollTo(0, 0)} />
		{/if}
		<div class="reaction-choices reaction-choices--scroll" bind:this={grid}>
			{@render choices(catalogIds, tab !== 'classic')}
			{#if !catalogIds.length && (tab !== 'search' || query.trim())}
				<span class="reaction-picker__empty">Реакции не найдены</span>
			{/if}
		</div>
	</div>
{/if}

<style>
	.reaction-picker__catalog {
		width: 100%;
		min-width: 0;
	}

	.reaction-choices {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 4px;
	}

	.reaction-choices--inline {
		display: contents;
	}

	.reaction-choices--scroll {
		max-height: min(180px, 32dvh);
		overflow-y: auto;
		overscroll-behavior-y: contain;
	}

	.reaction-choice {
		display: flex;
		padding: 4px;
		border-radius: 50%;
		cursor: pointer;
		transition: background-color 0.15s;
	}

	.reaction-choice[aria-disabled='true'] {
		cursor: default;
	}

	.reaction-choice[aria-pressed='true'] {
		background-color: var(--bg-reaction-active);
	}

	@media (hover: hover) {
		.reaction-choice:not([aria-disabled='true']):hover {
			background-color: var(--bg-card-hover-2);
		}
	}

	.reaction-picker__divider {
		height: 1px;
		margin: 4px 0 5px;
		background-color: var(--border-subtle-2, rgba(0, 0, 0, 0.08));
	}

	.reaction-picker__tabs {
		display: flex;
		gap: 4px;
		margin-bottom: 5px;
		padding: 2px 0;
		overflow-x: auto;
		overscroll-behavior-x: contain;
		scrollbar-width: none;
	}

	.reaction-picker__tabs button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		flex: none;
		min-height: 28px;
		padding: 0 9px;
		border-radius: 14px;
		background-color: var(--bg-card-hover);
		color: var(--text-secondary);
		font-size: 13px;
		cursor: pointer;
	}

	.reaction-picker__tabs button[aria-pressed='true'] {
		background-color: var(--bg-reaction-active);
		color: var(--text-primary);
	}

	.reaction-picker__search {
		box-sizing: border-box;
		width: 100%;
		margin-bottom: 6px;
		padding: 6px 8px;
		border-radius: 8px;
		background-color: var(--bg-card-hover);
		color: var(--text-primary);
		font-size: 16px;
		user-select: text;
	}

	.reaction-picker__empty {
		padding: 6px 4px;
		color: var(--text-muted);
		font-size: 13px;
	}

	@media (pointer: coarse), (max-width: 859px) {
		.reaction-choice {
			padding: 6px;
		}
	}
</style>
