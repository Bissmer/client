<script lang="ts">
	import {
		GAP,
		PAN_MIN,
		dropSide,
		layout,
		leafOrder,
		movePhoto,
		overflow,
		refit,
		resetRatio,
		setRatio,
		swapLeaves,
		type CollageDraft,
		type CollagePhoto,
		type Rect,
		type Side,
		type Split
	} from '$lib/collage';

	let {
		draft = $bindable(),
		busy = false,
		onremove
	}: {
		draft: CollageDraft;
		/** Склейка собирается и уходит на DTF: править нельзя */
		busy?: boolean;
		onremove?: (id: number) => void;
	} = $props();

	let canvasEl = $state<HTMLElement>();
	let selected = $state<number | null>(null);
	/** Идёт перетаскивание: пока оно длится, ячейки не плывут анимацией, а следуют за рукой */
	let interacting = $state(false);
	/** Фото, которое несут за ручку, и куда оно ляжет: ячейка под ним и сторона */
	let carry = $state<{ id: number; dx: number; dy: number; target: number | null; side: Side } | null>(null);
	let geometry = $derived(layout(draft.tree, draft.aspect));
	let order = $derived(leafOrder(draft.tree));

	const pct = (r: Rect) =>
		`left:${r.x * 100}%;top:${r.y * draft.aspect * 100}%;width:${r.w * 100}%;height:${r.h * draft.aspect * 100}%`;
	const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

	/** Точка указателя в долях ширины холста: в них же считана раскладка */
	function unitPoint(e: PointerEvent) {
		const box = canvasEl!.getBoundingClientRect();
		return { x: (e.clientX - box.left) / box.width, y: (e.clientY - box.top) / box.width, width: box.width };
	}

	/** Кадр можно двигать по оси, только если по ней что-то обрезано */
	const canPan = (photo: CollagePhoto, cell: Rect) => {
		const o = overflow(photo, cell);
		return o.x > PAN_MIN || o.y > PAN_MIN;
	};

	// --- Кадр внутри ячейки: тянем фото рукой ---

	let pan: { id: number; x: number; y: number; fx: number; fy: number; ox: number; oy: number; moved: boolean } | null = null;

	function panStart(e: PointerEvent, photo: CollagePhoto) {
		if (e.button !== 0) return;
		// Пальцем кадр двигаем только у выбранного фото: иначе страница не прокручивается за холст
		const mayPan = e.pointerType === 'mouse' || selected === photo.id;
		const cell = geometry.cells.get(photo.id)!;
		const o = overflow(photo, cell);
		const width = canvasEl!.getBoundingClientRect().width;
		const cw = cell.w * width;
		const ch = cell.h * width;
		pan = {
			id: photo.id,
			x: e.clientX,
			y: e.clientY,
			fx: photo.fx,
			fy: photo.fy,
			// Сколько пикселей фото выступает за ячейку по каждой оси
			ox: mayPan && o.x > PAN_MIN ? cw / (1 - o.x) - cw : 0,
			oy: mayPan && o.y > PAN_MIN ? ch / (1 - o.y) - ch : 0,
			moved: false
		};
		(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
	}

	function panMove(e: PointerEvent) {
		if (!pan) return;
		const dx = e.clientX - pan.x;
		const dy = e.clientY - pan.y;
		if (Math.abs(dx) + Math.abs(dy) > 4) pan.moved = true;
		if (!pan.moved || (!pan.ox && !pan.oy)) return;
		interacting = true;
		const { id, fx, fy, ox, oy } = pan;
		// Фото едет за рукой, значит видимая часть смещается в обратную сторону
		draft = {
			...draft,
			photos: draft.photos.map((p) => (p.id === id ? { ...p, fx: ox ? clamp01(fx - dx / ox) : p.fx, fy: oy ? clamp01(fy - dy / oy) : p.fy } : p))
		};
	}

	function panEnd(photo: CollagePhoto) {
		if (pan && !pan.moved) selected = selected === photo.id ? null : photo.id;
		pan = null;
		interacting = false;
	}

	// --- Перенос за ручку: на другое фото — обмен, к его краю — рядом с этой стороны ---

	function carryStart(e: PointerEvent, photo: CollagePhoto) {
		if (e.button !== 0) return;
		e.stopPropagation();
		selected = photo.id;
		interacting = true;
		carry = { id: photo.id, dx: 0, dy: 0, target: null, side: 'center' };
		const start = { x: e.clientX, y: e.clientY };
		(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
		const move = (ev: PointerEvent) => {
			const p = unitPoint(ev);
			let target: number | null = null;
			let side: Side = 'center';
			for (const [id, r] of geometry.cells) {
				if (id !== photo.id && p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h) {
					target = id;
					side = dropSide(r, p.x, p.y);
				}
			}
			carry = { id: photo.id, dx: ev.clientX - start.x, dy: ev.clientY - start.y, target, side };
		};
		const done = () => {
			removeEventListener('pointermove', move);
			removeEventListener('pointerup', done);
			removeEventListener('pointercancel', done);
			if (carry?.target != null) draft = movePhoto(draft, photo.id, carry.target, carry.side);
			carry = null;
			interacting = false;
		};
		addEventListener('pointermove', move);
		addEventListener('pointerup', done);
		addEventListener('pointercancel', done);
	}

	/** С клавиатуры фото меняется местами с соседом по порядку */
	function carryKey(e: KeyboardEvent, photo: CollagePhoto) {
		const step = e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : 0;
		const neighbour = order[order.indexOf(photo.id) + step];
		if (!step || neighbour === undefined) return;
		e.preventDefault();
		draft = refit({ ...draft, tree: swapLeaves(draft.tree, photo.id, neighbour) });
	}

	// --- Делители ---

	function splitStart(e: PointerEvent, split: Split) {
		if (e.button !== 0) return;
		interacting = true;
		const el = e.currentTarget as HTMLElement;
		el.setPointerCapture(e.pointerId);
		const move = (ev: PointerEvent) => {
			const p = unitPoint(ev);
			const ratio = split.dir === 'row' ? (p.x - split.rect.x - GAP / 2) / (split.rect.w - GAP) : (p.y - split.rect.y - GAP / 2) / (split.rect.h - GAP);
			draft = { ...draft, tree: setRatio(draft.tree, split.path, ratio) };
		};
		const done = () => {
			el.removeEventListener('pointermove', move);
			el.removeEventListener('pointerup', done);
			el.removeEventListener('pointercancel', done);
			interacting = false;
		};
		el.addEventListener('pointermove', move);
		el.addEventListener('pointerup', done);
		el.addEventListener('pointercancel', done);
	}

	function splitKey(e: KeyboardEvent, split: Split) {
		const dec = split.dir === 'row' ? 'ArrowLeft' : 'ArrowUp';
		const inc = split.dir === 'row' ? 'ArrowRight' : 'ArrowDown';
		if (e.key === 'Home') {
			e.preventDefault();
			draft = resetRatio(draft, split.path);
			return;
		}
		if (e.key !== dec && e.key !== inc) return;
		e.preventDefault();
		draft = { ...draft, tree: setRatio(draft.tree, split.path, split.ratio + (e.key === inc ? 0.02 : -0.02)) };
	}

	/** Полоса щели и её середина: по ней стоит ручка */
	function splitStyle(split: Split) {
		const { rect, dir, ratio } = split;
		if (dir === 'row') {
			const x = rect.x + (rect.w - GAP) * ratio + GAP / 2;
			return `left:${x * 100}%;top:${rect.y * draft.aspect * 100}%;height:${rect.h * draft.aspect * 100}%`;
		}
		const y = rect.y + (rect.h - GAP) * ratio + GAP / 2;
		return `left:${rect.x * 100}%;top:${y * draft.aspect * 100}%;width:${rect.w * 100}%`;
	}
</script>

<div class={['collage', { 'collage--busy': busy }]} inert={busy}>
	<div class={['collage__canvas', { 'collage__canvas--still': interacting }]} style:--aspect={draft.aspect} bind:this={canvasEl}>
		{#each draft.photos as photo (photo.id)}
			{@const cell = geometry.cells.get(photo.id)}
			{#if cell}
				<div
					role="presentation"
					class={[
						'collage__cell',
						{
							'collage__cell--pan': canPan(photo, cell),
							'collage__cell--selected': selected === photo.id,
							'collage__cell--target': carry?.target === photo.id && carry.side === 'center',
							'collage__cell--carried': carry?.id === photo.id
						}
					]}
					style={pct(cell)}
					style:transform={carry?.id === photo.id ? `translate(${carry.dx}px, ${carry.dy}px)` : undefined}
					onpointerdown={(e) => panStart(e, photo)}
					onpointermove={panMove}
					onpointerup={() => panEnd(photo)}
					onpointercancel={() => panEnd(photo)}
				>
					<img src={photo.url} alt="" draggable="false" style:object-position="{photo.fx * 100}% {photo.fy * 100}%" />
					{#if carry?.target === photo.id && carry.side !== 'center'}
						<div class={['collage__drop', `collage__drop--${carry.side}`]}></div>
					{/if}
					<div class="collage__cell-tools" role="presentation" onpointerdown={(e) => e.stopPropagation()}>
						<button
							type="button"
							class="collage__tool collage__tool--grip"
							aria-label="Переместить фото: потяните на другое или к его краю, либо нажмите стрелки"
							title="Переместить"
							onpointerdown={(e) => carryStart(e, photo)}
							onkeydown={(e) => carryKey(e, photo)}
							onfocus={() => (selected = photo.id)}
						>
							<svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
								<path d="M7 1v12M1 7h12M7 1 5 3m2-2 2 2M7 13l-2-2m2 2 2-2M1 7l2-2M1 7l2 2m10-2-2-2m2 2-2 2" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" />
							</svg>
						</button>
						<button type="button" class="collage__tool" aria-label="Убрать фото" title="Убрать" onclick={() => onremove?.(photo.id)}>
							<svg class="icon" width="14" height="14" aria-hidden="true"><use href="#v_close"></use></svg>
						</button>
					</div>
				</div>
			{/if}
		{/each}
		{#each geometry.splits as split (split.path)}
			<div
				class={['collage__split', `collage__split--${split.dir}`]}
				style={splitStyle(split)}
				role="slider"
				tabindex="0"
				aria-orientation={split.dir === 'row' ? 'vertical' : 'horizontal'}
				aria-valuemin="0"
				aria-valuemax="100"
				aria-valuenow={Math.round(split.ratio * 100)}
				aria-label="Граница между фото"
				title="Двойной клик — сбросить"
				ondblclick={() => (draft = resetRatio(draft, split.path))}
				onpointerdown={(e) => splitStart(e, split)}
				onkeydown={(e) => splitKey(e, split)}
			></div>
		{/each}
	</div>
</div>

<style>
	.collage {
		margin-top: 8px;
	}

	.collage--busy {
		opacity: 0.6;
	}

	/* Небольшой холст, как ряд обычных вложений: правка по нему удобна, а форму не занимает целиком */
	.collage__canvas {
		position: relative;
		width: min(100%, 320px, calc(220px * var(--aspect)));
		aspect-ratio: var(--aspect);
	}

	.collage__cell {
		position: absolute;
		container-type: size;
		overflow: hidden;
		border-radius: 6px;
		background-color: var(--bg-secondary);
		user-select: none;
		transition:
			left 0.2s ease,
			top 0.2s ease,
			width 0.2s ease,
			height 0.2s ease;
	}

	/* Рука «хватает» кадр, только если его есть куда двигать */
	.collage__cell--pan {
		cursor: grab;
	}

	.collage__canvas--still .collage__cell {
		transition: none;
	}

	.collage__cell img {
		display: block;
		width: 100%;
		height: 100%;
		object-fit: cover;
		pointer-events: none;
	}

	.collage__cell--selected {
		outline: 2px solid var(--color-blue);
		outline-offset: -2px;
	}

	.collage__cell--selected.collage__cell--pan {
		touch-action: none;
	}

	.collage__cell--target {
		outline: 2px dashed var(--color-blue);
		outline-offset: -2px;
	}

	.collage__cell--carried {
		z-index: 5;
		opacity: 0.85;
		box-shadow: var(--shadow-dropdown);
		cursor: grabbing;
		transition: none;
	}

	/* Куда ляжет переносимое фото: подсвечена половина ячейки у края */
	.collage__drop {
		position: absolute;
		background-color: color-mix(in srgb, var(--color-blue) 55%, transparent);
		pointer-events: none;
	}

	.collage__drop--left {
		inset: 0 50% 0 0;
	}

	.collage__drop--right {
		inset: 0 0 0 50%;
	}

	.collage__drop--top {
		inset: 0 0 50% 0;
	}

	.collage__drop--bottom {
		inset: 50% 0 0 0;
	}

	.collage__cell-tools {
		position: absolute;
		inset: 4px 4px auto;
		display: flex;
		justify-content: flex-end;
		gap: 4px;
		/* Скрытые кнопки остаются в порядке табуляции, но не ловят нажатия */
		opacity: 0;
		pointer-events: none;
	}

	.collage__cell--selected .collage__cell-tools,
	.collage__cell-tools:focus-within {
		opacity: 1;
		pointer-events: auto;
	}

	@media (hover: hover) {
		.collage__cell:hover .collage__cell-tools {
			opacity: 1;
			pointer-events: auto;
		}
	}

	.collage__tool {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 24px;
		height: 24px;
		border-radius: 50%;
		background-color: var(--bg-tint-overlay);
		color: var(--text-on-accent);
		cursor: pointer;
		touch-action: none;
	}

	/* В узкой ячейке кнопки мельче и встают столбиком: иначе закрыли бы фото целиком */
	@container (max-width: 72px) {
		.collage__cell-tools {
			inset: 2px 2px auto;
			flex-direction: column;
			align-items: flex-end;
			gap: 2px;
		}

		.collage__tool {
			width: 20px;
			height: 20px;
		}

		.collage__tool--grip {
			margin-right: 0;
		}
	}

	/* Ручка переноса слева, «убрать» справа */
	.collage__tool--grip {
		margin-right: auto;
		cursor: grab;
	}

	.collage__tool .icon {
		display: block;
	}

	/* Делитель: узкая щель с широкой зоной нажатия и ручкой-таблеткой по центру */
	.collage__split {
		position: absolute;
		z-index: 2;
		display: flex;
		align-items: center;
		justify-content: center;
		touch-action: none;
	}

	.collage__split--row {
		width: 22px;
		margin-left: -11px;
		cursor: col-resize;
	}

	.collage__split--col {
		height: 22px;
		margin-top: -11px;
		cursor: row-resize;
	}

	.collage__split::after {
		content: '';
		border-radius: 3px;
		background-color: var(--bg-tint-overlay);
		box-shadow: 0 0 0 1px rgb(255 255 255 / 0.5);
		opacity: 0;
		transition: opacity 0.15s ease;
	}

	.collage__split--row::after {
		width: 4px;
		height: 28px;
	}

	.collage__split--col::after {
		width: 28px;
		height: 4px;
	}

	.collage__split:hover::after,
	.collage__split:focus-visible::after {
		opacity: 1;
	}

	/* На сенсорных экранах ручки видны всегда: наведения нет */
	@media (hover: none) {
		.collage__split::after {
			opacity: 0.85;
		}
	}

	.collage__split:focus-visible {
		outline: none;
	}

	@media (prefers-reduced-motion: reduce) {
		.collage__cell {
			transition: none;
		}
	}
</style>
