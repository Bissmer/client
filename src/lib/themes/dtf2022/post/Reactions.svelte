<script lang="ts">
	import { untrack } from 'svelte';
	import { flip } from 'svelte/animate';
	import { cubicOut } from 'svelte/easing';
	import { fade, fly } from 'svelte/transition';
	import type { Reactions } from '$lib/api/types';
	import { REACTIONS } from '$lib/config/reactions';
	import { reducedMotion } from '$lib/motion';
	import { appear, disappear } from '$lib/themes/appear';
	import { formatNumber } from '../format';
	import { themeSettings } from '../themeSettings.svelte';
	import { reactionAsset } from '$lib/reactionCatalog.svelte';
	import ReactionIcon from './ReactionIcon.svelte';
	import ReactionPicker from './ReactionPicker.svelte';
	import { horizontalWheel } from './reactionScroll';

	let {
		reactions,
		onreact,
		onopenchange,
		compact = false,
		collapseOverflow = !compact
	}: {
		reactions?: Reactions;
		/** Без обработчика реакции только показываются */
		onreact?: (id: number) => void;
		onopenchange?: (open: boolean) => void;
		/** Плотный ряд в комментариях и результатах поиска */
		compact?: boolean;
		collapseOverflow?: boolean;
	} = $props();

	const REACTION_LIMIT = 8;
	let expanded = $state(false);
	let wrap = $derived(collapseOverflow && themeSettings.collapsePostReactions);
	let visible = $derived(reactions?.counters.filter((c) => c.count > 0) ?? []);
	let overflow = $derived(wrap ? Math.max(0, visible.length - REACTION_LIMIT) : 0);
	let shown = $derived(overflow && !expanded ? visible.slice(0, REACTION_LIMIT) : visible);

	let picking = $state(false);
	let pickerPanel = $state<HTMLElement>();
	let root = $state<HTMLElement>();
	let row = $state<HTMLElement>();
	let addButton = $state<HTMLButtonElement>();

	/** Длительность перехода; при «уменьшить движение» в системе анимации нет */
	const ms = (n: number) => (reducedMotion() ? 0 : n);

	// Карточка остаётся над соседями до удаления панели после анимации.
	function reportPicker() {
		const notify = untrack(() => onopenchange);
		untrack(() => notify?.(true));
		return () => notify?.(false);
	}

	function pick(id: number) {
		picking = false;
		onreact?.(id);
	}

	function positionPicker(panel: HTMLElement) {
		const container = root;
		const strip = row;
		const trigger = addButton;
		if (!container || !strip || !trigger) return;

		const place = () => {
			const offset = trigger.offsetLeft - strip.scrollLeft;
			const minLeft = panel.offsetWidth > container.clientWidth ? Math.min(0, 16 - container.getBoundingClientRect().left) : 0;
			const left = Math.max(minLeft, Math.min(offset, container.clientWidth - panel.offsetWidth));
			const origin = Math.max(0, Math.min(panel.offsetWidth, offset + trigger.offsetWidth / 2 - left));
			panel.style.left = `${left}px`;
			panel.style.transformOrigin = `${origin}px top`;
		};
		place();
		const resize = new ResizeObserver(place);
		resize.observe(container);
		resize.observe(panel);
		strip.addEventListener('scroll', place, { passive: true });
		return () => {
			resize.disconnect();
			strip.removeEventListener('scroll', place);
		};
	}

	// Слушатели на window ставим только при открытом пикере, чтобы не плодить тысячи обработчиков в списке комментариев
	$effect(() => {
		if (!picking) return;
		const onOutsideClick = (e: MouseEvent) => {
			if (!root?.contains(e.target as Node)) picking = false;
		};
		const onKeyDown = (e: KeyboardEvent) => {
			if (e.key === 'Escape') picking = false;
		};
		window.addEventListener('click', onOutsideClick);
		window.addEventListener('keydown', onKeyDown);
		return () => {
			window.removeEventListener('click', onOutsideClick);
			window.removeEventListener('keydown', onKeyDown);
		};
	});
</script>

<div class={['post-reactions', { 'post-reactions--compact': compact, 'post-reactions--open': pickerPanel }]} bind:this={root}>
	<div class={['post-reactions__scroll', { 'post-reactions__scroll--wrap': wrap }]} bind:this={row} {@attach horizontalWheel}>
		{#each shown as reaction (reaction.id)}
			{@const isActive = reactions?.reactionId === reaction.id}
			<div
				class="post-reaction__item"
				animate:flip={{ duration: ms(200) }}
				out:fade={{ duration: ms(140) }}
			>
				<button
					class={['post-reaction', { 'post-reaction--active': isActive }]}
					title={reactionAsset(reaction.id)?.name ?? `Реакция #${reaction.id}`}
					aria-pressed={isActive}
					aria-disabled={!onreact || !REACTIONS[reaction.id]}
					data-haptic
					onclick={() => { if (REACTIONS[reaction.id]) onreact?.(reaction.id); }}
					in:fade={{ duration: ms(200) }}
				>
					<ReactionIcon id={reaction.id} size={20} />
					<!-- Число сменилось: новое выезжает снизу при добавлении реакции и сверху при снятии -->
					{#key reaction.count}
						<span class="post-reaction__count" in:fly={{ y: isActive ? 8 : -8, duration: ms(180), easing: cubicOut }}>
							{formatNumber(reaction.count)}
						</span>
					{/key}
				</button>
			</div>
		{/each}
		{#if overflow}
			<button type="button" class="post-reaction post-reaction--more" aria-expanded={expanded}
				onclick={() => (expanded = !expanded)}>
				{expanded ? 'Свернуть' : `Ещё ${formatNumber(overflow)}`}
			</button>
		{/if}
		{#if onreact}
			<button
				class={['post-reaction', 'post-reaction--add', { 'post-reaction--open': picking }]}
				title="Добавить реакцию"
				aria-label="Добавить реакцию"
				aria-expanded={picking}
				data-haptic
				bind:this={addButton}
				onclick={() => (picking = !picking)}
			>
				<svg height="16" width="16" class="icon" aria-hidden="true">
					<use href="#v_plus"></use>
				</svg>
			</button>
		{/if}
	</div>

	{#if picking && onreact}
		<div
			class="post-reactions__picker"
			role="group"
			aria-label="Реакции"
			bind:this={pickerPanel}
			{@attach reportPicker}
			{@attach positionPicker}
			{@attach appear('popoverIn')}
			out:disappear|global={'popoverOut'}
		>
			<ReactionPicker active={reactions?.reactionId} onpick={pick} />
		</div>
	{/if}
</div>

<style>
	.post-reactions {
		position: relative;
		margin-top: 10px;
		margin-bottom: 4px;
		--ease-spring: cubic-bezier(0.34, 1.56, 0.64, 1);
	}

	.post-reactions--open {
		z-index: 10;
	}

	/* Вариант для комментария: свой ряд, но плотнее, чем у поста */
	.post-reactions--compact {
		flex-basis: 100%;
		margin-top: 0;
		margin-bottom: 2px;
	}

	.post-reactions__scroll {
		display: flex;
		align-items: center;
		gap: 8px;
		overflow-x: auto;
		overscroll-behavior-x: contain;
		white-space: nowrap;
		/* место под проседание таблетки при нажатии, иначе её обрежет overflow */
		padding: 3px 4px;
		margin: -1px -4px;
		scrollbar-width: none;
		user-select: none;
	}

	.post-reactions__scroll::-webkit-scrollbar {
		display: none;
	}

	.post-reactions__scroll--wrap {
		flex-wrap: wrap;
		overflow: visible;
	}

	/* Svelte фиксирует позицию при уходе. Начало координат должно оставаться на месте при смене высоты ряда. */
	.post-reaction__item {
		display: flex;
		flex: none;
		top: 0;
		left: 0;
	}

	/* Реакция — таблетка: иконка и число на светлой подложке; поставленная залита синим с белым числом */
	.post-reaction {
		display: inline-flex;
		align-items: center;
		flex-shrink: 0;
		gap: 6px;
		height: 28px;
		padding: 0 11px 0 7px;
		border-radius: 14px;
		background-color: var(--bg-card-hover);
		color: var(--text-muted);
		font-size: 15px;
		cursor: pointer;
		transition:
			background-color 0.15s,
			color 0.15s,
			transform 0.15s;
	}

	.post-reaction:active {
		transform: scale(0.96);
	}

	.post-reaction:hover {
		background-color: var(--bg-reaction-hover);
	}

	.post-reaction--active:hover {
		background-color: var(--color-blue-hover);
	}

	.post-reaction--active {
		background-color: var(--color-blue);
		color: #fff;
	}

	.post-reaction__count {
		font-weight: 500;
		line-height: 22px;
		/* Измерено по canvas: центр цифр Roboto 15px лежит на 0.5px выше центра иконки (она в кадре по центру) */
		position: relative;
		top: 0.5px;
		font-variant-numeric: tabular-nums;
	}

	.post-reaction--more {
		padding-inline: 11px;
	}

	/* Кнопка «добавить»: круглая, плюс поворачивается в крестик, пока открыта панель */
	.post-reaction--add {
		justify-content: center;
		width: 28px;
		padding: 0;
	}

	.post-reaction--add .icon {
		transition: transform 0.25s var(--ease-spring);
	}

	.post-reaction--open .icon {
		transform: rotate(135deg);
	}

	.post-reaction--open {
		background-color: var(--bg-reaction-hover);
	}

	/* Панель выбора под рядом реакций; вне прокручиваемого ряда, иначе её обрежет overflow */
	.post-reactions__picker {
		position: absolute;
		top: calc(100% + 4px);
		left: 0;
		z-index: 50;
		width: max-content;
		max-width: min(340px, calc(100vw - 32px));
		padding: 8px;
		border-radius: 16px;
		background-color: var(--bg-card);
		box-shadow: var(--shadow-picker);
		user-select: none;
	}

	/* Расширенная зона нажатия реакций на мобильных / тач-экранах */
	@media (pointer: coarse), (max-width: 859px) {
		.post-reactions__scroll {
			padding: 8px 4px;
			margin: -6px -4px;
		}

		.post-reaction {
			position: relative;
		}

		.post-reaction::after {
			content: '';
			position: absolute;
			top: 50%;
			left: 50%;
			transform: translate(-50%, -50%);
			min-width: max(100%, 44px);
			min-height: 44px;
		}
	}
</style>
