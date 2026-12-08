import { isObject } from '$lib/isObject';

/** Чтение persistedState доступно и синхронному запуску до загрузки Svelte. */
export function readPersisted<T>(
	key: string,
	defaults: T,
	version = 1,
	migrate?: (saved: unknown, oldVersion: number) => T
): T {
	try {
		const raw = globalThis.localStorage?.getItem(key);
		if (!raw) return defaults;
		const saved = JSON.parse(raw);
		if (saved?.v !== version) {
			if (migrate && saved && typeof saved.v === 'number') {
				try {
					const migrated = migrate(saved.d, saved.v);
					return isObject(defaults) && isObject(migrated) ? { ...defaults, ...migrated } as T : migrated;
				} catch (e) {
					console.error(`[storage] Ошибка миграции "${key}" с v${saved.v} на v${version}:`, e);
					return defaults;
				}
			}
			return defaults;
		}
		if (isObject(defaults)) return isObject(saved.d) ? { ...defaults, ...saved.d } as T : defaults;
		return saved.d;
	} catch {
		return defaults;
	}
}
