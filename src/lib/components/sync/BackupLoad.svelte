<script lang="ts">
	import { untrack } from 'svelte';
	import SettingsButton from '$lib/components/settings/SettingsButton.svelte';
	import SettingsGroup from '$lib/components/settings/SettingsGroup.svelte';
	import SettingsRow from '$lib/components/settings/SettingsRow.svelte';
	import SettingsSwitch from '$lib/components/settings/SettingsSwitch.svelte';
	import { errorMessage } from '$lib/errorMessage';
	import { backupGroups, backupReview, openBackup, restoreBackup, type BackupContent, type BackupFile } from '$lib/sync/backup';
	import { GROUP_IDS, type GroupId } from '$lib/sync/groups';
	import AddressReview from './AddressReview.svelte';
	import { amount } from './describe';
	import GroupTiles from './GroupTiles.svelte';
	import Notice from '$lib/components/settings/Notice.svelte';
	import PhraseFields from './PhraseFields.svelte';
	import Sheet from '$lib/components/settings/Sheet.svelte';

	/*
	 * Окно «Загрузить из файла»: фраза, если файл зашифрован, затем что заменить. Новые адреса и разрешения видны
	 * до загрузки, токены и ключи по умолчанию не берутся
	 */
	let { file, syncing, onrestored, onclose }: {
		file: BackupFile;
		/** Синхронизация включена: замена разойдётся на остальные устройства */
		syncing: boolean;
		onrestored: (undo: () => void) => void;
		onclose: () => void;
	} = $props();

	let content = $state.raw<BackupContent | null>(null);
	let chosen = $state<Partial<Record<GroupId, boolean>>>({});
	let withSecrets = $state(false);
	let phrase = $state('');
	let opening = $state(false);
	let error = $state('');

	let found = $derived(content ? backupGroups(content) : []);
	let groups = $derived(GROUP_IDS.filter((id) => chosen[id]));
	let review = $derived(content ? backupReview(content, groups) : null);

	async function open() {
		opening = true;
		error = '';
		try {
			const next = await openBackup(file, phrase);
			chosen = Object.fromEntries(backupGroups(next).map((g) => [g.id, true]));
			content = next;
			phrase = '';
		} catch (e) {
			error = errorMessage(e);
		} finally {
			opening = false;
		}
	}

	// Открытый файл не спрашивает ничего: сразу выбор
	if (!untrack(() => file.meta.wraps)) void open();

	function restore() {
		if (!content) return;
		try {
			onrestored(restoreBackup(content, groups, withSecrets));
		} catch (e) {
			error = errorMessage(e);
		}
	}

	const saved = $derived(file.exportedAt && new Date(file.exportedAt).toLocaleString('ru-RU', { dateStyle: 'long', timeStyle: 'short' }));
</script>

<Sheet title="Загрузить из файла" subtitle={saved && saved !== 'Invalid Date' ? `Копия сохранена ${saved}` : undefined} onClose={onclose}>
	{#if content}
		<GroupTiles
			items={found.map((g) => ({ id: g.id, detail: amount(g.id, g.count) }))}
			selected={chosen}
			onchange={(id, on) => (chosen = { ...chosen, [id]: on })}
		/>
		{#if content.secrets}
			<SettingsGroup>
				<SettingsRow tag="label" title="Токены и ключи" subtitle="Заменят сохранённые здесь для тех же сервисов">
					<SettingsSwitch checked={withSecrets} onchange={(v) => (withSecrets = v)} />
				</SettingsRow>
			</SettingsGroup>
		{/if}
		{#if review}
			<AddressReview {review} />
		{/if}
		<Notice>
			<b>Отмеченное на этом устройстве заменится тем, что в файле.</b> Загружайте только свои файлы или те, чьему
			автору доверяете.
			{#if syncing}
				<br />Синхронизация включена: после следующей синхронизации замена разойдётся на все ваши устройства.
			{/if}
		</Notice>
	{:else if file.meta.wraps}
		<form
			onsubmit={(e) => {
				e.preventDefault();
				if (phrase && !opening) void open();
			}}
		>
			<PhraseFields mode="enter" account="Файл копии reDTF" note="Нужна фраза, придуманная при сохранении файла." bind:value={phrase} />
		</form>
	{/if}
	{#if error}
		<Notice tone="error">{error}</Notice>
	{/if}

	{#snippet footer()}
		<SettingsButton onclick={onclose}>Отмена</SettingsButton>
		{#if content}
			<SettingsButton variant="destructive" disabled={!groups.length && !withSecrets} onclick={restore}>Заменить</SettingsButton>
		{:else if file.meta.wraps}
			<SettingsButton variant="suggested" disabled={opening || !phrase} onclick={open}>{opening ? 'Открываем…' : 'Открыть'}</SettingsButton>
		{/if}
	{/snippet}
</Sheet>
