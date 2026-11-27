import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
	const data: Record<string, string> = {};
	Object.defineProperty(globalThis, 'localStorage', {
		value: {
			getItem: (key: string) => data[key] ?? null,
			setItem: (key: string, value: string) => void (data[key] = String(value)),
			removeItem: (key: string) => void delete data[key],
			clear: () => Object.keys(data).forEach((key) => delete data[key])
		},
		writable: true
	});
});

const plugin = vi.hoisted(() => {
	const listeners: Record<string, (event: unknown) => void> = {};
	return {
		listeners,
		token: 'T1',
		checkPermissions: vi.fn(),
		requestPermissions: vi.fn(),
		addListener: vi.fn((name: string, fn: (event: unknown) => void) => ((listeners[name] = fn), Promise.resolve({ remove() {} }))),
		// Токен приходит событием после register()
		register: vi.fn(async () => queueMicrotask(() => listeners.registration({ value: plugin.token }))),
		getDeliveredNotifications: vi.fn(),
		removeDeliveredNotifications: vi.fn(),
		removeAllDeliveredNotifications: vi.fn()
	};
});
vi.mock('@capacitor/push-notifications', () => ({ PushNotifications: plugin }));

const dtf = vi.hoisted(() => ({ unread: vi.fn(), onAllRead: vi.fn() }));
vi.mock('$lib/api/notifications.svelte', () => ({ notifications: { onAllRead: dtf.onAllRead } }));

const registry = vi.hoisted(() => ({ registerDevice: vi.fn(), deleteDevice: vi.fn() }));
vi.mock('$lib/pushRegistry', async (importOriginal) => ({
	...(await importOriginal<typeof import('./pushRegistry')>()),
	...registry,
	pushRegistryConfigured: () => true
}));
vi.mock('$lib/capacitor', () => ({ isNative: () => true }));
vi.mock('$lib/api/index.svelte', () => ({
	api: { getUserHash: async () => 'hash-a', getNotificationsUnreadCount: dtf.unread }
}));

const pending = () => JSON.parse(localStorage.getItem('redtf:secrets:native-push-delete') ?? '{"d":[]}').d;

/** Свежие модули: у них своё состояние (запись устройства, слушатели) */
async function setup() {
	vi.resetModules();
	localStorage.clear();
	plugin.token = 'T1';
	plugin.checkPermissions.mockResolvedValue({ receive: 'granted' });
	plugin.requestPermissions.mockResolvedValue({ receive: 'granted' });
	plugin.getDeliveredNotifications.mockResolvedValue({ notifications: [] });
	plugin.removeDeliveredNotifications.mockResolvedValue(undefined);
	plugin.removeAllDeliveredNotifications.mockResolvedValue(undefined);
	dtf.unread.mockReset().mockResolvedValue(0);
	registry.registerDevice.mockReset().mockResolvedValue({ id: 'd1', secret: 's1' });
	registry.deleteDevice.mockReset().mockResolvedValue(undefined);
	const { authStorage } = await import('$lib/storage/auth.svelte');
	authStorage.session = { accessToken: 'token' } as never;
	return import('./nativePush.svelte');
}

describe('nativePush', () => {
	beforeEach(() => vi.clearAllMocks());

	it('продление нужно, если записи нет, сменились токен или аккаунт, либо прошли сутки', async () => {
		const { needsRegistration } = await setup();
		const saved = { id: 'd', secret: 's', userHash: 'h', token: 't', registeredAt: 1_000_000 };
		expect(needsRegistration(null, 't', 'h')).toBe(true);
		expect(needsRegistration(saved, 't', 'h', 1_000_000 + 3_600_000)).toBe(false);
		expect(needsRegistration(saved, 't', 'h', 1_000_000 + 25 * 3_600_000)).toBe(true);
		expect(needsRegistration(saved, 'other', 'h', 1_000_000)).toBe(true);
		expect(needsRegistration(saved, 't', 'other', 1_000_000)).toBe(true);
	});

	it('при смене токена посреди работы обновляет запись, передавая id и secret', async () => {
		const { nativePush } = await setup();
		await nativePush.set(true);
		expect(registry.registerDevice).toHaveBeenLastCalledWith({ userHash: 'hash-a', token: 'T1', id: undefined, secret: undefined });
		expect(nativePush.subscribed).toBe(true);

		registry.registerDevice.mockResolvedValue({ id: 'd2', secret: 's2' });
		plugin.listeners.registration({ value: 'T2' });
		await vi.waitFor(() =>
			expect(registry.registerDevice).toHaveBeenLastCalledWith({ userHash: 'hash-a', token: 'T2', id: 'd1', secret: 's1' })
		);
	});

	it('удаление, не дошедшее до реестра, остаётся в отложенных и доотправляется при запуске', async () => {
		const { nativePush } = await setup();
		await nativePush.set(true);

		registry.deleteDevice.mockRejectedValueOnce(new TypeError('offline'));
		await nativePush.forget();
		expect(nativePush.subscribed).toBe(false);
		expect(pending()).toEqual([{ id: 'd1', secret: 's1' }]);

		await nativePush.refresh();
		expect(registry.deleteDevice).toHaveBeenLastCalledWith({ id: 'd1', secret: 's1' });
		expect(pending()).toEqual([]);
	});

	it('снимает показанные пуши, только когда новых у DTF не осталось', async () => {
		const { nativePush } = await setup();
		const delivered = [{ id: 0, tag: 'n:3:16:1' }];

		// Шторка пуста — счётчик не спрашиваем
		await nativePush.refresh();
		expect(dtf.unread).not.toHaveBeenCalled();

		plugin.getDeliveredNotifications.mockResolvedValue({ notifications: delivered });
		dtf.unread.mockResolvedValueOnce(2).mockRejectedValueOnce(new Error('offline'));
		await nativePush.refresh();
		await nativePush.refresh();
		expect(plugin.removeDeliveredNotifications).not.toHaveBeenCalled();

		await nativePush.refresh();
		expect(plugin.removeDeliveredNotifications).toHaveBeenCalledExactlyOnceWith({ notifications: delivered });

		// «Всё прочитано» из списка уведомлений очищает шторку целиком
		dtf.onAllRead.mock.lastCall![0]();
		expect(plugin.removeAllDeliveredNotifications).toHaveBeenCalledOnce();
	});
});
