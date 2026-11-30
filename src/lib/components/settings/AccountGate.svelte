<script lang="ts">
	import type { Snippet } from 'svelte';
	import SettingsButton from './SettingsButton.svelte';
	import SettingsGroup from './SettingsGroup.svelte';
	import SettingsRow from './SettingsRow.svelte';
	import { authStorage } from '$lib/storage/auth.svelte';
	import { openOverlay } from '$lib/navigation';

	/* Настройки DTF видны только вошедшему: без входа вместо них приглашение войти */
	let { children, title, nested = false }: { children: Snippet; title?: string; nested?: boolean } = $props();
</script>

{#if authStorage.isAuthenticated}
	{@render children()}
{:else}
	<SettingsGroup {title} layout={nested ? 'subgroup' : 'card'}>
		<SettingsRow title="Нужен вход в DTF" subtitle="Эти настройки хранятся в вашем аккаунте">
			<SettingsButton variant="suggested" onclick={() => openOverlay({ type: 'login' })}>Войти</SettingsButton>
		</SettingsRow>
	</SettingsGroup>
{/if}
