<script lang="ts">
	import type { Attachment } from 'svelte/attachments';
	import type { CommentTreeItem } from '$lib/api/types';
	import { reducedMotion } from '$lib/motion';
	import { settings } from '$lib/storage/settings.svelte';
	import type { ThemeComponents } from '../contract';
	import CommentItem from '../dtf2022/comments/CommentItem.svelte';
	import { flattenComments } from '../dtf2022/comments/flatten';
	import { blueprintParts } from './blueprintParts';
	import { ARM, DETENT } from './comments/commentSwipe';
	import SwipeColumn, { swipeColumnActions } from './comments/SwipeColumn.svelte';

	/*
	 * Образец ветки для визуального редактора настроек: те же строки, что в посте, но без действий.
	 * Части помечаются data-blueprint заново при каждой перестройке (blueprintParts): настройка может убрать элемент или переставить его.
	 * Сценарии выбранной карточки: у свайпа первый комментарий сдвинут, как под пальцем, а выделение ходит по колонке действий;
	 * у голоса за себя на первом (своём) комментарии стоит плюс, если настройка включена
	 */
	let { comments, focus }: ThemeComponents['CommentPreview'] = $props();

	let swiping = $derived(focus === 'swipeColumn');
	let upvoted = $derived(focus === 'autoUpvoteComments' && settings.value.autoUpvoteComments);

	/** Свой плюс первому комментарию: реакция «за» и счётчик на единицу больше */
	function withUpvote([root, ...rest]: CommentTreeItem[]): CommentTreeItem[] {
		if (!root?.reactions) return [root, ...rest];
		const counters = root.reactions.counters.map((each, i) => (i === 0 ? { ...each, count: each.count + 1 } : each));
		return [{ ...root, reactions: { counters, reactionId: counters[0]?.id ?? 0 } }, ...rest];
	}

	let rows = $derived(flattenComments(upvoted ? withUpvote(comments) : comments, 8));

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
		// Подложка рисуется только у закреплённого: метим значок закрепа, он виден при любом значении
		['pinnedBackground', [`${ROOT} .comment-item__pin`]],
		['clientBadges', [`${ROOT} .comment-item__badge`, `${ROOT} .comment-item__author`]],
		['mobileBadgesPosition', [`${REPLY} :is(.comment-item__time-badge, .comment-item__badge--android)`, `${REPLY} .comment-item__time`]],
		['plusBadges', [`${REPLY} .comment-item__plus`]],
		['animatedAvatars', [`${REPLY} .comment-item__avatar`]],
		['remarkView', [`${REPLY} .remark`, `${REPLY} .comment-item__author`]]
	]);

	// Колонка свайпа: ответ на высоте середины первого комментария, выделение ходит вниз до последнего действия и обратно
	let actions = $derived(swipeColumnActions());
	let armed = $state(false);
	let slot = $state(0);

	const swipeScene: Attachment<HTMLElement> = (layer) => {
		const box = layer.parentElement!;
		const content = box.querySelector<HTMLElement>(`${ROOT} .comment-item__content`);
		const scale = box.getBoundingClientRect().width / (box.offsetWidth || 1) || 1;
		if (content) {
			const c = content.getBoundingClientRect();
			layer.style.setProperty('--swipe-y', `${(c.top - box.getBoundingClientRect().top + c.height / 2) / scale}px`);
		}
		armed = false;
		slot = 0;
		if (reducedMotion()) {
			armed = true;
			return;
		}
		let step = 0;
		const timer = setInterval(() => {
			const last = actions.length - 1;
			step = (step + 1) % (2 * last + 1);
			armed = true;
			slot = step <= last ? step : 2 * last - step + 1;
		}, 900);
		return () => clearInterval(timer);
	};

	const noop = () => {};
</script>

{#snippet editor(_below: boolean)}{/snippet}

<div class={['comment-preview', { 'comment-preview--swipe': swiping, 'comment-preview--armed': swiping && armed }]} style:--swipe-shift="{ARM}px" style:--swipe-detent="{DETENT}px" {@attach parts}>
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
	{#if swiping}
		<div class="comment-preview__swipe" aria-hidden="true" {@attach swipeScene}>
			<SwipeColumn {actions} {armed} {slot} />
		</div>
	{/if}
</div>

<style>
	.comment-preview {
		position: relative;
		width: min(var(--inner-content-width, 600px), calc(100vw - 32px));
		padding: 20px 20px 8px;
		overflow: hidden;
		border-radius: 8px;
		background: var(--bg-card);
		color: var(--text-primary);
		box-sizing: border-box;
	}

	/* Первый комментарий уехал влево до порога; пока действие готово, он ещё на перескок дальше, как под пальцем */
	.comment-preview :global(:is([data-depth='0'] .comment-item__content)) {
		transition: transform 0.26s cubic-bezier(0.34, 1.56, 0.64, 1);
	}

	.comment-preview--swipe :global([data-depth='0'] .comment-item__content) {
		transform: translateX(calc(-1 * var(--swipe-shift)));
	}

	.comment-preview--armed :global([data-depth='0'] .comment-item__content) {
		transform: translateX(calc(-1 * (var(--swipe-shift) + var(--swipe-detent))));
	}

	.comment-preview__swipe {
		--swipe: 1;
		position: absolute;
		inset: 0;
		pointer-events: none;
	}
</style>
