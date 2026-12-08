import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.hoisted(() => {
	const data: Record<string, string> = {};
	Object.defineProperty(globalThis, 'localStorage', {
		value: {
			getItem: (key: string) => data[key] ?? null,
			setItem: (key: string, value: string) => {
				data[key] = String(value);
			},
			removeItem: (key: string) => {
				delete data[key];
			},
			clear: () => {
				for (const key in data) delete data[key];
			}
		},
		writable: true
	});
});

import { changedAt, endPreview, persistedState, preview, toCurrentVersion, writeRaw } from './persisted.svelte';

describe('persistedState', () => {
	beforeEach(() => localStorage.clear());

	it('возвращает значение по умолчанию, если ничего не сохранено', () => {
		expect(persistedState('redtf:test:a', { x: 1 }).value).toEqual({ x: 1 });
	});

	it('сохраняет значение сразу при присваивании и читает его в новом экземпляре', () => {
		persistedState('redtf:test:b', 'a').value = 'b';

		expect(JSON.parse(localStorage.getItem('redtf:test:b')!)).toEqual({ v: 1, d: 'b' });
		expect(persistedState('redtf:test:b', 'a').value).toBe('b');
	});

	it('patch заменяет только указанные поля', () => {
		const store = persistedState('redtf:test:c', { a: 1, b: 2 });
		store.patch({ b: 3 });

		expect(store.value).toEqual({ a: 1, b: 3 });
	});

	it('не теряет поля, добавленные в defaults после сохранения', () => {
		persistedState('redtf:test:d', { a: 1 }).value = { a: 5 };

		expect(persistedState('redtf:test:d', { a: 1, b: 2 }).value).toEqual({ a: 5, b: 2 });
	});

	it('при другой версии формата берёт значение по умолчанию без функции migrate', () => {
		persistedState('redtf:test:e', 'old', 1).value = 'saved';

		expect(persistedState('redtf:test:e', 'new', 2).value).toBe('new');
	});

	it('при наличии функции migrate успешно переносит данные старой версии и сохраняет новую версию', () => {
		persistedState('redtf:test:migrate', { count: 10 }, 1).value = { count: 10 };

		const migrated = persistedState(
			'redtf:test:migrate',
			{ count: 0, multiplier: 1 },
			2,
			(oldData: any, oldVersion: number) => {
				expect(oldVersion).toBe(1);
				return { count: oldData.count * 2, multiplier: 2 };
			}
		);

		expect(migrated.value).toEqual({ count: 20, multiplier: 2 });
		// Проверяем, что в localStorage записалась версия 2 с новыми данными
		const stored = JSON.parse(localStorage.getItem('redtf:test:migrate')!);
		expect(stored).toEqual({ v: 2, d: { count: 20, multiplier: 2 } });
	});

	it('при битом JSON берёт значение по умолчанию', () => {
		localStorage.setItem('redtf:test:f', '{not json');
		const error = vi.spyOn(console, 'error').mockImplementation(() => {});

		expect(persistedState('redtf:test:f', 'fallback').value).toBe('fallback');
		error.mockRestore();
	});
});

describe('реестр', () => {
	beforeEach(() => localStorage.clear());

	it('writeRaw перечитывает хранилище и запоминает время изменения', () => {
		const store = persistedState('redtf:data:registry', { a: 1, b: 2 });

		writeRaw('redtf:data:registry', { v: 1, d: { a: 5 } }, 42);
		expect(store.value).toEqual({ a: 5, b: 2 });
		expect(changedAt('redtf:data:registry')).toBe(42);

		store.patch({ b: 3 });
		expect(changedAt('redtf:data:registry')).toBeGreaterThan(42);
	});

	it('неудачная запись не ставит время, а writeRaw бросает ошибку', () => {
		const error = vi.spyOn(console, 'error').mockImplementation(() => {});
		const store = persistedState('redtf:data:full', 1);
		const setItem = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
			throw new DOMException('quota', 'QuotaExceededError');
		});

		store.value = 2;
		expect(changedAt('redtf:data:full')).toBe(0);
		expect(() => writeRaw('redtf:data:full', { v: 1, d: 3 }, 42)).toThrow();
		expect(changedAt('redtf:data:full')).toBe(0);
		setItem.mockRestore();
		error.mockRestore();
	});

	it('toCurrentVersion мигрирует старое значение и не подставляет значения по умолчанию', () => {
		persistedState('redtf:data:old', { a: 0, b: 0 }, 2, (saved) => ({ a: (saved as { x: number }).x, b: 1 }));
		persistedState('redtf:data:plain', { a: 0 }, 2);

		expect(toCurrentVersion('redtf:data:old', { v: 1, d: { x: 7 } })).toEqual({ v: 2, d: { a: 7, b: 1 } });
		expect(toCurrentVersion('redtf:data:old', { v: 2, d: {} })).toEqual({ v: 2, d: {} });
		expect(toCurrentVersion('redtf:data:old', { v: 3, d: {} })).toBeUndefined();
		expect(toCurrentVersion('redtf:data:plain', { v: 1, d: {} })).toBeUndefined();
		expect(toCurrentVersion('redtf:theme:unknown', { v: 2, d: {} })).toEqual({ v: 2, d: {} });
		expect(toCurrentVersion('redtf:theme:unknown', { v: 1, d: { palette: 'amoled' } })).toEqual({ v: 2, d: { paletteMode: 'dark', darkPalette: 'amoled' } });
		expect(toCurrentVersion('redtf:data:unknown', { v: 1, d: {} })).toBeUndefined();
	});
});

describe('preview', () => {
	beforeEach(() => localStorage.clear());

	it('показывает значение поверх сохранённого, не записывая его, и снимается по каналу', () => {
		const store = persistedState('redtf:test:preview', { a: 1, b: 2 });
		preview('hover', () => store.patch({ a: 5 }));
		preview('compare', () => store.patch({ b: 7 }));

		expect(store.value).toEqual({ a: 5, b: 7 });
		expect(localStorage.getItem('redtf:test:preview')).toBeNull();

		store.patch({ a: 3 });
		endPreview('compare');
		expect(store.value).toEqual({ a: 5, b: 2 });
		endPreview('hover');
		expect(store.value).toEqual({ a: 3, b: 2 });
	});
});
