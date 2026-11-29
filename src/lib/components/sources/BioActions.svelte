<script lang="ts">
	import SettingsButton from '$lib/components/settings/SettingsButton.svelte';
	import type { BioLogin } from './bioLogin.svelte';

	/* Кнопки входа через «О себе» для подвала окна */
	let { login }: { login: BioLogin } = $props();
</script>

{#each login.actions as action, i (i)}
	<SettingsButton variant={action.variant} disabled={action.disabled} onclick={action.run}>{action.label}</SettingsButton>
{/each}
