<script lang="ts">
	import SettingsGroup from '$lib/components/settings/SettingsGroup.svelte';
	import SettingsRow from '$lib/components/settings/SettingsRow.svelte';
	import SettingsSwitch from '$lib/components/settings/SettingsSwitch.svelte';

	/* «Запомнить на этом устройстве»: рядом с кодовой фразой в окнах синхронизации */
	let { checked = $bindable(true) }: { checked?: boolean } = $props();
</script>

<SettingsGroup>
	<SettingsRow tag="label" title="Запомнить на этом устройстве" subtitle="Иначе фразу придётся вводить после перезапуска">
		<SettingsSwitch {checked} onchange={(v) => (checked = v)} />
	</SettingsRow>
</SettingsGroup>
