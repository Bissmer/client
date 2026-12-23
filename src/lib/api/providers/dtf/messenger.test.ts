import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { authStorage } from '$lib/storage/auth.svelte';
import { dtfApiProvider } from './index';
import { mapMessengerChannel, mapMessengerMessage } from './mappers';
import { closeRealtime, parseMessengerRealtimeEvent } from './realtime';
import { api } from '../../index.svelte';
import { currentUser } from '../../currentUser.svelte';
import { mergeMessengerMessages, messenger } from '../../messenger.svelte';

const originalFetch = globalThis.fetch;

describe('Мессенджер: мапперы по форме живых HAR /v2.1/m/*', () => {
	it('разбирает канал и последнее сообщение с replyTo и картинкой', () => {
		const ch = mapMessengerChannel({
			id: '123456',
			idOriginal: 'abcdef1234567890abcdef1234567890abcdef12',
			type: 1,
			title: 'Собеседник',
			picture: 'https://leonardo.osnova.io/old/',
			pictureData: { type: 'image', data: { uuid: '11111111-1111-1111-1111-111111111111', type: 'jpg' } },
			dtCreated: 1796403809.665,
			dtUpdated: 1797486797.138,
			unreadCount: 3,
			isPlus: true,
			lastMessage: {
				id: '676100000000000000000001',
				type: 0,
				status: 2,
				removed: false,
				channel: { id: '123456', idOriginal: 'abcdef', type: 1 },
				dtCreated: 1797486797.138,
				author: { id: '123456', title: 'Собеседник' },
				text: 'Привет',
				media: [{ type: 'image', data: { uuid: '22222222-2222-2222-2222-222222222222', width: 800, height: 600 } }],
				replyTo: { id: '676100000000000000000000', author: { id: '99', title: 'Я' }, text: 'Исходное' }
			}
		});

		expect(ch.id).toBe('123456');
		expect(ch.title).toBe('Собеседник');
		expect(ch.unreadCount).toBe(3);
		expect(ch.avatarUrl).toContain('11111111-1111-1111-1111-111111111111');
		expect(ch.lastMessage?.text).toBe('Привет');
		expect(ch.lastMessage?.media?.[0]?.uuid).toBe('22222222-2222-2222-2222-222222222222');
		expect(ch.lastMessage?.replyTo).toEqual({ id: '676100000000000000000000', authorName: 'Я', text: 'Исходное' });
	});

	it('нормализует миллисекунды dtCreated в секунды', () => {
		const msg = mapMessengerMessage({ id: '1', dtCreated: 1797486797138, text: 'ms' }, '42');
		expect(msg.dtCreated).toBeCloseTo(1797486797.138, 3);
		expect(msg.channelId).toBe('42');
	});
});

describe('Мессенджер: API-запросы /v2.1/m/*', () => {
	beforeEach(() => {
		authStorage.session = {
			type: 'Bearer',
			accessToken: 'test-token',
			refreshToken: 'refresh-token',
			accessExpTimestamp: Math.floor(Date.now() / 1000) + 3600,
			refreshExpTimestamp: Math.floor(Date.now() / 1000) + 86400
		};
	});

	afterEach(() => {
		globalThis.fetch = originalFetch;
		authStorage.logout();
		messenger.clear();
		closeRealtime();
	});

	it('шлёт sendMessengerMessage как multipart/form-data на /v2.1/m/send с заголовком pwa: 1', async () => {
		const fetchMock = vi.fn().mockResolvedValue(
			new Response(
				JSON.stringify({
					message: '',
					result: {
						idTmp: 255609,
						message: {
							id: '676100000000000000000002',
							type: 0,
							status: 1,
							removed: false,
							channel: { id: '555', idOriginal: 'orig555', type: 1 },
							dtCreated: 1797486583.39,
							author: { id: '1', title: 'Я' },
							text: 'Тест'
						}
					}
				}),
				{ status: 200 }
			)
		);
		globalThis.fetch = fetchMock as unknown as typeof fetch;

		const res = await dtfApiProvider.sendMessengerMessage('555', 'Тест', { idTmp: 255609, ts: 1797486583.39 });
		expect(res.message.id).toBe('676100000000000000000002');
		expect(res.message.idTmp).toBe(255609);

		const [url, init] = fetchMock.mock.calls[0];
		expect(url).toBe('https://api.dtf.ru/v2.1/m/send');
		expect(init.method).toBe('POST');
		expect((init.headers as Headers).get('pwa')).toBe('1');
		expect(init.body).toBeInstanceOf(FormData);
		const fd = init.body as FormData;
		expect(fd.get('channelId')).toBe('555');
		expect(fd.get('text')).toBe('Тест');
		expect(fd.get('media')).toBe('[]');
		expect(fd.get('idTmp')).toBe('255609');
	});

	it('отмечает канал прочитанным через POST /v2.1/m/markAsRead с одним полем channelId', async () => {
		const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ message: '', result: { success: true } }), { status: 200 }));
		globalThis.fetch = fetchMock as unknown as typeof fetch;

		await dtfApiProvider.markMessengerRead('555');
		const [url, init] = fetchMock.mock.calls[0];
		expect(url).toBe('https://api.dtf.ru/v2.1/m/markAsRead');
		expect((init.body as FormData).get('channelId')).toBe('555');
	});
});

describe('Мессенджер: realtime-события и склейка сообщений', () => {
	it('разбирает addMessage, messageEdited, messagesRemoved, markAsRead и counterChanged', () => {
		const added = parseMessengerRealtimeEvent({
			type: 'messenger_event',
			action: 'addMessage',
			channelId: '555',
			idTmp: 777,
			counter: 4,
			message: { id: 'm1', dtCreated: 1797486583.39, text: 'Новое', status: 1 }
		});
		expect(added?.type).toBe('addMessage');
		if (added?.type === 'addMessage') {
			expect(added.channelId).toBe('555');
			expect(added.message.idTmp).toBe(777);
			expect(added.counter).toBe(4);
			expect(added.message.id).toBe('m1');
		}

		expect(parseMessengerRealtimeEvent({ action: 'messageEdited', messageId: 'm1', text: 'Правлено' })).toEqual({
			type: 'messageEdited',
			messageId: 'm1',
			text: 'Правлено'
		});

		expect(parseMessengerRealtimeEvent({ action: 'messagesRemoved', messagesIds: ['m1', 'm2'] })).toEqual({
			type: 'messagesRemoved',
			messagesIds: ['m1', 'm2']
		});

		expect(parseMessengerRealtimeEvent({ action: 'markAsRead', channelId: '555', beforeTime: 1797486583390 })).toEqual({
			type: 'markAsRead',
			channelId: '555',
			beforeTime: 1797486583.39
		});

		expect(parseMessengerRealtimeEvent({ action: 'counterChanged', counter: 2 })).toEqual({
			type: 'counterChanged',
			counter: 2
		});
	});

	it('склеивает оптимистичное сообщение с серверным по idTmp без дубликата', () => {
		const optimistic = { id: 'tmp-101', idTmp: 101, channelId: '555', type: 0, status: -1, dtCreated: 100, text: 'Привет' };
		const confirmed = { id: 'srv-1', idTmp: 101, channelId: '555', type: 0, status: 1, dtCreated: 100.2, text: 'Привет' };

		const merged = mergeMessengerMessages([optimistic], [confirmed]);
		expect(merged).toHaveLength(1);
		expect(merged[0].id).toBe('srv-1');
		expect(merged[0].status).toBe(1);
	});

	it('обновляет счётчик и список каналов при realtime-событии addMessage', () => {
		messenger.clear();
		messenger.applyRealtimeEvent({
			type: 'addMessage',
			channelId: '555',
			counter: 3,
			channel: {
				id: '555',
				idOriginal: 'orig-555',
				type: 1,
				title: 'Алиса',
				dtCreated: 100,
				dtUpdated: 200,
				unreadCount: 1
			},
			message: { id: 'm1', channelId: '555', type: 0, status: 1, dtCreated: 200, text: 'Ку' }
		});
		expect(messenger.unread).toBe(3);
		expect(messenger.channelById('555')?.lastMessage?.text).toBe('Ку');
		messenger.clear();
	});

	it('склеивает серверную копию без idTmp со своей и не откатывает «прочитано»', () => {
		const base = { channelId: '555', type: 0, dtCreated: 100, text: 'Привет' };
		const merged = mergeMessengerMessages(
			[
				{ ...base, id: 'tmp-1', idTmp: 1, status: -1 },
				{ ...base, id: 'srv-1', status: 2 }
			],
			[{ ...base, id: 'srv-1', idTmp: 1, status: 1 }]
		);
		expect(merged.map((m) => m.id)).toEqual(['srv-1']);
		expect(merged[0].status).toBe(2);
	});

	it('берёт канал из сообщения, если в событии нет channelId, и различает своё прочтение', () => {
		const added = parseMessengerRealtimeEvent({ action: 'addMessage', message: { id: 'm1', channel: { id: '555' }, dtCreated: 1, text: 'Ку' } });
		expect(added).toMatchObject({ type: 'addMessage', channelId: '555' });
		expect(parseMessengerRealtimeEvent({ action: 'markAsRead', channelId: '555', isSelf: true })).toEqual({ type: 'markAsRead', channelId: '555', isSelf: true });
	});
});

describe('Мессенджер: отправка, прочтение и обрыв связи', () => {
	const json = (result: unknown, status = 200) => new Response(JSON.stringify({ message: status === 200 ? '' : 'Ошибка', result }), { status });
	const raw = (id: string, dtCreated: number, author = '555') => ({ id, type: 0, status: 1, dtCreated, author: { id: author, title: 'Имя' }, text: id });
	const channel = (id: string, unreadCount: number) => ({ id, idOriginal: `hash-${id}`, type: 1, title: id, dtCreated: 1, dtUpdated: 1, unreadCount });

	/** Ответы по пути метода без версии: `/m/send` и т. д. */
	function serve(routes: Record<string, (init: RequestInit, url: URL) => Response>) {
		globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
			const url = new URL(String(input));
			return routes[url.pathname.replace(/^\/v[\d.]+/, '')]?.(init, url) ?? json({});
		}) as unknown as typeof fetch;
	}

	beforeEach(() => {
		const now = Math.floor(Date.now() / 1000);
		authStorage.session = { type: 'Bearer', accessToken: 'test-token', refreshToken: 'r', accessExpTimestamp: now + 3600, refreshExpTimestamp: now + 86400 };
		messenger.clear();
		vi.spyOn(console, 'warn').mockImplementation(() => {});
	});

	afterEach(() => {
		vi.restoreAllMocks();
		globalThis.fetch = originalFetch;
		authStorage.logout();
		messenger.clear();
		closeRealtime();
	});

	it('оставляет неотправленное в чате, повторяет его без дубля и убирает по просьбе', async () => {
		let ok = false;
		serve({
			'/m/send': (init) => {
				const form = init.body as FormData;
				return ok ? json({ idTmp: Number(form.get('idTmp')), message: raw('srv', Number(form.get('ts')), '1') }) : json({}, 500);
			}
		});
		await expect(messenger.sendMessage('555', 'Первое')).rejects.toThrow();
		await expect(messenger.sendMessage('555', 'Второе')).rejects.toThrow();
		const [first, second] = messenger.threadOf('555').items;
		expect([first.failed, second.failed]).toEqual([true, true]);

		messenger.discardMessage(second);
		ok = true;
		await messenger.retryMessage(first);
		expect(messenger.threadOf('555').items).toMatchObject([{ id: 'srv', status: 1, failed: undefined }]);
	});

	it('вычитает из счётчика диалог, а не его сообщения, и возвращает отметку при ошибке', async () => {
		let ok = true;
		let counter = 3;
		serve({
			'/m/channels': () => json({ channels: [channel('555', 5), channel('556', 1)] }),
			'/m/counter': () => json({ counter }),
			'/m/markAsRead': () => json({}, ok ? 200 : 500)
		});
		messenger.applyRealtimeEvent({ type: 'counterChanged', counter });
		await messenger.loadChannels();

		const read = messenger.markRead('555');
		expect(messenger.unread).toBe(2);
		counter = 2;
		expect(await read).toBe(true);
		await vi.waitFor(() => expect(messenger.unread).toBe(2));

		ok = false;
		expect(await messenger.markRead('556')).toBe(false);
		expect(messenger.unread).toBe(2);
		expect(messenger.channelById('556')?.unreadCount).toBe(1);
	});

	it('своё прочтение на другом устройстве не ставит «прочитано» нашим сообщениям', async () => {
		serve({
			'/subsite/me': () => json({ id: 1, name: 'Я' }),
			'/m/channels': () => json({ channels: [channel('555', 2)] }),
			'/m/messages': () => json({ messages: [raw('mine', 10, '1')] })
		});
		await currentUser.load();
		await messenger.loadChannels();
		await messenger.loadMessages('555');

		messenger.applyRealtimeEvent({ type: 'markAsRead', channelId: 'hash-555', isSelf: true, counter: 0 });
		expect(messenger.threadOf('555').items[0].status).toBe(1);
		expect(messenger.channelById('555')?.unreadCount).toBe(0);

		messenger.applyRealtimeEvent({ type: 'markAsRead', channelId: 'hash-555' });
		expect(messenger.threadOf('555').items[0].status).toBe(2);
		currentUser.clear();
	});

	it('после обрыва связи перечитывает чат и не оставляет дыру в истории', async () => {
		let onReady: ((info: { reconnected: boolean }) => void) | undefined;
		vi.spyOn(api, 'subscribeMessenger').mockImplementation((_, options) => {
			onReady = options?.onReady;
			return () => {};
		});
		let page = [raw('old', 10)];
		serve({ '/m/messages': () => json({ messages: page }) });
		messenger.connect();
		await messenger.loadMessages('555');

		onReady?.({ reconnected: true });
		expect(messenger.threadOf('555').loaded).toBe(false);
		messenger.applyRealtimeEvent({ type: 'addMessage', channelId: '555', message: { id: 'live', channelId: '555', type: 0, status: 1, dtCreated: 60, text: '' } });
		page = [raw('new', 50)];
		await messenger.loadMessages('555');
		expect(messenger.threadOf('555').items.map((m) => m.id)).toEqual(['new', 'live']);
	});

	it('обновление списка не теряется, если в это время грузится следующая страница', async () => {
		const pages: string[] = [];
		serve({
			'/m/channels': (_, url) => {
				pages.push(url.searchParams.get('page')!);
				return json({ channels: Array.from({ length: 20 }, (_, i) => ({ id: String(i + 1) })) });
			}
		});
		await messenger.loadChannels();
		const more = messenger.loadChannels();
		await Promise.all([messenger.loadChannels(true), messenger.loadChannels(true), more]);
		expect(pages).toEqual(['0', '1', '0']);
	});

	it('обновление списка не затирает пришедшее по сокету за время запроса, а пропавшие диалоги убирает', async () => {
		let list = [channel('555', 0), channel('556', 0)];
		serve({ '/m/channels': () => json({ channels: list }) });
		await messenger.loadChannels();
		list = [channel('555', 0)];
		const refresh = messenger.loadChannels(true);
		messenger.applyRealtimeEvent({ type: 'addMessage', channelId: '555', message: { id: 'live', channelId: '555', type: 0, status: 1, dtCreated: 2_000_000_000, text: 'свежее' } });
		await refresh;
		expect(messenger.channels.map((c) => c.id)).toEqual(['555']);
		expect(messenger.channelById('555')?.lastMessage?.text).toBe('свежее');
	});
});
