<script lang="ts">
	import { tick, untrack } from 'svelte';
	import { messenger } from '$lib/api/messenger.svelte';
	import { currentUser } from '$lib/api/currentUser.svelte';
	import { notify } from './ui/notify.svelte';
	import Preloader from './ui/Preloader.svelte';
	import BubbleMessage from './messenger/BubbleMessage.svelte';
	import { dayLabel, sameDay, sameGroup } from './messenger/view';
	import { loadOnVisible } from './loadOnVisible';

	let { channelId, compact = false, active = true }: { channelId: string; compact?: boolean; active?: boolean } = $props();

	let listEl = $state<HTMLElement>();
	let inputEl = $state<HTMLTextAreaElement>();
	let lastChannelId = '';
	let firstMessageId: string | undefined;
	let lastMessageId: string | undefined;
	/** Чат уже прокручен вниз: до этого верх списка на виду, и старые сообщения подгрузились бы сразу */
	let settled = $state(false);
	/** За какое состояние диалога отметку уже слали и сервер её не принял: сразу не повторяем */
	let failedRead = '';

	const MAX_INPUT_HEIGHT = 110;

	function resizeInput() {
		const el = inputEl;
		if (!el) return;
		el.style.height = 'auto';
		// scrollHeight не считает рамку: без неё у пустого поля появлялась полоса прокрутки
		el.style.height = `${Math.min(el.scrollHeight + el.offsetHeight - el.clientHeight, MAX_INPUT_HEIGHT)}px`;
	}

	let channel = $derived(messenger.channelById(channelId));
	let thread = $derived(messenger.threadOf(channelId));
	let myId = $derived(currentUser.value ? String(currentUser.value.id) : undefined);

	// После ошибки сам не повторяет: для этого есть «Повторить» и переподключение
	$effect(() => {
		const cid = channelId;
		if (!cid) return;
		void messenger.ensureChannel(cid);
		const { loaded, loading, error } = messenger.threadOf(cid);
		if (!loaded && !loading && !error) void messenger.loadMessages(cid);
	});

	// «Прочитано» собеседник видит, поэтому отметка уходит, только когда на чат и правда смотрят
	const isWatching = () => !document.hidden && document.hasFocus();
	let watching = $state(isWatching());

	$effect(() => {
		if (!watching) failedRead = ''; // вернутся — попробуем снова
		if (!active || !watching || !channel?.unreadCount) return;
		const attempt = `${channel.id}:${channel.lastMessage?.id}`;
		if (attempt === failedRead) return;
		failedRead = attempt;
		const { id } = channel;
		void untrack(() => messenger.markRead(id)).then((ok) => {
			if (ok && failedRead === attempt) failedRead = '';
		});
	});

	// Прокрутка вниз при открытии чата, при своём сообщении и при чужом, если пользователь у нижнего края. Старые сообщения
	// встают сверху, не сдвигая то, что на экране. Всё меряем до обновления DOM: после него сообщения уже добавили высоты
	$effect.pre(() => {
		const cid = channelId;
		const first = thread.items[0];
		const last = thread.items.at(-1);
		const el = untrack(() => listEl);
		const switched = cid !== lastChannelId;
		const appended = last?.id !== lastMessageId;
		const prepended = first?.id !== firstMessageId;
		lastChannelId = cid;
		firstMessageId = first?.id;
		lastMessageId = last?.id;
		if (switched) settled = false;
		if (!switched && !appended && !prepended) return;

		const fromBottom = el ? el.scrollHeight - el.scrollTop : 0;
		const nearBottom = !el || fromBottom - el.clientHeight < 120;
		const sentNow = last !== undefined && last.status < 0 && !last.failed;
		const toBottom = switched || (appended && (nearBottom || sentNow));
		void tick().then(() => {
			if (!listEl || cid !== channelId) return;
			if (toBottom) listEl.scrollTop = listEl.scrollHeight;
			else if (prepended) listEl.scrollTop = listEl.scrollHeight - fromBottom;
			if (thread.items.length > 0) settled = true;
		});
	});

	// У другого диалога свой черновик, а с ним и своя высота поля
	$effect(() => {
		void channelId;
		void tick().then(resizeInput);
	});

	/** `true` — старые сообщения добавились и могут быть ещё */
	async function loadOlder(): Promise<boolean> {
		const cid = channelId;
		await messenger.loadMessages(cid, true);
		const { hasMore, error } = messenger.threadOf(cid);
		return hasMore && !error;
	}

	/** Ошибка остаётся у самого сообщения с «Ещё раз», в плашке — её причина */
	async function reportFailure(sending: Promise<void>) {
		try {
			await sending;
		} catch (e) {
			notify.error((e as Error).message || 'Не удалось отправить сообщение');
		}
	}

	async function handleSend() {
		const text = messenger.draftOf(channelId);
		if (!text.trim()) return;
		messenger.setDraft(channelId, '');
		void reportFailure(messenger.sendMessage(channelId, text));
		await tick();
		resizeInput();
	}

	function onKeydown(e: KeyboardEvent) {
		if (e.key === 'Enter' && !e.shiftKey) {
			e.preventDefault();
			void handleSend();
		}
	}
</script>

<svelte:window onfocus={() => (watching = isWatching())} onblur={() => (watching = isWatching())} />
<svelte:document onvisibilitychange={() => (watching = isWatching())} />

<div class={['messenger-chat', compact && 'messenger-chat--compact']}>
	<div class="messenger-chat__list" bind:this={listEl}>
		{#if thread.items.length > 0}
			{#if thread.error}
				<button type="button" class="messenger-chat__retry" onclick={loadOlder}>Не удалось загрузить старые сообщения. Повторить</button>
			{:else if thread.hasMore && settled}
				<div class="messenger-chat__older" {@attach loadOnVisible(loadOlder)}>
					{#if thread.loadingMore}<Preloader />{/if}
				</div>
			{/if}

			{#each thread.items as msg, i (msg.id || msg.idTmp || i)}
				{@const prev = thread.items[i - 1]}
				{#if msg.dtCreated && (!prev || !sameDay(prev.dtCreated, msg.dtCreated))}
					<div class="messenger-chat__day">{dayLabel(msg.dtCreated)}</div>
				{/if}
				<BubbleMessage
					message={msg}
					mine={myId !== undefined && msg.author?.id === myId}
					first={!sameGroup(prev, msg)}
					last={!sameGroup(msg, thread.items[i + 1])}
					named={channel?.type === 2}
					onretry={() => reportFailure(messenger.retryMessage(msg))}
					ondiscard={() => messenger.discardMessage(msg)}
				/>
			{/each}
		{:else if thread.error}
			<div class="messenger-chat__status">
				<p>{thread.error}</p>
				<button type="button" class="messenger-chat__retry" onclick={() => messenger.loadMessages(channelId)}>Повторить</button>
			</div>
		{:else if thread.loaded}
			<p class="messenger-chat__status">Сообщений пока нет</p>
		{:else}
			<div class="messenger-chat__status"><Preloader /></div>
		{/if}
	</div>

	<form
		class="messenger-chat__composer"
		onsubmit={(e) => {
			e.preventDefault();
			void handleSend();
		}}
	>
		<textarea
			bind:this={inputEl}
			class="messenger-chat__input"
			rows="1"
			placeholder="Текст сообщения"
			aria-label="Текст сообщения"
			bind:value={() => messenger.draftOf(channelId), (text) => messenger.setDraft(channelId, text)}
			oninput={resizeInput}
			onkeydown={onKeydown}
		></textarea>
		<button type="submit" class="messenger-chat__send" aria-label="Отправить" disabled={!messenger.draftOf(channelId).trim()}>
			<svg class="icon" width="22" height="22" aria-hidden="true"><use href="#v_send"></use></svg>
		</button>
	</form>
</div>

<style>
	.messenger-chat {
		display: flex;
		flex: 1 1 auto;
		flex-direction: column;
		min-height: 0;
	}

	.messenger-chat__list {
		display: flex;
		flex: 1 1 auto;
		flex-direction: column;
		min-height: 0;
		padding: 8px 16px 12px;
		overflow-y: auto;
		overscroll-behavior: contain;
	}

	/* Короткая переписка стоит у поля ввода, а не под шапкой */
	.messenger-chat__list > :global(:first-child) {
		margin-top: auto;
	}

	.messenger-chat__older {
		display: flex;
		flex-shrink: 0;
		align-items: center;
		justify-content: center;
		height: 30px;
	}

	.messenger-chat__status {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 8px;
		margin: auto;
		padding: 20px 12px;
		color: var(--text-muted);
		font-size: 14px;
		text-align: center;
	}

	.messenger-chat__retry {
		color: var(--text-link);
		font-size: 14px;
		cursor: pointer;
	}

	.messenger-chat__day {
		margin: 18px 0 4px;
		color: var(--text-muted);
		font-size: 13px;
		line-height: 18px;
		text-align: center;
	}

	/* Поле ввода целиком — как редактор комментария: рамка и подсветка у формы, кнопка внутри */
	.messenger-chat__composer {
		display: flex;
		flex-shrink: 0;
		align-items: flex-end;
		margin: 0 12px 12px;
		border: 1px solid var(--border-input);
		border-radius: 10px;
		background: var(--bg-tertiary);
		transition: background-color 0.1s linear, border-color 0.1s linear, box-shadow 0.1s linear;
	}

	.messenger-chat__composer:focus-within {
		border-color: var(--color-blue);
		background: var(--bg-card);
		box-shadow: var(--focus-ring);
	}

	.messenger-chat__input {
		flex: 1 1 auto;
		min-width: 0;
		padding: 10px 0 10px 14px;
		border: 0;
		outline: 0;
		background: none;
		color: inherit;
		font: inherit;
		font-size: 16px;
		line-height: 22px;
		resize: none;
	}

	.messenger-chat__input::placeholder {
		color: var(--text-muted);
	}

	.messenger-chat__send {
		display: flex;
		flex-shrink: 0;
		align-items: center;
		justify-content: center;
		width: 44px;
		height: 42px;
		color: var(--color-blue);
		cursor: pointer;
	}

	.messenger-chat__send:hover {
		color: var(--color-blue-hover);
	}

	.messenger-chat__send:disabled {
		color: var(--text-disabled);
		cursor: default;
	}

	.messenger-chat--compact .messenger-chat__list {
		padding-inline: 12px;
	}

	.messenger-chat--compact .messenger-chat__composer {
		margin: 0 8px 8px;
	}

	.messenger-chat--compact .messenger-chat__input {
		font-size: 15px;
	}
</style>
