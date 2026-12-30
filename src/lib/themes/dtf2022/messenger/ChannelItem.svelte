<script lang="ts">
	import type { MessengerChannel } from '$lib/api/types';
	import Avatar from './Avatar.svelte';
	import { channelTime, previewText } from './view';

	let {
		channel,
		mine,
		selected,
		onclick
	}: {
		channel: MessengerChannel;
		/** Последнее сообщение — своё */
		mine: boolean;
		selected: boolean;
		onclick: () => void;
	} = $props();
</script>

<button
	type="button"
	class={['channel-item', { 'channel-item--unread': channel.unreadCount > 0, 'channel-item--selected': selected }]}
	aria-current={selected || undefined}
	{onclick}
>
	<Avatar url={channel.avatarUrl} title={channel.title} size={40} />
	<span class="channel-item__main">
		<span class="channel-item__line">
			<span class="channel-item__title">{channel.title}</span>
			<time class="channel-item__time">{channelTime(channel.lastMessage?.dtCreated || channel.dtUpdated)}</time>
		</span>
		<span class="channel-item__line">
			<span class="channel-item__preview">{previewText(channel, mine)}</span>
			{#if channel.unreadCount > 0}
				<span class="channel-item__badge">{channel.unreadCount}</span>
			{/if}
		</span>
	</span>
</button>

<style>
	.channel-item {
		display: flex;
		align-items: center;
		gap: 12px;
		width: 100%;
		padding: 9px 10px;
		border-radius: 8px;
		color: var(--text-primary);
		text-align: left;
		cursor: pointer;
	}

	.channel-item:hover {
		background: var(--bg-card-hover);
	}

	.channel-item--selected,
	.channel-item--selected:hover {
		background: var(--bg-nav-tab-active);
	}

	.channel-item__main {
		display: flex;
		flex: 1;
		flex-direction: column;
		gap: 2px;
		min-width: 0;
	}

	.channel-item__line {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
	}

	.channel-item__title,
	.channel-item__preview {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.channel-item__title {
		font-size: 15px;
		font-weight: 500;
		line-height: 20px;
	}

	.channel-item__time {
		flex-shrink: 0;
		color: var(--text-muted);
		font-size: 12px;
		line-height: 16px;
	}

	.channel-item__preview {
		color: var(--text-muted);
		font-size: 14px;
		line-height: 19px;
	}

	.channel-item--unread .channel-item__preview {
		color: var(--text-primary);
	}

	.channel-item__badge {
		flex-shrink: 0;
		min-width: 18px;
		padding: 0 5px;
		border-radius: 9px;
		background: var(--color-blue);
		color: var(--text-on-accent);
		font-size: 11px;
		font-weight: 500;
		line-height: 18px;
		text-align: center;
	}
</style>
