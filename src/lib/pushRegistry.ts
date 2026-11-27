/*
 * Клиент реестра устройств для пушей в Android-приложении (сервис reDTF-push, контракт — в его README).
 * Основной адрес — Cloudflare, запасной — шлюз Yandex для РФ. На запасной переходим только при сетевой ошибке
 * или тайм-ауте: на 429 и 5xx он не поможет, за обоими адресами одна база.
 */

export type DeviceRecord = { id: string; secret: string };

export type DeviceRegistration = {
	userHash: string;
	token: string;
	/** Запись, выданная прошлым ответом: без неё реестр заведёт новую */
	id?: string;
	secret?: string;
};

/** Ответ реестра не 2xx. 429 и 5xx — повторить позже, не теряя сохранённую запись */
export class RegistryError extends Error {
	constructor(readonly status: number) {
		super(status === 429 || status >= 500 ? 'Сервис пушей перегружен, попробуйте позже' : `Сервис пушей отклонил запрос (${status})`);
	}
}

const registryUrls = () =>
	[import.meta.env.VITE_PUSH_REGISTRY_URL, import.meta.env.VITE_PUSH_REGISTRY_FALLBACK_URL]
		.map((url: string | undefined) => (url || '').replace(/\/+$/, ''))
		.filter(Boolean);

/** В сборке без адресов реестра пуши в приложении недоступны */
export const pushRegistryConfigured = () => registryUrls().length > 0;

async function post(path: string, body: unknown): Promise<Response> {
	const urls = registryUrls();
	if (!urls.length) throw new Error('Пуши не настроены в этой сборке');
	let lastError: unknown;
	for (const base of urls) {
		try {
			return await fetch(base + path, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(body),
				signal: AbortSignal.timeout(5000)
			});
		} catch (e) {
			lastError = e;
		}
	}
	throw new Error('Сервис пушей недоступен', { cause: lastError });
}

/**
 * Создаёт или продлевает запись устройства. Возвращённые `id` и `secret` всегда заменяют сохранённые:
 * если запись успели вычистить, реестр заводит новую с другим `id`.
 */
export async function registerDevice({ userHash, token, id, secret }: DeviceRegistration): Promise<DeviceRecord> {
	const res = await post('/v1/devices', { userHash, token, platform: 'android', ...(id && secret ? { id, secret } : {}) });
	// 403: запись перехвачена или пересоздана — регистрируемся заново без неё
	if (res.status === 403 && id) return registerDevice({ userHash, token });
	if (!res.ok) throw new RegistryError(res.status);
	const record = (await res.json()) as DeviceRecord;
	if (typeof record?.id !== 'string' || typeof record?.secret !== 'string') throw new Error('Сервис пушей вернул неожиданный ответ');
	return { id: record.id, secret: record.secret };
}

/** Удаляет запись устройства; 404 — запись уже вычищена, это тоже успех */
export async function deleteDevice({ id, secret }: DeviceRecord): Promise<void> {
	const res = await post(`/v1/devices/${encodeURIComponent(id)}/delete`, { secret });
	if (!res.ok && res.status !== 404) throw new RegistryError(res.status);
}
