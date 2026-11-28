<script lang="ts">
	import type { ThemeComponents } from '../contract';
	import CommentItem from '../dtf2022/comments/CommentItem.svelte';
	import { flattenComments } from '../dtf2022/comments/flatten';
	import { blueprintParts } from './blueprintParts';

	/*
	 * Образец ветки для визуального редактора настроек: те же строки, что в посте, но без действий.
	 * Части помечаются data-blueprint заново при каждой перестройке (blueprintParts): настройка может убрать элемент или переставить его
	 */
	let { comments }: ThemeComponents['CommentPreview'] = $props();

	let rows = $derived(flattenComments(comments, 8));

	const ROOT = '[data-depth="0"]';
	const REPLY = '[data-depth="1"]';

	// Стрелки справа лежат в обёртке нулевой высоты (так они поднимаются в строку автора), поэтому метим сам блок стрелок
	const VOTES = `${ROOT} :is(.comment-item__vote .vote, .post-reactions, .post-button--like, .post-button--dislike)`;
	const parts = blueprintParts([
		['votes', [VOTES]],
		['arrowsSide', [`${ROOT} .comment-item__vote .vote`]],
		['arrowsOrder', [`${ROOT} .comment-item__vote .vote`]],
		// Плюс своему комментарию ставится в тех же оценках
		['autoUpvoteComments', [VOTES]],
		// Свайп сдвигает строку комментария целиком
		['swipeColumn', [`${ROOT} .comment-item__content`, ROOT]],
		['clientBadges', [`${ROOT} .comment-item__badge`, `${ROOT} .comment-item__author`]],
		['mobileBadgesPosition', [`${REPLY} :is(.comment-item__time-badge, .comment-item__badge--android)`, `${REPLY} .comment-item__time`]],
		['plusBadges', [`${REPLY} .comment-item__plus`]],
		['animatedAvatars', [`${REPLY} .comment-item__avatar`]],
		['remarkView', [`${REPLY} .remark`, `${REPLY} .comment-item__author`]]
	]);

	const noop = () => {};
</script>

{#snippet editor(_below: boolean)}{/snippet}

<div class="comment-preview" {@attach parts}>
	{#each rows as row (row.key)}
		<CommentItem
			{row}
			canReply
			onreply={noop}
			onedit={noop}
			onlinehover={noop}
			onlineclick={noop}
			onexpand={noop}
			{editor}
		/>
	{/each}
</div>

<style>
	.comment-preview {
		width: min(var(--inner-content-width, 600px), calc(100vw - 32px));
		padding: 20px 20px 8px;
		border-radius: 8px;
		background: var(--bg-card);
		color: var(--text-primary);
		box-sizing: border-box;
	}
</style>
