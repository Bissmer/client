/*
 * «Запомнить на этом устройстве»: ключ данных лежит в IndexedDB неизвлекаемым `CryptoKey`. Им можно пользоваться
 * на месте, но нельзя выгрузить. Это единственное исключение из «всё хранится через persistedState»: в localStorage
 * такой ключ не положить. Без IndexedDB ключ живёт только в памяти вкладки.
 */
import type { DataKey } from './crypto';

const DATABASE = 'redtf-sync';
const STORE = 'keys';
const RECORD = 'data-key';

type Stored = DataKey & { userId: number };

async function withStore<T>(mode: IDBTransactionMode, act: (store: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
	if (!globalThis.indexedDB) return undefined;
	try {
		const db = await new Promise<IDBDatabase>((resolve, reject) => {
			const open = indexedDB.open(DATABASE, 1);
			open.onupgradeneeded = () => open.result.createObjectStore(STORE);
			open.onsuccess = () => resolve(open.result);
			open.onerror = () => reject(open.error);
		});
		try {
			return await new Promise<T>((resolve, reject) => {
				const transaction = db.transaction(STORE, mode);
				const request = act(transaction.objectStore(STORE));
				transaction.oncomplete = () => resolve(request.result);
				transaction.onabort = transaction.onerror = () => reject(transaction.error);
			});
		} finally {
			db.close();
		}
	} catch (e) {
		// Приватный режим и запрет хранилища: не повод ронять синхронизацию
		console.warn('[sync] IndexedDB недоступна:', e);
		return undefined;
	}
}

export const saveKey = (userId: number, { id, key }: DataKey) =>
	withStore('readwrite', (store) => store.put({ userId, id, key } satisfies Stored, RECORD));

export async function loadKey(userId: number): Promise<DataKey | undefined> {
	const stored = await withStore<Stored | undefined>('readonly', (store) => store.get(RECORD));
	return stored && stored.userId === userId ? { id: stored.id, key: stored.key } : undefined;
}

export const forgetKey = () => withStore('readwrite', (store) => store.delete(RECORD));
