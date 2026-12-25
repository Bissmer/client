<script lang="ts">
	import { tick, untrack } from 'svelte';
	import { messenger } from '$lib/api/messenger.svelte';
	import { currentUser } from '$lib/api/currentUser.svelte';
	import { notify } from './ui/notify.svelte';
	import Preloader from './ui/Preloader.svelte';
	import BubbleMessage from './messenger/BubbleMessage.svelte';
	import PlainMessage from './messenger/PlainMessage.svelte';
	import { dateLabel, dayLabel, groupByDay, sameGroup } from './messenger/view';
	import { loadOnVisible } from './loadOnVisible';
	import { themeSettings } from './themeSettings.svelte';

	let { channelId, compact = false, active = true }: { channelId: string; compact?: boolean; active?: boolean } = $props();

	let listEl = $state<HTMLElement>();
	let inputEl = $state<HTMLTextAreaElement>();
	let lastChannelId = '';
	let firstMessageId: string | undefined;
	let lastMessageId: string | undefined;
	/** Чат уже прокручен вниз: до этого верх списка на виду, и старые сообщения подгрузились бы сразу */
	let settled = $state(false);
	/** Сколько было непрочитанных, когда чат открыли, и сообщение, перед которым стоит линия «Новые» */
	let unreadAtOpen: number | undefined;
	let newFromId = $state<string>();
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
	let days = $derived(groupByDay(thread.items));
	let canon = $derived(themeSettings.messengerCanon);
	let myId = $derived(currentUser.value ? String(currentUser.value.id) : undefined);

	// После ошибки сам не повторяет: для этого есть «Повторить» и переподключение
	$effect(() => {
		const cid = channelId;
		if (!cid) return;
		void messenger.ensureChannel(cid);
		const { loaded, loading, error } = messenger.threadOf(cid);
		if (!loaded && !loading && !error) void messenger.loadMessages(cid);
	});

	// Стоит до отметки о прочтении: она обнуляет счётчик
	$effect(() => {
		if (!channel || !myId) return;
		unreadAtOpen ??= channel.unreadCount;
		if (!unreadAtOpen || !thread.loaded) return;
		const theirs = thread.items.filter((msg) => msg.author?.id !== myId);
		newFromId = theirs[Math.max(0, theirs.length - unreadAtOpen)]?.id;
		unreadAtOpen = 0;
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
		if (switched) {
			settled = false;
			unreadAtOpen = undefined;
			newFromId = undefined;
		}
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

<div class={['messenger-chat', { 'messenger-chat--compact': compact, 'messenger-chat--canon': canon }]}>
	<div class="messenger-chat__list" bind:this={listEl}>
		{#if thread.items.length > 0}
			{#if thread.error}
				<button type="button" class="messenger-chat__retry" onclick={loadOlder}>Не удалось загрузить старые сообщения. Повторить</button>
			{:else if thread.hasMore}
				<div class="messenger-chat__older" {@attach settled ? loadOnVisible(loadOlder) : undefined}>
					{#if thread.loadingMore}<Preloader />{/if}
				</div>
			{/if}

			{#each days as { day, messages } (day)}
				<div class="messenger-chat__group">
					{#if messages[0].dtCreated}
						<div class="messenger-chat__day"><span>{canon ? dateLabel(messages[0].dtCreated) : dayLabel(messages[0].dtCreated)}</span></div>
					{/if}
					{#each messages as msg, i (msg.id || msg.idTmp || i)}
						{@const mine = myId !== undefined && msg.author?.id === myId}
						{@const first = !sameGroup(messages[i - 1], msg)}
						{@const onretry = () => reportFailure(messenger.retryMessage(msg))}
						{@const ondiscard = () => messenger.discardMessage(msg)}
						{#if canon}
							{#if msg.id === newFromId}
								<div class="messenger-chat__new"><span>Новые</span></div>
							{/if}
							<PlainMessage message={msg} {mine} {first} {compact} {onretry} {ondiscard} />
						{:else}
							<BubbleMessage message={msg} {mine} {first} last={!sameGroup(msg, messages[i + 1])} named={channel?.type === 2} {onretry} {ondiscard} />
						{/if}
					{/each}
				</div>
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
		<!-- В окне DTF кнопки не было: сообщение уходит по Enter -->
		{#if !canon || !compact}
			<button type="submit" class="messenger-chat__send" aria-label="Отправить" disabled={!messenger.draftOf(channelId).trim()}>
				{#if canon}
					<svg class="icon" width="28" height="28" aria-hidden="true"><use href="#messenger_send"></use></svg>
				{:else}
					<svg class="icon" width="22" height="22" aria-hidden="true"><use href="#v_send"></use></svg>
				{/if}
			</button>
		{/if}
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

	/* Канонический вид: мессенджер DTF, .chat-messages и .chat-form */
	.messenger-chat--canon .messenger-chat__list {
		padding: 24px 0 10px;
	}

	.messenger-chat--canon .messenger-chat__day {
		position: sticky;
		top: 0;
		z-index: 2;
		margin: 0;
		padding: 5px 0;
		font-size: 15px;
		line-height: 22px;
	}

	/* Липкая подпись встаёт к самому верху, а не под отступ списка */
	.messenger-chat--canon .messenger-chat__group .messenger-chat__day {
		top: -24px;
	}

	.messenger-chat--canon .messenger-chat__day span {
		display: inline-block;
		padding: 1px 8px;
		border-radius: 15px;
		background: color-mix(in srgb, var(--bg-card) 85%, transparent);
	}

	.messenger-chat__new {
		height: 1px;
		margin: 15px;
		background: var(--border-link);
		color: var(--text-link);
		font-size: 15px;
		line-height: 22px;
		text-align: center;
	}

	.messenger-chat__new span {
		display: inline-block;
		padding: 0 40px;
		background: var(--bg-card);
		transform: translateY(-50%);
	}

	.messenger-chat--canon.messenger-chat--compact :is(.messenger-chat__day, .messenger-chat__new) {
		font-size: 13px;
		line-height: 20px;
	}

	.messenger-chat--canon .messenger-chat__composer {
		min-height: 52px;
		margin: 0;
		border: 0;
		border-top: 1px solid var(--border-subtle-2);
		border-radius: 0;
		background: none;
		box-shadow: none;
	}

	.messenger-chat--canon .messenger-chat__input {
		padding: 14px 15px 14px;
		line-height: 22px;
	}

	.messenger-chat--canon .messenger-chat__send {
		width: 58px;
		height: 50px;
	}

	.messenger-chat--canon .messenger-chat__send:disabled {
		color: var(--text-placeholder);
	}

	@media (min-width: 720px) {
		.messenger-chat--canon .messenger-chat__input {
			font-size: 15px;
		}

		.messenger-chat--canon.messenger-chat--compact .messenger-chat__input {
			font-size: 14px;
		}
	}
</style>
