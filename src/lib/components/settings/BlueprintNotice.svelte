<script lang="ts">
	import Sheet from './Sheet.svelte';
	import SettingsButton from './SettingsButton.svelte';

	/* Предупреждение перед первым входом в визуальный редактор: он экспериментальный, и нужны отзывы */
	let { onaccept, onclose }: { onaccept: () => void; onclose: () => void } = $props();

	const TELEGRAM_URL = 'https://t.me/re_dtf';
</script>

<Sheet title="Визуальный редактор — эксперимент" width="440px" onClose={onclose}>
	<p>Он может сильно измениться, а может и вовсе исчезнуть. Всё, что в нём настраивается, есть и в обычных настройках.</p>
	<p>Попробуйте и расскажите, что удобно, а что мешает: <a href={TELEGRAM_URL} target="_blank" rel="noopener noreferrer">напишите в нашем Telegram-канале</a>. Так мы решим, что с ним делать дальше.</p>

	{#snippet footer()}
		<SettingsButton onclick={onclose}>Не сейчас</SettingsButton>
		<SettingsButton variant="suggested" focusOnMount onclick={onaccept}>Открыть редактор</SettingsButton>
	{/snippet}
</Sheet>

<style>
	p {
		margin: 0;
	}

	a {
		color: var(--st-accent);
		font-weight: 500;
	}

	a:hover {
		text-decoration: underline;
	}
</style>
