<script lang="ts">
	import type { CommentTreeItem } from '$lib/api/types';
	import { cachedCommentsSummary, hasRestoredComments, summarizeComments } from '$lib/intelligence';
	import { intelligence } from '$lib/storage/intelligence.svelte';
	import { settings } from '$lib/storage/settings.svelte';
	import Summary from '../ui/Summary.svelte';

	/**
	 * Кнопки у формы комментария: анализ обсуждения нейросетью (по нажатию — карточка со сводкой загруженных комментариев)
	 * с переключателем «учитывать удалённые» (есть, только если среди загруженных есть восстановленные из архива)
	 * и скрытие списка комментариев. Скрытие — общая настройка `hideComments`, её читает список темы
	 */
	let { postId, sourceId, postTitle, comments }: { postId: number; sourceId: string; postTitle?: string; comments: CommentTreeItem[] } = $props();

	let open = $state(false);
	const post = $derived({ id: postId, sourceId, title: postTitle });
	let canAnalyze = $derived(intelligence.enabled && comments.length > 0);
	let hidden = $derived(settings.value.hideComments);
	let canDeleted = $derived(canAnalyze && hasRestoredComments(comments));
	let deleted = $derived(canDeleted && settings.value.analyzeDeletedComments);
</script>

<div class="comments-bar">
	{#if canAnalyze && !open}
		<button type="button" class="comments-bar__pill comments-bar__pill--accent" onclick={() => (open = true)}>
			<svg viewBox="0 0 20 20" width="16" height="16" fill="currentColor" aria-hidden="true">
				<path d="M10 1.5c.4 4.5 3.9 8.1 8.5 8.5-4.6.4-8.1 4-8.5 8.5-.4-4.5-3.9-8.1-8.5-8.5 4.6-.4 8.1-4 8.5-8.5z" />
			</svg>
			Анализ обсуждения
		</button>
	{/if}
	{#if canDeleted}
		<!-- Кнопка, а не флажок: app.css снимает с полей ввода системный вид (appearance: none), и флажок не виден -->
		<button
			type="button"
			class={['comments-bar__pill', { 'comments-bar__pill--accent': deleted }]}
			aria-pressed={deleted}
			onclick={() => settings.patch({ analyzeDeletedComments: !deleted })}
		>
			<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
				<rect x="2" y="2" width="12" height="12" rx="3" />
				{#if deleted}<path d="M5 8.2l2 2 4-4.4" />{/if}
			</svg>
			Учитывать удалённые
		</button>
	{/if}
	<button type="button" class="comments-bar__pill" aria-pressed={hidden} onclick={() => settings.patch({ hideComments: !hidden })}>
		<svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
			<path d="M2 10s3-5.5 8-5.5S18 10 18 10s-3 5.5-8 5.5S2 10 2 10z" />
			<circle cx="10" cy="10" r="2.5" />
			{#if !hidden}<path d="M3 17L17 3" />{/if}
		</svg>
		{hidden ? 'Показать комментарии' : 'Скрыть комментарии'}
	</button>
</div>

{#if canAnalyze && open}
	<!-- Переключили «удалённые» — карточка собирается заново: берёт готовую сводку для нового набора или пишет её -->
	{#key deleted}
		<Summary
			label={deleted ? 'Анализ обсуждения с удалёнными' : 'Анализ обсуждения'}
			cached={cachedCommentsSummary(post, comments, deleted)}
			summarize={(options) => summarizeComments(post, comments, options, deleted)}
			onclose={() => (open = false)}
		/>
	{/key}
{/if}

<style>
	.comments-bar {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		margin: 4px 0 14px;
	}

	.comments-bar__pill {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		height: 32px;
		padding: 0 14px;
		border-radius: 16px;
		background: var(--bg-tertiary, rgba(0, 0, 0, 0.05));
		color: var(--text-muted);
		font-size: 14px;
		font-weight: 500;
		cursor: pointer;
	}

	.comments-bar__pill--accent {
		background: color-mix(in srgb, var(--color-blue, #3584e4) 14%, transparent);
		color: var(--color-blue, #3584e4);
	}
</style>
