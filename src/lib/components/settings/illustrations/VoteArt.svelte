<script lang="ts">
	import { icon, lines, vote, type Values } from './parts.svelte';

	/*
	 * Оценки крупным планом: низ карточки поста с настоящим порядком кнопок. У каждого вида свой футер: лайки и дизлайк
	 * по краям, стрелки осени 2022 с «Поделиться» вместо репоста, реакции отдельным рядом над футером
	 */
	let { v }: { v: Values } = $props();

	let arrows = $derived(v.votes === 'rating');
	let arrowsLeft = $derived(arrows && v.arrowsSide === 'left');
</script>

<div class="mock mock--sheet mock--votes">
	<i class="line line--title" style:width="88%"></i>
	{@render lines([96, 62])}

	{#if v.votes === 'reactions'}
		<span class="hl">{@render vote(v, 'reactions')}</span>
	{/if}

	<span class={['foot', { 'foot--arrows-left': arrowsLeft }]}>
		<span class="foot__group">
			{#if v.votes !== 'rating' && v.votes !== 'reactions'}
				<span class="hl">{@render vote(v, 'like')}</span>
			{/if}
			<span class="act">{@render icon('v_comments')}<b>24</b></span>
			{#if arrows}
				<span class="act">{@render icon('v_bookmark')}</span>
				<span class="act">{@render icon('v_share')}</span>
			{:else}
				<span class="act">{@render icon('v_repost')}<b>3</b></span>
				<span class="act">{@render icon('v_bookmark')}</span>
			{/if}
		</span>
		{#if arrows}
			<span class="foot__end hl">{@render vote(v, 'rating')}</span>
		{:else if v.votes !== 'reactions'}
			<span class="foot__end hl">{@render vote(v, 'dislike')}</span>
		{/if}
	</span>
</div>

<style>
	.mock--votes {
		gap: 2.8cqw;
		padding: 6cqw 5cqw;
		font-size: 5.6cqw;
	}

	.mock--votes :global(.ico) {
		width: 7.6cqw;
		height: 7.6cqw;
	}

	.foot {
		justify-content: flex-start;
		margin-top: 2.4cqw;
	}

	.foot__group {
		gap: 4.6cqw;
	}

	/* Подсветка того, что меняет настройка: обводка вокруг оценок, не сдвигая соседей */
	.hl {
		display: inline-flex;
		align-self: flex-start;
		margin: -1.4cqw -1.8cqw;
		padding: 1.4cqw 1.8cqw;
		border-radius: 99px;
		background: var(--m-glow);
		box-shadow: 0 0 0 0.5cqw color-mix(in srgb, var(--m-accent) 45%, transparent);
	}

	.foot .hl {
		align-self: center;
	}

	.foot__end {
		margin-left: auto;
	}

	/* Стрелки слева стоят первым элементом футера */
	.foot--arrows-left .foot__end {
		order: -1;
		margin: 0;
	}

	.mock--votes > .hl {
		margin-top: 0.6cqw;
		border-radius: 8cqw;
	}
</style>
