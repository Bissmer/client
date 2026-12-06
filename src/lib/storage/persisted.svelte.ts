/**
 * Реактивное значение, которое хранится в localStorage.
 *
 * Ключ называется `redtf:<слой>:<имя>`, слои: settings, theme, secrets, data, cache
 * (см. docs/architecture/storage.md).
 *
 * Значение заменяется целиком, а не меняется "изнутри":
 *   store.value = новое;            // заменить
 *   store.patch({ поле: значение }); // заменить часть полей объекта
 *   store.commit(новое);             // заменить или бросить ошибку, если не записалось
 *   store.rewrite(новое);            // уборка и сверка самим приложением: время изменения не трогается
 *
 * Все хранилища записаны в реестре: через него синхронизация и экспорт читают и пишут значения по ключу.
 */
import { untrack } from 'svelte';
import { THEME_SETTINGS_VERSION } from './defaults';
import { readPersisted } from './readPersisted';
import { migrateThemeSettings } from '$lib/themes/palette';

/** Значение так, как оно лежит в localStorage */
export interface RawValue {
	v: number;
	d: unknown;
}

interface Registered {
	version: number;
	defaults: unknown;
	migrate?: (saved: unknown, oldVersion: number) => unknown;
	reload: () => void;
}

const registry = new Map<string, Registered>();

// localStorage может быть недоступен (приватный режим, запрет cookies)
const storage = (): Storage | null => {
	try {
		return globalThis.localStorage ?? null;
	} catch {
		return null;
	}
};

/** `false` — не записалось (квота, запрет хранилища) */
function writeStorage(key: string, raw: RawValue): boolean {
	try {
		const store = storage();
		store?.setItem(key, JSON.stringify(raw));
		return !!store;
	} catch (e) {
		console.error(`[storage] Не удалось сохранить "${key}":`, e);
		return false;
	}
}

// Предпросмотр: временные значения поверх сохранённых. Визуальный редактор настроек показывает вариант, не записывая его.
// ponytail: снятие предпросмотра у хранилища не удаляется никогда. Хранилища живут весь сеанс (на уровне модулей или в кэше);
// если их начнут создавать в компонентах, нужна отписка
let capturing: string | null = null;
const previewable = new Set<(channel: string) => void>();

/**
 * Всё, что `apply` запишет через `patch`, становится предпросмотром канала `channel`: видно сразу, в localStorage не попадает.
 * Прежний предпросмотр этого канала снимается. Каналы независимы (наведение, сравнение…), поздний перекрывает ранний
 */
export function preview(channel: string, apply: () => void) {
	endPreview(channel);
	capturing = channel;
	try {
		apply();
	} finally {
		capturing = null;
	}
}

export function endPreview(channel: string) {
	for (const drop of previewable) drop(channel);
}

export function persistedState<T>(
	key: string,
	defaults: T,
	version = 1,
	migrate?: (saved: unknown, oldVersion: number) => T
) {
	const read = () => readPersisted(key, defaults, version, migrate);

	const write = (next: T) => writeStorage(key, { v: version, d: next });

	const initial = read();
	let value = $state.raw<T>(initial);

	// Если при чтении выполнилась миграция данных старой версии, перезаписываем актуальной версией
	try {
		const raw = storage()?.getItem(key);
		if (raw) {
			const saved = JSON.parse(raw);
			if (saved?.v !== version && migrate) {
				write(initial);
			}
		}
	} catch {}

	// Значение изменили в другой вкладке — подхватываем
	globalThis.addEventListener?.('storage', (e: StorageEvent) => {
		if (e.storageArea === storage() && (e.key === key || e.key === null)) {
			value = read();
		}
	});

	let overrides = $state.raw<Record<string, Partial<T>>>({});
	let memo: { base: T; over: typeof overrides; out: T } | undefined;
	previewable.add((channel) => {
		if (!(channel in overrides)) return;
		const { [channel]: _, ...rest } = overrides;
		overrides = rest;
	});

	registry.set(key, { version, defaults, migrate, reload: () => (value = read()) });

	return {
		get value() {
			const over = overrides;
			if (!Object.keys(over).length) return value;
			if (memo?.base !== value || memo.over !== over) memo = { base: value, over, out: Object.assign({}, value, ...Object.values(over)) };
			return memo.out;
		},
		set value(next: T) {
			value = next;
			// Незаписанное значение не получает времени изменения: иначе синхронизация сочла бы его сохранённым
			if (write(next)) markChanged(key);
		},
		/**
		 * Заменить значение, только если оно записалось: иначе ошибка, а значение остаётся прежним. Для того, после чего
		 * кто-то запоминает, что значение сохранено. Предпросмотр сюда не вмешивается
		 */
		commit(next: T) {
			writeRaw(key, { v: version, d: next });
		},
		/**
		 * Записать то, что приложение само убрало или сверило: это не изменение пользователя. Иначе в споре при
		 * синхронизации побеждало бы устройство, которое позже запустили
		 */
		rewrite(next: T) {
			value = next;
			write(next);
		},
		/** Только для объектов: заменить часть полей. Можно вызывать из $effect: текущее значение читается без подписки */
		patch(part: Partial<T>) {
			if (capturing) {
				overrides = { ...overrides, [capturing]: { ...overrides[capturing], ...part } };
				return;
			}
			this.value = { ...untrack(() => value), ...part };
		}
	};
}

// Когда ключ менялся в последний раз: по этому времени синхронизация решает конфликты. Кэш не отслеживается
const changeTimes = persistedState<Record<string, number>>('redtf:cache:sync-times', {});

function markChanged(key: string, at = Date.now()) {
	if (key.startsWith('redtf:cache:')) return;
	changeTimes.value = { ...untrack(() => changeTimes.value), [key]: at };
}

/** Время последнего изменения ключа, мс; 0 — неизвестно */
export const changedAt = (key: string): number => untrack(() => changeTimes.value)[key] ?? 0;

export function readRaw(key: string): RawValue | undefined {
	try {
		const saved = JSON.parse(storage()?.getItem(key) ?? 'null');
		return typeof saved?.v === 'number' ? saved : undefined;
	} catch {
		return undefined;
	}
}

/**
 * Записать значение по ключу в обход хранилища; зарегистрированное хранилище перечитает его.
 * Без `at` это изменение пользователя (импорт). С `at` значение пришло с другого устройства:
 * запоминается его время. Неудачная запись бросает ошибку
 */
export function writeRaw(key: string, raw: RawValue, at?: number) {
	if (!writeStorage(key, raw)) throw new Error(`Не удалось сохранить "${key}": в хранилище браузера нет места`);
	registry.get(key)?.reload();
	markChanged(key, at);
}

/** Убрать ключ, будто его не записывали: хранилище вернётся к значению по умолчанию. Нужно для отмены импорта */
export function removeRaw(key: string, at?: number) {
	storage()?.removeItem(key);
	registry.get(key)?.reload();
	markChanged(key, at);
}

/** Ключи localStorage с этим префиксом: настройки тем, хранилища которых ещё не созданы */
export function listKeys(prefix: string): string[] {
	const store = storage();
	if (!store) return [];
	return Array.from({ length: store.length }, (_, i) => store.key(i)!).filter((key) => key.startsWith(prefix));
}

const schemaOf = (key: string): Pick<Registered, 'version' | 'migrate'> | undefined =>
	registry.get(key) ?? (key.startsWith('redtf:theme:') ? { version: THEME_SETTINGS_VERSION, migrate: migrateThemeSettings } : undefined);

export const defaultsOf = (key: string): unknown => registry.get(key)?.defaults;

/** Значение записала версия приложения новее нашей */
export function isNewerVersion(key: string, version: number): boolean {
	const schema = schemaOf(key);
	return !!schema && version > schema.version;
}

/**
 * Привести чужое значение (из файла или с сервера) к версии этого приложения. `undefined` — привести нельзя.
 * Значения по умолчанию не подставляются: неполное значение не должно затирать локальные поля
 */
export function toCurrentVersion(key: string, raw: RawValue): RawValue | undefined {
	const schema = schemaOf(key);
	if (!schema || typeof raw?.v !== 'number' || raw.v > schema.version) return undefined;
	if (raw.v === schema.version) return { v: raw.v, d: raw.d };
	if (!schema.migrate) return undefined;
	try {
		return { v: schema.version, d: schema.migrate(raw.d, raw.v) };
	} catch (e) {
		console.error(`[storage] Ошибка миграции "${key}" с v${raw.v} на v${schema.version}:`, e);
		return undefined;
	}
}
