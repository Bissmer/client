/*
 * Публичные данные проекта из репозитория re-dtf/data: список поддержавших, объявления. Файлы лежат на GitHub,
 * поэтому доступны и тогда, когда не отвечает DTF. Второй адрес — зеркало: оно обновляется реже, но выручает, если GitHub недоступен.
 */
const MIRRORS = ['https://raw.githubusercontent.com/re-dtf/data/main/', 'https://cdn.jsdelivr.net/gh/re-dtf/data@main/'];

/** JSON, который правят руками: прощает комментарии `//` и висячие запятые */
export function safeJsonParse(text: string): unknown {
	try {
		return JSON.parse(text);
	} catch {
		// Строки пропускаются целиком: иначе «комментарием» стал бы хвост каждой ссылки
		const relaxed = text
			.replace(/("(?:\\.|[^"\\])*")|\/\/[^\n\r]*/g, '$1')
			.replace(/("(?:\\.|[^"\\])*")|,(?=\s*[\]}])/g, '$1');
		return JSON.parse(relaxed);
	}
}

/** Файл с первого ответившего адреса. `parse` бросает ошибку на негодных данных, тогда пробуется следующий. `force` — мимо кэша браузера */
export async function fetchDataFile<T>(name: string, parse: (raw: unknown) => T, { force = false, fetch = globalThis.fetch } = {}): Promise<T> {
	let lastError: unknown;
	for (const base of MIRRORS) {
		try {
			const res = await fetch(base + name + (force ? `?t=${Date.now()}` : ''), {
				headers: { Accept: 'application/json' },
				signal: AbortSignal.timeout(8000)
			});
			if (!res.ok) throw new Error(`HTTP ${res.status}: ${res.statusText}`);
			return parse(safeJsonParse(await res.text()));
		} catch (err) {
			lastError = err;
		}
	}
	throw lastError;
}
