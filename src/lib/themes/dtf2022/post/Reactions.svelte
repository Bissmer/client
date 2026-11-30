<script lang="ts">
	import { flip } from 'svelte/animate';
	import { cubicOut } from 'svelte/easing';
	import { fade, fly } from 'svelte/transition';
	import type { Reactions } from '$lib/api/types';
	import { REACTIONS } from '$lib/config/reactions';
	import { reducedMotion } from '$lib/motion';
	import { appear, disappear } from '$lib/themes/appear';
	import { formatNumber } from '../format';
	import { reactionAsset } from '$lib/reactionCatalog.svelte';
	import ReactionIcon from './ReactionIcon.svelte';
	import ReactionPicker from './ReactionPicker.svelte';
	import { horizontalWheel } from './reactionScroll';

	let {
		reactions,
		onreact,
		onopenchange,
		compact = false
	}: {
		reactions?: Reactions;
		/** Без обработчика реакции только показываются */
		onreact?: (id: number) => void;
		onopenchange?: (open: boolean) => void;
		/** Плотный ряд в комментариях и результатах поиска */
		compact?: boolean;
	} = $props();

	let visible = $derived(reactions?.counters.filter((c) => c.count > 0) ?? []);

	let picking = $state(false);
	let root = $state<HTMLElement>();
	let row = $state<HTMLElement>();
	let addButton = $state<HTMLButtonElement>();

	/** Длительность перехода; при «уменьшить движение» в системе анимации нет */
	const ms = (n: number) => (reducedMotion() ? 0 : n);

	function setPicking(next: boolean) {
		if (picking === next) return;
		picking = next;
		onopenchange?.(next);
	}

	function pick(id: number) {
		setPicking(false);
		onreact?.(id);
	}

	function positionPicker(panel: HTMLElement) {
		const container = root;
		const strip = row;
		const trigger = addButton;
		if (!container || !strip || !trigger) return;

		const place = () => {
			const offset = trigger.offsetLeft - strip.scrollLeft;
			const left = Math.max(0, Math.min(offset, container.clientWidth - panel.offsetWidth));
			const origin = Math.max(0, Math.min(panel.offsetWidth, offset + trigger.offsetWidth / 2 - left));
			panel.style.left = `${left}px`;
			panel.style.transformOrigin = `${origin}px top`;
		};
		place();
		const resize = new ResizeObserver(place);
		resize.observe(container);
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
			if (!root?.contains(e.target as Node)) setPicking(false);
		};
		const onKeyDown = (e: KeyboardEvent) => {
			if (e.key === 'Escape') setPicking(false);
		};
		window.addEventListener('click', onOutsideClick);
		window.addEventListener('keydown', onKeyDown);
		return () => {
			window.removeEventListener('click', onOutsideClick);
			window.removeEventListener('keydown', onKeyDown);
		};
	});

	$effect(() => () => {
		if (picking) onopenchange?.(false);
	});
</script>

<div class={['post-reactions', { 'post-reactions--compact': compact, 'post-reactions--open': picking }]} bind:this={root}>
	<div class="post-reactions__scroll" bind:this={row} {@attach horizontalWheel}>
		{#each visible as reaction (reaction.id)}
			{@const isActive = reactions?.reactionId === reaction.id}
			<button
				class={['post-reaction', { 'post-reaction--active': isActive }]}
				title={reactionAsset(reaction.id)?.name ?? `Реакция #${reaction.id}`}
				aria-pressed={isActive}
				aria-disabled={!onreact || !REACTIONS[reaction.id]}
				onclick={() => { if (REACTIONS[reaction.id]) onreact?.(reaction.id); }}
				animate:flip={{ duration: ms(200) }}
				in:fade={{ duration: ms(200) }}
				out:fade={{ duration: ms(140) }}
			>
				<ReactionIcon id={reaction.id} size={20} />
				<!-- Число сменилось: новое выезжает снизу при добавлении реакции и сверху при снятии -->
				{#key reaction.count}
					<span class="post-reaction__count" in:fly={{ y: isActive ? 8 : -8, duration: ms(180), easing: cubicOut }}>
						{formatNumber(reaction.count)}
					</span>
				{/key}
			</button>
		{/each}
		{#if onreact}
			<button
				class={['post-reaction', 'post-reaction--add', { 'post-reaction--open': picking }]}
				title="Добавить реакцию"
				aria-label="Добавить реакцию"
				aria-expanded={picking}
				bind:this={addButton}
				onclick={() => setPicking(!picking)}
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

	@media (hover: hover) {
		.post-reaction:hover {
			background-color: var(--bg-reaction-hover);
		}

		.post-reaction--active:hover {
			background-color: var(--color-blue-hover);
		}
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
		z-index: 10;
		display: flex;
		flex-wrap: wrap;
		gap: 4px;
		box-sizing: border-box;
		width: min(320px, 100%);
		padding: 8px;
		border-radius: 16px;
		background-color: var(--bg-card);
		box-shadow: var(--shadow-picker);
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
