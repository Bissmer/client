import { describe, expect, it } from 'vitest';
import {
	GAP,
	MAX_PHOTOS,
	addPhoto,
	autoLayout,
	createDraft,
	cropCost,
	dropSide,
	layout,
	leafOrder,
	PAN_MIN,
	overflow,
	MAX_SIDE,
	movePhoto,
	outputSize,
	refit,
	removePhoto,
	resetRatio,
	setRatio,
	swapLeaves,
	type CollageDraft,
	type CollagePhoto,
	type PhotoSize
} from './collage';

const size = (id: number, w: number, h: number): PhotoSize => ({ id, w, h });
const photo = (id: number, w: number, h: number): CollagePhoto => ({ ...size(id, w, h), fx: 0.5, fy: 0.5, file: new File([], `${id}.jpg`), url: '' });

describe('collage', () => {
	it('два одинаковых кадра встают без обрезки', () => {
		const photos = [size(1, 400, 300), size(2, 400, 300)];
		const { tree, aspect } = autoLayout(photos, 'auto');
		expect(cropCost(tree, photos, aspect)).toBeLessThan(0.02);
	});

	it('ячейки заполняют холст без пустот: площадь ячеек и щелей равна площади холста', () => {
		const photos = [size(1, 1600, 900), size(2, 600, 900), size(3, 900, 900), size(4, 300, 900)];
		const { tree, aspect } = autoLayout(photos, 'auto');
		const { cells, splits } = layout(tree, aspect);
		const area = [...cells.values()].reduce((sum, r) => sum + r.w * r.h, 0);
		// Каждая щель — полоса GAP на длину своей стороны разреза
		const gaps = splits.reduce((sum, s) => sum + GAP * (s.dir === 'row' ? s.rect.h : s.rect.w), 0);
		expect(area + gaps).toBeCloseTo(1 / aspect, 6);
	});

	it('смешанные пропорции режутся меньше, чем при раскладке в один ряд', () => {
		const photos = [size(1, 1000, 1500), size(2, 1500, 1000), size(3, 1000, 1000)];
		const best = autoLayout(photos, 'auto');
		const row = { dir: 'row' as const, ratio: 1 / 3, a: 1, b: { dir: 'row' as const, ratio: 0.5, a: 2, b: 3 } };
		expect(cropCost(best.tree, photos, best.aspect)).toBeLessThanOrEqual(cropCost(row, photos, best.aspect));
	});

	it('фиксированный формат выдерживается', () => {
		const photos = [size(1, 1000, 1500), size(2, 1500, 1000)];
		expect(autoLayout(photos, 1).aspect).toBe(1);
		expect(autoLayout(photos, 16 / 9).aspect).toBeCloseTo(16 / 9);
	});

	it('автоформат не уходит в полосу: ряд панорам ограничен по ширине', () => {
		const photos = Array.from({ length: 4 }, (_, i) => size(i + 1, 3000, 1000));
		const { aspect } = autoLayout(photos, 'auto');
		expect(aspect).toBeLessThanOrEqual(2);
		expect(aspect).toBeGreaterThanOrEqual(0.6);
	});

	it('перебор на максимуме фото укладывается в разумное время', () => {
		const photos = Array.from({ length: MAX_PHOTOS }, (_, i) => size(i + 1, 800 + i * 100, 600 + ((i * 7) % 5) * 150));
		const started = performance.now();
		autoLayout(photos, 'auto');
		expect(performance.now() - started).toBeLessThan(2000);
	});

	it('добавление не двигает прежние фото местами, удаление схлопывает узел', () => {
		let draft: CollageDraft = createDraft([photo(1, 800, 600), photo(2, 800, 600)]);
		draft = addPhoto(draft, photo(3, 600, 800));
		expect(leafOrder(draft.tree).filter((id) => id !== 3)).toEqual([1, 2]);
		expect(draft.photos).toHaveLength(3);

		const without = removePhoto(draft, 2);
		expect(leafOrder(without.tree).sort()).toEqual([1, 3]);
		expect(without.photos.map((p) => p.id)).toEqual([1, 3]);
	});

	it('обмен меняет ячейки, делитель ограничен', () => {
		const tree = { dir: 'row' as const, ratio: 0.5, a: 1, b: 2 };
		expect(leafOrder(swapLeaves(tree, 1, 2))).toEqual([2, 1]);

		const moved = setRatio(tree, '', 0.99) as typeof tree;
		expect(moved.ratio).toBeLessThan(1);
	});

	it('сторона сброса: у края — рядом, в середине — обмен', () => {
		const cell = { x: 0, y: 0, w: 1, h: 1 };
		expect(dropSide(cell, 0.5, 0.5)).toBe('center');
		expect(dropSide(cell, 0.05, 0.5)).toBe('left');
		expect(dropSide(cell, 0.95, 0.5)).toBe('right');
		expect(dropSide(cell, 0.5, 0.05)).toBe('top');
		expect(dropSide(cell, 0.5, 0.95)).toBe('bottom');
	});

	it('перенос к краю ставит фото рядом и меняет направление разреза', () => {
		const draft = createDraft([photo(1, 1200, 900), photo(2, 1200, 900), photo(3, 900, 1200)]);
		const right = movePhoto(draft, 1, 3, 'right');
		expect(leafOrder(right.tree).join()).toContain('3,1');
		expect([...leafOrder(right.tree)].sort()).toEqual([1, 2, 3]);

		const above = movePhoto(draft, 3, 1, 'top');
		expect(leafOrder(above.tree).join()).toContain('3,1');
		expect(layout(above.tree, above.aspect).cells.size).toBe(3);

		// В середине — обмен: те же ячейки, фото переставлены
		expect(leafOrder(movePhoto(draft, 1, 2, 'center').tree).sort()).toEqual([1, 2, 3]);
		expect(movePhoto(draft, 1, 1, 'left')).toBe(draft);
	});

	it('размер итога: крупные фото не теряют разрешение, мелкие не раздуваются', () => {
		const big = createDraft([photo(1, 4000, 3000), photo(2, 4000, 3000)]);
		const { width, height } = outputSize(big);
		expect(Math.max(width, height)).toBeLessThanOrEqual(MAX_SIDE);
		expect(Math.max(width, height)).toBeGreaterThan(3500);

		const small = createDraft([photo(1, 800, 600), photo(2, 800, 600)]);
		expect(outputSize(small).width).toBeLessThan(900);
	});

	it('сброс делителя возвращает только его долю', () => {
		const draft = createDraft([photo(1, 1200, 900), photo(2, 1200, 900), photo(3, 900, 1200)]);
		const root = draft.tree as { ratio: number; a: unknown };
		const dragged = { ...draft, tree: setRatio(draft.tree, '', 0.8) };
		const restored = resetRatio(dragged, '');
		expect((restored.tree as { ratio: number }).ratio).toBeCloseTo(root.ratio, 9);
		// Вложенное остаётся как было
		expect(JSON.stringify((restored.tree as { a: unknown }).a)).toBe(JSON.stringify(root.a));
	});

	it('в автоформате фото не режутся, щели учтены точно: двигать кадр нечем', () => {
		const photos = [photo(1, 1200, 900), photo(2, 900, 1200), photo(3, 1000, 1000)];
		const { tree, aspect } = autoLayout(photos, 'auto');
		for (const [id, cell] of layout(tree, aspect).cells) {
			const o = overflow(photos.find((p) => p.id === id)!, cell);
			expect(Math.max(o.x, o.y)).toBeLessThan(PAN_MIN / 100);
		}
	});


	it('после обмена доли подстраиваются под новых соседей', () => {
		const photos = [photo(1, 1200, 900), photo(2, 1000, 1000), photo(3, 900, 1200)];
		for (const format of ['auto', 1] as const) {
			const draft = createDraft(photos, format);
			const swapped = { ...draft, tree: swapLeaves(draft.tree, 1, 3) };
			const fitted = refit(swapped);
			expect(cropCost(fitted.tree, photos, fitted.aspect)).toBeLessThanOrEqual(cropCost(swapped.tree, photos, swapped.aspect) + 1e-9);
		}
	});

	it('обрезка по оси: у широкого фото в узкой ячейке режутся бока', () => {
		const o = overflow(size(1, 2000, 1000), { x: 0, y: 0, w: 1, h: 1 });
		expect(o.x).toBeCloseTo(0.5);
		expect(o.y).toBe(0);
	});
});
