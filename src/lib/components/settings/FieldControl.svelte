<script module lang="ts">
	import { illustrated } from './SettingsIllustration.svelte';
	import type { SettingField } from '$lib/themes/types';

	export function isPlainField(field: SettingField): boolean {
		return field.type !== 'radio' && (field.type === 'select' || !illustrated.has(field.key));
	}
</script>

<script lang="ts">
	import SettingsGroup from './SettingsGroup.svelte';
	import SettingsRow from './SettingsRow.svelte';
	import SettingsSwitch from './SettingsSwitch.svelte';
	import SettingsSlider from './SettingsSlider.svelte';
	import SettingsSelect from './SettingsSelect.svelte';
	import SettingsIllustration from './SettingsIllustration.svelte';
	import type { SettingValue } from '$lib/themes/types';

	/*
	 * Один пункт настроек по описанию поля: радиокнопки, список или переключатель.
	 * Рисуется группой из SettingsGroup; логика от оформления не зависит.
	 */
	let { field, value, onchange, inline = false, hideTitle = false }: {
		field: SettingField;
		value: SettingValue;
		onchange: (value: SettingValue) => void;
		inline?: boolean;
		hideTitle?: boolean;
	} = $props();

	// Уникальное имя группы радиокнопок: на экране может быть несколько полей с одним ключом
	const uid = $props.id();

	let pictured = $derived(illustrated.has(field.key));
</script>

{#snippet check(cls: string)}
	<svg class={cls} viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
		<path d="M3 8.5l3.2 3.2L13 4.8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
	</svg>
{/snippet}

{#if field.type === 'radio' && pictured}
	<SettingsGroup settingKey={field.key} title={hideTitle ? undefined : field.title} note={field.note} description={field.description}>
		<!-- Обёртка меряет ширину: запрос контейнера не может перестроить сам контейнер -->
		<div class="choices-box">
			<!-- Четыре варианта в ряд слишком мелки: ставим по два -->
			<div class="choices" style:--count={field.options.length > 3 ? 2 : field.options.length}>
				{#each field.options as option (option.value)}
					<label class="choice">
						<input
							class="option__input"
							type="radio"
							name="{uid}-{field.key}"
							value={option.value}
							checked={value === option.value}
							onchange={() => onchange(option.value)}
						/>
						<span class="stage"><SettingsIllustration key={field.key} value={option.value} /></span>
						<span class="choice__text">
							<span class="choice__title">
								{option.title}
								{#if option.note}<span class="choice__note">{option.note}</span>{/if}
							</span>
							{#if option.description}<span class="choice__description">{option.description}</span>{/if}
						</span>
						{@render check('choice__check')}
					</label>
				{/each}
			</div>
		</div>
	</SettingsGroup>
{:else if field.type === 'radio'}
	<SettingsGroup settingKey={field.key} title={hideTitle ? undefined : field.title} note={field.note} description={field.description}>
		{#each field.options as option (option.value)}
			<SettingsRow tag="label" title={option.title} subtitle={option.description} note={option.note}>
				<input
					class="option__input"
					type="radio"
					name="{uid}-{field.key}"
					value={option.value}
					checked={value === option.value}
					onchange={() => onchange(option.value)}
				/>
				{@render check('option__check')}
			</SettingsRow>
		{/each}
	</SettingsGroup>
{:else if inline}
	{@render control()}
{:else}
	<SettingsGroup settingKey={field.key}>
		{#if pictured && field.type === 'slider'}
			<div class="stage stage--wide"><SettingsIllustration key={field.key} {value} /></div>
		{:else if pictured && field.type === 'toggle'}
			<!-- Картинка дублирует переключатель для мыши: читалке и клавиатуре хватает строки ниже -->
			<button class="stage stage--wide" type="button" tabindex="-1" aria-hidden="true" onclick={() => onchange(value !== true)}>
				<SettingsIllustration key={field.key} {value} />
			</button>
		{/if}
		{@render control()}
	</SettingsGroup>
{/if}

{#snippet control()}
	{@const settingKey = inline ? field.key : undefined}
	{#if field.type === 'select'}
		<SettingsRow {settingKey} title={field.title} subtitle={field.description} note={field.note}>
			<SettingsSelect
				id="{uid}-{field.key}"
				options={field.options}
				value={String(value)}
				label={field.title}
				onchange={(next) => onchange(next)}
			/>
		</SettingsRow>
	{:else if field.type === 'slider'}
		<SettingsRow {settingKey} title={field.title} subtitle={field.description} note={field.note}>
			<SettingsSlider steps={field.steps} value={Number(value)} unit={field.unit} label={field.title} onchange={onchange} />
		</SettingsRow>
	{:else if field.type === 'toggle'}
		<SettingsRow {settingKey} tag="label" for="{uid}-{field.key}" title={field.title} subtitle={field.description} note={field.note}>
			<SettingsSwitch id="{uid}-{field.key}" checked={value === true} {onchange} />
		</SettingsRow>
	{/if}
{/snippet}

<style>
	/* Плитки с картинками: в ряд по числу вариантов, в узком окне — строками с картинкой слева */
	.choices-box {
		container-type: inline-size;
	}

	.choices {
		display: grid;
		grid-template-columns: repeat(var(--count), minmax(0, 1fr));
		gap: 10px;
		padding: 10px;
	}

	.choice {
		position: relative;
		display: flex;
		flex-direction: column;
		gap: 10px;
		padding: 6px 6px 10px;
		border-radius: 12px;
		cursor: pointer;
		transition: background-color var(--duration-base, 150ms), box-shadow var(--duration-base, 150ms);
	}

	.choice:hover {
		background: var(--st-hover);
	}

	.choice:has(:checked) {
		background: color-mix(in srgb, var(--st-accent) 8%, transparent);
		box-shadow: inset 0 0 0 2px var(--st-accent);
	}

	.choice:has(:focus-visible) {
		outline: 2px solid var(--st-accent);
		outline-offset: 2px;
	}

	.choice__text {
		display: flex;
		flex-direction: column;
		gap: 2px;
		padding-inline: 4px;
	}

	.choice__title {
		font-size: 15px;
		font-weight: 500;
		line-height: 20px;
	}

	.choice__note {
		margin-left: 6px;
		color: var(--st-warn);
		font-size: 13px;
		font-weight: 400;
	}

	.choice__description {
		color: var(--st-muted);
		font-size: 13px;
		line-height: 18px;
	}

	/* Отметка выбранного варианта — кружок в углу картинки */
	.choice__check {
		position: absolute;
		top: 12px;
		right: 12px;
		box-sizing: content-box;
		padding: 3px;
		border-radius: 50%;
		background: var(--st-accent);
		color: #fff;
		opacity: 0;
		transform: scale(0.6);
		transition: opacity var(--duration-base, 150ms), transform var(--duration-base, 150ms);
	}

	.choice:has(:checked) .choice__check {
		opacity: 1;
		transform: none;
	}

	/* Сцена картинки: мягкий фон в оттенке акцента с сеткой точек, как холст визуального редактора */
	.stage {
		position: relative;
		display: grid;
		place-items: center;
		overflow: hidden;
		padding: 7%;
		border-radius: 8px;
		background:
			radial-gradient(circle, color-mix(in srgb, var(--st-text) 10%, transparent) 1px, transparent 1.5px) 0 0 / 14px 14px,
			color-mix(in srgb, var(--st-accent) 7%, var(--st-bg));
	}

	.choice .stage {
		height: 148px;
	}

	/* В широкой плитке макет не растёт: вокруг остаётся воздух, а все плитки страницы в одном масштабе */
	.choice .stage > :global(.ill) {
		max-width: 210px;
	}

	.stage--wide {
		width: 100%;
		height: 220px;
		padding: 44px 24px 0;
		place-items: start center;
		cursor: pointer;
		border-bottom: 1px solid var(--st-separator);
	}

	.stage--wide > :global(.ill) {
		max-width: 400px;
	}

	div.stage--wide {
		cursor: default;
	}

	@container (max-width: 460px) {
		.choices {
			grid-template-columns: minmax(0, 1fr);
			gap: 4px;
			padding: 6px;
		}

		.choice {
			flex-direction: row;
			align-items: center;
			gap: 12px;
			padding: 6px;
		}

		.choice .stage {
			flex: none;
			width: 128px;
			height: 96px;
			padding: 6px;
		}

		.choice__check {
			top: 50%;
			right: 12px;
			margin-top: -11px;
		}

		/* Справа в строке стоит отметка выбранного: ни название, ни описание под неё не заходят */
		.choice__text {
			flex: 1;
			padding-right: 34px;
		}
	}

	/* Радио скрыто: выбранный вариант отмечается галочкой справа */
	.option__input {
		position: absolute;
		opacity: 0;
		pointer-events: none;
	}

	.option__check {
		flex: none;
		color: var(--st-accent);
		opacity: 0;
	}

	.option__input:checked ~ .option__check {
		opacity: 1;
	}

	.option__input:focus-visible ~ .option__check {
		outline: 2px solid var(--st-accent);
		outline-offset: 4px;
		border-radius: 2px;
	}
</style>
