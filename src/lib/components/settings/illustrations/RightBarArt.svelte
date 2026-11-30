<script lang="ts">
	import { card, lines, type Values } from './parts.svelte';

	let { v }: { v: Values } = $props();
</script>

<!-- Правый край окна: часть ленты и то, что стоит справа от неё -->
<div class={['mock', 'mock--rail', { 'mock--norail': v.rightBar === 'off' }]}>
	<div class="rail__feed">
		{@render card()}
		{@render card()}
	</div>
	{#if v.rightBar === 'widgets'}
		<div class="rail">
			<div class="card">
				<b class="rail__title">Топ блогов</b>
				{#each [74, 56, 66] as w, i (i)}
					<span class="card__head"><i class="ava ava--square"></i><i class="line" style:width="{w}%"></i></span>
				{/each}
			</div>
			<div class="card">
				<b class="rail__title">Популярное</b>
				{#each [0, 1] as i (i)}
					<span class="comment"><i class="ava"></i><span class="comment__body">{@render lines([54 - i * 12, 92 - i * 10])}</span></span>
				{/each}
			</div>
		</div>
	{:else if v.rightBar === 'live'}
		<div class="rail">
			<div class="card rail__live">
				<b class="rail__title">Комментарии</b>
				<span class="stream-window">
					<span class="stream">
						{#each { length: 6 }, i (i)}
							<span class="comment"><i class="ava"></i><span class="comment__body">{@render lines([46 + (i % 3) * 12, 96 - (i % 2) * 22])}</span></span>
						{/each}
					</span>
				</span>
			</div>
		</div>
	{/if}
</div>

<style>
	.mock--rail {
		position: relative;
		overflow: hidden;
		aspect-ratio: 4 / 3;
		border-radius: 3cqw;
		background: var(--m-screen);
		box-shadow: 0 0 0 1px var(--m-ring), 0 1cqw 4cqw rgb(0 0 0 / 0.1);
	}

	.mock--rail :global(.ava) {
		width: 5.6cqw;
		height: 5.6cqw;
	}

	.mock--rail .ava--square {
		border-radius: 1.4cqw;
	}

	.rail__feed :global(.card),
	.rail .card {
		gap: 2.2cqw;
		padding: 3.4cqw;
		border-radius: 2.4cqw;
	}

	.mock--rail :global(.line--title) {
		height: 2.2cqw;
	}

	.mock--rail :global(.dot) {
		width: 2.2cqw;
		height: 2.2cqw;
	}

	.rail__feed,
	.rail {
		position: absolute;
		top: 4cqw;
		display: flex;
		flex-direction: column;
		gap: 3cqw;
	}

	.rail__feed {
		left: -14cqw;
		width: 62cqw;
		transition: left var(--m-ease);
	}

	/* Без правой колонки лента встаёт посередине */
	.mock--norail .rail__feed {
		left: 19cqw;
	}

	.rail {
		bottom: 0;
		left: 52cqw;
		width: 44cqw;
	}

	.rail .card {
		flex: none;
		box-shadow: 0 0 0 0.7cqw color-mix(in srgb, var(--m-accent) 45%, transparent);
	}

	.stream .comment {
		flex: none;
		height: 5.6cqw;
	}

	.rail__title {
		color: var(--st-text);
		font-size: 4.4cqw;
		white-space: nowrap;
	}

	.rail .rail__live {
		flex: 1;
		overflow: hidden;
		border-radius: 2.4cqw 2.4cqw 0 0;
	}

	/* Окно ленты под заголовком: строки не наезжают на него */
	.stream-window {
		flex: 1;
		overflow: hidden;
	}

	.stream {
		display: flex;
		flex-direction: column;
		gap: 3.4cqw;
		animation: stream 7s linear infinite;
	}

	/* Сдвиг на три строки: дальше ряд повторяется, и круг замыкается без скачка */
	@keyframes stream {
		from {
			transform: translateY(-27cqw);
		}
		to {
			transform: translateY(0);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.stream {
			animation: none;
		}
	}
</style>
