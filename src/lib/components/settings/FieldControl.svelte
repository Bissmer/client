<script lang="ts">
	import SettingsGroup from './SettingsGroup.svelte';
	import SettingsRow from './SettingsRow.svelte';
	import SettingsSwitch from './SettingsSwitch.svelte';
	import SettingsSlider from './SettingsSlider.svelte';
	import SettingsSelect from './SettingsSelect.svelte';
	import SettingsIcon from './SettingsIcon.svelte';
	import type { SettingField, SettingValue } from '$lib/themes/types';

	/*
	 * Один пункт настроек по описанию поля: радиокнопки, список или переключатель.
	 * Рисуется группой из SettingsGroup; логика от оформления не зависит.
	 */
	let { field, value, onchange, onlocate }: {
		field: SettingField;
		value: SettingValue;
		onchange: (value: SettingValue) => void;
		/** У настройки есть часть на образце визуального редактора: кнопка в заголовке ведёт к ней */
		onlocate?: () => void;
	} = $props();

	// Уникальное имя группы радиокнопок: на экране может быть несколько полей с одним ключом
	const uid = $props.id();
</script>

{#snippet locate()}
	<button class="locate" type="button" title="Показать на образце" onclick={onlocate}>
		<SettingsIcon name="locate" />
		<span>На образце</span>
	</button>
{/snippet}

{#if field.type === 'radio'}
	<SettingsGroup settingKey={field.key} title={field.title} note={field.note} description={field.description} action={onlocate ? locate : undefined}>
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
				<svg class="option__check" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
					<path d="M3 8.5l3.2 3.2L13 4.8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
				</svg>
			</SettingsRow>
		{/each}
	</SettingsGroup>
{:else if field.type === 'select'}
	<SettingsGroup settingKey={field.key}>
		<SettingsRow title={field.title} subtitle={field.description} note={field.note} action={onlocate ? locate : undefined}>
			<SettingsSelect
				id="{uid}-{field.key}"
				options={field.options}
				value={String(value)}
				label={field.title}
				onchange={(next) => onchange(next)}
			/>
		</SettingsRow>
	</SettingsGroup>
{:else if field.type === 'slider'}
	<SettingsGroup settingKey={field.key}>
		<SettingsRow title={field.title} subtitle={field.description} note={field.note} action={onlocate ? locate : undefined}>
			<SettingsSlider steps={field.steps} value={Number(value)} unit={field.unit} label={field.title} onchange={onchange} />
		</SettingsRow>
	</SettingsGroup>
{:else}
	<SettingsGroup settingKey={field.key}>
		<SettingsRow tag="label" for="{uid}-{field.key}" title={field.title} subtitle={field.description} note={field.note} action={onlocate ? locate : undefined}>
			<SettingsSwitch id="{uid}-{field.key}" checked={value === true} {onchange} />
		</SettingsRow>
	</SettingsGroup>
{/if}

<style>
	.locate {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		height: 28px;
		margin: -2px -6px -2px 0;
		padding: 0 10px;
		border-radius: 14px;
		color: var(--st-accent);
		font-size: 13px;
		font-weight: 500;
		cursor: pointer;
		transition: background-color var(--duration-base, 150ms);
	}

	.locate :global(.glyph) {
		width: 14px;
		height: 14px;
	}

	.locate:hover {
		background: var(--st-hover);
	}

	.locate:focus-visible {
		outline: 2px solid var(--st-accent);
		outline-offset: 1px;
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
