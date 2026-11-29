<script lang="ts">
	import ConfirmDialog, { type ConfirmRequest } from './ConfirmDialog.svelte';

	/* Место для вопроса перед действием: пока `request` пуст, окна нет */
	let { request = $bindable() }: { request: ConfirmRequest | null } = $props();
</script>

<!-- Новый вопрос — новое окно: прежнее, ещё не уехавшее, уже погашено и не принимает нажатий -->
{#key request}
	{#if request}
		<ConfirmDialog {request} onclose={() => (request = null)} />
	{/if}
{/key}
