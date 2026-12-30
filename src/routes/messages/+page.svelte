<script lang="ts">
	import { page } from '$app/state';
	import MessagesContent from '$lib/components/MessagesContent.svelte';

	// Выбор диалога меняет адрес без навигации: page.url остаётся прежним, новый лежит в page.shallow.
	// Пока поверх открыт оверлей, адрес принадлежит ему — сохраняем текущий диалог
	let current: string | undefined;
	let channelId = $derived.by(() => {
		if (!page.state.overlays?.length) current = (page.shallow?.url ?? page.url).searchParams.get('chat') || undefined;
		return current;
	});
	// Под открытой поверх страницей чат не виден: прочитанным ничего не отмечаем
	const isActive = $derived(!page.state.overlays?.some((o) => o.presentation === 'page'));
</script>

<svelte:head>
	<title>reDTF - Сообщения</title>
</svelte:head>

<MessagesContent {channelId} active={isActive} />
