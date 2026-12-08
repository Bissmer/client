<script lang="ts">
	import type { CommentTreeItem } from '$lib/api/types';
	import { suggestReply } from '$lib/intelligence';
	import { persona } from '$lib/intelligence/persona.svelte';
	import { intelligence } from '$lib/storage/intelligence.svelte';
	import { settings, type ReplyTone } from '$lib/storage/settings.svelte';
	import PersonaCard from './PersonaCard.svelte';

	/**
	 * Ответ от нейросети у формы комментария: тон на выбор, текст потоком пишется прямо в форму (ontext).
	 * path — ветка от корня до комментария, на который отвечаем; без неё предлагается новый комментарий к посту по обсуждению
	 */
	let {
		post,
		comments,
		path,
		ontext
	}: {
		post: { id: number; sourceId: string; title?: string };
		comments: CommentTreeItem[];
		path?: CommentTreeItem[];
		ontext: (text: string) => void;
	} = $props();

	const tones: { value: ReplyTone; label: string }[] = [
		{ value: 'toxic', label: 'Токсичный' },
		{ value: 'neutral', label: 'Нейтральный' },
		{ value: 'positive', label: 'Позитивный' }
	];

	let controller = $state<AbortController | null>(null);
	let error = $state('');
	let tone = $derived(settings.value.replyTone);
	let personaOpen = $state(false);

	async function suggest() {
		const current = new AbortController();
		controller = current;
		error = '';
		try {
			const request = { post, comments, path, tone, deleted: settings.value.analyzeDeletedComments, persona: persona.active };
			ontext(await suggestReply(request, { signal: current.signal, onText: ontext }));
		} catch (e) {
			if (!current.signal.aborted) error = (e as Error).message;
		} finally {
			if (controller === current) controller = null;
		}
	}

	// Форма закрылась или переехала — недописанный ответ не нужен
	$effect(() => () => controller?.abort());
</script>

{#if intelligence.enabled}
	<div class="reply-suggest">
		<div class="reply-suggest__tones" role="radiogroup" aria-label="Тон ответа">
			{#each tones as item (item.value)}
				<button
					type="button"
					role="radio"
					class={['reply-suggest__tone', `reply-suggest__tone--${item.value}`, { 'reply-suggest__tone--active': tone === item.value }]}
					aria-checked={tone === item.value}
					disabled={!!controller}
					onclick={() => settings.patch({ replyTone: item.value })}>{item.label}</button
				>
			{/each}
		</div>
		{#if controller}
			<button type="button" class="reply-suggest__action" onclick={() => controller?.abort()}>Остановить</button>
		{:else}
			<button type="button" class="reply-suggest__action reply-suggest__action--accent" onclick={suggest}>
				<svg viewBox="0 0 20 20" width="16" height="16" fill="currentColor" aria-hidden="true">
					<path d="M10 1.5c.4 4.5 3.9 8.1 8.5 8.5-4.6.4-8.1 4-8.5 8.5-.4-4.5-3.9-8.1-8.5-8.5 4.6-.4 8.1-4 8.5-8.5z" />
				</svg>
				{path?.length ? 'Предложить ответ' : 'Предложить комментарий'}
			</button>
		{/if}
		<button
			type="button"
			class={['reply-suggest__action', { 'reply-suggest__action--accent': !!persona.active }]}
			aria-expanded={personaOpen}
			title={persona.active ? 'Ответы пишутся в вашем стиле' : 'Персона: ваша манера письма для ответов'}
			onclick={() => (personaOpen = !personaOpen)}
		>
			Мой стиль{persona.active ? ' ✓' : ''}
		</button>
		{#if error}<p class="reply-suggest__error">{error}</p>{/if}
	</div>
	{#if personaOpen}<PersonaCard onclose={() => (personaOpen = false)} />{/if}
{/if}

<style>
	.reply-suggest {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
		margin: 8px 0 4px;
	}

	.reply-suggest__tones {
		display: inline-flex;
		padding: 2px;
		border-radius: 16px;
		background: var(--bg-tertiary, rgba(0, 0, 0, 0.05));
	}

	.reply-suggest__tone,
	.reply-suggest__action {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		height: 28px;
		padding: 0 12px;
		border-radius: 14px;
		color: var(--text-muted);
		font-size: 13px;
		font-weight: 500;
		cursor: pointer;
	}

	.reply-suggest__tone:disabled {
		cursor: default;
		opacity: 0.6;
	}

	.reply-suggest__tone--active {
		background: var(--bg-card);
		box-shadow: 0 1px 2px rgba(0, 0, 0, 0.12);
	}

	.reply-suggest__tone--toxic.reply-suggest__tone--active {
		color: var(--color-negative, #e01b24);
	}

	.reply-suggest__tone--neutral.reply-suggest__tone--active {
		color: var(--text-primary, inherit);
	}

	.reply-suggest__tone--positive.reply-suggest__tone--active {
		color: var(--color-positive, #2ec27e);
	}

	.reply-suggest__action {
		height: 32px;
		padding: 0 14px;
		border-radius: 16px;
		background: var(--bg-tertiary, rgba(0, 0, 0, 0.05));
	}

	.reply-suggest__action--accent {
		background: color-mix(in srgb, var(--color-blue, #3584e4) 14%, transparent);
		color: var(--color-blue, #3584e4);
	}

	.reply-suggest__error {
		flex-basis: 100%;
		color: var(--color-negative);
		font-size: 13px;
	}
</style>
