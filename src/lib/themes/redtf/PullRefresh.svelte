<script lang="ts">
	import { providePuller, pullTween, THRESHOLD } from '$lib/pullRefresh';
	import { isOnTop } from '$lib/navigation';
	import Preloader from '../dtf2022/ui/Preloader.svelte';
	import { sidebar } from '../dtf2022/sidebar.svelte';
	import { themeSettings } from './themeSettings.svelte';

	/*
	 * Обновление жестом на смартфоне, тем же приёмом, что боковая панель (pushDrawer.ts): шапка стоит, страница уезжает вниз,
	 * а из глубины под ней поднимается подсказка. Отпустили за порогом — страница встаёт чуть ниже обычного, и в щели идёт
	 * загрузка; обновилось — щель закрывается. Страница и панель двигаются только transform: двигает композитор. Панель экрана стоит, щель открывается под ней.
	 */

	/** Масштаб подсказки в начале: она поднимается из глубины */
	const DEPTH = 0.9;
	/** Щель, в которой идёт загрузка */
	const LOADING = 56;

	let area = $state<HTMLElement>();
	let inner = $state<HTMLElement>();
	let loading = $state(false);
	let notificationsPull = $state(false);
	let pulling = $state(false);
	// Страница, которая уезжает. Берётся на старте: страницы пересоздаются
	let content: HTMLElement | null = null;
	// Панель видимого экрана лежит внутри страницы, но при жесте стоит на месте: её сдвиг гасится, а щель открывается под ней
	let bar: HTMLElement | null = null;
	let headerResize: ResizeObserver | undefined;

	function render(y: number, previous: number) {
		if (!area || !inner) return;
		if (!previous && y) {
			const body = isOnTop('notifications')
				? document.querySelector<HTMLElement>('[data-layer]:not([data-hidden]) .notifications-screen:not([data-leaving]) [data-notifications-body]')
				: null;
			notificationsPull = !!body;
			content = body ?? document.getElementById('content');
			bar = body ? null : document.querySelector<HTMLElement>('[data-layer]:not([data-hidden]) .screen-bar:not(.screen-bar--bare)');
			const header = body?.previousElementSibling;
			if (!bar?.offsetHeight) bar = null;
			area.style.visibility = 'visible';
			pulling = true;
			if (header) {
				// Щель едет со списком при прокрутке к началу, в том числе при повторном нажатии на вкладку.
				const gap = area;
				const placeGap = () => (gap.style.top = `${header.getBoundingClientRect().bottom + scrollY}px`);
				Object.assign(gap.style, { bottom: 'auto', zIndex: '3' });
				placeGap();
				// Кнопка «Пометить все» может появиться или исчезнуть во время обновления.
				headerResize = new ResizeObserver(placeGap);
				headerResize.observe(header);
			} else if (bar) {
				// Щель — слой над страницей между низом панели и верхом страницы: под ним скрыто место, где панель стояла в потоке
				Object.assign(area.style, { top: `${Math.round(bar.getBoundingClientRect().bottom)}px`, bottom: 'auto', zIndex: '3' });
				bar.style.transition = 'none';
			}
			// Страница ложится поверх щели своим фоном, без тени: граница — только разница фонов
			if (content && !body) Object.assign(content.style, { position: 'relative', zIndex: '2', background: 'var(--bg-main)', willChange: 'transform' });
		}
		if (!y) return clear();
		if (content) content.style.transform = `translate3d(0, ${y}px, 0)`;
		if (bar) bar.style.transform = `translate3d(0, ${-y}px, 0)`;
		if (bar || notificationsPull) area.style.height = `${y}px`;
		// Подсказка стоит посередине щели и выходит из глубины к порогу; загрузка — к своей щели
		const q = Math.min(1, y / (loading ? LOADING : THRESHOLD));
		// Чем дальше тянут, тем гуще метель
		area.style.setProperty('--density', `${q}`);
		inner.style.transform = `translate3d(0, ${y / 2}px, 0) scale(${DEPTH + (1 - DEPTH) * q})`;
		inner.style.opacity = `${Math.max(0, q * 1.5 - 0.5)}`;
	}

	function clear() {
		headerResize?.disconnect();
		headerResize = undefined;
		if (content) Object.assign(content.style, { position: '', zIndex: '', background: '', willChange: '', transform: '' });
		if (bar) Object.assign(bar.style, { transform: '', transition: '' });
		if (area) Object.assign(area.style, { visibility: '', top: '', bottom: '', zIndex: '', height: '' });
		bar = null;
		if (inner) inner.style.transform = inner.style.opacity = '';
		content = null;
		loading = false;
		pulling = false;
		notificationsPull = false;
	}

	$effect(() => {
		const tween = pullTween(render);
		const stop = providePuller({
			// В покое страницу может двигать боковая панель: тогда её сдвиг не наш. Посреди закрытия палец подхватывает страницу
			grab: () => (loading || sidebar.open || (!tween.y && document.getElementById('content')?.style.transform) ? undefined : tween.y),
			drag: (y) => tween.set(y),
			hold() {
				loading = true;
				tween.to(LOADING);
			},
			close: () => tween.to(0)
		});
		return () => {
			stop();
			tween.reset();
			clear();
		};
	});
</script>

<div class={['pull', { 'pull--notifications': notificationsPull }]} hidden={notificationsPull && !isOnTop('notifications')} bind:this={area} aria-hidden="true">
	{#if pulling && themeSettings.season}
		{#await import('./season/Snow.svelte') then { default: Snow }}<Snow wind />{/await}
	{/if}
	<div class="pull__inner" bind:this={inner}>
		<span class={['pull__hint', { 'pull__hint--hidden': loading }]}>Отпустите, чтобы перезагрузить</span>
		{#if loading}
			<span class="pull__loader"><Preloader /></span>
		{/if}
	</div>
</div>

<style>
	/* Глубина под страницей: тот же плоский фон, что у боковой панели на смартфоне */
	.pull {
		position: fixed;
		top: var(--header-height);
		left: 0;
		right: 0;
		bottom: 0;
		z-index: 1;
		visibility: hidden;
		background: var(--bg-sidebar-deep);
		pointer-events: none;
	}

	.pull--notifications {
		position: absolute;
	}

	.pull[hidden] {
		display: none;
	}

	/* Нулевой высоты: всё, что внутри, стоит по центру линии, которую сдвиг ставит посередине щели */
	.pull__inner {
		position: absolute;
		top: 0;
		left: 0;
		right: 0;
		height: 0;
		display: flex;
		align-items: center;
		justify-content: center;
	}

	.pull__hint,
	.pull__loader {
		position: absolute;
	}

	.pull__hint {
		font-size: 15px;
		line-height: 20px;
		color: var(--text-secondary);
		white-space: nowrap;
		transition: opacity 0.2s ease;
	}

	.pull__hint--hidden {
		opacity: 0;
	}

	.pull__loader {
		display: flex;
		animation: pull-loader-in 0.25s ease backwards;
	}

	@keyframes pull-loader-in {
		from {
			opacity: 0;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.pull__hint,
		.pull__loader {
			transition: none;
			animation: none;
		}
	}
</style>
