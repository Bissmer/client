import { describe, it, expect } from 'vitest';
import { safeHttpUrl } from './sanitize';

describe('safeHttpUrl', () => {
	it('пропускает http и https ссылки', () => {
		expect(safeHttpUrl('https://example.com/path?q=1')).toBe('https://example.com/path?q=1');
		expect(safeHttpUrl('http://example.com')).toBe('http://example.com/');
	});

	it('отклоняет небезопасные схемы и мусор', () => {
		expect(safeHttpUrl('javascript:alert(1)')).toBeUndefined();
		expect(safeHttpUrl('data:text/html,<svg>')).toBeUndefined();
		expect(safeHttpUrl('vbscript:msgbox(1)')).toBeUndefined();
		expect(safeHttpUrl('not a url')).toBeUndefined();
		expect(safeHttpUrl('')).toBeUndefined();
		expect(safeHttpUrl(undefined)).toBeUndefined();
	});
});
