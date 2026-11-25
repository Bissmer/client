import DOMPurify from 'dompurify';

const cache = new Map<string, string>();
const MAX_CACHE_SIZE = 500;

// Без DOM (vitest) DOMPurify не работает и хуков не принимает
if (DOMPurify.isSupported) {
	DOMPurify.addHook('afterSanitizeAttributes', (node) => {
		if (!('getAttribute' in node)) return;
		const target = node.getAttribute('target');
		if (target === '_blank') {
			node.setAttribute('rel', 'noopener noreferrer');
		} else if (target !== null) {
			node.removeAttribute('target');
		}
	});
}

/** Пропускает только http/https адреса для внешних ссылок (защита от javascript:/data: в href) */
export function safeHttpUrl(url?: string | null): string | undefined {
	if (!url) return undefined;
	try {
		const parsed = new URL(url);
		return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.href : undefined;
	} catch {
		return undefined;
	}
}

/** Санитизация HTML через DOMPurify с LRU-кэшированием результата */
export function sanitizeHtml(html: string): string {
	if (!html) return '';
	const cached = cache.get(html);
	if (cached !== undefined) return cached;

	const sanitized = DOMPurify.sanitize(html, { ADD_ATTR: ['target'] });
	if (cache.size >= MAX_CACHE_SIZE) {
		const firstKey = cache.keys().next().value;
		if (firstKey !== undefined) cache.delete(firstKey);
	}
	cache.set(html, sanitized);
	return sanitized;
}
