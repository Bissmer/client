import { describe, expect, it } from 'vitest';
import postcss from 'postcss';
import { guardHoverPlugin } from '../scripts/guardHover.ts';

function normalize(css: string): string {
	return css.replace(/\s*\{\s*/g, ' { ').replace(/\s*\}\s*/g, ' } ').replace(/\s+/g, ' ').trim();
}

function transform(css: string): string {
	return normalize(postcss([guardHoverPlugin() as postcss.AcceptedPlugin]).process(css, { from: undefined }).css);
}

describe('guardHoverPlugin', () => {
	it('оборачивает одиночный :hover в @media (hover: hover)', () => {
		expect(transform('.btn:hover { color: red; }')).toBe('@media (hover: hover) { .btn:hover { color: red; } }');
	});

	it('разделяет смешанный список селекторов, оставляя активные состояния снаружи', () => {
		expect(transform('.item:hover, .item--active { background: gray; }')).toBe(
			'.item--active { background: gray; } @media (hover: hover) { .item:hover { background: gray; } }'
		);
	});

	it('не режет запятые внутри :has(...) и переносит весь селектор в @media (hover: hover)', () => {
		expect(transform('.card:has(> .a:hover, .b:hover) { color: blue; }')).toBe(
			'@media (hover: hover) { .card:has(> .a:hover, .b:hover) { color: blue; } }'
		);
	});

	it('не оборачивает повторно правила, уже находящиеся под hover-медиазапросом', () => {
		const css = '@media (hover: hover) and (pointer: fine) { .btn:hover { opacity: 1; } }';
		expect(transform(css)).toBe(normalize(css));
	});

	it('сохраняет вложенность внутри @container и других @media', () => {
		expect(transform('@container (max-width: 719px) { .nav:hover { color: red; } }')).toBe(
			'@container (max-width: 719px) { @media (hover: hover) { .nav:hover { color: red; } } }'
		);
	});
});
