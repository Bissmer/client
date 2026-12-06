<script lang="ts">
	import { untrack, type Snippet } from 'svelte';
	import type { Reactions } from '$lib/api/types';
	import { REACTIONS } from '$lib/config/reactions';
	import { formatNumber } from '../format';
	import { on } from 'svelte/events';
	import { appear, disappear } from '$lib/themes/appear';
	import { haptics } from '$lib/haptics';
	import { claimTouch } from '$lib/contextMenu.svelte';
	import { reactionAsset, reactionCatalog } from '$lib/reactionCatalog.svelte';
	import ReactionIcon from './ReactionIcon.svelte';
	import ReactionPicker from './ReactionPicker.svelte';

	let {
		reactions,
		onreact,
		onopenchange,
		children
	}: {
		reactions?: Reactions;
		onreact?: (id: number) => void;
		onopenchange?: (open: boolean) => void;
		children: Snippet;
	} = $props();

	let open = $state(false);
	let up = $state(false);
	let right = $state(false);
	let picking = $state(false);
	let anchor = $state<HTMLElement>();
	let addButton = $state<HTMLButtonElement>();

	let touchTimer: ReturnType<typeof setTimeout> | undefined;
	let touchStart: { x: number; y: number } | undefined;
	let longPressed = false;
	let detachTouch: (() => void) | undefined;

	let visibleCounters = $derived(
		reactions?.counters.filter((c) => c.count > 0) ?? []
	);

	$effect(() => {
		const id = reactions?.reactionId;
		if (id && !REACTIONS[id]) void reactionCatalog.load();
	});

	function updatePosition() {
		if (!anchor?.isConnected) return;
		const rect = anchor.getBoundingClientRect();
		up = window.innerHeight - rect.bottom < (picking ? 340 : 200) && rect.top > 160;
		right = rect.left > window.innerWidth / 2;
	}

	function reportPicker() {
		const notify = untrack(() => onopenchange);
		untrack(() => notify?.(true));
		return () => notify?.(false);
	}

	function show() {
		if (!anchor?.isConnected) return;
		if (!open) picking = false;
		updatePosition();
		open = true;
	}

	function close() {
		cancelTouch();
		open = false;
	}

	function pick(id: number) {
		onreact?.(id);
		close();
	}

	function togglePicking() {
		picking = !picking;
		updatePosition();
	}

	function positionCatalog(panel: HTMLElement) {
		if (!addButton) return;
		const origin = addButton.offsetLeft + addButton.offsetWidth / 2 - panel.offsetLeft;
		panel.style.transformOrigin = `${origin}px top`;
	}

	function cancelTouch() {
		clearTimeout(touchTimer);
		touchTimer = undefined;
		touchStart = undefined;
		detachTouch?.();
		detachTouch = undefined;
	}

	function suppressClick() {
		if (!anchor) return;
		const stopClick = (e: MouseEvent) => {
			e.preventDefault();
			e.stopPropagation();
		};
		anchor.addEventListener('click', stopClick, { capture: true, once: true });
		setTimeout(() => anchor?.removeEventListener('click', stopClick, true), 400);
	}

	function triggerLongPress() {
		cancelTouch();
		show();
		haptics.heavy();
		suppressClick();
		longPressed = true;
		setTimeout(() => (longPressed = false), 800);
	}

	function onPointerDown(e: PointerEvent) {
		if (e.pointerType !== 'touch') return;
		// Иначе шапка автора, где стоят стрелки комментария, по тому же удержанию откроет меню пользователя
		claimTouch(e);
		if ((e.target as Element)?.closest?.('.reactions-popup')) return;
		cancelTouch();
		touchStart = { x: e.clientX, y: e.clientY };
		touchTimer = setTimeout(triggerLongPress, 450);
		const el = anchor;
		if (el) {
			el.addEventListener('pointerup', cancelTouch);
			el.addEventListener('pointercancel', cancelTouch);
			el.addEventListener('pointerleave', cancelTouch);
			detachTouch = () => {
				el.removeEventListener('pointerup', cancelTouch);
				el.removeEventListener('pointercancel', cancelTouch);
				el.removeEventListener('pointerleave', cancelTouch);
			};
		}
	}

	function onPointerMove(e: PointerEvent) {
		if (!touchStart || e.pointerType !== 'touch') return;
		if (Math.hypot(e.clientX - touchStart.x, e.clientY - touchStart.y) > 10) cancelTouch();
	}

	function onContextMenu(e: MouseEvent) {
		if ((e.target as Element)?.closest?.('.reactions-popup')) {
			e.preventDefault();
			return;
		}
		e.preventDefault();
		if (longPressed) return;
		if (touchTimer) {
			triggerLongPress();
			return;
		}
		if (open) close();
		else show();
	}

	function handleClick(e: MouseEvent) {
		if (open && !(e.target as Element)?.closest?.('.reactions-popup')) close();
	}

	$effect(() => cancelTouch);

	// Слушатели на window ставим только при открытом пикере, чтобы не плодить тысячи обработчиков в списке комментариев
	$effect(() => {
		if (!open) return;
		const onOutside = (e: Event) => {
			if (!anchor?.contains(e.target as Node)) close();
		};
		const onKeyDown = (e: KeyboardEvent) => {
			if (e.key === 'Escape') close();
		};
		window.addEventListener('click', onOutside);
		window.addEventListener('contextmenu', onOutside);
		window.addEventListener('keydown', onKeyDown);
		return () => {
			window.removeEventListener('click', onOutside);
			window.removeEventListener('contextmenu', onOutside);
			window.removeEventListener('keydown', onKeyDown);
		};
	});
</script>

{#if onreact}
	<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
	<div
		class="reactions-tooltip-anchor"
		bind:this={anchor}
		{@attach (node) => on(node, 'pointerdown', onPointerDown)}
		{@attach (node) => on(node, 'contextmenu', onContextMenu)}
		onpointermove={onPointerMove}
		onclick={handleClick}
	>
		{@render children()}

		{#if open}
			<div
				class={[
					'post-reactions__picker reactions-popup',
					{ 'reactions-popup--up': up, 'reactions-popup--right': right }
				]}
				role="group"
				aria-label="Реакции"
				{@attach reportPicker}
				{@attach appear('popoverIn')}
				out:disappear|global={'popoverOut'}
			>
				{#if visibleCounters.length}
					{#each visibleCounters as item (item.id)}
						{@const isActive = reactions?.reactionId === item.id}
						<button
							type="button"
							class={['reaction-pill', { 'reaction-pill--active': isActive }]}
							title={reactionAsset(item.id)?.name ?? `Реакция #${item.id}`}
							aria-pressed={isActive}
							aria-disabled={!REACTIONS[item.id]}
							data-haptic
							onclick={() => { if (REACTIONS[item.id]) pick(item.id); }}
						>
							<ReactionIcon id={item.id} size={18} />
							<span class="reaction-pill__count">{formatNumber(item.count)}</span>
						</button>
					{/each}
				{:else}
					<ReactionPicker active={reactions?.reactionId} onpick={pick} showCatalog={false} />
				{/if}

				<button
					type="button"
					class={['reaction-pill reaction-pill--add', { 'reaction-pill--open': picking }]}
					title={picking ? 'Скрыть выбор' : visibleCounters.length ? 'Добавить реакцию' : 'Все реакции'}
					aria-label={picking ? 'Скрыть выбор' : visibleCounters.length ? 'Добавить реакцию' : 'Все реакции'}
					aria-expanded={picking}
					bind:this={addButton}
					onclick={togglePicking}
				>
					<svg height="16" width="16" class="icon" aria-hidden="true">
						<use href="#v_plus"></use>
					</svg>
				</button>

				{#if picking}
					<div class="reactions-popup__catalog" {@attach positionCatalog} {@attach appear('popoverIn')}
						out:disappear={'popoverOut'}>
						{#if visibleCounters.length}
							<div class="reactions-popup__divider" role="separator"></div>
						{/if}
						<ReactionPicker active={reactions?.reactionId} onpick={pick} showFree={visibleCounters.length > 0} />
					</div>
				{/if}
			</div>
		{/if}
	</div>
{:else}
	{@render children()}
{/if}

<style>
	.reactions-tooltip-anchor {
		position: relative;
		display: inline-flex;
		align-items: center;
		-webkit-touch-callout: none;
		-webkit-user-select: none;
		user-select: none;
	}

	.reactions-popup {
		position: absolute;
		top: calc(100% + 6px);
		left: 0;
		z-index: 50;
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 4px;
		width: max-content;
		max-width: min(340px, calc(100vw - 32px));
		padding: 8px;
		border-radius: 16px;
		background-color: var(--bg-card);
		box-shadow: var(--shadow-picker);
		transform-origin: var(--reaction-origin-x, left) var(--reaction-origin-y, top);
		user-select: none;
	}

	.reactions-popup--up {
		--reaction-origin-y: bottom;
		top: auto;
		bottom: calc(100% + 6px);
	}

	.reactions-popup--right {
		--reaction-origin-x: right;
		left: auto;
		right: 0;
	}

	.reaction-pill {
		display: inline-flex;
		align-items: center;
		flex-shrink: 0;
		gap: 5px;
		height: 26px;
		padding: 0 9px 0 6px;
		border-radius: 13px;
		background-color: var(--bg-card-hover);
		color: var(--text-muted);
		font-size: 13px;
		cursor: pointer;
		transition: background-color 0.15s, color 0.15s;
	}

	.reaction-pill:hover {
		background-color: var(--bg-reaction-hover);
	}

	/* Поставленная залита синим, как в ряду реакций под постом */
	.reaction-pill--active,
	.reaction-pill--active:hover {
		background-color: var(--color-blue);
		color: #fff;
	}

	.reaction-pill__count {
		font-weight: 500;
		line-height: 20px;
		font-variant-numeric: tabular-nums;
	}

	.reaction-pill--add {
		justify-content: center;
		width: 26px;
		padding: 0;
	}

	.reaction-pill--add:hover,
	.reaction-pill--open {
		background-color: var(--bg-reaction-hover);
		color: var(--text-primary);
	}

	.reaction-pill--add .icon {
		display: block;
		transition: transform 0.25s cubic-bezier(0.34, 1.56, 0.64, 1);
	}

	.reaction-pill--open .icon {
		transform: rotate(135deg);
	}

	.reactions-popup__divider {
		height: 1px;
		margin: 2px 0 6px;
		background-color: var(--border-subtle-2, rgba(0, 0, 0, 0.08));
	}

	.reactions-popup__catalog {
		width: 100%;
		min-width: 0;
	}
</style>
