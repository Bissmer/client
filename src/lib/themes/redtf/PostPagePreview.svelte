<script lang="ts">
	import type { ThemeComponents } from '../contract';
	import PostPage from '../dtf2022/post/PostPage.svelte';
	import { blueprintParts } from './blueprintParts';
	import { mediaFade } from './mediaFade';

	/* Образец страницы поста для визуального редактора: та же страница, что открывается из ленты, но без карточки автора */
	let { post }: ThemeComponents['PostPagePreview'] = $props();

	const VOTES = '.post-footer :is(.post-button--like, .post-button--dislike, .post-footer__rating, .post-reactions), .post-reactions';
	const parts = blueprintParts([
		// Ширина меняет всю страницу: обводка вокруг неё, мелкие части лежат поверх
		['contentWidth', ['.post-page']],
		['floatingContent', ['.post-page']],
		['postMediaWidth', ['.media-figure']],
		['repostsView', ['.post-footer .post-button--repost']],
		['votes', [VOTES]],
		['arrowsSide', ['.post-footer__rating']],
		['arrowsOrder', ['.post-footer__rating']],
		// Плавающая панель — те же кнопки под постом, только прилипшие к низу экрана
		['floatingActions', ['.post-page .post-footer']]
	]);
</script>

<div class="post-page-preview" {@attach parts} {@attach mediaFade}>
	<PostPage {post} authorCard={false} dock={false} />
</div>

<style>
	.post-page-preview {
		width: min(var(--content-width, 640px), calc(100vw - 32px));
		overflow: hidden;
		border-radius: 8px;
		background: var(--bg-card);
		color: var(--text-primary);
	}

	/* Поле страницы рассчитано на карточку автора под футером; без неё низ — как у карточки в ленте: 16px под кнопками */
	.post-page-preview :global(.post-page) {
		padding-bottom: 16px;
	}
</style>
