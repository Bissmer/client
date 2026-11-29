<script lang="ts">
	import SettingsButton from './SettingsButton.svelte';
	import SettingsGroup from './SettingsGroup.svelte';
	import SettingsRow from './SettingsRow.svelte';
	import BackupLoad from '$lib/components/sync/BackupLoad.svelte';
	import BackupSave from '$lib/components/sync/BackupSave.svelte';
	import Notice from './Notice.svelte';
	import SyncSection from '$lib/components/sync/SyncSection.svelte';
	import { canSaveTextFile } from '$lib/capacitor/fileSave';
	import { errorMessage } from '$lib/errorMessage';
	import { MAX_FILE_BYTES, readBackup, type BackupFile } from '$lib/sync/backup';
	import { syncAvailable } from '$lib/sync/client';
	import { sync } from '$lib/sync/sync.svelte';

	/*
	 * Страница копий (и синхронизации, если у сборки есть сервер): сверху синхронизация, ниже копия в файле.
	 * Копия работает без сервера и без входа в DTF.
	 */
	const server = syncAvailable();
	const canSave = canSaveTextFile();

	let saving = $state(false);
	let file = $state.raw<BackupFile | null>(null);
	let undo = $state.raw<(() => void) | null>(null);
	let done = $state('');
	let error = $state('');
	/** Плитки синхронизации считают записи: после загрузки копии и отмены пересчитываются */
	let version = $state(0);
	let input = $state<HTMLInputElement>();

	async function pick(field: HTMLInputElement) {
		const chosen = field.files?.[0];
		field.value = '';
		if (!chosen) return;
		error = '';
		try {
			if (chosen.size > MAX_FILE_BYTES) throw new Error('Файл слишком большой для резервной копии');
			file = readBackup(await chosen.text());
		} catch (e) {
			error = errorMessage(e);
		}
	}

	function revert() {
		try {
			undo?.();
			undo = null;
			done = 'Загрузка отменена';
			version++;
		} catch (e) {
			error = errorMessage(e);
		}
	}
</script>

{#snippet face(path: string, title: string, text: string)}
	<span class="action__icon" aria-hidden="true">
		<svg viewBox="0 0 24 24" width="22" height="22"><path d={path} /></svg>
	</span>
	<span class="action__title">{title}</span>
	<span class="action__text">{text}</span>
{/snippet}

{#if server}
	<SyncSection {version} />
{/if}

<SettingsGroup
	title={server ? 'Резервная копия в файле' : undefined}
	description={server ? 'Без сервера и без входа в DTF.' : 'Настройки и данные в одном файле: перенести на другое устройство или сохранить про запас.'}
	layout="subgroups"
>
	<div class="actions">
		<button class="action" type="button" data-setting-key="backup-save" disabled={!canSave} onclick={() => ((error = ''), (saving = true))}>
			{@render face(
				'M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19h14',
				'Сохранить в файл',
				canSave ? 'Выбрать, что положить, и при желании зашифровать' : 'Нужна новая версия приложения'
			)}
		</button>
		<button class="action" type="button" data-setting-key="backup-load" onclick={() => input?.click()}>
			{@render face('M12 15V4M7.5 8.5L12 4l4.5 4.5M5 19h14', 'Загрузить из файла', 'Перед заменой покажем, что в файле и что изменится')}
		</button>
		<input bind:this={input} class="file" type="file" accept="application/json,.json" tabindex="-1" aria-hidden="true" onchange={(e) => pick(e.currentTarget)} />
	</div>
</SettingsGroup>

{#if done}
	<SettingsGroup>
		<SettingsRow title={done}>
			{#if undo}
				<SettingsButton onclick={revert}>Отменить загрузку</SettingsButton>
			{/if}
		</SettingsRow>
	</SettingsGroup>
{/if}
{#if error}
	<Notice tone="error">{error}</Notice>
{/if}

{#if saving}
	<BackupSave onclose={() => (saving = false)} onsaved={(message) => ((saving = false), (done = message), (undo = null))} />
{/if}
{#if file}
	<BackupLoad
		{file}
		syncing={server && sync.config.enabled}
		onclose={() => (file = null)}
		onrestored={(revertLoad) => {
			file = null;
			undo = revertLoad;
			done = 'Копия загружена';
			version++;
		}}
	/>
{/if}

<style>
	.actions {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
		gap: 12px;
	}

	.action {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 4px;
		padding: 18px 20px;
		border-radius: 14px;
		background: var(--st-card);
		box-shadow: var(--st-card-shadow);
		color: inherit;
		text-align: left;
		cursor: pointer;
		transition: background-color var(--duration-base);
	}

	.action:not(:disabled):hover {
		background: color-mix(in srgb, var(--st-text) 5%, var(--st-card));
	}

	.action:disabled {
		cursor: default;
		opacity: 0.55;
	}

	.action:focus-visible {
		outline: 2px solid var(--st-accent);
		outline-offset: 2px;
	}

	.action__icon {
		display: grid;
		place-items: center;
		width: 40px;
		height: 40px;
		margin-bottom: 8px;
		border-radius: 12px;
		background: color-mix(in srgb, var(--st-accent) 14%, transparent);
		color: var(--st-accent);
	}

	/* Стили темы (svg { fill }) сильнее атрибутов, поэтому контур задан здесь */
	.action__icon path {
		fill: none;
		stroke: currentColor;
		stroke-width: 1.8;
		stroke-linecap: round;
		stroke-linejoin: round;
	}

	.action__title {
		font-size: 15px;
		font-weight: 500;
		line-height: 22px;
	}

	.action__text {
		color: var(--st-muted);
		font-size: 13px;
		line-height: 19px;
	}

	/* Поле выбора открывает кнопка «Загрузить из файла» */
	.file {
		display: none;
	}
</style>
