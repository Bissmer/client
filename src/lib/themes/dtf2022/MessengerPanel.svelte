<script lang="ts">
	import { resolve } from '$app/paths';
	import { messenger } from '$lib/api/messenger.svelte';
	import { currentUser } from '$lib/api/currentUser.svelte';
	import { openMessages } from '$lib/navigation';
	import { authStorage } from '$lib/storage/auth.svelte';
	import Preloader from './ui/Preloader.svelte';
	import ChannelItem from './messenger/ChannelItem.svelte';
	import { loadOnVisible } from './loadOnVisible';

	let {
		page = false,
		active = true,
		selectedId,
		onselect,
		onclose
	}: {
		page?: boolean;
		active?: boolean;
		selectedId?: string;
		onselect: (channelId: string) => void;
		onclose?: () => void;
	} = $props();

	let myId = $derived(currentUser.value ? String(currentUser.value.id) : undefined);

	// После ошибки сам не повторяет: для этого есть «Повторить» и переподключение
	$effect(() => {
		if (authStorage.isAuthenticated && active && !messenger.channelsLoaded && !messenger.channelsLoading && !messenger.channelsError) {
			void messenger.loadChannels();
		}
	});

	/** `true` — страница добавилась и есть ещё */
	async function loadMore(): Promise<boolean> {
		await messenger.loadChannels(false);
		return messenger.hasMoreChannels && !messenger.channelsError;
	}
</script>

<div class={['messenger-panel', page && 'messenger-panel--page']}>
	<header class="messenger-panel__header">
		<span class="messenger-panel__title">Сообщения</span>
		{#if authStorage.isAuthenticated && messenger.channelsLoaded}
			<button
				type="button"
				class={['messenger-panel__refresh', messenger.channelsLoading && 'messenger-panel__refresh--busy']}
				title="Обновить"
				aria-label="Обновить"
				disabled={messenger.channelsLoading}
				onclick={() => messenger.loadChannels(true)}
			>
				<svg class="icon" width="20" height="20" aria-hidden="true"><use href="#v_refresh"></use></svg>
			</button>
		{/if}
	</header>

	<div class="messenger-panel__body">
		{#if !authStorage.isAuthenticated}
			<p class="messenger-panel__status">Войдите, чтобы видеть сообщения</p>
		{:else if messenger.channelsError && messenger.channels.length === 0}
			<div class="messenger-panel__status">
				<p>{messenger.channelsError}</p>
				<button type="button" class="messenger-panel__retry" onclick={() => messenger.loadChannels(true)}>Повторить</button>
			</div>
		{:else if messenger.channelsLoading && messenger.channels.length === 0}
			<div class="messenger-panel__loader"><Preloader /></div>
		{:else if messenger.channels.length === 0}
			<p class="messenger-panel__status">Пока нет диалогов. Начать общение можно кнопкой «Написать» в профиле пользователя.</p>
		{:else}
			<div class="messenger-panel__list">
				{#each messenger.channels as channel (channel.id)}
					<ChannelItem
						{channel}
						mine={myId !== undefined && channel.lastMessage?.author?.id === myId}
						selected={selectedId !== undefined && (selectedId === channel.id || selectedId === channel.idOriginal)}
						onclick={() => onselect(channel.id)}
					/>
				{/each}
				{#if messenger.channelsError}
					<button type="button" class="messenger-panel__retry" onclick={loadMore}>Не удалось загрузить. Повторить</button>
				{:else if messenger.hasMoreChannels && active}
					<div class="messenger-panel__more" {@attach loadOnVisible(loadMore)}>
						{#if messenger.channelsLoading}<Preloader />{/if}
					</div>
				{/if}
			</div>
		{/if}
	</div>

	{#if !page}
		<footer class="messenger-panel__footer">
			<a
				href={resolve('/messages')}
				class="messenger-panel__footer-link"
				onclick={(e) => {
					openMessages(e);
					onclose?.();
				}}
			>
				Все сообщения
			</a>
		</footer>
	{/if}
</div>

<style>
	.messenger-panel {
		display: flex;
		flex-direction: column;
		min-height: 0;
		color: var(--text-primary);
	}

	.messenger-panel--page {
		height: 100%;
	}

	.messenger-panel__header {
		display: flex;
		flex-shrink: 0;
		align-items: center;
		justify-content: space-between;
		padding: 10px 16px 6px;
	}

	.messenger-panel__title {
		font-size: 15px;
		font-weight: 500;
		line-height: 24px;
	}

	/* Вровень с шапкой открытого чата */
	.messenger-panel--page .messenger-panel__header {
		height: 57px;
		padding: 0 16px;
	}

	.messenger-panel--page .messenger-panel__title {
		font-size: 20px;
	}

	.messenger-panel__refresh {
		display: flex;
		margin: -6px;
		padding: 6px;
		border-radius: 8px;
		color: var(--text-muted);
		cursor: pointer;
	}

	.messenger-panel__refresh:hover {
		background: var(--bg-card-hover);
		color: var(--text-primary);
	}

	.messenger-panel__refresh--busy .icon {
		animation: messenger-panel-spin 0.8s linear infinite;
	}

	@keyframes messenger-panel-spin {
		to {
			rotate: 360deg;
		}
	}

	.messenger-panel__body {
		flex: 1 1 auto;
		min-height: 0;
		overflow-y: auto;
		overscroll-behavior: contain;
	}

	.messenger-panel:not(.messenger-panel--page) .messenger-panel__body {
		max-height: 420px;
	}

	.messenger-panel__list {
		padding: 0 6px 6px;
	}

	.messenger-panel__status {
		margin: 0;
		padding: 24px 16px;
		color: var(--text-muted);
		font-size: 14px;
		line-height: 20px;
		text-align: center;
	}

	.messenger-panel__loader,
	.messenger-panel__more {
		display: flex;
		align-items: center;
		justify-content: center;
		min-height: 40px;
	}

	.messenger-panel__loader {
		padding: 28px 16px;
	}

	.messenger-panel__retry {
		width: 100%;
		padding: 10px;
		color: var(--text-link);
		font-size: 14px;
		text-align: center;
		cursor: pointer;
	}

	.messenger-panel__footer {
		flex-shrink: 0;
		border-top: 1px solid var(--border-subtle);
	}

	.messenger-panel__footer-link {
		display: block;
		padding: 13px 16px;
		color: var(--text-link);
		font-size: 14px;
		font-weight: 500;
		line-height: 18px;
		text-align: center;
	}

	.messenger-panel__footer-link:hover {
		color: var(--text-hover);
	}
</style>
