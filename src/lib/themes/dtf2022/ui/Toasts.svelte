<script lang="ts">
	import { onMount } from 'svelte';
	import { sourceUpdates } from '$lib/api/sources/updates.svelte';
	import { openSettings } from '$lib/navigation';
	import Toast from './Toast.svelte';
	import { notify, toasts } from './notify.svelte';

	// Находки фоновой проверки источников: проверку запускает корневой layout, сообщает о них тема
	onMount(() =>
		sourceUpdates.onFound((found) =>
			notify.info(
				found.length === 1 ? `Есть обновление источника «${found[0].manifest.name}»` : `Есть обновления источников: ${found.length}`,
				{ label: 'Открыть', onclick: () => openSettings(undefined, 'sources') }
			)
		)
	);
</script>

<div class="notify" aria-live="polite">
	{#each toasts.items as toast (toast.id)}
		<Toast type={toast.type} message={toast.message} actions={toast.actions} onhide={() => toasts.remove(toast.id)} />
	{/each}
</div>

<style>
	.notify {
		position: fixed;
		z-index: 2000;
		right: 0;
		top: 67px;
		width: 350px;
		overflow: hidden;
		padding: 5px 20px;
	}

	.notify:empty {
		display: none;
	}

	@media (max-width: 859px) {
		.notify {
			width: 100%;
			padding-left: 16px;
			padding-right: 16px;
		}
	}
</style>
