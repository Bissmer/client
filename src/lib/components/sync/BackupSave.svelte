<script lang="ts">
	import { version } from '$app/env';
	import SettingsButton from '$lib/components/settings/SettingsButton.svelte';
	import { saveTextFile } from '$lib/capacitor/fileSave';
	import { errorMessage } from '$lib/errorMessage';
	import { createBackup } from '$lib/sync/backup';
	import { GROUP_IDS, type GroupId } from '$lib/sync/groups';
	import { localTiles } from './describe';
	import GroupTiles from './GroupTiles.svelte';
	import Notice from '$lib/components/settings/Notice.svelte';
	import { PHRASE_MISMATCH } from './PhraseFields.svelte';
	import ProtectionChoice from './ProtectionChoice.svelte';
	import Sheet from '$lib/components/settings/Sheet.svelte';

	/* Окно «Сохранить в файл»: что положить в копию и как защитить. Всё происходит на устройстве */
	let { onsaved, onclose }: { onsaved: (message: string) => void; onclose: () => void } = $props();

	const tiles = localTiles();
	let chosen = $state<Partial<Record<GroupId, boolean>>>(Object.fromEntries(GROUP_IDS.map((id) => [id, true])));
	let encrypt = $state(false);
	let secrets = $state(false);
	let phrase = $state('');
	let repeat = $state('');
	let saving = $state(false);
	let error = $state('');

	let groups = $derived(GROUP_IDS.filter((id) => chosen[id]));
	let needsPhrase = $derived(encrypt || secrets);

	async function save() {
		error = '';
		if (needsPhrase && phrase !== repeat) {
			error = PHRASE_MISMATCH;
			return;
		}
		saving = true;
		try {
			const text = await createBackup({ groups, encrypt, secrets, password: phrase, app: version });
			const result = await saveTextFile(`redtf-backup-${new Date().toLocaleDateString('sv')}.json`, text, 'application/json');
			// Закрыли системное окно: выбор в этом окне остаётся
			if (result !== 'cancelled') onsaved(result === 'saved' ? 'Копия сохранена' : 'Копия отправлена в загрузки');
		} catch (e) {
			error = errorMessage(e);
		} finally {
			saving = false;
		}
	}
</script>

<Sheet title="Сохранить в файл" subtitle="Файл остаётся у вас. Сессия DTF и данные этого устройства в копию не входят." onClose={onclose}>
	<GroupTiles items={tiles} selected={chosen} onchange={(id, on) => (chosen = { ...chosen, [id]: on })} />
	<ProtectionChoice bind:encrypt bind:secrets bind:phrase bind:repeat account="Файл копии reDTF" />
	{#if error}
		<Notice tone="error">{error}</Notice>
	{/if}

	{#snippet footer()}
		<SettingsButton onclick={onclose}>Отмена</SettingsButton>
		<SettingsButton variant="suggested" disabled={saving || !groups.length || (needsPhrase && !phrase)} onclick={save}>
			{saving ? 'Сохраняем…' : 'Сохранить'}
		</SettingsButton>
	{/snippet}
</Sheet>
