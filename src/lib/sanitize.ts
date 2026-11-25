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

const DATA_IMAGE_RE = /^data:image\/(?:jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/i;
const RAW_BASE64_RE = /^[A-Za-z0-9+/=]+$/;

/** Безопасный data URI растрового превью (защита от CSS-инъекции и SVG/произвольных схем) */
export function safeBase64Image(base64?: string | null, fallbackMime: 'image/jpeg' | 'image/png' = 'image/jpeg'): string | undefined {
	if (!base64) return undefined;
	const clean = base64.replace(/\s+/g, '');
	if (DATA_IMAGE_RE.test(clean)) return clean;
	if (RAW_BASE64_RE.test(clean)) return `data:${fallbackMime};base64,${clean}`;
	return undefined;
}

/** Безопасное значение CSS `url("...")` для http(s), локального пути `/` или растрового data URI */
export function cssUrl(url?: string | null): string | undefined {
	if (!url) return undefined;
	const trimmed = url.trim();
	const safe =
		safeHttpUrl(trimmed) ??
		(DATA_IMAGE_RE.test(trimmed) ? trimmed : undefined) ??
		(trimmed.startsWith('/') && !trimmed.startsWith('//') && !/[\r\n\0]/.test(trimmed) ? trimmed : undefined);
	if (!safe) return undefined;
	return `url("${safe.replace(/[\\"]/g, '\\$&')}")`;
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
