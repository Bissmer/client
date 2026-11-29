<script lang="ts" module>
	/** Вопрос перед действием, которое стоит переспросить */
	export interface ConfirmRequest {
		/** Коротко о действии, вопросом */
		title: string;
		/** Что произойдёт и что останется */
		text: string;
		/** Подпись кнопки называет действие */
		action: string;
		run: () => void;
		/** Отказались: кнопка, крестик, Escape или щелчок мимо окна */
		cancel?: () => void;
	}
</script>

<script lang="ts">
	import { onMount } from 'svelte';
	import Sheet from './Sheet.svelte';
	import SettingsButton from './SettingsButton.svelte';

	/*
	 * Подтверждение в стиле настроек вместо confirm() браузера. Всё, что здесь спрашивают, красная кнопка: действие
	 * что-то удаляет или разрывает. Фокус при открытии — на «Отмена», после закрытия возвращается туда, где был.
	 * Ставится внутри окна настроек: цвета берутся из его переменных.
	 */
	let { request, onclose }: { request: ConfirmRequest; onclose: () => void } = $props();

	// Снимается при создании окна, пока фокус ещё на том, что его открыло
	const opener = typeof document === 'undefined' ? null : (document.activeElement as HTMLElement | null);
	onMount(() => () => {
		if (opener?.isConnected) opener.focus({ preventScroll: true });
	});

	/** Закрыть окно и только потом выполнить: действие может убрать то, внутри чего окно нарисовано */
	function answer(then: (() => void) | undefined) {
		// `then` взят заранее: после onclose() пропа `request` уже нет
		onclose();
		then?.();
	}

	// Прежнее окно, пока уезжает, ещё слышит Escape: запроса у него может уже не быть
	const cancel = () => answer(request?.cancel);
	const accept = () => answer(request?.run);
</script>

<Sheet title={request.title} width="440px" onClose={cancel}>
	<p>{request.text}</p>

	{#snippet footer()}
		<SettingsButton focusOnMount onclick={cancel}>Отмена</SettingsButton>
		<SettingsButton variant="destructive" onclick={accept}>{request.action}</SettingsButton>
	{/snippet}
</Sheet>
