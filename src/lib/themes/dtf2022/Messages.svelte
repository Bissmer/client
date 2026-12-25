<script lang="ts">
	import { MediaQuery } from 'svelte/reactivity';
	import { resolve } from '$app/paths';
	import { messenger } from '$lib/api/messenger.svelte';
	import { getProfilePath, openOverlay, openProfile, popSubstate, pushSubstate } from '$lib/navigation';
	import MessengerPanel from './MessengerPanel.svelte';
	import MessengerChat from './MessengerChat.svelte';
	import Avatar from './messenger/Avatar.svelte';
	import { peerIdOf } from './messenger/view';
	import { themeSettings } from './themeSettings.svelte';

	let { channelId, active = true, onchatopen }: { channelId?: string; active?: boolean; onchatopen?: (open: boolean) => void } = $props();

	const mobile = new MediaQuery('max-width: 719px');

	$effect(() => {
		onchatopen?.(Boolean(channelId));
	});

	let canon = $derived(themeSettings.messengerCanon);
	let selectedChannel = $derived(channelId ? messenger.channelById(channelId) : undefined);
	let peerUserId = $derived(peerIdOf(channelId, selectedChannel));

	/** Выбранный диалог живёт в адресе. На мобильном он закрывает список, поэтому «Назад» сначала возвращает к списку */
	async function selectChannel(id: string) {
		if (mobile.current && !channelId) await pushSubstate(() => {});
		await openOverlay({ type: 'messages', data: { channelId: id } });
	}

	function backToList() {
		// Чат открыт сразу по адресу: шага со списком в истории нет
		if (!popSubstate()) void openOverlay({ type: 'messages' });
	}
</script>

<div class={['messages-page', { 'messages-page--chat-open': channelId, 'messages-page--canon': canon }]}>
	<div class="messages-page__list">
		<MessengerPanel page {active} selectedId={channelId} onselect={selectChannel} />
	</div>

	<div class="messages-page__chat">
		{#if channelId}
			<header class="messages-chat-header">
				<button type="button" class="messages-chat-header__back" aria-label="К списку диалогов" onclick={backToList}>
					<svg class="icon" width="22" height="22" aria-hidden="true"><use href="#v_arrow_left"></use></svg>
				</button>
				{#snippet peer()}
					<Avatar url={selectedChannel?.avatarUrl} title={selectedChannel?.title} seed={canon ? channelId : undefined} size={36} />
					<span class="messages-chat-header__title">{selectedChannel?.title || 'Диалог'}</span>
				{/snippet}
				{#if peerUserId}
					<a class="messages-chat-header__peer" href={resolve(getProfilePath(peerUserId) as any)} onclick={(e) => openProfile(e, peerUserId)}>
						{@render peer()}
					</a>
				{:else}
					<div class="messages-chat-header__peer">{@render peer()}</div>
				{/if}
			</header>
			<MessengerChat {channelId} {active} />
		{:else}
			<p class="messages-page__empty">Выберите диалог</p>
		{/if}
	</div>
</div>

<style>
	.messages-page {
		display: grid;
		grid-template-columns: 300px minmax(0, 1fr);
		width: 100%;
		max-width: 960px;
		height: calc(100vh - var(--header-height) - 32px);
		min-height: 460px;
		margin: 16px 0;
		border-radius: 8px;
		background: var(--bg-card);
		color: var(--text-primary);
		box-shadow: var(--shadow-card);
		overflow: hidden;
	}

	.messages-page__list {
		border-right: 1px solid var(--border-subtle);
		min-height: 0;
		overflow: hidden;
	}

	.messages-page__chat {
		display: flex;
		flex-direction: column;
		min-height: 0;
		min-width: 0;
	}

	.messages-chat-header {
		display: flex;
		flex-shrink: 0;
		align-items: center;
		height: 57px;
		padding: 0 16px;
		border-bottom: 1px solid var(--border-subtle);
	}

	.messages-chat-header__back {
		display: none;
		margin: 0 4px 0 -8px;
		padding: 8px;
		color: inherit;
		cursor: pointer;
	}

	.messages-chat-header__peer {
		display: flex;
		align-items: center;
		gap: 12px;
		min-width: 0;
		color: inherit;
	}

	.messages-chat-header__title {
		overflow: hidden;
		font-size: 16px;
		font-weight: 500;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	a.messages-chat-header__peer:hover {
		color: var(--text-hover);
	}

	.messages-page__empty {
		margin: auto;
		color: var(--text-muted);
		font-size: 15px;
	}

	/* Канонический вид: мессенджер DTF, .chat__header и ширина колонки диалогов */
	.messages-page--canon {
		grid-template-columns: minmax(0, 375px) minmax(0, 1fr);
	}

	.messages-page--canon .messages-chat-header {
		height: 51px;
		padding: 0 15px;
	}

	.messages-page--canon .messages-chat-header,
	.messages-page--canon .messages-page__list {
		border-color: var(--border-subtle-2);
	}

	.messages-page--canon .messages-chat-header__peer {
		gap: 10px;
	}

	.messages-page--canon .messages-chat-header__title {
		font-size: 15px;
		font-weight: 700;
	}

	.messages-page--canon .messages-chat-header__back {
		color: var(--color-blue);
	}

	@media (max-width: 719px) {
		.messages-page {
			display: flex;
			flex-direction: column;
			max-width: none;
			height: calc(100dvh - var(--header-height) - var(--mobile-bar-height));
			min-height: 0;
			margin: 0;
			border-radius: 0;
			box-shadow: none;
		}

		.messages-page__list {
			flex: 1 1 auto;
			border-right: none;
		}

		.messages-page__chat {
			display: none;
			flex: 1 1 auto;
		}

		.messages-page--chat-open .messages-page__list {
			display: none;
		}

		.messages-page--chat-open .messages-page__chat {
			display: flex;
		}

		.messages-chat-header__back {
			display: flex;
		}
	}
</style>
