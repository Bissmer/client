/*
 * Запуск синхронизации из корня приложения. Сам клиент грузится лениво и только у тех, кто её включил.
 */
import { SYNC_SOURCE_ID } from '$lib/api/sources/types';
import { readRaw } from '$lib/storage/persisted.svelte';
import { sourceStorage } from '$lib/storage/sources.svelte';

const CHECK_MS = 60_000;
/** Настройки синхронизации. Имя здесь: чтобы узнать, включена ли она, клиент грузить не нужно */
export const SYNC_CONFIG_KEY = 'redtf:settings:sync';

/** Читается без модуля клиента: ради этого ответа его не грузим */
const syncEnabled = () => (readRaw(SYNC_CONFIG_KEY)?.d as { enabled?: unknown } | undefined)?.enabled === true;

const engine = () => import('./sync.svelte');

/** Автоматический прогон статистики; клиент сам решает, не рано ли */
export function autoSync() {
	if (syncEnabled()) void engine().then(({ sync }) => sync.auto()).catch((e) => console.warn('[sync]', e));
}

/** Повторять, пока приложение открыто и на виду, и при возвращении в него. Возвращает остановку */
export function startAutoSync() {
	const onVisible = () => document.visibilityState === 'visible' && autoSync();
	const timer = setInterval(onVisible, CHECK_MS);
	document.addEventListener('visibilitychange', onVisible);
	return () => {
		clearInterval(timer);
		document.removeEventListener('visibilitychange', onVisible);
	};
}

/** Явный выход из аккаунта DTF. Токен мог остаться и без подключения: вход прошёл, а окно закрыли */
export function syncLogout() {
	if (syncEnabled() || sourceStorage.hasToken(SYNC_SOURCE_ID)) void engine().then(({ sync }) => sync.logout()).catch((e) => console.warn('[sync]', e));
}
