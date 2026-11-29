import { untrack } from 'svelte';
import { browser } from '$app/env';
import { api } from '$lib/api/index.svelte';
import { isNative } from '$lib/capacitor';
import { nativePush } from '$lib/nativePush.svelte';
import { authStorage } from '$lib/storage/auth.svelte';
import { settings } from '$lib/storage/settings.svelte';
import { syncLogout } from '$lib/sync/autoSync';

/*
 * Веб-пуши через Web Push самого DTF (docs/architecture/push.md): браузер подписывается с ключом DTF,
 * подписка регистрируется на сервере DTF, уведомления показывает наш service worker.
 * В нативном приложении Push API нет: там тот же интерфейс ведёт nativePush (устройство в реестре reDTF-push).
 */
const native = isNative();
const supported =
	browser && !native && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

let permission = $state<NotificationPermission>(supported ? Notification.permission : 'denied');
let subscription = $state.raw<PushSubscription | null>(null);

/** Регистрация SW, у которой есть активный воркер. В dev reDTF снимает SW при загрузке: пуши проверяются на сборке */
async function registration(): Promise<ServiceWorkerRegistration> {
	if (!(await navigator.serviceWorker.getRegistration())) throw new Error('Service worker не установлен: уведомления работают в собранном приложении');
	return navigator.serviceWorker.ready;
}

const base64url = (buffer: ArrayBuffer | null) =>
	buffer ? btoa(String.fromCharCode(...new Uint8Array(buffer))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') : '';

async function enable() {
	// Запрос разрешения — первым, пока действует нажатие пользователя
	if (Notification.permission !== 'granted') permission = await Notification.requestPermission();
	if (permission !== 'granted') throw new Error('Уведомления для сайта запрещены в настройках браузера');
	const reg = await registration();

	let existing = await reg.pushManager.getSubscription();
	// Подписка со старым ключом (DTF сменил ключ) пушей DTF больше не получит, а новую при ней браузер не создаст
	if (existing && base64url(existing.options.applicationServerKey) !== api.webPushKey) {
		await existing.unsubscribe();
		existing = null;
	}
	const sub = existing ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: api.webPushKey }));
	const { keys } = sub.toJSON();
	try {
		await api.subscribeWebPush({ endpoint: sub.endpoint, p256dh: keys?.p256dh ?? '', auth: keys?.auth ?? '' });
	} catch (e) {
		// Подписку, которую DTF не принял, в браузере не оставляем
		if (!existing) await sub.unsubscribe().catch(() => {});
		throw e;
	}
	subscription = sub;
	// Повторяем dtf.ru: на части аккаунтов пуши пошли только после первого чтения настроек
	api.getNotificationSettings().catch(() => {});
}

/** Отписка в браузере гасит адрес у службы пушей, так что запрос к DTF — уборка: его ошибка пуши не вернёт */
function drop(sub: PushSubscription) {
	api.unsubscribeWebPush(sub.endpoint).catch(() => {});
	subscription = null;
	return sub.unsubscribe().catch(() => false);
}

export const push = {
	get supported() { return native ? nativePush.supported : supported; },
	get permission() { return native ? nativePush.permission : permission; },
	get subscribed() { return native ? nativePush.subscribed : subscription !== null; },

	/** Состояние браузера: разрешение и подписка. Вызывается при запуске */
	async refresh() {
		if (native) return nativePush.refresh();
		if (!supported) return;
		permission = Notification.permission;
		const reg = await navigator.serviceWorker.getRegistration();
		subscription = (await reg?.pushManager.getSubscription()) ?? null;
	},

	/** Переключатель в настройках: запоминает желание и подписывает или отписывает этот браузер */
	async set(on: boolean) {
		if (native) return nativePush.set(on);
		settings.patch({ webPush: on });
		if (on) {
			try {
				await enable();
			} catch (e) {
				settings.patch({ webPush: false });
				throw e;
			}
		} else {
			await this.refresh();
			if (subscription) await drop(subscription);
		}
	},

	/** После входа (и при запуске с сессией): если пуши включали и разрешение есть, подписка регистрируется на этот аккаунт */
	async restore() {
		if (native) return nativePush.restore();
		if (!supported || !untrack(() => settings.value.webPush) || Notification.permission !== 'granted') return;
		await enable().catch((e) => console.warn('[push] Не удалось восстановить подписку:', e));
	}
};

/**
 * Выход из аккаунта. Подписку снимаем до очистки сессии: запрос к DTF уходит с токеном уходящей сессии
 * (он берётся в момент вызова), а отписка в браузере гасит адрес, даже если запрос не дошёл.
 * Иначе на подписку шли бы уведомления прежнего аккаунта. В приложении то же с записью в реестре: она снимается до выхода, а недошедшее удаление доотправится позже. Желание пользователя остаётся: после входа подписка вернётся
 */
export function logout() {
	if (native) void nativePush.forget();
	else if (subscription) drop(subscription);
	// Явный выход отзывает и токен синхронизации; протухшая сессия его не трогает
	syncLogout();
	authStorage.logout();
}
