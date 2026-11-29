<script lang="ts">
	import { onMount } from 'svelte';
	import type { SourceState } from '$lib/api/sources/types';
	import Sheet from '$lib/components/settings/Sheet.svelte';
	import StatusScene from '$lib/components/settings/StatusScene.svelte';
	import BioActions from './BioActions.svelte';
	import { BioLogin } from './bioLogin.svelte';
	import BioSteps from './BioSteps.svelte';

	/*
	 * Вход в источник через «О себе»: та же сцена и те же этапы, что в окне подключения синхронизации,
	 * только без остальных шагов. Начинается сразу при открытии.
	 */
	let { source, onComplete, onCancel }: {
		source: SourceState;
		onComplete: () => void;
		onCancel: () => void;
	} = $props();

	const login = new BioLogin(() => source, {
		doneLabel: 'Готово',
		onDone: () => onComplete(),
		onCancel: () => onCancel()
	});

	onMount(() => {
		void login.run();
		return () => login.dispose();
	});
</script>

<!-- Крестика и закрытия по щелчку мимо нет: прервать вход можно только кнопкой -->
<Sheet title="Вход через re:connect" subtitle={source.manifest.name} flat>
	<StatusScene {...login.face} />
	<BioSteps steps={login.steps} note={login.note} />

	{#snippet footer()}
		<BioActions {login} />
	{/snippet}
</Sheet>
