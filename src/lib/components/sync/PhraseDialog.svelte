<script lang="ts">
	import { errorMessage } from '$lib/errorMessage';
	import SettingsButton from '$lib/components/settings/SettingsButton.svelte';
	import Notice from '$lib/components/settings/Notice.svelte';
	import PhraseFields, { PHRASE_MISMATCH } from './PhraseFields.svelte';
	import RememberRow from './RememberRow.svelte';
	import Sheet from '$lib/components/settings/Sheet.svelte';

	/* Окно с кодовой фразой: ввести, чтобы открыть данные, или придумать новую */
	let { title, text, mode, note, action, variant = 'suggested', onsubmit, onclose }: {
		title: string;
		text?: string;
		mode: 'create' | 'enter';
		note?: string;
		action: string;
		variant?: 'suggested' | 'destructive';
		/** Бросает ошибку — она показывается в окне, и оно остаётся открытым */
		onsubmit: (phrase: string, remember: boolean) => Promise<unknown>;
		onclose: () => void;
	} = $props();

	let phrase = $state('');
	let repeat = $state('');
	let remember = $state(true);
	let busy = $state(false);
	let error = $state('');

	async function submit() {
		if (busy || !phrase) return;
		error = '';
		if (mode === 'create' && phrase !== repeat) {
			error = PHRASE_MISMATCH;
			return;
		}
		busy = true;
		try {
			await onsubmit(phrase, remember);
			onclose();
		} catch (e) {
			error = errorMessage(e);
		} finally {
			busy = false;
		}
	}
</script>

<Sheet {title} onClose={busy ? undefined : onclose}>
	{#if text}<p>{text}</p>{/if}
	<form
		onsubmit={(e) => {
			e.preventDefault();
			void submit();
		}}
	>
		<PhraseFields {mode} {note} bind:value={phrase} bind:repeat />
	</form>
	<RememberRow bind:checked={remember} />
	{#if error}
		<Notice tone="error">{error}</Notice>
	{/if}

	{#snippet footer()}
		<SettingsButton disabled={busy} onclick={onclose}>Отмена</SettingsButton>
		<SettingsButton {variant} disabled={busy || !phrase} onclick={submit}>{busy ? 'Подождите…' : action}</SettingsButton>
	{/snippet}
</Sheet>
