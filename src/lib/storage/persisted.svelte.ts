/**
 * Реактивное значение, которое хранится в localStorage.
 *
 * Ключ называется `redtf:<слой>:<имя>`, слои: settings, theme, secrets, data, cache
 * (см. docs/architecture/storage.md).
 *
 * Значение заменяется целиком, а не меняется "изнутри":
 *   store.value = новое;            // заменить
 *   store.patch({ поле: значение }); // заменить часть полей объекта
 */
import { untrack } from 'svelte';
import { readPersisted } from './readPersisted';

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
	// localStorage может быть недоступен (приватный режим, запрет cookies)
	const storage = (): Storage | null => {
		try {
			return globalThis.localStorage ?? null;
		} catch {
			return null;
		}
	};

	const read = () => readPersisted(key, defaults, version, migrate);

	function write(next: T) {
		try {
			storage()?.setItem(key, JSON.stringify({ v: version, d: next }));
		} catch (e) {
			console.error(`[storage] Не удалось сохранить "${key}":`, e);
		}
	}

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

	return {
		get value() {
			const over = overrides;
			if (!Object.keys(over).length) return value;
			if (memo?.base !== value || memo.over !== over) memo = { base: value, over, out: Object.assign({}, value, ...Object.values(over)) };
			return memo.out;
		},
		set value(next: T) {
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
