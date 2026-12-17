<script lang="ts">
	import AccountGate from './AccountGate.svelte';
	import SettingsButton from './SettingsButton.svelte';
	import SettingsGroup from './SettingsGroup.svelte';
	import SettingsRow from './SettingsRow.svelte';
	import SettingsSegmented from './SettingsSegmented.svelte';
	import SettingsSwitch from './SettingsSwitch.svelte';
	import { persona } from '$lib/intelligence/persona.svelte';
	import { intelligence } from '$lib/storage/intelligence.svelte';
	import { settings, type ReplyTone } from '$lib/storage/settings.svelte';

	/* Страница «Персона»: манера письма по своим комментариям для предлагаемых ответов и тон этих ответов */
	const TONES: { value: ReplyTone; title: string; tone?: string }[] = [
		{ value: 'toxic', title: 'Токсичный', tone: 'var(--st-danger)' },
		{ value: 'neutral', title: 'Нейтральный' },
		{ value: 'positive', title: 'Позитивный', tone: '#2ec27e' }
	];

	let saved = $derived(persona.value);
	const updated = (time: number) => new Date(time).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });
</script>

{#if !intelligence.enabled}
	<SettingsGroup>
		<SettingsRow title="Нужен Generative Intelligence" subtitle="Персону пишет нейросеть: включите Generative Intelligence и укажите ключ провайдера" />
	</SettingsGroup>
{/if}

<AccountGate title="Персона">
	<SettingsGroup
		settingKey="persona"
		title="Персона"
		description="Нейросеть читает ваши последние комментарии на DTF и описывает манеру письма. Описание подставляется в предлагаемые ответы, чтобы они звучали как вы. Комментарии при сборке уходят провайдеру нейросети."
	>
		{#if saved}
			<SettingsRow tag="label" title="Ответы в моём стиле" subtitle="Учитывать персону, когда нейросеть предлагает ответ">
				<SettingsSwitch checked={saved.enabled} label="Ответы в моём стиле" onchange={(enabled) => persona.patch({ enabled })} />
			</SettingsRow>
		{/if}
		<div class="body">
			{#if persona.building}
				<p class="status">{persona.streamed ? 'Пишу описание…' : 'Читаю ваши комментарии…'}</p>
				{#if persona.streamed}<p class="text">{persona.streamed}</p>{/if}
			{:else if saved}
				<label class="field">
					<span class="field__label">Описание манеры · по {saved.comments} комментариям, {updated(saved.updatedAt)}</span>
					<textarea class="entry" rows="10" value={saved.text} onchange={(e) => persona.patch({ text: e.currentTarget.value })}></textarea>
				</label>
			{/if}
			<div class="actions">
				{#if persona.building}
					<SettingsButton onclick={() => persona.stop()}>Остановить</SettingsButton>
				{:else}
					<SettingsButton variant="suggested" disabled={!intelligence.enabled} onclick={() => persona.build()}>
						{saved ? 'Собрать заново' : 'Собрать по моим комментариям'}
					</SettingsButton>
					{#if saved}<SettingsButton variant="destructive" onclick={() => persona.clear()}>Удалить</SettingsButton>{/if}
				{/if}
				{#if persona.error}<span class="status status--error">{persona.error}</span>{/if}
			</div>
		</div>
	</SettingsGroup>
</AccountGate>

<SettingsGroup settingKey="reply-tone" title="Предлагаемые ответы">
	<SettingsRow title="Модель" subtitle="{intelligence.endpoint.models.reply} · меняется в Generative Intelligence › Модели › Ответы и персона" />
	<SettingsRow title="Тон по умолчанию" subtitle="Его же можно сменить у формы комментария">
		<SettingsSegmented options={TONES} value={settings.value.replyTone} label="Тон ответа" onchange={(replyTone) => settings.patch({ replyTone })} />
	</SettingsRow>
</SettingsGroup>

<style>
	.body {
		display: flex;
		flex-direction: column;
		gap: 14px;
		padding: 18px 20px;
	}

	.field {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}

	.field__label,
	.status {
		color: var(--st-muted);
		font-size: 13px;
	}

	.status--error {
		color: var(--st-danger);
	}

	.text {
		white-space: pre-line;
		font-size: 14px;
	}

	.entry {
		width: 100%;
		min-width: 0;
		padding: 10px 16px;
		border: 1px solid transparent;
		border-radius: 18px;
		background: var(--st-field);
		color: inherit;
		font: inherit;
		font-size: 14px;
		resize: vertical;
		outline: none;
		transition: border-color var(--duration-base), background-color var(--duration-base);
	}

	.entry:focus {
		border-color: var(--st-accent);
		background: var(--st-card);
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 12px;
	}
</style>
