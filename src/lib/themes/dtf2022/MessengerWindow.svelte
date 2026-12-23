<script lang="ts">
	import { MediaQuery } from 'svelte/reactivity';
	import { resolve } from '$app/paths';
	import { messenger } from '$lib/api/messenger.svelte';
	import { getMessagesPath, getProfilePath, openMessages, openProfile } from '$lib/navigation';
	import MessengerChat from './MessengerChat.svelte';
	import Avatar from './messenger/Avatar.svelte';
	import { peerIdOf } from './messenger/view';

	// На мобильном диалоги открываются на странице /messages. Окно не прячем стилями, а не рисуем: иначе невидимый чат отмечал бы сообщения прочитанными
	const mobile = new MediaQuery('max-width: 719px');
	let channelId = $derived(mobile.current ? null : messenger.floatingChannelId);
	let minimized = $derived(messenger.floatingMinimized);
	let channel = $derived(channelId ? messenger.channelById(channelId) : undefined);
	let peerUserId = $derived(peerIdOf(channelId, channel));

	function expandToPage(e: MouseEvent) {
		if (!channelId) return;
		const cid = channelId;
		messenger.closeFloating();
		openMessages(e, cid);
	}
</script>

{#if channelId}
	<aside class={['messenger-window', minimized && 'messenger-window--minimized']} aria-label="Окно диалога">
		<header class="messenger-window__header">
			<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
			<div class="messenger-window__title-area" onclick={() => messenger.toggleFloatingMinimized()}>
				<Avatar url={channel?.avatarUrl} title={channel?.title} size={28} />
				{#if peerUserId}
					<a
						class="messenger-window__name"
						href={resolve(getProfilePath(peerUserId) as any)}
						onclick={(e) => {
							e.stopPropagation();
							openProfile(e, peerUserId);
						}}
					>
						{channel?.title || 'Диалог'}
					</a>
				{:else}
					<span class="messenger-window__name">{channel?.title || 'Диалог'}</span>
				{/if}
			</div>

			<div class="messenger-window__actions">
				<a
					class="messenger-window__btn"
					href={resolve(getMessagesPath(channelId) as any)}
					title="Открыть на странице"
					aria-label="Открыть на странице"
					onclick={expandToPage}
				>
					<svg class="icon" width="20" height="20" aria-hidden="true"><use href="#v_maximize"></use></svg>
				</a>
				<button
					type="button"
					class="messenger-window__btn"
					title={minimized ? 'Развернуть' : 'Свернуть'}
					aria-label={minimized ? 'Развернуть' : 'Свернуть'}
					onclick={() => messenger.toggleFloatingMinimized()}
				>
					<svg class="icon" width="20" height="20" aria-hidden="true"><use href={minimized ? '#v_chevron_up' : '#v_chevron_down'}></use></svg>
				</button>
				<button
					type="button"
					class="messenger-window__btn"
					title="Закрыть"
					aria-label="Закрыть"
					onclick={() => messenger.closeFloating()}
				>
					<svg class="icon" width="20" height="20" aria-hidden="true"><use href="#v_close"></use></svg>
				</button>
			</div>
		</header>

		{#if !minimized}
			<MessengerChat {channelId} compact />
		{/if}
	</aside>
{/if}

<style>
	.messenger-window {
		position: fixed;
		right: 20px;
		bottom: 0;
		z-index: 95;
		display: flex;
		flex-direction: column;
		width: 360px;
		height: 480px;
		max-height: calc(100vh - var(--header-height) - 16px);
		overflow: hidden;
		border-radius: 12px 12px 0 0;
		background: var(--bg-card);
		color: var(--text-primary);
		box-shadow: var(--shadow-dropdown), var(--shadow-picker);
	}

	.messenger-window--minimized {
		height: auto;
	}

	.messenger-window__header {
		display: flex;
		flex-shrink: 0;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		height: 48px;
		padding: 0 8px 0 12px;
	}

	.messenger-window:not(.messenger-window--minimized) .messenger-window__header {
		border-bottom: 1px solid var(--border-subtle);
	}

	.messenger-window__title-area {
		display: flex;
		flex: 1 1 auto;
		align-items: center;
		gap: 10px;
		align-self: stretch;
		min-width: 0;
		cursor: pointer;
	}

	.messenger-window__name {
		overflow: hidden;
		color: inherit;
		font-size: 15px;
		font-weight: 500;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	a.messenger-window__name:hover {
		color: var(--text-hover);
	}

	.messenger-window__actions {
		display: flex;
		flex-shrink: 0;
	}

	.messenger-window__btn {
		display: flex;
		padding: 6px;
		border-radius: 8px;
		color: var(--text-muted);
		cursor: pointer;
	}

	.messenger-window__btn:hover {
		background: var(--bg-card-hover);
		color: var(--text-primary);
	}
</style>
