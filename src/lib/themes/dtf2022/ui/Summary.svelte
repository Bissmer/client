<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { fade, slide } from 'svelte/transition';
	import { cubicOut } from 'svelte/easing';
	import { intelligence } from '$lib/storage/intelligence.svelte';
	import { activeTheme } from '$lib/themes/index.svelte';
	import { reducedMotion } from '$lib/motion';
	import { openOverlay } from '$lib/navigation';

	/*
	 * Краткое содержание от нейросети (поста или обсуждения). Встаёт над текстом и ничего не скрывает: закрыли — карточка уехала.
	 * Пока ждём первые слова, мерцают строки-заглушки; дальше текст пишется потоком, а карточка плавно растёт.
	 * Анимации только у тем с движением (motion.grow), у копии DTF карточка появляется сразу.
	 */
	let {
		cached,
		summarize,
		label = 'Краткое содержание',
		onclose
	}: {
		/** Готовая сводка из памяти */
		cached?: string;
		summarize: (options: { signal: AbortSignal; onText: (text: string) => void }) => Promise<string>;
		label?: string;
		onclose: () => void;
	} = $props();

	// Готовую сводку берём сразу, до первого кадра: иначе карточка выедет на высоту заглушки и потом скакнёт
	let text = $state(untrack(() => cached) ?? '');
	let error = $state('');
	let writing = $state(false);
	let height = $state(0);
	let controller: AbortController | undefined;

	let animated = $derived(Boolean(activeTheme.motion?.grow) && !reducedMotion());
	const motion = () => ({ duration: animated ? 260 : 0, easing: cubicOut });

	interface Scale {
		label: string;
		value: number;
		text: string;
	}
	type Line = { item: boolean; text: string; scales?: undefined } | { scales: Scale[] };

	const scaleLevel = (value: number) => (value <= 2 ? 'low' : value <= 5 ? 'mid' : value <= 8 ? 'high' : 'max');

	// Строки ответа: «• пункт» — пункт списка, «Метка: N/10 — пояснение» — оценка по шкале (подряд идущие — один блок),
	// остальное — абзац. Жирный из Markdown модели всё же иногда пишут
	let lines = $derived(
		text
			.replace(/\*\*|__/g, '')
			.split('\n')
			.map((line) => line.trim())
			.filter(Boolean)
			.reduce<Line[]>((lines, line) => {
				const scale = line.match(/^[•*\-–]?\s*([^:•]{3,24}):\s*(\d{1,2})\s*\/\s*10\b\s*[—–-]?\s*(.*)$/);
				if (scale && Number(scale[2]) <= 10) {
					const item = { label: scale[1], value: Number(scale[2]), text: scale[3] };
					const last = lines.at(-1);
					if (last?.scales) last.scales.push(item);
					else lines.push({ scales: [item] });
				} else {
					const item = line.match(/^[•*\-–]\s+(.*)/);
					lines.push({ item: Boolean(item), text: item ? item[1] : line });
				}
				return lines;
			}, [])
	);

	async function run() {
		controller?.abort();
		const own = (controller = new AbortController());
		text = '';
		error = '';
		writing = true;
		try {
			text = await summarize({ signal: own.signal, onText: (t) => (text = t) });
		} catch (e) {
			if (!own.signal.aborted) error = e instanceof Error ? e.message : 'Не удалось пересказать';
		}
		if (controller === own) writing = false;
	}

	onMount(() => {
		if (!text) run();
		return () => controller?.abort();
	});
</script>

<section class={['summary', { 'summary--writing': writing && !text }]} aria-label={label} transition:slide={motion()}>
	<header class="summary__head">
		<svg class="summary__icon" viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
			<path d="M10 1.5c.4 4.5 3.9 8.1 8.5 8.5-4.6.4-8.1 4-8.5 8.5-.4-4.5-3.9-8.1-8.5-8.5 4.6-.4 8.1-4 8.5-8.5z" />
		</svg>
		<span class="summary__title">Кратко</span>
		{#if writing}
			<span class="summary__state" transition:fade={motion()}>пишет…</span>
		{/if}
		<span class="summary__spacer"></span>
		{#if !writing}
			<button type="button" class="summary__button" title="Пересказать заново" aria-label="Пересказать заново" onclick={run} transition:fade={motion()}>
				<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9M13.5 2.5v3h-3" /></svg>
			</button>
		{/if}
		<button type="button" class="summary__button" title="Закрыть" aria-label="Закрыть" onclick={onclose}>
			<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" /></svg>
		</button>
	</header>

	<!-- Высота переезжает к новой высоте текста, а не прыгает с каждым словом -->
	<div class="summary__viewport" style:height={animated && height ? `${height}px` : undefined}>
		<div class="summary__content" bind:clientHeight={height} aria-live="polite" aria-busy={writing}>
			{#if error}
				<p class="summary__error">{error}</p>
				<div class="summary__actions">
					<button type="button" class="summary__pill" onclick={run}>Повторить</button>
					{#if !intelligence.connected}
						<button type="button" class="summary__pill" onclick={() => openOverlay({ type: 'settings', data: { page: 'intelligence', solo: true } })}>Настройки</button>
					{/if}
				</div>
			{:else if !text}
				<div class="summary__skeleton" aria-label="Пересказываем">
					<span></span><span></span><span></span>
				</div>
			{:else}
				{#each lines as line, i (i)}
					{#if line.scales}
						<!-- Первая оценка — главная, на её уровень окрашен блок; остальные — её составляющие -->
						<div class="summary__scales summary__scale--{scaleLevel(line.scales[0].value)}" in:fade={motion()}>
							{#each line.scales as scale, s (s)}
								<div class={['summary__scale', `summary__scale--${scaleLevel(scale.value)}`, { 'summary__scale--main': s === 0 }]}>
									<span class="summary__scale-label">{scale.label}</span>
									<span class="summary__scale-bar" role="meter" aria-label={scale.label} aria-valuemin={0} aria-valuemax={10} aria-valuenow={scale.value}>
										<span style:width="{scale.value * 10}%"></span>
									</span>
									<span class="summary__scale-value">{scale.value}/10</span>
									{#if scale.text}<span class="summary__scale-text">{scale.text}</span>{/if}
								</div>
							{/each}
						</div>
					{:else}
						<p class={['summary__line', { 'summary__line--item': line.item }]} in:fade={motion()}>
							{line.text}{#if writing && i === lines.length - 1}<span class="summary__caret" aria-hidden="true"></span>{/if}
						</p>
					{/if}
				{/each}
				{#if !writing}
					<p class="summary__note" in:fade={motion()}>Пересказ нейросети, она может ошибаться</p>
				{/if}
			{/if}
		</div>
	</div>
</section>

<style>
	.summary {
		margin: 4px 0 20px;
		padding: 12px 16px 14px;
		border-radius: 12px;
		background: var(--color-blue-tint, #e8f3ff);
		color: var(--text-primary);
	}

	.summary__head {
		display: flex;
		align-items: center;
		gap: 8px;
		height: 32px;
	}

	.summary__icon {
		flex: none;
		fill: var(--color-blue, #3584e4);
		transition: transform 0.6s;
	}

	/* Пока ждём первые слова, искра медленно вращается */
	.summary--writing .summary__icon {
		animation: spin 2.4s linear infinite;
	}

	.summary__title {
		font-size: 15px;
		font-weight: 600;
		line-height: 22px;
	}

	.summary__state {
		color: var(--text-muted);
		font-size: 14px;
		line-height: 22px;
	}

	.summary__spacer {
		flex: 1;
	}

	/* Плоская круглая кнопка в духе libadwaita */
	.summary__button {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 32px;
		height: 32px;
		margin-right: -6px;
		border-radius: 50%;
		color: var(--text-muted);
		cursor: pointer;
		transition: background-color 0.15s, color 0.15s;
	}

	.summary__button + .summary__button {
		margin-left: -2px;
	}

	.summary__button svg {
		fill: none;
		stroke: currentColor;
		stroke-width: 1.6;
		stroke-linecap: round;
		stroke-linejoin: round;
	}

	@media (hover: hover) {
		.summary__button:hover {
			background: color-mix(in srgb, currentColor 10%, transparent);
			color: var(--text-primary);
		}
	}

	.summary__viewport {
		overflow: hidden;
		transition: height 0.3s cubic-bezier(0.2, 0, 0, 1);
	}

	.summary__content {
		padding-top: 6px;
		font-size: 16px;
		line-height: 24px;
	}

	.summary__line {
		margin: 0;
		overflow-wrap: break-word;
	}

	.summary__line + .summary__line {
		margin-top: 8px;
	}

	.summary__line--item {
		position: relative;
		padding-left: 18px;
	}

	.summary__line--item + .summary__line--item {
		margin-top: 4px;
	}

	.summary__line--item::before {
		content: '';
		position: absolute;
		top: 10px;
		left: 4px;
		width: 5px;
		height: 5px;
		border-radius: 50%;
		background: var(--color-blue, #3584e4);
	}

	/* Оценки по шкале одним блоком: метка, полоса, число; колонки общие, полосы встают ровно */
	.summary__scales {
		display: grid;
		grid-template-columns: auto minmax(60px, 1fr) auto;
		gap: 6px 10px;
		margin-top: 12px;
		padding: 10px 12px;
		border-radius: 10px;
		background: color-mix(in srgb, var(--scale-color) 10%, transparent);
		font-size: 13px;
		line-height: 18px;
	}

	.summary__scale {
		display: grid;
		grid-column: 1 / -1;
		grid-template-columns: subgrid;
		align-items: center;
		row-gap: 2px;
	}

	/* Главная оценка крупнее и отделена от составляющих */
	.summary__scale--main {
		font-size: 14px;
		line-height: 20px;
	}

	.summary__scale--main:not(:last-child) {
		padding-bottom: 8px;
		margin-bottom: 2px;
		border-bottom: 1px solid color-mix(in srgb, var(--scale-color) 20%, transparent);
	}

	.summary__scale--low {
		--scale-color: var(--color-positive, #2ec27e);
	}

	.summary__scale--mid {
		--scale-color: #e5a50a;
	}

	.summary__scale--high {
		--scale-color: #e66100;
	}

	.summary__scale--max {
		--scale-color: var(--color-negative, #c01c28);
	}

	.summary__scale-label {
		color: var(--text-muted);
	}

	.summary__scale--main .summary__scale-label {
		color: inherit;
		font-weight: 600;
	}

	.summary__scale-bar {
		height: 6px;
		border-radius: 3px;
		background: color-mix(in srgb, var(--scale-color) 20%, transparent);
		overflow: hidden;
	}

	.summary__scale-bar span {
		display: block;
		height: 100%;
		border-radius: inherit;
		background: var(--scale-color);
	}

	.summary__scale-value {
		color: var(--scale-color);
		font-weight: 600;
		font-variant-numeric: tabular-nums;
	}

	.summary__scale-text {
		grid-column: 1 / -1;
		color: var(--text-muted);
	}

	.summary__caret {
		display: inline-block;
		width: 2px;
		height: 1.1em;
		margin-left: 2px;
		vertical-align: -0.15em;
		background: var(--color-blue, #3584e4);
		animation: blink 1s steps(1) infinite;
	}

	.summary__note {
		margin: 10px 0 0;
		color: var(--text-muted);
		font-size: 13px;
		line-height: 18px;
	}

	.summary__error {
		margin: 0;
		color: var(--color-danger, #c01c28);
		font-size: 15px;
		line-height: 22px;
	}

	.summary__actions {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		margin-top: 10px;
	}

	.summary__pill {
		height: 32px;
		padding: 0 14px;
		border-radius: 16px;
		background: color-mix(in srgb, var(--color-blue, #3584e4) 14%, transparent);
		color: var(--color-blue, #3584e4);
		font-size: 14px;
		font-weight: 500;
		cursor: pointer;
	}

	/* Строки-заглушки с бегущим бликом */
	.summary__skeleton {
		display: grid;
		gap: 10px;
		padding: 6px 0 4px;
	}

	.summary__skeleton span {
		height: 12px;
		border-radius: 6px;
		background: linear-gradient(90deg, transparent 0%, color-mix(in srgb, var(--color-blue, #3584e4) 22%, transparent) 50%, transparent 100%) 0 0 / 200% 100%,
			color-mix(in srgb, var(--color-blue, #3584e4) 10%, transparent);
		animation: shimmer 1.4s linear infinite;
	}

	.summary__skeleton span:nth-child(2) {
		width: 86%;
	}

	.summary__skeleton span:nth-child(3) {
		width: 62%;
	}

	@keyframes shimmer {
		from {
			background-position: 100% 0, 0 0;
		}
		to {
			background-position: -100% 0, 0 0;
		}
	}

	@keyframes blink {
		50% {
			opacity: 0;
		}
	}

	@keyframes spin {
		to {
			transform: rotate(360deg);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.summary__icon,
		.summary__caret,
		.summary__skeleton span {
			animation: none !important;
		}

		.summary__viewport {
			transition: none;
		}
	}
</style>
