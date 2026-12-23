import { SvelteMap } from 'svelte/reactivity';
import { untrack } from 'svelte';
import { api } from './index.svelte';
import { currentUser } from './currentUser.svelte';
import { authStorage } from '$lib/storage/auth.svelte';
import type { MessengerChannel, MessengerMessage, RealtimeMessengerEvent } from './types';

/** Размер страницы списка чатов в `/v2.1/m/channels` (по HAR — 20) */
const CHANNELS_PAGE_SIZE = 20;
const SYNC_CHANNEL = 'redtf:messenger';

type SyncMessage =
	| { type: 'markRead'; userId?: number; channelId: string }
	| { type: 'messageSent'; userId?: number; channelId: string; message: MessengerMessage; channel?: MessengerChannel };

export interface MessengerThread {
	items: MessengerMessage[];
	loaded: boolean;
	loading: boolean;
	loadingMore: boolean;
	hasMore: boolean;
	error: string;
	/** Время последнего сообщения до обрыва связи: всё, что новее, могло потеряться */
	gapAfter?: number;
}

const EMPTY_THREAD: MessengerThread = {
	items: [],
	loaded: false,
	loading: false,
	loadingMore: false,
	hasMore: true,
	error: ''
};

let channels = $state.raw<MessengerChannel[]>([]);
let channelsLoaded = $state(false);
let channelsLoading = $state(false);
let channelsError = $state('');
let hasMoreChannels = $state(true);
/** Число диалогов с непрочитанными: считает сервер */
let unread = $state(0);

/** Плавающее мини-окно чата на десктопе (ponytail: одно активное окно; мульти-окна можно добавить позже) */
let floatingChannelId = $state<string | null>(null);
let floatingMinimized = $state(false);

const threads = new SvelteMap<string, MessengerThread>();
/** Недописанные сообщения: у каждого диалога своё, общее для страницы и окна */
const drafts = new SvelteMap<string, string>();

let epoch = 0;
let fresher = 0;
let channelsPage = 0;
let channelsInFlight: Promise<void> | undefined;
/** Идёт обновление списка с начала, а не загрузка следующей страницы */
let channelsResetting = false;
let unsubscribe: (() => void) | undefined;
let syncChannel: BroadcastChannel | undefined;
const loadingMessages = new Set<string>();
const loadingChannel = new Map<string, Promise<MessengerChannel | null>>();

function currentUserId(): number | undefined {
	return untrack(() => currentUser.value?.id);
}

function postSync(msg: { type: 'markRead'; channelId: string } | { type: 'messageSent'; channelId: string; message: MessengerMessage; channel?: MessengerChannel }) {
	if (!syncChannel) return;
	try {
		syncChannel.postMessage({ ...msg, userId: currentUserId() } satisfies SyncMessage);
	} catch {
		// Игнорируем ошибку сериализации или закрытого канала
	}
}

function applySync(raw: unknown) {
	if (!raw || typeof raw !== 'object' || !untrack(() => authStorage.isAuthenticated)) return;
	const msg = raw as Partial<SyncMessage>;
	const myId = currentUserId();
	if (msg.userId !== undefined && myId !== undefined && msg.userId !== myId) return;

	if (msg.type === 'markRead' && typeof msg.channelId === 'string') {
		clearUnread(msg.channelId);
		syncCounter();
	} else if (msg.type === 'messageSent' && typeof msg.channelId === 'string' && msg.message) {
		addToThreads(msg.channelId, msg.message);
		if (msg.channel) {
			upsertChannel({ ...msg.channel, lastMessage: msg.message });
		} else {
			const existing = channels.find((c) => c.id === msg.channelId || c.idOriginal === msg.channelId);
			if (existing) upsertChannel({ ...existing, dtUpdated: Math.max(existing.dtUpdated, msg.message.dtCreated), lastMessage: msg.message });
		}
	}
}

function openSync() {
	if (syncChannel || typeof BroadcastChannel !== 'function') return;
	try {
		syncChannel = new BroadcastChannel(SYNC_CHANNEL);
		syncChannel.onmessage = (e) => applySync(e.data);
	} catch {
		syncChannel = undefined;
	}
}

function closeSync() {
	syncChannel?.close();
	syncChannel = undefined;
}

function channelSortTime(ch: MessengerChannel): number {
	return Math.max(ch.dtUpdated || 0, ch.lastMessage?.dtCreated || 0, ch.dtCreated || 0);
}

function sortChannels(list: MessengerChannel[]): MessengerChannel[] {
	return [...list].sort((a, b) => channelSortTime(b) - channelSortTime(a));
}

function mergeChannels(existing: MessengerChannel[], incoming: MessengerChannel[]): MessengerChannel[] {
	const map = new Map<string, MessengerChannel>();
	for (const ch of existing) map.set(ch.id, ch);
	for (const ch of incoming) {
		const prev = map.get(ch.id);
		// Ответы на две отправки подряд могут прийти в обратном порядке: последним остаётся более новое
		const lastMessage = (ch.lastMessage?.dtCreated ?? 0) >= (prev?.lastMessage?.dtCreated ?? 0) ? ch.lastMessage : prev?.lastMessage;
		map.set(ch.id, { ...prev, ...ch, lastMessage });
	}
	return sortChannels([...map.values()]);
}

function upsertChannel(ch: MessengerChannel) {
	channels = mergeChannels(channels, [ch]);
}

/** Убирает отметку о непрочитанном у диалога. `false` — её и не было */
function clearUnread(channelId: string): boolean {
	const existing = channels.find((c) => c.id === channelId || c.idOriginal === channelId);
	if (!existing?.unreadCount) return false;
	upsertChannel({ ...existing, unreadCount: 0 });
	unread = Math.max(0, unread - 1);
	fresher++;
	return true;
}

/**
 * Слияние сообщений в хронологическом порядке (старые сверху) со склейкой по id и idTmp.
 * Копий одного сообщения может быть две: своя неотправленная (idTmp) и пришедшая с сервера раньше ответа на отправку (id).
 */
export function mergeMessengerMessages(existing: MessengerMessage[], incoming: MessengerMessage[]): MessengerMessage[] {
	let result = [...existing];
	for (const msg of incoming) {
		const isSame = (item: MessengerMessage) => (msg.id && item.id === msg.id) || (msg.idTmp !== undefined && item.idTmp === msg.idTmp);
		const same = result.filter(isSame);
		if (same.length === 0) {
			result.push(msg);
			continue;
		}
		const prev: MessengerMessage = Object.assign({}, ...same);
		result = result.filter((item) => !same.includes(item));
		result.push({
			...prev,
			...msg,
			id: msg.id || prev.id,
			author: msg.author ?? prev.author,
			// Ответ на отправку может прийти позже отметки о прочтении
			status: Math.max(msg.status, ...same.map((item) => item.status)),
			failed: msg.failed
		});
	}
	result.sort((a, b) => a.dtCreated - b.dtCreated || a.id.localeCompare(b.id));
	return result;
}

function getThread(channelId: string): MessengerThread {
	return threads.get(channelId) ?? EMPTY_THREAD;
}

function patchThread(channelId: string, patch: Partial<MessengerThread>) {
	threads.set(channelId, { ...getThread(channelId), ...patch });
}

/** Диалог могли открыть и по `id`, и по `idOriginal`: сообщение попадает в оба треда */
function addToThreads(channelId: string, message: MessengerMessage) {
	for (const cid of threadIds(channelId)) patchThread(cid, { items: mergeMessengerMessages(getThread(cid).items, [message]) });
}

function threadIds(channelId: string): string[] {
	const channel = channels.find((c) => c.id === channelId || c.idOriginal === channelId);
	return [...threads.keys()].filter((cid) => cid === channelId || cid === channel?.id || cid === channel?.idOriginal);
}

/** После обрыва связи загруженные треды устарели: открытый перечитает чат, остальные — при следующем открытии */
function markThreadsStale() {
	for (const [cid, thread] of threads) {
		if (!thread.loaded && !thread.error) continue;
		const last = thread.items.findLast((m) => m.status >= 0);
		threads.set(cid, { ...thread, loaded: false, error: '', gapAfter: thread.gapAfter ?? last?.dtCreated });
	}
}

function syncCounter() {
	const mine = epoch;
	const seen = fresher;
	api
		.getMessengerCounter()
		.then((count) => {
			if (mine === epoch && seen === fresher) unread = count;
		})
		.catch((e) => console.warn('[messenger] Не удалось получить счётчик:', e));
}

function applyRealtimeEvent(event: RealtimeMessengerEvent) {
	if ('counter' in event && event.counter !== undefined) {
		unread = event.counter;
		fresher++;
	}

	if (event.type === 'addMessage') {
		const { channelId, message, channel } = event;
		if (channel) upsertChannel({ ...channel, lastMessage: message });
		if (channelId) addToThreads(channelId, message);
		const existing = channel ? undefined : channels.find((c) => c.id === channelId || c.idOriginal === channelId);
		if (existing) upsertChannel({ ...existing, dtUpdated: Math.max(existing.dtUpdated, message.dtCreated), lastMessage: message });
		return;
	}

	if (event.type === 'messageEdited') {
		for (const [cid, thread] of threads) {
			if (!thread.items.some((m) => m.id === event.messageId)) continue;
			patchThread(cid, {
				items: thread.items.map((m) => (m.id === event.messageId ? { ...m, text: event.text, isEdited: true } : m))
			});
		}
		if (channels.some((c) => c.lastMessage?.id === event.messageId)) {
			channels = channels.map((c) =>
				c.lastMessage?.id === event.messageId
					? { ...c, lastMessage: { ...c.lastMessage, text: event.text, isEdited: true } }
					: c
			);
		}
		return;
	}

	if (event.type === 'messagesRemoved') {
		const removedSet = new Set(event.messagesIds);
		for (const [cid, thread] of threads) {
			if (!thread.items.some((m) => removedSet.has(m.id))) continue;
			patchThread(cid, {
				items: thread.items.map((m) => (removedSet.has(m.id) ? { ...m, removed: true, text: '' } : m))
			});
		}
		if (channels.some((c) => c.lastMessage && removedSet.has(c.lastMessage.id))) {
			channels = channels.map((c) =>
				c.lastMessage && removedSet.has(c.lastMessage.id)
					? { ...c, lastMessage: { ...c.lastMessage, removed: true, text: '' } }
					: c
			);
		}
		return;
	}

	if (event.type === 'markAsRead') {
		if (event.isSelf) {
			clearUnread(event.channelId);
			if (event.counter !== undefined) unread = event.counter;
			return;
		}
		const myId = untrack(() => currentUser.value?.id);
		const target = channels.find((c) => c.id === event.channelId || c.idOriginal === event.channelId);
		for (const cid of threadIds(event.channelId)) {
			patchThread(cid, {
				items: getThread(cid).items.map((m) => {
					const isMine = myId !== undefined && m.author?.id === String(myId);
					const inRange = event.beforeTime === undefined || m.dtCreated <= event.beforeTime;
					return isMine && m.status === 1 && inRange ? { ...m, status: 2 } : m;
				})
			});
		}
		if (target?.lastMessage && target.lastMessage.status === 1) {
			const isMine = myId !== undefined && target.lastMessage.author?.id === String(myId);
			const inRange = event.beforeTime === undefined || target.lastMessage.dtCreated <= event.beforeTime;
			if (isMine && inRange) {
				upsertChannel({ ...target, lastMessage: { ...target.lastMessage, status: 2 } });
			}
		}
	}
}

async function deliver(message: MessengerMessage): Promise<void> {
	const { channelId, idTmp } = message;
	const mine = epoch;
	patchThread(channelId, { items: mergeMessengerMessages(getThread(channelId).items, [message]) });

	try {
		const { message: sent, channel } = await api.sendMessengerMessage(channelId, message.text, {
			idTmp,
			ts: message.dtCreated,
			replyTo: message.replyTo?.id
		});
		if (mine !== epoch) return;
		const items = mergeMessengerMessages(getThread(channelId).items, [sent]);
		patchThread(channelId, { items });
		const target = channel ?? messenger.channelById(channelId);
		if (target) upsertChannel({ ...target, dtUpdated: Math.max(target.dtUpdated, sent.dtCreated), lastMessage: items.find((m) => m.id === sent.id) });
		postSync({ type: 'messageSent', channelId, message: sent, ...(channel && { channel }) });
	} catch (e) {
		if (mine !== epoch) return;
		const items = getThread(channelId).items;
		// Ответ потерялся, но сокет уже подтвердил доставку: ошибки нет
		if (!items.some((m) => m.idTmp === idTmp && m.status < 0)) return;
		patchThread(channelId, { items: items.map((m) => (m.idTmp === idTmp ? { ...m, failed: true } : m)) });
		throw e;
	}
}

/** Состояние личных сообщений DTF: список диалогов, открытые треды, счётчик и плавающее окно */
export const messenger = {
	get channels() {
		return channels;
	},
	get channelsLoaded() {
		return channelsLoaded;
	},
	get channelsLoading() {
		return channelsLoading;
	},
	get channelsError() {
		return channelsError;
	},
	get hasMoreChannels() {
		return hasMoreChannels;
	},
	get unread() {
		return unread;
	},
	get floatingChannelId() {
		return floatingChannelId;
	},
	get floatingMinimized() {
		return floatingMinimized;
	},

	channelById(channelId: string): MessengerChannel | undefined {
		return channels.find((c) => c.id === channelId || c.idOriginal === channelId);
	},

	threadOf(channelId: string): MessengerThread {
		return getThread(channelId);
	},

	draftOf(channelId: string): string {
		return drafts.get(channelId) ?? '';
	},

	setDraft(channelId: string, text: string) {
		drafts.set(channelId, text);
	},

	connect() {
		if (unsubscribe) return;
		openSync();
		syncCounter();
		unsubscribe = api.subscribeMessenger(applyRealtimeEvent, {
			onReady: ({ reconnected }) => {
				if (!reconnected) return;
				syncCounter();
				if (channelsLoaded || channelsError) void messenger.loadChannels(true);
				markThreadsStale();
			}
		});
	},

	loadChannels(reset = false): Promise<void> {
		if (!reset && !hasMoreChannels && channelsLoaded) return Promise.resolve();
		const mine = epoch;
		if (channelsInFlight) {
			if (!reset || channelsResetting) return channelsInFlight;
			// Начатая загрузка страницы не заменяет обновления: обновляем сразу после неё
			return channelsInFlight.then(() => (mine === epoch ? messenger.loadChannels(true) : undefined));
		}

		channelsResetting = reset;
		const page = reset ? 0 : channelsPage;
		const before = channels;
		channelsLoading = true;
		channelsError = '';

		const promise = (async () => {
			try {
				const batch = await api.getMessengerChannels(page);
				if (mine !== epoch) return;
				// Список заменяется целиком, но диалоги, изменившиеся за время запроса (сокет, прочтение), новее ответа
				channels = reset ? mergeChannels(batch, channels.filter((c) => !before.includes(c))) : mergeChannels(channels, batch);
				channelsLoaded = true;
				channelsPage = page + 1;
				hasMoreChannels = batch.length >= CHANNELS_PAGE_SIZE;
			} catch (e) {
				if (mine !== epoch) return;
				channelsError = (e as Error).message || 'Не удалось загрузить диалоги';
			} finally {
				if (mine === epoch) {
					channelsLoading = false;
					channelsInFlight = undefined;
				}
			}
		})();

		channelsInFlight = promise;
		return promise;
	},

	async ensureChannel(channelId: string): Promise<MessengerChannel | null> {
		const existing = messenger.channelById(channelId);
		if (existing) return existing;
		const pending = loadingChannel.get(channelId);
		if (pending) return pending;

		const mine = epoch;
		const promise = api
			.getMessengerChannel(channelId)
			.then((ch) => {
				if (mine !== epoch) return null;
				if (ch) upsertChannel(ch);
				return ch;
			})
			.catch(() => null)
			.finally(() => {
				if (loadingChannel.get(channelId) === promise) loadingChannel.delete(channelId);
			});

		loadingChannel.set(channelId, promise);
		return promise;
	},

	async loadMessages(channelId: string, loadMore = false): Promise<void> {
		const key = `${channelId}:${loadMore ? 'more' : 'head'}`;
		if (loadingMessages.has(key)) return;

		const prev = getThread(channelId);
		if (loadMore && (!prev.hasMore || prev.items.length === 0)) return;

		const mine = epoch;
		loadingMessages.add(key);
		patchThread(channelId, {
			loading: !loadMore && !prev.loaded,
			loadingMore: loadMore,
			error: ''
		});

		try {
			const beforeTime = loadMore ? prev.items[0].dtCreated : 0;
			const batch = await api.getMessengerMessages(channelId, beforeTime);
			if (mine !== epoch) return;
			const latest = getThread(channelId);
			// За время обрыва пришло больше страницы: старые сообщения отбрасываем, иначе между ними и новыми останется незаметная дыра
			const gapAfter = loadMore ? undefined : latest.gapAfter;
			const hasGap = gapAfter !== undefined && batch.length > 0 && Math.min(...batch.map((m) => m.dtCreated)) > gapAfter;
			const known = hasGap ? latest.items.filter((m) => m.status < 0 || m.dtCreated > gapAfter) : latest.items;
			const nextItems = mergeMessengerMessages(known, batch);
			const added = nextItems.length - known.length;
			patchThread(channelId, {
				items: nextItems,
				loaded: true,
				loading: false,
				loadingMore: false,
				hasMore: batch.length > 0 && (!loadMore || added > 0),
				...(!loadMore && { gapAfter: undefined })
			});
		} catch (e) {
			if (mine !== epoch) return;
			patchThread(channelId, {
				loading: false,
				loadingMore: false,
				error: (e as Error).message || 'Не удалось загрузить сообщения'
			});
		} finally {
			loadingMessages.delete(key);
		}
	},

	/** Сообщение сразу видно в чате, при ошибке остаётся с пометкой: его можно отправить снова или убрать */
	async sendMessage(channelId: string, rawText: string, replyTo?: string): Promise<void> {
		const text = rawText.trim();
		if (!text) return;

		const me = untrack(() => currentUser.value);
		const idTmp = Math.floor(100_000 + Math.random() * 900_000);
		const source = replyTo ? getThread(channelId).items.find((m) => m.id === replyTo) : undefined;
		await deliver({
			id: `tmp-${idTmp}`,
			idTmp,
			channelId,
			type: 0,
			status: -1,
			dtCreated: Date.now() / 1000,
			author: me ? { id: String(me.id), name: me.name, avatarUrl: me.avatarUrl } : undefined,
			text,
			...(replyTo && { replyTo: { id: replyTo, authorName: source?.author?.name, text: source?.text ?? '' } })
		});
	},

	/** Повтор с тем же idTmp: пометка об ошибке снимается, второй копии не появляется */
	async retryMessage(message: MessengerMessage): Promise<void> {
		if (!message.failed) return;
		await deliver({ ...message, failed: undefined, dtCreated: Date.now() / 1000 });
	},

	discardMessage(message: MessengerMessage) {
		if (!message.failed) return;
		patchThread(message.channelId, { items: getThread(message.channelId).items.filter((m) => m.id !== message.id) });
	},

	/** `false` — сервер не принял отметку, диалог остался непрочитанным */
	async markRead(channelId: string): Promise<boolean> {
		const mine = epoch;
		const prevUnread = messenger.channelById(channelId)?.unreadCount ?? 0;
		clearUnread(channelId);
		try {
			await api.markMessengerRead(channelId);
			if (mine !== epoch) return true;
			syncCounter();
			postSync({ type: 'markRead', channelId });
			return true;
		} catch (e) {
			console.warn('[messenger] Не удалось отметить диалог прочитанным:', e);
			const current = messenger.channelById(channelId);
			if (mine === epoch && current && prevUnread > 0) {
				upsertChannel({ ...current, unreadCount: Math.max(prevUnread, current.unreadCount) });
				unread++;
				syncCounter();
			}
			return false;
		}
	},

	openFloating(channelId: string) {
		floatingChannelId = channelId;
		floatingMinimized = false;
		void messenger.ensureChannel(channelId);
		void messenger.loadMessages(channelId);
	},

	closeFloating() {
		floatingChannelId = null;
		floatingMinimized = false;
	},

	toggleFloatingMinimized() {
		floatingMinimized = !floatingMinimized;
	},

	/** Для тестов и обработки событий вне подписки */
	applyRealtimeEvent,

	clear() {
		epoch++;
		fresher++;
		closeSync();
		unsubscribe?.();
		unsubscribe = undefined;
		channels = [];
		channelsLoaded = false;
		channelsLoading = false;
		channelsError = '';
		hasMoreChannels = true;
		channelsPage = 0;
		channelsInFlight = undefined;
		unread = 0;
		floatingChannelId = null;
		floatingMinimized = false;
		threads.clear();
		drafts.clear();
		loadingMessages.clear();
		loadingChannel.clear();
	}
};
