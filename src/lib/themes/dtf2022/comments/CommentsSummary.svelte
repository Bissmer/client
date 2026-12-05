<script lang="ts">
	import type { CommentTreeItem } from '$lib/api/types';
	import { cachedCommentsSummary, summarizeComments } from '$lib/intelligence';
	import { intelligence } from '$lib/storage/intelligence.svelte';
	import Summary from '../ui/Summary.svelte';

	/** Анализ обсуждения нейросетью у формы комментария: кнопка, по нажатию — карточка со сводкой загруженных комментариев */
	let { postId, sourceId, postTitle, comments }: { postId: number; sourceId: string; postTitle?: string; comments: CommentTreeItem[] } = $props();

	let open = $state(false);
	const post = $derived({ id: postId, sourceId, title: postTitle });
</script>

{#if intelligence.enabled && comments.length > 0}
	{#if open}
		<Summary
			label="Анализ обсуждения"
			cached={cachedCommentsSummary(post, comments)}
			summarize={(options) => summarizeComments(post, comments, options)}
			onclose={() => (open = false)}
		/>
	{:else}
		<button type="button" class="comments-summary" onclick={() => (open = true)}>
			<svg viewBox="0 0 20 20" width="16" height="16" fill="currentColor" aria-hidden="true">
				<path d="M10 1.5c.4 4.5 3.9 8.1 8.5 8.5-4.6.4-8.1 4-8.5 8.5-.4-4.5-3.9-8.1-8.5-8.5 4.6-.4 8.1-4 8.5-8.5z" />
			</svg>
			Анализ обсуждения
		</button>
	{/if}
{/if}

<style>
	.comments-summary {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		height: 32px;
		margin: 4px 0 14px;
		padding: 0 14px;
		border-radius: 16px;
		background: color-mix(in srgb, var(--color-blue, #3584e4) 14%, transparent);
		color: var(--color-blue, #3584e4);
		font-size: 14px;
		font-weight: 500;
		cursor: pointer;
	}
</style>
