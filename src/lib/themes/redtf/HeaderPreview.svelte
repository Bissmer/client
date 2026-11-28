<script lang="ts">
	import type { ThemeComponents } from '../contract';
	import Header from '../dtf2022/Header.svelte';
	import PostCard from '../dtf2022/post/PostCard.svelte';
	import { blueprintParts } from './blueprintParts';
	import { mediaFade } from './mediaFade';
	import ScreenBar from './ScreenBar.svelte';

	/*
	 * Образец шапки для визуального редактора: общая шапка и панель экрана ленты (какая из них видна, решает тема
	 * по виду панели на телефоне), под ними лента, уехавшая под шапку, — на ней видно размытие.
	 * Ширина — как у окна: раскладка шапки зависит от ширины экрана, а не от образца
	 */
	let { post }: ThemeComponents['HeaderPreview'] = $props();

	const BAR = '.screen-bar .surface';
	const parts = blueprintParts([
		['mobileTopBar', [BAR, '.header']],
		['searchBarMode', ['.header-search-toggle', '.header-search']],
		// Кнопка, переехавшая в левый сайдбар, была бы под меню и логотипом
		['createButtonPos', ['.header-create', '.header-left']],
		['avatarOpensMenu', ['.header-profile', '.header-user']],
		['headerBlur', [BAR, '.header']],
		['postTitleInBar', [`${BAR} .title--shown`, BAR]],
		['hideTopBarOnScroll', [BAR]]
	]);
</script>

<div class="header-preview" {@attach parts} {@attach mediaFade}>
	<div class="header-preview__bars">
		<Header />
		<ScreenBar screen="feed" />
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
</style>
