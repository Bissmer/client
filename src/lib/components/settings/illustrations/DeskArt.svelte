<script lang="ts" module>
	// Мини-экран изображает окно шириной 1920px: 1cqw = 19.2px
	const PX = 19.2;
	const LEFT = 200 / PX;
	const RIGHT = 320 / PX;
	const GUTTER = 24 / PX;
	const GAP = 50 / PX;
</script>

<script lang="ts">
	import { card, head, lines, type Values } from './parts.svelte';

	/* Окно на компьютере целиком: раскладка колонок, ширина контента и пост карточками */
	let { kind, v }: { kind: 'centeredLayout' | 'contentWidth' | 'floatingContent'; v: Values } = $props();

	let width = $derived(Number(v.contentWidth ?? 640) / PX);
	let cols = $derived.by(() => {
		if (v.centeredLayout === true) {
			// Как у темы: лента ровно посередине, зазоры до колонок не шире 50px и сжимаются, когда тесно
			const gap = Math.max(GUTTER, Math.min(GAP, (100 - width) / 2 - RIGHT));
			const feed = 50 - width / 2;
			return { left: feed - gap - LEFT, feed, right: feed + width + gap };
		}
		const left = GUTTER;
		const right = 100 - GUTTER - RIGHT;
		return { left, right, feed: (left + LEFT + right - width) / 2 };
	});
</script>

<div class={['mock', 'mock--desk', { 'mock--floating': v.floatingContent === true }]} data-hl={kind}>
	<div class="bar">
		<i class="bar__logo" style:left="{cols.left}cqw"></i>
		<i class="bar__search" style:left="{cols.feed}cqw" style:width="{width * 0.6}cqw"></i>
		<i class="bar__ava" style:left="{cols.right + RIGHT - 2.6}cqw"></i>
	</div>
	<div class="col col--side" style:left="{cols.left}cqw" style:width="{LEFT}cqw">
		{#each { length: 7 }, i (i)}
			<span class={['nav', { 'nav--on': i === 0 }]}><i class="dot"></i><i class="line"></i></span>
		{/each}
	</div>
	<div class="col col--feed" style:left="{cols.feed}cqw" style:width="{width}cqw">
		{#if kind === 'contentWidth'}
			<span class="dim"><b>{v.contentWidth}px</b></span>
		{/if}
		{#if kind === 'floatingContent'}
			<div class="sheet sheet--post">
				{@render head()}
				<i class="line line--h1" style:width="86%"></i>
				<i class="line line--h1" style:width="54%"></i>
				{@render lines([96, 92, 98, 64])}
				<i class="pic"></i>
			</div>
			<div class="sheet sheet--comments">
				{#each { length: 3 }, i (i)}
					<span class="comment"><i class="ava"></i><span class="comment__body">{@render lines([30, 90, 60])}</span></span>
				{/each}
			</div>
		{:else}
			{@render card()}
			{@render card()}
		{/if}
	</div>
	<div class="col col--side col--right" style:left="{cols.right}cqw" style:width="{RIGHT}cqw">
		<div class="card">
			<i class="line line--title" style:width="50%"></i>
			{#each { length: 4 }, i (i)}
				<span class="card__head"><i class="ava"></i><i class="line" style:width="{70 - i * 9}%"></i></span>
			{/each}
		</div>
	</div>
</div>

<style>
	.mock--desk {
		overflow: hidden;
		aspect-ratio: 16 / 7;
		border-radius: 1.6cqw 1.6cqw 0 0;
		background: var(--m-screen);
		box-shadow: 0 0 0 1px var(--m-ring), 0 1cqw 4cqw rgb(0 0 0 / 0.1);
	}

	.mock--desk :global(.ava) {
		width: 2.4cqw;
		height: 2.4cqw;
	}

	.mock--desk :global(.line) {
		height: 0.7cqw;
	}

	.mock--desk :global(.line--title) {
		height: 1.1cqw;
	}

	.mock--desk :global(.line--h1) {
		height: 1.5cqw;
	}

	.mock--desk :global(.line--name) {
		width: 9cqw;
		height: 0.9cqw;
	}

	.mock--desk :global(.dot) {
		width: 0.9cqw;
		height: 0.9cqw;
	}

	.mock--desk :global(.pic) {
		border-radius: 0.8cqw;
	}

	.mock--desk :global(.card) {
		gap: 1cqw;
		padding: 1.4cqw;
		border-radius: 1cqw;
	}

	.mock--desk :global(.card__head) {
		gap: 2.4cqw;
	}

	.mock--desk :global(.card__foot) {
		gap: 2cqw;
		padding-top: 0.2cqw;
	}

	.bar {
		position: absolute;
		inset: 0 0 auto;
		height: 4.4cqw;
		background: var(--m-card);
		box-shadow: 0 1px 0 var(--m-ring);
	}

	.bar > i,
	.col {
		position: absolute;
		transition: left var(--m-ease), width var(--m-ease);
	}

	.bar__logo {
		top: 1.4cqw;
		width: 6cqw;
		height: 1.6cqw;
		border-radius: 0.4cqw;
		background: var(--m-accent);
	}

	.bar__search {
		top: 1.1cqw;
		height: 2.2cqw;
		border-radius: 99px;
		background: var(--m-screen);
	}

	.bar__ava {
		top: 0.9cqw;
		width: 2.6cqw;
		height: 2.6cqw;
		border-radius: 50%;
		background: var(--m-line-strong);
	}

	.col {
		top: 5.8cqw;
		bottom: 0;
		display: flex;
		flex-direction: column;
		gap: 1.2cqw;
		border-radius: 1cqw;
		isolation: isolate;
	}

	.col--side {
		gap: 1.3cqw;
		padding: 0.6cqw;
	}

	.nav {
		display: flex;
		align-items: center;
		gap: 0.9cqw;
		padding: 0.6cqw 0.8cqw;
		border-radius: 0.8cqw;
	}

	.nav .line {
		flex: 1;
	}

	.nav--on {
		background: var(--m-card);
		box-shadow: 0 0 0 1px var(--m-ring);
	}

	.nav--on .dot {
		background: var(--m-accent);
	}

	.col--right {
		padding: 0;
	}

	/* Подсветка того, что меняет настройка */
	[data-hl='centeredLayout'] .col--side {
		background: var(--m-glow);
		box-shadow: 0 0 0 0.25cqw color-mix(in srgb, var(--m-accent) 45%, transparent);
	}

	[data-hl='contentWidth'] .col--feed {
		padding-top: 4.2cqw;
	}

	[data-hl='contentWidth'] .col--feed::before {
		content: '';
		position: absolute;
		z-index: -1;
		inset: -1.2cqw -0.6cqw 0;
		border-radius: 1.2cqw;
		background: var(--m-glow);
		box-shadow: inset 0 0 0 0.25cqw color-mix(in srgb, var(--m-accent) 45%, transparent);
	}

	/* Размерная линия над лентой: стрелки до краёв и ширина в подписи */
	.dim {
		position: absolute;
		top: 0;
		left: 0.8cqw;
		right: 0.8cqw;
		display: flex;
		justify-content: center;
		height: 3cqw;
		border-inline: 0.25cqw solid var(--m-accent);
	}

	.dim::before {
		content: '';
		position: absolute;
		top: 50%;
		left: 0;
		right: 0;
		height: 0.25cqw;
		background: var(--m-accent);
	}

	.dim b {
		position: relative;
		padding: 0.5cqw 1.6cqw;
		border-radius: 99px;
		background: var(--m-accent);
		color: #fff;
		font-size: 2cqw;
		font-variant-numeric: tabular-nums;
	}

	/* Пост одним листом от шапки или карточками с отступом */
	.sheet {
		display: flex;
		flex-direction: column;
		gap: 1.1cqw;
		padding: 2cqw;
		background: var(--m-card);
		transition: margin var(--m-ease), border-radius var(--m-ease), box-shadow var(--m-ease);
	}

	/* Сплошной лист начинается под чертой шапки: она в один пиксель и должна остаться видна */
	.sheet--post {
		margin-top: calc(1px - 1.4cqw);
	}

	.sheet--post :global(.pic) {
		margin-inline: -2cqw;
		border-radius: 0;
	}

	.sheet--comments {
		flex: 1;
		gap: 1.8cqw;
		margin-top: -1.2cqw;
		box-shadow: 0 -1px 0 var(--m-ring);
	}

	.sheet--comments .comment {
		gap: 1cqw;
	}

	.sheet--comments .comment__body {
		gap: 0.8cqw;
		padding-top: 0.3cqw;
	}

	.mock--floating .sheet--post {
		margin-top: 0.4cqw;
		border-radius: 1.4cqw;
		box-shadow: var(--m-shadow);
	}

	.mock--floating .sheet--comments {
		margin-top: 0.4cqw;
		border-radius: 1.4cqw 1.4cqw 0 0;
		box-shadow: var(--m-shadow);
	}

	[data-hl='floatingContent'].mock--floating .sheet {
		box-shadow: 0 0 0 0.25cqw color-mix(in srgb, var(--m-accent) 45%, transparent), var(--m-shadow);
	}
</style>
