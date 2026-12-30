<script lang="ts">
	import type { MessengerChannel } from '$lib/api/types';
	import Avatar from './Avatar.svelte';
	import MessageStatus from './MessageStatus.svelte';
	import { plainChannelTime, plainPreviewText } from './view';

	/** Строка диалога как в мессенджере DTF: на странице крупнее, в выпадашке шапки мельче */
	let {
		channel,
		mine,
		selected,
		page,
		onclick
	}: {
		channel: MessengerChannel;
		mine: boolean;
		selected: boolean;
		page: boolean;
		onclick: () => void;
	} = $props();

	let last = $derived(channel.lastMessage);
</script>

<button type="button" class={['channel-item', { 'channel-item--page': page, 'channel-item--current': selected }]} aria-current={selected || undefined} {onclick}>
	<Avatar url={channel.avatarUrl} title={channel.title} seed={channel.id} size={page ? 48 : 36} />
	<span class="channel-item__info">
		<span class="channel-item__line">
			<span class="channel-item__name">{channel.title}</span>
			<time class="channel-item__time">{plainChannelTime(last?.dtCreated || channel.dtUpdated)}</time>
		</span>
		<span class="channel-item__line">
			<span class="channel-item__message">
				{#if last && !last.text && !last.removed && last.media?.length}
					<svg class="icon" width="12" height="12" aria-hidden="true"><use href="#messenger_attach"></use></svg>
				{/if}
				{plainPreviewText(channel, mine)}
			</span>
			{#if channel.unreadCount > 0}
				<span class={['channel-item__unread', channel.isMuted && 'channel-item__unread--muted']}>{channel.unreadCount}</span>
			{:else if mine && last}
				<span class="channel-item__status"><MessageStatus message={last} /></span>
			{/if}
		</span>
	</span>
</button>

<style>
	.channel-item {
		--row-font: 13px;

		display: flex;
		width: 100%;
		color: var(--text-primary);
		font-size: var(--row-font);
		text-align: left;
		cursor: pointer;
	}

	.channel-item--page {
		--row-font: 15px;
	}

	.channel-item > :global(.avatar) {
		margin: 12px 12px 12px 15px;
	}

	.channel-item__info {
		display: flex;
		flex: 1;
		flex-direction: column;
		justify-content: center;
		gap: 4px;
		min-width: 0;
		padding-right: 20px;
		border-top: 1px solid var(--border-subtle);
	}

	.channel-item--page .channel-item__info {
		border-top-color: var(--border-subtle-2);
	}

	/* Линия между строками пропадает у первой строки и вокруг той, что под курсором или выбрана */
	.channel-item:first-child .channel-item__info,
	.channel-item--current .channel-item__info,
	:global(.channel-item--current) + .channel-item .channel-item__info,
	.channel-item:hover .channel-item__info,
	:global(.channel-item:hover) + .channel-item .channel-item__info {
		border-top-color: transparent;
	}

	.channel-item:hover {
		background: var(--bg-highlight);
	}

	.channel-item--current {
		background: var(--color-blue);
		color: var(--text-on-accent);
	}

	.channel-item--current:hover {
		background: var(--color-blue-hover);
	}

	.channel-item__line {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
		line-height: 18px;
	}

	.channel-item__name,
	.channel-item__message {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.channel-item__name {
		font-weight: 500;
	}

	.channel-item__time,
	.channel-item__status {
		flex-shrink: 0;
		color: var(--text-muted);
	}

	.channel-item__time {
		font-size: 12px;
	}

	.channel-item--page .channel-item__time {
		font-size: 15px;
	}

	.channel-item--current .channel-item__time,
	.channel-item--current .channel-item__status {
		color: inherit;
		opacity: 0.7;
	}

	.channel-item__status {
		display: flex;
	}

	.channel-item__unread {
		flex-shrink: 0;
		min-width: 20px;
		padding: 1px 5px;
		border-radius: 10px;
		background: var(--color-blue);
		color: var(--text-on-accent);
		font-size: 11px;
		line-height: 13px;
		text-align: center;
	}

	.channel-item__unread--muted {
		background: var(--text-muted);
	}
</style>
