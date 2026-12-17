<script lang="ts">
	import { onMount } from 'svelte';
	import { slide } from 'svelte/transition';
	import { cubicOut } from 'svelte/easing';
	import SettingsButton from './SettingsButton.svelte';
	import SettingsGroup from './SettingsGroup.svelte';
	import SettingsRow from './SettingsRow.svelte';
	import SettingsSelect from './SettingsSelect.svelte';
	import SettingsSwitch from './SettingsSwitch.svelte';
	import { EXPERIMENTAL } from '$lib/themes/types';
	import { reducedMotion } from '$lib/motion';
	import { PROVIDERS, intelligence, type ModelSlot, type ProviderId } from '$lib/storage/intelligence.svelte';
	import { listModels, type ModelInfo } from '$lib/intelligence';

	const OTHER = '__other__';
	const VISIBLE_MODEL_ROLES: ModelSlot[] = ['llm', 'reply'];
	const ROLE_ROWS: Record<ModelSlot, { title: string; subtitle: string }> = {
		llm: { title: 'Текст', subtitle: 'Краткое содержание постов и другие ответы' },
		reply: { title: 'Ответы и персона', subtitle: 'Предлагаемые ответы на комментарии и описание вашей манеры. Можно взять модель мощнее.' },
		decision: { title: 'Решения', subtitle: 'Классификация и оценки. Модель возвращает вероятности.' },
		embedding: { title: 'Векторы', subtitle: 'Сравнение постов по смыслу. Мультимодальные модели учитывают и картинки.' }
	};

	let provider = $derived(intelligence.provider);
	let endpoint = $derived(intelligence.endpoint);
	let showKey = $state(false);
	/** Для каких задач открыто поле своей модели */
	let typing = $state<Partial<Record<ModelSlot, boolean>>>({});
	let check = $state<{ loading?: boolean; models?: ModelInfo[]; error?: string }>({});

	const motion = () => ({ duration: reducedMotion() ? 0 : 220, easing: cubicOut });

	// Номер последней проверки: ответ на старую (другой провайдер, прежний ключ) не перетирает новую
	let checkId = 0;

	// Список моделей заодно проверяет ключ и адрес
	async function refresh() {
		const id = ++checkId;
		if (!intelligence.connected) return (check = {});
		check = { loading: true };
		try {
			const models = await listModels(AbortSignal.timeout(10_000));
			if (id === checkId) check = { models };
		} catch (e) {
			if (id === checkId) check = { error: e instanceof Error && e.name !== 'TimeoutError' ? e.message : 'Провайдер не ответил' };
		}
	}

	onMount(() => {
		if (intelligence.enabled) refresh();
	});

	function setEnabled(value: boolean) {
		intelligence.setEnabled(value);
		if (value && !check.models) refresh();
	}

	function setProvider(id: ProviderId) {
		intelligence.setProvider(id);
		showKey = false;
		typing = {};
		refresh();
	}

	/** Модель, которая стоит, пока пользователь не выбрал свою: у ответов — та же, что для текста */
	const defaultModel = (role: ModelSlot) => (role === 'reply' ? endpoint.models.llm : provider.models[role]);

	function modelOptions(role: ModelSlot) {
		const current = endpoint.models[role];
		const fallback = defaultModel(role);
		const options = [{ value: '', title: fallback ? `${role === 'reply' ? 'Как для текста' : 'По умолчанию'} · ${fallback}` : 'Не выбрана' }];
		const kind = role === 'reply' ? 'llm' : role;
		for (const m of check.models?.filter((m) => m.kind === kind) ?? []) options.push({ value: m.id, title: m.name && m.name !== m.id ? `${m.name} · ${m.id}` : m.id });
		if (current && current !== fallback && !options.some((o) => o.value === current)) options.push({ value: current, title: current });
		options.push({ value: OTHER, title: 'Другая модель…' });
		return options;
	}

	/** Выбранное значение в списке: своя модель, если отличается от модели по умолчанию */
	function selectedModel(role: ModelSlot) {
		if (typing[role]) return OTHER;
		const model = endpoint.models[role];
		return model === defaultModel(role) ? '' : model;
	}

	function pickModel(role: ModelSlot, value: string) {
		typing = { ...typing, [role]: value === OTHER };
		if (value !== OTHER) intelligence.setModel(role, value);
	}
</script>

{#snippet entry(id: string, title: string, value: string, onchange: (value: string) => void, opts: { secret?: boolean; placeholder?: string; type?: string } = {})}
	<label class="entry" for={id}>
		<span class="entry__body">
			<span class="entry__title">{title}</span>
			<input
				{id}
				class={['entry__input', { 'entry__input--secret': opts.secret && !showKey }]}
				type={opts.type ?? 'text'}
				{value}
				placeholder={opts.placeholder}
				autocomplete="off"
				autocapitalize="none"
				spellcheck="false"
				onchange={(e) => onchange(e.currentTarget.value)}
				onkeydown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
			/>
		</span>
		{#if opts.secret}
			<button type="button" class="entry__icon" aria-label={showKey ? 'Скрыть ключ' : 'Показать ключ'} aria-pressed={showKey} onclick={() => (showKey = !showKey)}>
				<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
					<path d="M1.5 8s2.4-4.5 6.5-4.5S14.5 8 14.5 8 12.1 12.5 8 12.5 1.5 8 1.5 8z" />
					<circle cx="8" cy="8" r="2" />
					{#if showKey}<path d="M2.5 2.5l11 11" />{/if}
				</svg>
			</button>
		{/if}
	</label>
{/snippet}

<SettingsGroup settingKey="intelligence-enabled">
	<SettingsRow tag="label" title="Включить Generative Intelligence" note={EXPERIMENTAL} subtitle="Краткое содержание постов и другие функции. Запросы идут напрямую провайдеру с вашим ключом.">
		<SettingsSwitch checked={intelligence.enabled} label="Generative Intelligence" onchange={setEnabled} />
	</SettingsRow>
</SettingsGroup>

{#if intelligence.enabled}
	<div class="provider-settings" transition:slide={motion()}>
		<SettingsGroup settingKey="intelligence-provider" title="Провайдер" description="Ключ хранится на этом устройстве. В резервную копию он попадает, только если вы это включите, и только зашифрованным.">
			<SettingsRow title="Сервис">
				<SettingsSelect label="Провайдер" options={PROVIDERS.map((p) => ({ value: p.id, title: p.name }))} value={provider.id} onchange={setProvider} />
			</SettingsRow>

			{#key provider.id}
				{@render entry('intelligence-key', provider.keyUrl ? 'API-ключ' : 'API-ключ, если нужен', endpoint.apiKey, (v) => {
					intelligence.setKey(v);
					refresh();
				}, { secret: true, placeholder: 'Вставьте ключ' })}

				{#if !provider.keyUrl}
					{@render entry('intelligence-url', 'Адрес API', endpoint.baseUrl, (v) => {
						try {
							intelligence.setBaseUrl(v);
							refresh();
						} catch (e) {
							check = { error: e instanceof Error ? e.message : 'Некорректный адрес API' };
						}
					}, { type: 'url', placeholder: provider.baseUrl })}
				{/if}
			{/key}

			<SettingsRow title="Подключение">
				{#snippet prefix()}
					<span class={['status', { 'status--ok': check.models, 'status--error': check.error, 'status--busy': check.loading }]} aria-hidden="true"></span>
				{/snippet}
				<span class="status__text" role="status">
					{#if check.loading}
						Проверяем…
					{:else if check.error}
						{check.error}
					{:else if check.models}
						Работает · моделей: {check.models.length}
					{:else if intelligence.keyElsewhere !== undefined}
						Ключ введён для другого адреса{intelligence.keyElsewhere ? ` (${intelligence.keyElsewhere})` : ''}: введите его заново
					{:else if !intelligence.connected}
						Нужен ключ
					{/if}
				</span>
				{#if provider.keyUrl && !endpoint.apiKey}
					<SettingsButton variant="suggested" href={provider.keyUrl}>Получить ключ</SettingsButton>
				{:else}
					<SettingsButton disabled={check.loading || !intelligence.connected} onclick={refresh}>Проверить</SettingsButton>
				{/if}
			</SettingsRow>
		</SettingsGroup>

		<SettingsGroup settingKey="intelligence-models" title="Модели" description="Список загружается после проверки подключения">
			{#each VISIBLE_MODEL_ROLES as role (role)}
				{@const { title, subtitle } = ROLE_ROWS[role]}
				{#if role === 'decision' && !provider.decisions}
					<SettingsRow {title} subtitle="У {provider.name} нет decision-моделей. Они есть у Google Gemini и OpenRouter" />
				{:else}
					<SettingsRow {title} {subtitle}>
						<SettingsSelect searchable label="Модель: {title}" options={modelOptions(role)} value={selectedModel(role)} onchange={(v) => pickModel(role, v)} />
					</SettingsRow>
				{/if}
				{#if typing[role]}
					<div transition:slide={motion()}>
						{@render entry(`intelligence-model-${role}`, `Модель: ${title.toLowerCase()}`, selectedModel(role) === OTHER ? '' : endpoint.models[role], (v) => {
							intelligence.setModel(role, v);
							typing = { ...typing, [role]: false };
						}, { placeholder: 'Идентификатор модели' })}
					</div>
				{/if}
			{/each}
		</SettingsGroup>
	</div>
{/if}

<style>
	.provider-settings {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--st-section-gap);
	}

	.provider-settings > :global(.group) {
		margin-bottom: 0;
	}

	/* Строка ввода в духе AdwEntryRow: подпись над текстом, рамка фокуса по всей строке */
	.entry {
		display: flex;
		align-items: center;
		gap: 8px;
		min-height: 60px;
		padding: 6px 12px 6px 20px;
		border-top: 1px solid var(--st-separator);
		cursor: text;
		transition: box-shadow var(--duration-base);
	}

	.entry:focus-within {
		box-shadow: inset 0 0 0 2px var(--st-accent);
	}

	.entry__body {
		display: flex;
		flex: 1;
		flex-direction: column;
		min-width: 0;
	}

	.entry__title {
		color: var(--st-muted);
		font-size: 12px;
		line-height: 16px;
	}

	.entry__input {
		width: 100%;
		padding: 0;
		border: none;
		outline: none;
		background: none;
		color: var(--st-text);
		font: inherit;
		font-size: 15px;
		line-height: 22px;
	}

	.entry__input::placeholder {
		color: var(--st-muted);
		opacity: 0.7;
	}

	/* Не type="password": иначе браузер предлагает сохранить ключ как пароль от сайта */
	.entry__input--secret {
		-webkit-text-security: disc;
	}

	.entry__icon {
		display: flex;
		align-items: center;
		justify-content: center;
		flex: none;
		width: 36px;
		height: 36px;
		border: none;
		border-radius: 50%;
		background: none;
		color: var(--st-muted);
		cursor: pointer;
		transition: background-color var(--duration-base);
	}

	.entry__icon:hover {
		background: var(--st-button);
	}

	.entry__icon svg {
		fill: none;
		stroke: currentColor;
		stroke-width: 1.5;
		stroke-linecap: round;
	}

	/* Точка состояния подключения слева от заголовка */
	.status {
		flex: none;
		width: 8px;
		height: 8px;
		border-radius: 50%;
		background: var(--st-track);
		transition: background-color var(--duration-base);
	}

	.status--ok {
		background: var(--st-ok);
	}

	.status--error {
		background: var(--st-danger);
	}

	.status--busy {
		background: var(--st-accent);
		animation: pulse 1s ease-in-out infinite alternate;
	}

	.status__text {
		flex: 1 1 160px;
		color: var(--st-muted);
		font-size: 13px;
		line-height: 19px;
		overflow-wrap: anywhere;
	}

	@keyframes pulse {
		to {
			opacity: 0.3;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.status--busy {
			animation: none;
		}
	}
</style>
