<script lang="ts" module>
	/** Строка переключателя о секретах: та же на странице синхронизации */
	export const SECRETS_ROW = { title: 'Переносить токены и ключи', subtitle: 'Ключи нейросетей и токены источников. Всегда зашифрованы' };
</script>

<script lang="ts">
	import SettingsGroup from '$lib/components/settings/SettingsGroup.svelte';
	import SettingsRow from '$lib/components/settings/SettingsRow.svelte';
	import SettingsSwitch from '$lib/components/settings/SettingsSwitch.svelte';
	import PhraseFields from './PhraseFields.svelte';

	/* Два переключателя защиты и фраза, если включён хоть один: в окне сохранения копии и при первом подключении */
	let { encrypt = $bindable(false), secrets = $bindable(false), phrase = $bindable(''), repeat = $bindable(''), account }: {
		encrypt?: boolean;
		secrets?: boolean;
		phrase?: string;
		repeat?: string;
		account?: string;
	} = $props();
</script>

<SettingsGroup>
	<SettingsRow tag="label" title="Шифровать всё" subtitle="Без кодовой фразы данные не прочитать">
		<SettingsSwitch checked={encrypt} onchange={(v) => (encrypt = v)} />
	</SettingsRow>
	<SettingsRow tag="label" {...SECRETS_ROW}>
		<SettingsSwitch checked={secrets} onchange={(v) => (secrets = v)} />
	</SettingsRow>
</SettingsGroup>

{#if encrypt || secrets}
	<PhraseFields mode="create" {account} bind:value={phrase} bind:repeat />
{/if}
