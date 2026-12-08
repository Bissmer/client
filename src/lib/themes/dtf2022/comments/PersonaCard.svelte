<script lang="ts">
	import { currentUser } from '$lib/api/currentUser.svelte';
	import { persona } from '$lib/intelligence/persona.svelte';
	import { formatDate } from '../format';

	/** Персона у формы комментария: собрать по своим комментариям, поправить вручную, включить или выключить */
	let { onclose }: { onclose: () => void } = $props();

	let saved = $derived(persona.value);
</script>

<div class="persona">
	<div class="persona__head">
		<span class="persona__title">Мой стиль</span>
		<button type="button" class="persona__close" aria-label="Закрыть" onclick={onclose}>×</button>
	</div>

	{#if !currentUser.value}
		<p class="persona__hint">Войдите в DTF: персона собирается по вашим комментариям.</p>
	{:else if persona.building}
		{#if !persona.streamed}<p class="persona__hint">Читаю ваши комментарии…</p>{/if}
		{#if persona.streamed}<p class="persona__text">{persona.streamed}</p>{/if}
		<div class="persona__actions">
			<button type="button" class="persona__pill" onclick={() => persona.stop()}>Остановить</button>
		</div>
	{:else if saved}
		<textarea
			class="persona__edit"
			rows="8"
			aria-label="Описание манеры"
			value={saved.text}
			onchange={(e) => persona.patch({ text: e.currentTarget.value })}
		></textarea>
		<p class="persona__hint">По {saved.comments} последним комментариям, {formatDate(new Date(saved.updatedAt).toISOString())}. Описание можно поправить.</p>
		<div class="persona__actions">
			<button
				type="button"
				class={['persona__pill', { 'persona__pill--accent': saved.enabled }]}
				aria-pressed={saved.enabled}
				onclick={() => persona.patch({ enabled: !saved.enabled })}
			>
				{saved.enabled ? 'Ответы в моём стиле' : 'Стиль не учитывается'}
			</button>
			<button type="button" class="persona__pill" onclick={() => persona.build()}>Собрать заново</button>
			<button type="button" class="persona__pill" onclick={() => persona.clear()}>Удалить</button>
		</div>
	{:else}
		<p class="persona__hint">
			Нейросеть прочитает ваши последние комментарии и опишет манеру письма, чтобы предложенные ответы звучали как вы.
		</p>
		<div class="persona__actions">
			<button type="button" class="persona__pill persona__pill--accent" onclick={() => persona.build()}>Собрать по моим комментариям</button>
		</div>
	{/if}

	{#if persona.error}<p class="persona__error">{persona.error}</p>{/if}
</div>

<style>
	.persona {
		margin: 4px 0 8px;
		padding: 12px 14px;
		border-radius: 10px;
		background: var(--bg-tertiary, rgba(0, 0, 0, 0.05));
		font-size: 14px;
	}

	.persona__head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		margin-bottom: 6px;
	}

	.persona__title {
		font-weight: 500;
	}

	.persona__close {
		color: var(--text-muted);
		font-size: 20px;
		line-height: 1;
		cursor: pointer;
	}

	.persona__hint {
		color: var(--text-muted);
		font-size: 13px;
	}

	.persona__text {
		white-space: pre-line;
	}

	.persona__edit {
		display: block;
		width: 100%;
		margin-bottom: 6px;
		padding: 8px 10px;
		border: 1px solid var(--border-input);
		border-radius: 8px;
		background: var(--bg-card);
		color: inherit;
		font: inherit;
		resize: vertical;
	}

	.persona__actions {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		margin-top: 10px;
	}

	.persona__pill {
		height: 30px;
		padding: 0 12px;
		border-radius: 15px;
		background: var(--bg-card);
		color: var(--text-muted);
		font-size: 13px;
		font-weight: 500;
		cursor: pointer;
	}

	.persona__pill--accent {
		background: color-mix(in srgb, var(--color-blue, #3584e4) 14%, transparent);
		color: var(--color-blue, #3584e4);
	}

	.persona__error {
		margin-top: 8px;
		color: var(--color-negative);
		font-size: 13px;
	}
</style>
