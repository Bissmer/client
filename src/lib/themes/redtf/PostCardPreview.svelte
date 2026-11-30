<script lang="ts">
	import type { ThemeComponents } from '../contract';
	import PostCard from '../dtf2022/post/PostCard.svelte';
	import { blueprintParts } from './blueprintParts';
	import { mediaFade } from './mediaFade';

	/* Образец карточки поста в ленте для визуального редактора: та же карточка, что в ленте, без кнопки подписки */
	let { post }: ThemeComponents['PostCardPreview'] = $props();

	const VOTES = '.post-footer :is(.post-button--like, .post-button--dislike, .post-footer__rating), .post-reactions';
	const parts = blueprintParts([
		// Ширина меняет всю карточку: обводка вокруг неё, мелкие части лежат поверх
		['contentWidth', ['.post-card']],
		['plusBadges', ['.post-header__badge']],
		['remarkView', ['.post-header .remark', '.post-header-author__name']],
		['postMediaWidth', ['.media-figure', '.post-block--media .media-frame']],
		['feedMediaClick', ['.post-content .media-figure', '.post-content']],
		['repostsView', ['.post-footer .post-button--repost']],
		['votes', [VOTES]],
		['arrowsSide', ['.post-footer__rating']],
		['arrowsOrder', ['.post-footer__rating']]
	]);
</script>

<div class="post-card-preview" {@attach parts} {@attach mediaFade}>
	<PostCard {post} subscribe={false} />
</div>

<style>
	.post-card-preview {
		width: min(var(--content-width, 640px), calc(100vw - 32px));
		overflow: hidden;
		border-radius: 8px;
		background: var(--bg-card);
		color: var(--text-primary);
	}

	/* Отступ между карточками ленты образцу не нужен */
	.post-card-preview :global(.feed-item) {
		margin: 0;
	}
</style>
