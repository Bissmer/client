<script lang="ts">
	import type { MessengerMessage } from '$lib/api/types';
	import Avatar from './Avatar.svelte';
	import MessageMedia from './MessageMedia.svelte';
	import MessageStatus from './MessageStatus.svelte';
	import MessageText from './MessageText.svelte';
	import { clockTime } from './view';

	/** Сообщение как в мессенджере DTF: плоская строка, слева аватар и имя, справа состояние и время */
	let {
		message,
		mine,
		first,
		compact,
		onretry,
		ondiscard
	}: {
		message: MessengerMessage;
		mine: boolean;
		first: boolean;
		compact: boolean;
		onretry: () => void;
		ondiscard: () => void;
	} = $props();

	// У картинки автор подписан всегда, даже если предыдущее сообщение тоже его
	let headed = $derived(first || !!message.media?.length);
</script>

<div class={['plain', { 'plain--headed': headed, 'plain--compact': compact }]}>
	{#if headed}
		<Avatar url={message.author?.avatarUrl} title={message.author?.name} seed={message.author?.id} size={36} />
	{/if}

	<div class="plain__content">
		{#if headed}
			<div class="plain__name">{message.author?.name ?? 'Пользователь'}</div>
		{/if}

		{#if message.replyTo}
			<div class="plain__reply">
				{#if message.replyTo.authorName}
					<div class="plain__reply-name">{message.replyTo.authorName}</div>
				{/if}
				<div class="plain__reply-text">{message.replyTo.text || 'Изображение'}</div>
			</div>
		{/if}

		{#if message.removed}
			<div class="plain__removed">Сообщение удалено</div>
		{:else}
			{#if message.text}
				<div class="plain__text"><MessageText text={message.text} /></div>
			{/if}
			{#if message.media?.length}
				<div class="plain__media"><MessageMedia media={message.media} /></div>
			{/if}
		{/if}

		{#if message.failed}
			<div class="plain__failed">
				Не отправлено
				<button type="button" onclick={onretry}>Ещё раз</button>
				<button type="button" onclick={ondiscard}>Удалить</button>
			</div>
		{/if}
	</div>

	<div class="plain__right">
		{#if message.isEdited}<span>изм.</span>{/if}
		{#if mine && !message.failed}<MessageStatus {message} />{/if}
		<time>{clockTime(message.dtCreated)}</time>
	</div>
</div>

<style>
	.plain {
		display: flex;
		flex-shrink: 0;
		padding: 6px 15px 6px 61px;
		font-size: 15px;
		line-height: 22px;
	}

	.plain--headed {
		padding-left: 15px;
	}

	.plain--compact {
		font-size: 14px;
		line-height: 20px;
	}

	.plain > :global(.avatar) {
		margin: 4px 10px 4px 0;
	}

	.plain__content {
		flex: 1;
		min-width: 0;
	}

	.plain__name {
		font-weight: 500;
	}

	.plain__reply {
		margin: 6px 0;
		padding-left: 10px;
		border-left: 2px solid var(--border-subtle-3);
		font-size: 13px;
		line-height: 18px;
	}

	.plain__reply-name {
		font-weight: 700;
	}

	.plain__reply-text {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.plain__text {
		max-width: 640px;
	}

	.plain__media {
		margin-top: 6px;
	}

	.plain__removed {
		color: var(--text-muted);
	}

	.plain__failed {
		color: var(--color-danger);
		font-size: 13px;
	}

	.plain__failed button {
		margin-left: 6px;
		color: var(--text-link);
		font-size: inherit;
		cursor: pointer;
	}

	.plain__right {
		display: flex;
		flex-shrink: 0;
		align-items: center;
		justify-content: flex-end;
		gap: 10px;
		min-width: 60px;
		height: 22px;
		margin-left: 10px;
		color: var(--text-muted);
		font-size: 13px;
	}

	.plain--compact .plain__right {
		height: 20px;
	}

	.plain__right :global(.message-status--read) {
		color: var(--color-blue);
	}
</style>
