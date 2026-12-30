<script lang="ts">
	import type { ThemeComponents } from '../contract';
	import Header from '../dtf2022/Header.svelte';
	import PostCard from '../dtf2022/post/PostCard.svelte';
	import { blueprintParts } from './blueprintParts';
	import { mediaFade } from './mediaFade';
	import ScreenBar from './ScreenBar.svelte';
	import { themeSettings } from './themeSettings.svelte';

	/*
	 * Образец шапки для визуального редактора: общая шапка и панель экрана ленты (какая из них видна, решает тема
	 * по виду панели на телефоне), под ними лента, уехавшая под шапку, — на ней видно размытие.
	 * Ширина — как у окна: раскладка шапки зависит от ширины экрана, а не от образца.
	 * Сценарий прокрутки (карточка скрытия панели или заголовка поста выбрана): лента под панелью уезжает вверх и
	 * возвращается, панель по настройке прячется на это время, а у экрана поста в ней проявляется заголовок
	 */
	let { post, focus }: ThemeComponents['HeaderPreview'] = $props();

	let scroll = $derived(focus === 'hideTopBarOnScroll' || focus === 'postTitleInBar');

	const BAR = '.screen-bar .surface';
	const parts = blueprintParts([
		['mobileTopBar', [BAR, '.header']],
		['searchBarMode', ['.header-search-toggle', '.header-search']],
		// Кнопка, переехавшая в левый сайдбар, была бы под меню и логотипом
		['createButtonPos', ['.header-create', '.header-left']],
		['messengerPos', ['.header-messenger', '.header-left', '.header-profile']],
		['avatarOpensMenu', ['.header-profile', '.header-user']],
		['headerBlur', [BAR, '.header']],
		['postTitleInBar', [`${BAR} .title--shown`, BAR]],
		['hideTopBarOnScroll', [BAR]]
	]);
</script>

<div
	class={['header-preview', { 'header-preview--scroll': scroll, 'header-preview--hides': scroll && themeSettings.hideTopBarOnScroll }]}
	{@attach parts}
	{@attach mediaFade}
>
	<div class="header-preview__bars">
		<Header />
		{#if focus === 'postTitleInBar'}
			<ScreenBar screen="post" {post} titleShown />
		{:else}
			<ScreenBar screen="feed" />
		{/if}
	</div>
	<div class="header-preview__feed" aria-hidden="true">
		<PostCard {post} subscribe={false} />
	</div>
</div>

<style>
	/* Шапка и лента лежат в одной ячейке: шапка поверх верха ленты, как при прокрутке */
	.header-preview {
		display: grid;
		width: min(100vw, 1600px);
		overflow: hidden;
		border-radius: 8px;
		background: var(--bg-main);
		color: var(--text-primary);
	}

	/* На телефоне образец стоит в окне редактора с полями */
	@media (max-width: 719px) {
		.header-preview {
			width: calc(100vw - 32px);
		}
	}

	.header-preview > * {
		grid-area: 1 / 1;
	}

	.header-preview__bars {
		z-index: 1;
		align-self: start;
	}

	/* Видна полоса ленты: под шапкой карточка уходит на 40px, ниже ещё 70px; низ растворяется */
	.header-preview__feed {
		justify-self: center;
		width: min(var(--content-width, 640px), 100%);
		height: calc(var(--header-height, 60px) + var(--screen-bar-height, 0px) + 110px);
		overflow: hidden;
		mask-image: linear-gradient(to bottom, #000 70%, transparent);
	}

	.header-preview__feed :global(.feed-item) {
		margin-top: calc(var(--header-height, 60px) + var(--screen-bar-height, 0px) - 40px);
	}

	/* Сценарий прокрутки: лента уезжает вверх, стоит и возвращается. Панель прячется, пока листают вниз, и выезжает
	   с прокруткой вверх; заголовок поста проявляется, когда заголовок в ленте ушёл под панель */
	.header-preview--scroll .header-preview__feed :global(.feed-item) {
		animation: previewScroll 4.8s cubic-bezier(0.45, 0, 0.55, 1) infinite;
	}

	.header-preview--hides :global(.screen-bar) {
		animation: previewBarHide 4.8s cubic-bezier(0.165, 0.84, 0.44, 1) infinite;
	}

	.header-preview--scroll :global(.screen-bar .title--shown) {
		animation: previewTitle 4.8s ease infinite;
	}

	@keyframes previewScroll {
		0%,
		12% {
			transform: translateY(0);
		}
		45%,
		62% {
			transform: translateY(-110px);
		}
		92%,
		100% {
			transform: translateY(0);
		}
	}

	@keyframes previewBarHide {
		0%,
		14% {
			transform: translateY(0);
		}
		24%,
		62% {
			transform: translateY(-100%);
		}
		72%,
		100% {
			transform: translateY(0);
		}
	}

	@keyframes previewTitle {
		0%,
		28% {
			opacity: 0;
		}
		38%,
		70% {
			opacity: 1;
		}
		84%,
		100% {
			opacity: 0;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.header-preview--scroll .header-preview__feed :global(.feed-item),
		.header-preview--hides :global(.screen-bar),
		.header-preview--scroll :global(.screen-bar .title--shown) {
			animation: none;
		}
	}
</style>
