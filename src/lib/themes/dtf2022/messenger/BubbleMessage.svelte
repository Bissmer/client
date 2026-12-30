<script lang="ts">
	import type { MessengerMessage } from '$lib/api/types';
	import MessageMedia from './MessageMedia.svelte';
	import MessageStatus from './MessageStatus.svelte';
	import MessageText from './MessageText.svelte';
	import { clockTime } from './view';

	let {
		message,
		mine,
		first,
		last,
		named,
		onretry,
		ondiscard
	}: {
		message: MessengerMessage;
		mine: boolean;
		/** Первое и последнее в группе подряд идущих сообщений автора */
		first: boolean;
		last: boolean;
		/** Групповой чат: над чужой группой сообщений стоит имя */
		named: boolean;
		onretry: () => void;
		ondiscard: () => void;
	} = $props();
</script>

<div class={['bubble-row', { 'bubble-row--mine': mine, 'bubble-row--first': first }]}>
	<div class={['bubble', { 'bubble--first': first, 'bubble--last': last, 'bubble--failed': message.failed }]}>
		{#if named && first && !mine && message.author?.name}
			<div class="bubble__author">{message.author.name}</div>
		{/if}

		{#if message.replyTo}
			<div class="bubble__reply">
				{#if message.replyTo.authorName}
					<div class="bubble__reply-author">{message.replyTo.authorName}</div>
				{/if}
				<div class="bubble__reply-text">{message.replyTo.text || 'Вложение'}</div>
			</div>
		{/if}

		{#if message.media?.length && !message.removed}
			<MessageMedia media={message.media} />
		{/if}

		<!-- Время плавает справа: у короткого сообщения встаёт в ту же строку, у длинного — под последней -->
		<div class="bubble__body">
			{#if message.removed}
				<span class="bubble__removed">Сообщение удалено</span>
			{:else if message.text}
				<MessageText text={message.text} />
			{/if}
			<span class="bubble__meta">
				{#if message.failed}
					<span class="bubble__error">Не отправлено</span>
					<button type="button" onclick={onretry}>Ещё раз</button>
					<button type="button" onclick={ondiscard}>Удалить</button>
				{:else}
					{#if message.isEdited}<span>изменено</span>{/if}
					<time>{clockTime(message.dtCreated)}</time>
					{#if mine}<MessageStatus {message} />{/if}
				{/if}
			</span>
		</div>
	</div>
</div>

<style>
	.bubble-row {
		display: flex;
		margin-top: 2px;
	}

	.bubble-row--first {
		margin-top: 10px;
	}

	.bubble-row--mine {
		justify-content: flex-end;
	}

	/* Внутри группы углы со стороны автора почти прямые: пузыри читаются как одна реплика */
	.bubble {
		--near-top: 5px;
		--near-bottom: 5px;

		max-width: min(80%, 520px);
		padding: 7px 12px;
		border-radius: var(--near-top) 14px 14px var(--near-bottom);
		background: var(--bg-secondary);
		font-size: 15px;
		line-height: 21px;
	}

	.bubble--first {
		--near-top: 14px;
	}

	.bubble--last {
		--near-bottom: 14px;
	}

	.bubble-row--mine .bubble {
		border-radius: 14px var(--near-top) var(--near-bottom) 14px;
		background: var(--bg-nav-tab-active);
	}

	.bubble__author,
	.bubble__reply-author {
		font-weight: 500;
	}

	.bubble__author {
		font-size: 13px;
		line-height: 18px;
		color: var(--text-link);
	}

	.bubble__reply {
		margin: 2px 0 6px;
		padding-left: 9px;
		border-left: 2px solid var(--color-blue);
		font-size: 13px;
		line-height: 18px;
	}

	.bubble__reply-text {
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
		color: var(--text-muted);
	}

	.bubble__body {
		display: flow-root;
	}

	.bubble__removed {
		color: var(--text-muted);
	}

	.bubble__meta {
		float: right;
		display: flex;
		align-items: center;
		gap: 4px;
		margin: 5px -2px 0 10px;
		color: var(--text-muted);
		font-size: 12px;
		line-height: 16px;
	}

	.bubble__meta :global(.message-status) {
		margin-left: -1px;
	}

	.bubble__meta :global(.message-status--read) {
		color: var(--color-accent);
	}

	.bubble__meta button {
		color: var(--text-link);
		font-size: inherit;
		cursor: pointer;
	}

	.bubble__error {
		color: var(--color-danger);
	}
</style>
