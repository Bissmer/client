<script lang="ts">
	import { head, icon, lines, vote, type Values } from './parts.svelte';

	/* Картинки настроек поста: ширина медиа, список репостов и плавающая панель кнопок */
	let { kind, v }: { kind: 'postMediaWidth' | 'repostsView' | 'floatingActions'; v: Values } = $props();

	/** Где медиа сужено до колонки текста: на странице поста и в карточке ленты */
	let inset = $derived({ post: v.postMediaWidth === 'content' || v.postMediaWidth === 'everywhere', feed: v.postMediaWidth === 'everywhere' });
</script>

{#snippet mediaSheet(title: string, narrow: boolean)}
	<span class="media">
		<span class={['media__sheet', { 'media__sheet--inset': narrow }]}>
			<i class="line line--title" style:width="84%"></i>
			{@render lines([94])}
			<i class="pic"></i>
			{@render lines([97, 70])}
		</span>
		<span class="media__title">{title}</span>
	</span>
{/snippet}

{#if kind === 'postMediaWidth'}
	<div class="mock mock--media">
		{@render mediaSheet('в посте', inset.post)}
		{@render mediaSheet('в ленте', inset.feed)}
	</div>
{:else if kind === 'repostsView'}
	{#if v.repostsView === 'list'}
		<div class="mock mock--sheet">
			{@render head()}
			<i class="line line--title" style:width="84%"></i>
			{@render lines([96, 90, 66])}
			<span class="foot">
				<span class="foot__group">
					<span class="act">{@render icon('v_comments')}<b>24</b></span>
					<span class="act act--hl">{@render icon('v_repost')}<b>3</b></span>
				</span>
			</span>
			<span class="popover">
				{#each [52, 40, 64] as w, i (i)}
					<span class="card__head"><i class="ava"></i><i class="line" style:width="{w}%"></i></span>
				{/each}
			</span>
		</div>
	{:else}
		<div class="mock mock--stack">
			<span class="stack__title"><b>Репосты</b><i>3</i></span>
			{#each [0, 1] as i (i)}
				<div class="card">
					<span class="card__head"><i class="ava"></i><i class="line" style:width="{30 - i * 6}%"></i></span>
					<i class="line" style:width="{86 - i * 20}%"></i>
					<span class="quote">{@render head()}<i class="line line--title" style:width="70%"></i></span>
				</div>
			{/each}
		</div>
	{/if}
{:else}
	<div class={['mock', 'mock--view', { 'mock--on': v.floatingActions === true }]}>
		<div class="view__scroll">
			<div class="sheet">
				{@render head()}
				<i class="line line--h1" style:width="82%"></i>
				{@render lines([98, 94, 97, 60])}
				<i class="pic"></i>
				{@render lines([96, 99, 91, 95, 70, 97, 93, 98, 52])}
				<i class="pic"></i>
				{@render lines([95, 97, 88, 64])}
			</div>
		</div>
		<span class="dock">
			{#if v.votes === 'rating'}
				{@render vote(v, 'rating')}
			{:else if v.votes !== 'reactions'}
				{@render vote(v, 'like')}
			{/if}
			<span class="act">{@render icon('v_comments')}<b>24</b></span>
			<span class="act">{@render icon(v.votes === 'rating' ? 'v_share' : 'v_repost')}</span>
			<span class="act">{@render icon('v_bookmark')}</span>
			{#if v.votes !== 'rating' && v.votes !== 'reactions'}
				<i class="dock__sep"></i>
				{@render vote(v, 'dislike')}
			{/if}
		</span>
	</div>
{/if}

<style>
	/* --- Ширина медиа: тот же лист на странице поста и в ленте, рядом --- */

	.mock--media {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 4cqw;
	}

	.media {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 2.4cqw;
	}

	.media__sheet {
		--pad: 7cqw;
		display: flex;
		flex-direction: column;
		align-self: stretch;
		gap: 2.4cqw;
		padding: var(--pad);
		border-radius: 3.4cqw;
		background: var(--m-card);
		box-shadow: var(--m-shadow);
	}

	/* Высота картинки постоянная: от сужения меняется только ширина, а листы всех вариантов остаются одного размера */
	.media__sheet .pic {
		aspect-ratio: auto;
		height: 26cqw;
		margin-inline: calc(var(--pad) * -1);
		border-radius: 0;
		box-shadow: 0 0 0 0.6cqw color-mix(in srgb, var(--m-accent) 50%, transparent);
	}

	.media__sheet--inset .pic {
		margin-inline: 0;
		border-radius: 1.6cqw;
	}

	/* Подписи не мельче читаемого: в узкой плитке доля ширины дала бы 7px */
	.media__title {
		color: var(--st-text);
		font-size: clamp(11px, 7cqw, 15px);
		font-weight: 500;
		white-space: nowrap;
	}

	/* --- Репосты --- */

	.act--hl {
		margin: -1.6cqw -2.4cqw;
		padding: 1.6cqw 2.4cqw;
		background: var(--m-glow);
		color: var(--m-accent);
	}

	.popover {
		position: absolute;
		bottom: 3cqw;
		left: 30cqw;
		display: flex;
		flex-direction: column;
		gap: 2.6cqw;
		width: 42cqw;
		padding: 3.4cqw;
		border-radius: 3cqw;
		background: var(--m-card);
		box-shadow: 0 0 0 1px var(--m-ring), 0 2cqw 6cqw rgb(0 0 0 / 0.16);
	}

	.popover :global(.ava) {
		width: 5.4cqw;
		height: 5.4cqw;
	}

	.mock--stack {
		display: flex;
		flex-direction: column;
		gap: 3cqw;
	}

	.stack__title {
		display: flex;
		align-items: baseline;
		gap: 2cqw;
		padding-inline: 1cqw;
		color: var(--st-text);
		font-size: 5cqw;
	}

	.stack__title i {
		color: var(--st-muted);
	}

	.mock--stack .card {
		gap: 2.4cqw;
		padding: 4cqw;
		border-radius: 3.4cqw;
	}

	.mock--stack :global(.ava) {
		width: 5.4cqw;
		height: 5.4cqw;
	}

	/* Исходный пост репоста — вложенная карточка на подложке темнее самой записи */
	.quote {
		display: flex;
		flex-direction: column;
		gap: 2cqw;
		padding: 3cqw;
		border-radius: 2.4cqw;
		background: var(--m-quote);
	}

	.quote :global(.line--name) {
		width: 18cqw;
		height: 1.8cqw;
	}

	/* --- Длинный пост: панель внизу экрана --- */

	.mock--view {
		overflow: hidden;
		aspect-ratio: 16 / 7;
		border-radius: 1.6cqw 1.6cqw 0 0;
		background: var(--m-screen);
		box-shadow: 0 0 0 1px var(--m-ring), 0 1cqw 4cqw rgb(0 0 0 / 0.1);
	}

	.view__scroll {
		position: absolute;
		top: 3cqw;
		left: 22%;
		right: 22%;
		animation: read 9s ease-in-out infinite alternate;
	}

	.mock--view .sheet {
		display: flex;
		flex-direction: column;
		gap: 1.3cqw;
		padding: 3cqw;
		border-radius: 1.6cqw;
		background: var(--m-card);
		box-shadow: var(--m-shadow);
	}

	.mock--view .sheet :global(.pic) {
		margin-block: 0.6cqw;
	}

	.mock--view :global(.line) {
		height: 0.9cqw;
	}

	.mock--view :global(.line--h1) {
		height: 1.8cqw;
	}

	.mock--view :global(.ava) {
		width: 3cqw;
		height: 3cqw;
	}

	.mock--view :global(.line--name) {
		width: 10cqw;
		height: 1.1cqw;
	}

	@keyframes read {
		from {
			transform: translateY(0);
		}
		to {
			transform: translateY(-62%);
		}
	}

	.dock {
		position: absolute;
		bottom: 3cqw;
		left: 50%;
		display: flex;
		align-items: center;
		gap: 3cqw;
		padding: 1.4cqw 2.8cqw;
		border-radius: 99px;
		background: var(--m-card);
		font-size: 2cqw;
		box-shadow: 0 0 0 1px var(--m-ring), 0 1cqw 3cqw rgb(0 0 0 / 0.18), 0 0 0 0.5cqw color-mix(in srgb, var(--m-accent) 35%, transparent);
		opacity: 0;
		transform: translate(-50%, 160%);
		transition: transform var(--m-ease), opacity var(--m-ease);
	}

	.mock--on .dock {
		opacity: 1;
		transform: translate(-50%, 0);
	}

	.dock :global(.ico) {
		width: 3cqw;
		height: 3cqw;
	}

	.dock :global(.act),
	.dock :global(.vote) {
		gap: 0.8cqw;
	}

	.dock__sep {
		width: 1px;
		height: 3cqw;
		background: var(--m-ring);
	}

	@media (prefers-reduced-motion: reduce) {
		.view__scroll {
			animation: none;
		}
	}
</style>
