<script lang="ts" generics="T, K extends string | number">
	import { flushSync, onDestroy, type Snippet } from 'svelte';
	import { fromAction } from 'svelte/attachments';
	import { clickOutside } from '$lib/actions/clickOutside';
	import { ease, play, reducedMotion } from '$lib/motion';

	let { label, items, getKey, getLabel, scroller, onmove, row }: {
		label: string;
		items: T[];
		getKey: (item: T) => K;
		getLabel: (item: T) => string;
		scroller?: HTMLElement;
		onmove: (key: K, target: K) => void;
		row: Snippet<[T, Snippet]>;
	} = $props();

	type PointerDrag = {
		id: number;
		handle: HTMLButtonElement;
		row: HTMLElement;
		startY: number;
		grabY: number;
		y: number;
	};

	const instructionsId = $props.id();
	let list: HTMLOListElement;
	let pointer: PointerDrag | undefined;
	let frame = 0;
	let skipClick = false;
	let preview = $state.raw<{ from: number; to: number; offset: number; height: number }>();
	let selected = $state<K>();
	let announcement = $state('');

	const cancelSelection = fromAction(clickOutside, () => () => { selected = undefined; });

	function rows() {
		return Array.from(list.children) as HTMLElement[];
	}

	function press(e: PointerEvent & { currentTarget: HTMLButtonElement }) {
		if (e.button !== 0 || !e.isPrimary || pointer?.handle.isConnected) return;
		if (pointer) finish(false);
		skipClick = false;
		const handle = e.currentTarget;
		const row = handle.closest('li')!;
		pointer = {
			id: e.pointerId, handle, row, startY: e.clientY,
			grabY: e.clientY - row.getBoundingClientRect().top, y: e.clientY
		};
		handle.setPointerCapture(e.pointerId);
	}

	function measure(drag: PointerDrag) {
		const siblings = rows();
		const from = siblings.indexOf(drag.row);
		if (from < 0) return;
		const height = drag.row.offsetHeight;
		const top = Math.max(0, Math.min(list.offsetHeight - height, drag.y - list.getBoundingClientRect().top - drag.grabY));
		// Смещение видимых строк не меняет их пороги: используем координаты раскладки.
		const to = siblings.filter((row, index) =>
			row !== drag.row && (index < from ? top : top + height) >= row.offsetTop + row.offsetHeight / 2
		).length;
		return { from, to, offset: top - drag.row.offsetTop, height };
	}

	function updateDrag() {
		frame = 0;
		if (!pointer) return;
		const scrollTop = scroller?.scrollTop;
		if (scroller) {
			const { top, bottom } = scroller.getBoundingClientRect();
			const listBounds = list.getBoundingClientRect();
			const edge = 44;
			const up = listBounds.top < top && pointer.y < top + edge;
			const down = listBounds.bottom > bottom && pointer.y > bottom - edge;
			const pressure = up ? pointer.y - top - edge : down ? pointer.y - bottom + edge : 0;
			if (pressure) scroller.scrollBy({ top: Math.max(-14, Math.min(14, pressure / 3)), behavior: 'instant' });
		}
		const next = measure(pointer);
		if (!next) return finish(false);
		preview = next;
		if (scroller?.scrollTop !== scrollTop) frame = requestAnimationFrame(updateDrag);
	}

	function track(e: PointerEvent) {
		if (!pointer || e.pointerId !== pointer.id) return;
		pointer.y = e.clientY;
		if (!skipClick) {
			if (Math.abs(pointer.y - pointer.startY) < 5) return;
			skipClick = true;
			selected = undefined;
			for (const row of rows()) for (const animation of row.getAnimations()) animation.cancel();
		}
		if (!frame) frame = requestAnimationFrame(updateDrag);
	}

	function settle(update: () => void, focus?: HTMLButtonElement) {
		const siblings = rows();
		const before = list.getBoundingClientRect().top;
		const positions = reducedMotion() ? [] : siblings.map((row) => row.getBoundingClientRect().top - before);
		for (const row of siblings) for (const animation of row.getAnimations()) animation.cancel();
		flushSync(update);
		if (focus?.isConnected) {
			focus.focus({ preventScroll: true });
			focus.scrollIntoView({ block: 'nearest', inline: 'nearest' });
		}
		const after = list.getBoundingClientRect().top;
		for (const [index, top] of positions.entries()) {
			const row = siblings[index];
			if (!row.isConnected) continue;
			const offset = top - (row.getBoundingClientRect().top - after);
			if (Math.abs(offset) < 1) continue;
			play(row, { keyframes: [{ translate: `0 ${offset}px` }, { translate: 'none' }], duration: 180, easing: ease.smooth });
		}
	}

	function move(from: number, to: number) {
		if (from === to || !items[from] || !items[to]) return;
		const item = items[from];
		onmove(getKey(item), getKey(items[to]));
		announcement = `${getLabel(item)}. Позиция ${to + 1} из ${items.length}.`;
	}

	function finish(commit: boolean) {
		if (!pointer) return;
		const drag = pointer;
		pointer = undefined;
		cancelAnimationFrame(frame);
		frame = 0;
		if (drag.handle.hasPointerCapture(drag.id)) drag.handle.releasePointerCapture(drag.id);
		const destination = commit && skipClick ? measure(drag) : undefined;
		if (!preview && !destination) return;
		const focused = document.activeElement === drag.handle;
		settle(() => {
			preview = undefined;
			if (destination) move(destination.from, destination.to);
		});
		if (focused && drag.handle.isConnected) drag.handle.focus({ preventScroll: true });
	}

	function release(e: PointerEvent, commit: boolean) {
		if (!pointer || e.pointerId !== pointer.id) return;
		if (commit) pointer.y = e.clientY;
		finish(commit);
	}

	function choose(e: MouseEvent, item: T, index: number) {
		if (skipClick) {
			skipClick = false;
			if (e.detail) return;
		}
		const key = getKey(item);
		const from = items.findIndex((item) => getKey(item) === selected);
		selected = from < 0 ? key : undefined;
		if (from < 0) {
			announcement = `${getLabel(item)}. Выберите ручку в нужной позиции.`;
		} else if (from !== index) {
			const movedHandle = rows()[from].querySelector<HTMLButtonElement>('.handle') ?? undefined;
			settle(() => move(from, index), movedHandle);
		}
	}

	function handleKey(e: KeyboardEvent & { currentTarget: HTMLButtonElement }, index: number) {
		if (pointer || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
		e.preventDefault();
		const to = index + (e.key === 'ArrowUp' ? -1 : 1);
		if (to < 0 || to >= items.length) return;
		selected = undefined;
		settle(() => move(index, to), e.currentTarget);
	}

	onDestroy(() => { if (frame) cancelAnimationFrame(frame); });
</script>

<svelte:window onkeydown={(e) => {
	if (e.defaultPrevented || e.key !== 'Escape' || (!pointer && selected === undefined)) return;
	e.preventDefault();
	e.stopPropagation();
	if (pointer) {
		skipClick = true;
		finish(false);
	}
	selected = undefined;
}} />

<div>
	<ol class={['list', { sorting: preview }]} bind:this={list} {@attach selected !== undefined ? cancelSelection : undefined} aria-label={label}>
		{#each items as item, index (getKey(item))}
			{@const dragged = preview?.from === index}
			{@const picked = selected === getKey(item)}
			{@const offset = !preview ? 0 : dragged ? preview.offset
				: index >= preview.to && index < preview.from ? preview.height
				: index > preview.from && index <= preview.to ? -preview.height : 0}
			<li class={['item', { dragged }]} style:--offset={`${offset}px`}>
				{#snippet handle()}
					{#if items.length > 1}
						<button
							type="button"
							class={['handle', { grabbing: dragged }]}
							aria-label="Переместить: {getLabel(item)}. Позиция {index + 1} из {items.length}"
							aria-describedby={instructionsId}
							aria-pressed={picked}
							title="Перетащить или выбрать позицию"
							onpointerdown={press}
							onpointermove={track}
							onpointerup={(e) => release(e, true)}
							onpointercancel={(e) => release(e, false)}
							onlostpointercapture={(e) => release(e, false)}
							onclick={(e) => choose(e, item, index)}
							onkeydown={(e) => handleKey(e, index)}
						>
							<svg viewBox="0 0 16 16" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true">
								<path d="M5 3h.01m6 0h.01M5 8h.01m6 0h.01M5 13h.01m6 0h.01" />
							</svg>
						</button>
					{/if}
				{/snippet}
				{@render row(item, handle)}
			</li>
		{/each}
	</ol>
	<span id={instructionsId} class="visually-hidden">Перетащите за ручку, используйте стрелки вверх и вниз или нажмите ручки исходной и нужной позиции.</span>
	<span class="visually-hidden" role="status">{announcement}</span>
</div>

<style>
	.list {
		position: relative;
		margin: 0;
		padding: 0;
		overflow-anchor: none;
		list-style: none;
	}

	.item {
		position: relative;
		border-top: 1px solid var(--st-separator);
		translate: 0 var(--offset);
	}

	.sorting .item:not(.dragged) {
		transition: translate var(--duration-base) var(--ease-smooth, ease-out);
	}

	.item.dragged {
		z-index: 1;
		border-color: transparent;
		border-radius: 12px;
		background: var(--st-card);
		box-shadow: var(--st-card-shadow);
	}

	.handle {
		display: grid;
		place-items: center;
		flex: none;
		width: 44px;
		height: 44px;
		margin-block: -4px;
		margin-inline-start: -8px;
		border-radius: 8px;
		color: var(--st-muted);
		touch-action: none;
		user-select: none;
		cursor: grab;
		transition: background-color var(--duration-base), color var(--duration-base);
	}

	.handle:hover,
	.handle[aria-pressed='true'],
	.handle.grabbing {
		background: var(--st-button);
		color: inherit;
	}

	.handle.grabbing {
		cursor: grabbing;
	}

	.handle:focus-visible {
		outline: 2px solid var(--st-accent);
		outline-offset: -2px;
	}

	.visually-hidden {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}
</style>
