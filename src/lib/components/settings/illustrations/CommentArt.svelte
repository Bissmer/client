<script lang="ts">
	import { icon, lines, type Values } from './parts.svelte';

	/* Комментарий крупно: подложка закрепа, заметка у имени и действия свайпа */
	let { kind, v }: { kind: 'pinnedBackground' | 'remarkView' | 'swipeColumn'; v: Values } = $props();

	/** Действия колонки свайпа: ответ, а под ним оценка тех же видов, что выбраны в «Оценках» */
	let actions = $derived(
		v.votes === 'rating'
			? ['v_reply', 'v_arrow_up', 'v_arrow_down']
			: v.votes === 'reactions'
				? ['v_reply', 'v_plus', 'v_plus']
				: ['v_reply', 'v_like', 'v_dislike']
	);
</script>

{#if kind === 'pinnedBackground'}
	<div class="mock mock--sheet mock--thread">
		<span class={['pinned', { 'pinned--tinted': v.pinnedBackground === true }]}>
			<span class="comment">
				<i class="ava"></i>
				<span class="comment__body">
					<span class="name"><i class="line line--name"></i><span class="pin">{@render icon('ui_pin')}</span></span>
					{@render lines([96, 62])}
				</span>
			</span>
		</span>
		<span class="comment comment--reply"><i class="ava"></i><span class="comment__body">{@render lines([30, 88, 54])}</span></span>
	</div>
{:else if kind === 'remarkView'}
	<div class="mock mock--sheet mock--remark">
		<span class="who">
			<i class="ava"></i>
			<b>Читатель</b>
			{#if v.remarkView !== 'off'}
				<span class={['remark', `remark--${v.remarkView}`]}>
					{#if v.remarkView !== 'plain'}<i class="remark__dot"></i>{/if}
					{#if v.remarkView !== 'dot'}<span>знаток</span>{/if}
				</span>
			{/if}
		</span>
		{@render lines([96, 82, 48])}
	</div>
{:else}
	<div class="mock mock--sheet mock--swipe">
		<span class="comment swiped"><i class="ava"></i><span class="comment__body">{@render lines([34, 96, 88, 60])}</span></span>
		<span class={['column', { 'column--drum': v.swipeColumn === 'drum' }]}>
			{#if v.swipeColumn === 'drum'}
				{#each [actions[2], actions[0], actions[1]] as name, i (i)}
					<span class={['action', { 'action--on': i === 1 }]}>{@render icon(name, name === 'v_like' || name === 'v_dislike')}</span>
				{/each}
			{:else}
				{#each actions as name, i (i)}
					<span class={['action', { 'action--on': i === 0 }]}>{@render icon(name, name === 'v_like' || name === 'v_dislike')}</span>
				{/each}
			{/if}
		</span>
	</div>
{/if}

<style>
	.mock--thread {
		gap: 4cqw;
		padding: 4cqw;
	}

	.pinned {
		padding: 3cqw;
		border-radius: 3cqw;
		transition: background-color var(--m-ease);
	}

	.pinned--tinted {
		/* Тот же цвет, что у темы, чуть плотнее: на картинке он должен читаться */
		background: color-mix(in srgb, var(--m-accent) 16%, transparent);
	}

	.name {
		display: flex;
		align-items: center;
		gap: 1.8cqw;
		height: 4cqw;
	}

	.name :global(.line--name) {
		width: 24cqw;
		height: 2.2cqw;
	}

	.pin {
		display: grid;
		color: var(--m-accent);
	}

	.pin :global(.ico) {
		width: 4cqw;
		height: 4cqw;
	}

	.comment--reply {
		padding-inline: 11cqw 3cqw;
	}

	/* --- Заметка у имени --- */

	.mock--remark {
		gap: 3.4cqw;
	}

	.who {
		display: flex;
		align-items: center;
		gap: 3cqw;
		height: 10cqw;
		margin-bottom: 1cqw;
		color: var(--st-text);
		font-size: 7cqw;
		white-space: nowrap;
	}

	.who :global(.ava) {
		width: 9cqw;
		height: 9cqw;
	}

	.remark {
		--c: #30a46c;
		display: inline-flex;
		align-items: center;
		gap: 2cqw;
		height: 8.6cqw;
		padding: 0 2.8cqw;
		border-radius: 99px;
		background: color-mix(in srgb, var(--c) 18%, transparent);
		font-size: 5.8cqw;
	}

	.remark__dot {
		width: 3.4cqw;
		height: 3.4cqw;
		border-radius: 50%;
		background: var(--c);
	}

	/* --- Свайп по комментарию --- */

	.mock--swipe {
		overflow: hidden;
		justify-content: center;
		aspect-ratio: 5 / 3;
	}

	/* Строки крупнее обычных: в строке списка на телефоне картинка всего сотня пикселей */
	.mock--swipe :global(.line) {
		height: 2.6cqw;
	}

	.mock--swipe :global(.ava) {
		width: 10cqw;
		height: 10cqw;
	}

	/* Комментарий уехал влево под пальцем, на освободившемся месте стоят действия */
	.swiped {
		margin-right: 20cqw;
		transform: translateX(-4cqw);
	}

	.column {
		position: absolute;
		top: 50%;
		right: 5cqw;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 3cqw;
		transform: translateY(-50%);
	}

	.action {
		display: grid;
		place-items: center;
		width: 13cqw;
		height: 13cqw;
		border-radius: 50%;
		background: var(--m-screen);
		box-shadow: 0 0 0 1px var(--m-ring);
	}

	.action--on {
		background: var(--m-accent);
		color: #fff;
	}

	.column--drum {
		gap: 2.4cqw;
	}

	.column--drum .action:not(.action--on) {
		width: 9cqw;
		height: 9cqw;
		opacity: 0.55;
	}

	.column--drum .action:not(.action--on) :global(.ico) {
		width: 5cqw;
		height: 5cqw;
	}

	.column--drum .action--on {
		width: 16cqw;
		height: 16cqw;
	}
</style>
