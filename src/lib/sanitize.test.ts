import { describe, it, expect } from 'vitest';
import { cssUrl, safeBase64Image, safeHttpUrl } from './sanitize';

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

describe('safeBase64Image & cssUrl', () => {
	it('валидирует base64-превью и отвергает SVG/инъекции', () => {
		expect(safeBase64Image('/9j/4AAQ==')).toBe('data:image/jpeg;base64,/9j/4AAQ==');
		expect(safeBase64Image('data:image/png;base64,iVBORw0KGgo=')).toBe('data:image/png;base64,iVBORw0KGgo=');
		expect(safeBase64Image('data:image/svg+xml;base64,PHN2Zz4=')).toBeUndefined();
		expect(safeBase64Image('data:image/jpeg;base64,abc"), url("https://evil.example/)')).toBeUndefined();
	});

	it('экранирует кавычки в cssUrl и отклоняет небезопасные адреса', () => {
		expect(cssUrl('https://leonardo.osnova.io/id/')).toBe('url("https://leonardo.osnova.io/id/")');
		expect(cssUrl("https://example.com/a'b")).toBe('url("https://example.com/a\'b")');
		expect(cssUrl('/icons/app.png')).toBe('url("/icons/app.png")');
		expect(cssUrl('//evil.example/x.png')).toBeUndefined();
		expect(cssUrl('javascript:alert(1)')).toBeUndefined();
	});
});
