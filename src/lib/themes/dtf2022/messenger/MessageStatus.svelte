<script lang="ts">
	import type { MessengerMessage } from '$lib/api/types';

	/** Состояние своего сообщения: отправляется, доставлено, прочитано */
	let { message }: { message: MessengerMessage } = $props();

	let label = $derived(message.status < 0 ? 'Отправляется' : message.status === 2 ? 'Прочитано' : 'Доставлено');
</script>

<span class={['message-status', message.status === 2 && 'message-status--read']} role="img" aria-label={label} title={label}>
	{#if message.status < 0}
		<span class="message-status__loader"></span>
	{:else}
		<svg class="icon" width="16" height="16" aria-hidden="true"><use href={message.status === 2 ? '#messenger_read' : '#messenger_delivered'}></use></svg>
	{/if}
</span>

<style>
	.message-status {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		flex-shrink: 0;
		width: 16px;
		height: 16px;
	}

	.message-status__loader {
		width: 10px;
		height: 10px;
		border: 1.5px solid currentColor;
		border-right-color: transparent;
		border-radius: 50%;
		opacity: 0.6;
		animation: message-status-spin 0.8s linear infinite;
	}

	@keyframes message-status-spin {
		to {
			rotate: 360deg;
		}
	}
</style>
