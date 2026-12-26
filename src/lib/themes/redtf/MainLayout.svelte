<script lang="ts">
	import type { Snippet } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import SidebarLeft from './SidebarLeft.svelte';
	import PullRefresh from './PullRefresh.svelte';
	import PullPill from '$lib/components/PullPill.svelte';
	import { MOBILE_BREAKPOINT } from '$lib/themes/types';
	import MobileBar from '../dtf2022/MobileBar.svelte';
	import MessengerWindow from '../dtf2022/MessengerWindow.svelte';
	import { sidebar } from '../dtf2022/sidebar.svelte';
	import Toasts from '../dtf2022/ui/Toasts.svelte';
	import RemarkEditor from '../dtf2022/ui/RemarkEditor.svelte';
	import { remarkEditor } from '../dtf2022/actions.svelte';
	import { mediaFade } from './mediaFade';
	import { themeSettings } from './themeSettings.svelte';

	let { children }: { children?: Snippet } = $props();

	// Жест обновления на смартфоне двигает страницу, на большом сенсорном экране вытягивает таблетку
	const phone = new MediaQuery(`max-width: ${MOBILE_BREAKPOINT}px`);

	// Правой колонке есть место только от 1400px; на узком окне её код, запросы и сокет не нужны
	const wide = new MediaQuery('min-width: 1400px');
	let rightBar = $derived(wide.current ? themeSettings.rightBar : undefined);

	// Сезон читает CSS темы (иней на картинках); до загрузки приложения атрибут ставит ранний скрипт (bootstrap.ts)
	$effect(() => {
		const { dataset } = document.documentElement;
		if (themeSettings.season) dataset.season = themeSettings.season;
		return () => delete dataset.season;
	});

	// Ширину колонки читают и каркас, и шапка (theme.css), а шапка стоит вне каркаса
	$effect(() => {
		if (!rightBar) return;
		document.documentElement.toggleAttribute('data-right-bar', true);
		return () => document.documentElement.removeAttribute('data-right-bar');
	});
</script>

<div class={['layout', { 'layout--no-left': sidebar.collapsed }]}>
	<SidebarLeft />

	<main class="page-content" id="content" {@attach mediaFade}>
		{@render children?.()}
	</main>

	{#if rightBar}
		{#await import('./rightbar/RightBar.svelte') then { default: RightBar }}
			<RightBar {...rightBar} />
		{/await}
	{/if}
</div>

{#if phone.current}
	<PullRefresh />
{:else}
	<PullPill />
{/if}

<MobileBar />

<MessengerWindow />

<Toasts />

{#if themeSettings.season === 'newyear'}
	{#await import('./season/Midnight.svelte') then { default: Midnight }}<Midnight />{/await}
{/if}

{#if remarkEditor.target}
	{#key remarkEditor.target}
		<RemarkEditor user={remarkEditor.target} />
	{/key}
{/if}

<style>
	/*
	 * Раскладка: область контента между левым сайдбаром и краем окна, в ней колонка шириной --content-width по центру.
	 * Поля области (--page-gutter) заданы в theme.css; колонка у́же области на эти поля, а не вылезает за них.
	 * minmax(0, 1fr) и min-width: 0 не дают широкому содержимому растянуть саму область.
	 */
	.layout {
		display: grid;
		grid-template-columns: var(--sidebar-left-width) minmax(0, 1fr);
		/* Каркас стоит под шапкой: без её высоты короткая страница прокручивалась бы на высоту шапки */
		min-height: calc(100vh - var(--header-height));
		transition: grid-template-columns 0.3s cubic-bezier(0.165, 0.84, 0.44, 1);
	}

	/* Хватает места: справа резервируем столько же, сколько слева, и контент встаёт по центру окна */
	@media (min-width: 1400px) {
		.layout {
			grid-template-columns: var(--sidebar-left-width) minmax(0, 1fr) var(--side-right-width, var(--sidebar-left-width));
		}
	}


	.layout > :global(.sidebar-left) {
		grid-column: 1;
	}

	.layout > :global(.right-bar) {
		grid-column: 3;
	}

	.page-content {
		grid-column: 2;
		display: flex;
		align-items: center;
		flex-direction: column;
		min-width: 0;
		padding-inline: var(--page-gutter);
	}

	/* Левую колонку свернули бургером: плавно сжимаем боковые колонки до 0px */
	.layout.layout--no-left {
		grid-template-columns: 0px minmax(0, 1fr);
	}

	@media (min-width: 1400px) {
		.layout.layout--no-left {
			grid-template-columns: 0px minmax(0, 1fr) var(--side-right-width, 0px);
		}
	}

	/* Раскладка по центру (колонки и порог — в theme.css): боковые колонки прижаты к ленте, поля ленты — колонки-зазоры
	   между ними. Свёрнутый сайдбар места не освобождает, лента остаётся посередине */
	@media (min-width: 1180px) {
		:global(:root[data-centered-layout]) .layout,
		:global(:root[data-centered-layout]) .layout.layout--no-left {
			grid-template-columns: var(--centered-columns);
		}

		:global(:root[data-centered-layout]) .layout > :global(.sidebar-left) {
			justify-self: end;
		}

		:global(:root[data-centered-layout]) .page-content {
			grid-column: 3;
			padding-inline: 0;
		}

		:global(:root[data-centered-layout]) .layout > :global(.right-bar) {
			grid-column: 5;
			justify-self: start;
			width: var(--side-right-width);
			/* Виджеты по центру колонки, как у DTF: от ленты они дальше зазора на столько же, на сколько пункты сайдбара */
			padding-inline: 10px;
		}
	}

	@media (max-width: 859px) {
		.layout {
			display: flex;
			justify-content: center;
			transition: none;
		}

		.page-content {
			width: 100%;
		}
	}

	@media (max-width: 719px) {
		/* Иначе низ страницы прячется под фиксированной мобильной строкой */
		.page-content {
			padding-bottom: var(--mobile-bar-height);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.layout {
			transition: none;
		}
	}
</style>
