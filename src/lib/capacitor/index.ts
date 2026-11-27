import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { StatusBar, Style } from '@capacitor/status-bar';
import { SplashScreen } from '@capacitor/splash-screen';
import { Browser } from '@capacitor/browser';
import { PushNotifications } from '@capacitor/push-notifications';
import { CapacitorUpdater } from '@capgo/capacitor-updater';
import { page } from '$app/state';
import { contextMenuState } from '$lib/contextMenu.svelte';
import { closeOverlay, openDtfLink, openDtfUrl, popSubstate } from '$lib/navigation';
import { getBackDriver, initNativeBack, setBackEnabled } from './back';
import { otaUpdater, shellUpdater } from './updater.svelte';

let initialized = false;

/**
 * Проверка, запущено ли приложение в нативном контейнере (Android / iOS).
 */
export function isNative(): boolean {
	if (typeof window === 'undefined') return false;
	try {
		return Capacitor.isNativePlatform();
	} catch {
		return false;
	}
}

/**
 * Управление стилем системного статус-бара (цвет иконок под тему).
 */
export async function updateStatusBar(isDark: boolean): Promise<void> {
	if (!isNative()) return;
	try {
		await StatusBar.setStyle({
			style: isDark ? Style.Dark : Style.Light
		});
		await StatusBar.setOverlaysWebView({ overlay: true });
	} catch (e) {
		console.warn('[Capacitor] StatusBar update failed:', e);
	}
}

/**
 * Скрыть системный экран загрузки после инициализации интерфейса.
 */
export async function hideSplashScreen(): Promise<void> {
	if (!isNative()) return;
	try {
		await SplashScreen.hide();
	} catch (e) {
		console.warn('[Capacitor] SplashScreen.hide failed:', e);
	}
}

const APP_LINK_HOSTS = /^(?:www\.)?(?:dtf\.ru|redtf\.org)$/i;

function isAppLinkHost(url: string): boolean {
	try {
		const parsed = new URL(url);
		return (parsed.protocol === 'https:' || parsed.protocol === 'http:') && APP_LINK_HOSTS.test(parsed.hostname);
	} catch {
		return false;
	}
}

function openViaAndroidBrowser(url: string): boolean {
	if (typeof window === 'undefined') return false;
	try {
		const bridge = (window as { AndroidBridge?: { openExternalUrl?: (url: string) => boolean } }).AndroidBridge;
		return typeof bridge?.openExternalUrl === 'function' && bridge.openExternalUrl(url) === true;
	} catch {
		return false;
	}
}

/**
 * Открытие внешней ссылки через In-App Browser (Chrome Custom Tabs / SFSafariViewController).
 * Ссылки на домены, перехватываемые самим приложением (dtf.ru, redtf.org),
 * открываются через нативный мост напрямую в браузере в обход App Links.
 */
export async function openExternalUrl(url: string): Promise<void> {
	if (isNative()) {
		if (isAppLinkHost(url) && openViaAndroidBrowser(url)) {
			return;
		}
		try {
			await Browser.open({ url });
			return;
		} catch (e) {
			console.warn('[Capacitor] Browser.open failed:', e);
		}
	}
	if (typeof window !== 'undefined') {
		window.open(url, '_blank', 'noopener,noreferrer');
	}
}

/**
 * Подтверждение успешного старта для Capgo (защита от авто-отката при OTA-обновлениях).
 */
export async function notifyAppReady(): Promise<void> {
	if (!isNative()) return;
	try {
		await CapacitorUpdater.notifyAppReady();
	} catch (e) {
		console.warn('[Capacitor] notifyAppReady failed:', e);
	}
}

let lastHandledUrl = '';
let lastHandledTime = 0;

/**
 * Обработка внешнего URL (App Links, Deep Links), полученного от Capacitor.
 * Возвращает true, если URL был обработан.
 */
export async function handleAppUrl(url: string): Promise<boolean> {
	if (!url) return false;
	const now = Date.now();
	if (lastHandledUrl === url && now - lastHandledTime < 1500) {
		return true;
	}
	lastHandledUrl = url;
	lastHandledTime = now;

	// Игнорируем адреса, не относящиеся к dtf.ru или redtf.org
	const isAppLink = isAppLinkHost(url);
	if (!isAppLink && !/^\/(?:post|u|tag|notifications|popular|new|my|\d+)/i.test(url)) {
		return false;
	}

	// Ссылки на dtf.ru и redtf.org открываем внутри приложения, если цель поддерживается
	if (openDtfUrl(url)) {
		return true;
	}

	// Неподдерживаемые разделы dtf.ru и redtf.org открываем во внешнем браузере, чтобы не терять контекст
	if (isAppLink) {
		await openExternalUrl(url);
		return true;
	}

	return false;
}

/**
 * Каналы Android по видам уведомлений: сервис пушей выбирает канал по id, эти же id зашиты у него.
 * `dtf_notifications` — «Другое» и канал по умолчанию в манифесте. Звук и вибрацию существующего канала
 * не изменить, а важность код может только понизить, пока пользователь не менял настройки канала.
 */
const PUSH_CHANNELS = [
	{ id: 'dtf_replies', name: 'Ответы и упоминания', importance: 4 },
	{ id: 'dtf_reactions', name: 'Реакции', importance: 2 },
	{ id: 'dtf_subscriptions', name: 'Подписки', importance: 3 },
	{ id: 'dtf_notifications', name: 'Другое', importance: 3 }
] as const;

/**
 * Каналы уведомлений и нажатие на пуш. Слушатель ставится рано: при холодном старте нажатие приходит сразу после запуска.
 * Сервис пушей кладёт в `data.url` путь reDTF (пост, комментарий или `/notifications`).
 */
function initPush(): void {
	// Без `visibility` плагин объявляет канал публичным для экрана блокировки; 0 — «скрывать конфиденциальное»
	for (const channel of PUSH_CHANNELS) PushNotifications.createChannel({ ...channel, visibility: 0 }).catch(() => {});
	PushNotifications.addListener('pushNotificationActionPerformed', ({ notification }) => {
		const url = notification.data?.url;
		handleAppUrl(typeof url === 'string' && url ? url : '/notifications').catch(() => {});
	}).catch(() => {});
}

/**
 * Обработка клика по ссылкам внутри WebView нативного приложения.
 */
export function handleNativeLinkClick(e: MouseEvent): void {
	if (e.defaultPrevented || e.button !== 0) return;
	const anchor = (e.target as Element | null)?.closest?.('a');
	if (!anchor) return;
	if (anchor.hasAttribute?.('download') || anchor.getAttribute('download') !== null) return;
	const href = anchor.getAttribute('href');
	if (!href) return;

	const isBlankTarget = anchor.getAttribute('target') === '_blank';
	if (!isBlankTarget && openDtfLink(e, href)) {
		return;
	}

	const origin = typeof window !== 'undefined' ? window.location?.origin : undefined;
	if (/^https?:\/\//i.test(href) && (isBlankTarget || !origin || !href.startsWith(origin))) {
		e.preventDefault();
		openExternalUrl(href).catch(() => {});
	}
}

/**
 * Обработка системной кнопки / жеста «Назад» в нативном приложении.
 * Сначала выходит из полноэкранного режима (видео / iframe), затем проверяет
 * вложенные шаги навигации внутри активного оверлея (popSubstate),
 * затем закрывает верхний оверлей (closeOverlay), затем переходит назад по истории,
 * либо сворачивает приложение, если пользователь находится на главном экране.
 */
export function handleBackButton(canGoBack: boolean = false): void {
	if (typeof document !== 'undefined') {
		const doc = document as Document & {
			webkitFullscreenElement?: Element | null;
			webkitExitFullscreen?: () => Promise<void> | void;
		};
		if (doc.fullscreenElement || doc.webkitFullscreenElement) {
			try {
				const exit = doc.fullscreenElement ? doc.exitFullscreen : doc.webkitExitFullscreen;
				Promise.resolve(exit?.call(doc)).catch(() => {});
			} catch {}
			return;
		}
	}

	if (contextMenuState.current) {
		contextMenuState.close();
		return;
	}

	try {
		if (popSubstate()) {
			return;
		}
		const overlays = page.state.overlays ?? [];
		if (overlays.length > 0) {
			closeOverlay();
			return;
		}
	} catch {}

	if (canGoBack && typeof window !== 'undefined' && window.location?.pathname !== '/' && window.location?.pathname !== '') {
		window.history.back();
		return;
	}

	// Если на главном экране без оверлеев — сворачиваем приложение
	App.minimizeApp()?.catch?.(() => {});
}

let predictiveBack = false;

/**
 * Перехватывать ли «Назад» в приложении. Когда закрывать нечего (главная лента без оверлеев и полноэкранного режима)
 * и включён предиктивный жест, перехват отдаётся системе — она показывает свою анимацию выхода на главный экран.
 * Читает реактивное состояние: вызывайте из `$effect`. Вложенные шаги (`pushSubstate`) бывают только внутри оверлея или не на главной.
 */
export function syncBackHandler(predictive = predictiveBack): void {
	predictiveBack = predictive;
	if (typeof window === 'undefined' || typeof document === 'undefined' || !isNative()) return;
	if (!predictive) {
		setBackEnabled(true);
		return;
	}
	const doc = document as Document & { webkitFullscreenElement?: Element | null };
	void page.url;
	const busy =
		Boolean(doc.fullscreenElement || doc.webkitFullscreenElement) ||
		Boolean(contextMenuState.current) ||
		(page.state.overlays ?? []).length > 0 ||
		(window.location.pathname !== '/' && window.location.pathname !== '');
	setBackEnabled(busy);
}

/**
 * Инициализация нативных обработчиков Capacitor (кнопка «Назад», StatusBar, SplashScreen, App Links).
 */
export function initCapacitor(): void {
	if (typeof window === 'undefined' || !isNative() || initialized) return;
	initialized = true;

	initPush();

	// Подтверждаем запуск для OTA
	notifyAppReady().catch(() => {});

	// Инициализируем менеджеры обновлений
	otaUpdater.init().catch(() => {});
	shellUpdater.init().catch(() => {});

	// В нативном приложении Service Worker не нужен: файлы приложения уже находятся внутри APK.
	// Очищаем любые зарегистрированные service workers и CacheStorage, чтобы они не удерживали
	// устаревший index.html и чанки при обновлении приложения.
	if ('serviceWorker' in navigator) {
		navigator.serviceWorker.getRegistrations().then((registrations) => {
			for (const r of registrations) {
				r.unregister().catch(() => {});
			}
		}).catch(() => {});
	}
	if ('caches' in window) {
		caches.keys().then((keys) => {
			for (const k of keys) {
				caches.delete(k).catch(() => {});
			}
		}).catch(() => {});
	}

	// «Назад» ведёт плагин NativeBack (с ходом жеста), а `backButton` приходит только от старых оболочек без него:
	// OTA обновляет JS, а оболочку нет
	initNativeBack(
		() => contextMenuState.current ? undefined : getBackDriver(),
		() => handleBackButton(window.history.length > 1)
	);
	App.addListener('backButton', ({ canGoBack }) => {
		handleBackButton(canGoBack);
	});
	// Полноэкранное видео перехватывает «Назад» само, даже на главной
	document.addEventListener('fullscreenchange', () => syncBackHandler());

	// Обработка входящих ссылок (App Links / Deep Links) при открытии свернутого/активного приложения
	App.addListener('appUrlOpen', (event) => {
		handleAppUrl(event.url).catch(() => {});
	});

	// Обработка ссылки при холодном запуске
	App.getLaunchUrl().then((launchUrl) => {
		if (launchUrl?.url) {
			handleAppUrl(launchUrl.url).catch(() => {});
		}
	}).catch(() => {});

	// Перехват кликов по ссылкам внутри приложения
	document.addEventListener('click', handleNativeLinkClick);

	// Применение статус-бара в зависимости от текущего режима темы
	const isDark = document.documentElement.dataset.themeMode === 'dark';
	updateStatusBar(isDark).catch(() => {});

	// Скрываем splash screen
	hideSplashScreen().catch(() => {});
}
