import { untrack } from 'svelte';
import { PushNotifications } from '@capacitor/push-notifications';
import { api } from '$lib/api/index.svelte';
import { notifications } from '$lib/api/notifications.svelte';
import { isNative } from '$lib/capacitor';
import { deleteDevice, pushRegistryConfigured, registerDevice, RegistryError, type DeviceRecord } from '$lib/pushRegistry';
import { authStorage } from '$lib/storage/auth.svelte';
import { persistedState } from '$lib/storage/persisted.svelte';
import { settings } from '$lib/storage/settings.svelte';

/*
 * Пуши в Android-приложении: устройство регистрируется в реестре reDTF-push вместе с токеном FCM и хешем аккаунта,
 * дальше пуши шлёт сервер (docs/architecture/push.md). Интерфейс повторяет веб-ветку: см. `push` в push.svelte.ts.
 */
export type NativeDevice = DeviceRecord & { userHash: string; token: string; registeredAt: number };

/** Запись без обновления реестр удаляет через 30 дней, так что раз в сутки с запасом */
const RENEW_AFTER = 24 * 60 * 60 * 1000;

/** Слой secrets: `secret` даёт право удалить запись устройства */
const device = persistedState<NativeDevice | null>('redtf:secrets:native-push', null);
/** Удаления, которые не дошли до реестра (выход без сети): доотправляются позже, иначе пуши прежнего аккаунта продолжат идти */
const pending = persistedState<DeviceRecord[]>('redtf:secrets:native-push-delete', []);

let permission = $state<NotificationPermission>('default');

/** Нужно ли обратиться к реестру: записи нет, сменился токен или аккаунт, либо пора продлить */
export const needsRegistration = (saved: NativeDevice | null, token: string, userHash: string, now = Date.now()) =>
	!saved || saved.token !== token || saved.userHash !== userHash || Math.abs(now - saved.registeredAt) > RENEW_AFTER;

/** Перегрузка (429, 5xx) и сеть проходят сами; остальные отказы повтором не лечатся */
const retryable = (e: unknown) => !(e instanceof RegistryError) || e.status === 429 || e.status >= 500;

const toPermission = (state: string): NotificationPermission =>
	state === 'granted' ? 'granted' : state === 'denied' ? 'denied' : 'default';

async function flushPending() {
	for (const record of pending.value) {
		try {
			await deleteDevice(record);
		} catch (e) {
			if (retryable(e)) continue;
		}
		pending.value = pending.value.filter((r) => r.id !== record.id);
	}
}

/** Снимает запись с устройства: сразу локально, в реестре — по возможности (иначе останется в отложенных) */
function forget() {
	const saved = device.value;
	if (!saved) return Promise.resolve();
	pending.value = [...pending.value, { id: saved.id, secret: saved.secret }];
	device.value = null;
	return flushPending();
}

let tokenWaiter: { resolve(token: string): void; reject(error: Error): void } | undefined;
let listening: Promise<unknown> | undefined;

function listen() {
	return (listening ??= Promise.all([
		PushNotifications.addListener('registration', ({ value }) => {
			if (tokenWaiter) {
				tokenWaiter.resolve(value);
				tokenWaiter = undefined;
			} else if (settings.value.webPush && device.value && device.value.token !== value) {
				// Ротация токена посреди работы: обновляем запись в реестре
				ensure(value).catch((e) => console.warn('[push] Не удалось обновить токен:', e));
			}
		}),
		PushNotifications.addListener('registrationError', ({ error }) =>
			tokenWaiter?.reject(new Error(`Не удалось получить токен уведомлений: ${error}`))
		)
	]));
}

/** Текущий токен FCM: слушатель вешается до `register()`, иначе событие можно пропустить */
async function currentToken() {
	await listen();
	return new Promise<string>((resolve, reject) => {
		const timer = setTimeout(() => reject(new Error('Токен уведомлений не получен: проверьте сервисы Google Play')), 15000);
		tokenWaiter = {
			resolve: (token) => (clearTimeout(timer), resolve(token)),
			reject: (error) => (clearTimeout(timer), reject(error))
		};
		PushNotifications.register().catch(reject);
	});
}

let registering: Promise<void> | undefined;

/** Приводит запись в реестре к текущему состоянию. Одновременные вызовы (запуск, вход) сливаются в один: иначе заведутся две записи */
function ensure(knownToken?: string): Promise<void> {
	return (registering ??= (async () => {
		if (!authStorage.isAuthenticated) throw new Error('Войдите в аккаунт, чтобы получать уведомления');
		const gen = authStorage.generation;
		const token = knownToken ?? (await currentToken());
		const userHash = await api.getUserHash();
		if (!userHash) throw new Error('DTF не вернул идентификатор аккаунта, попробуйте позже');
		const saved = device.value;
		if (!needsRegistration(saved, token, userHash)) return;
		const record = await registerDevice({ userHash, token, id: saved?.id, secret: saved?.secret });
		if (authStorage.generation !== gen) {
			// Пока регистрировались, аккаунт сменили: запись чужая, на устройстве её не оставляем
			pending.value = [...pending.value, record];
			return void flushPending();
		}
		device.value = { ...record, userHash, token, registeredAt: Date.now() };
	})().finally(() => (registering = undefined)));
}

async function checkPermission() {
	permission = toPermission((await PushNotifications.checkPermissions()).receive);
	return permission === 'granted';
}

/**
 * Всё прочитано в самом приложении — шторку можно очистить. Только пока приложение на экране:
 * там пуши не показываются, а в фоне список, запрошенный по событию сокета, может отстать от свежего пуша.
 */
function dismissAll() {
	if (globalThis.document?.visibilityState === 'hidden') return;
	PushNotifications.removeAllDeliveredNotifications().catch((e) => console.warn('[push] Не удалось убрать уведомления:', e));
}

/**
 * Запуск и возврат в приложение: если новых уведомлений у DTF не осталось (посмотрели здесь или на dtf.ru),
 * показанные пуши устарели. Список не запрашиваем: это обнулило бы счётчик колокольчика.
 * Снимается только то, что висело до запроса счётчика: пуш, пришедший во время запроса, остаётся.
 */
async function dismissSeen() {
	if (!authStorage.isAuthenticated) return;
	try {
		const { notifications: delivered } = await PushNotifications.getDeliveredNotifications();
		if (delivered.length && (await api.getNotificationsUnreadCount()) === 0) {
			await PushNotifications.removeDeliveredNotifications({ notifications: delivered });
		}
	} catch (e) {
		console.warn('[push] Не удалось убрать уведомления:', e);
	}
}

let watching = false;

export const nativePush = {
	get supported() { return isNative() && pushRegistryConfigured(); },
	get permission() { return permission; },
	get subscribed() { return device.value !== null; },

	/** При запуске: состояние разрешения, недоставленные удаления (с сетью они доотправляются и позже) и уборка шторки */
	async refresh() {
		if (!this.supported) return;
		if (!watching) {
			watching = true;
			globalThis.addEventListener?.('online', () => void flushPending());
			globalThis.document?.addEventListener('visibilitychange', () => {
				if (globalThis.document.visibilityState === 'visible') void dismissSeen();
			});
			notifications.onAllRead(dismissAll);
		}
		await Promise.all([checkPermission(), flushPending(), dismissSeen()]);
	},

	/** Переключатель в настройках: запоминает желание и регистрирует или снимает это устройство */
	async set(on: boolean) {
		settings.patch({ webPush: on });
		if (!on) return forget();
		try {
			const { receive } = await PushNotifications.requestPermissions();
			permission = toPermission(receive);
			if (receive !== 'granted') throw new Error('Уведомления запрещены в настройках Android');
			await ensure();
		} catch (e) {
			settings.patch({ webPush: false });
			throw e;
		}
	},

	/** После входа и при запуске с сессией: регистрирует (или продлевает) устройство под текущим аккаунтом, если пуши включали */
	restore: () =>
		untrack(async () => {
			if (!nativePush.supported || !settings.value.webPush) return;
			void flushPending();
			if (await checkPermission()) await ensure().catch((e) => console.warn('[push] Не удалось зарегистрировать устройство:', e));
		}),

	/** Выход из аккаунта: запись снимается до очистки сессии. Желание пользователя остаётся: после входа устройство зарегистрируется снова */
	forget
};
