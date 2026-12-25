<script lang="ts">
	import { lines, type Values } from './parts.svelte';

	/* Переписка: сплошной список с аватарами или пузыри — свои справа, чужие слева */
	let { v }: { v: Values } = $props();
</script>

{#if v.messengerStyle === 'canon'}
	<div class="mock mock--sheet mock--chat">
		{#each [[88], [94, 58], [46]] as widths, i (i)}
			<span class="comment">
				<i class={['ava', i === 1 && 'ava--mine']}></i>
				<span class="comment__body"><i class="line line--name"></i>{@render lines(widths)}</span>
				<i class="time"></i>
			</span>
		{/each}
	</div>
{:else}
	<div class="mock mock--sheet mock--chat mock--bubbles">
		{#each [[78], [92, 56], [100], [60]] as widths, i (i)}
			<span class={['bubble', { 'bubble--mine': i === 1 || i === 3 }]} style:width="{[52, 62, 40, 46][i]}%">{@render lines(widths)}</span>
		{/each}
	</div>
{/if}

<style>
	/* Оба варианта одной высоты: плитки стоят рядом */
	.mock--chat {
		justify-content: center;
		aspect-ratio: 3 / 2;
		padding: 5cqw 6cqw;
	}

	.mock--chat :global(.line:not(.line--name)) {
		height: 2.2cqw;
	}

	.ava--mine {
		filter: hue-rotate(60deg);
	}

	.time {
		width: 7cqw;
		height: 2cqw;
		margin-top: 0.8cqw;
		border-radius: 1cqw;
		background: var(--m-line);
	}

	.mock--bubbles {
		gap: 2.4cqw;
	}

	.bubble {
		display: flex;
		flex-direction: column;
		gap: 1.8cqw;
		padding: 3.6cqw 4cqw;
		border-radius: 5cqw;
		background: var(--m-line);
		box-sizing: border-box;
	}

	.bubble--mine {
		align-self: flex-end;
		background: color-mix(in srgb, var(--m-accent) 24%, transparent);
	}
</style>
