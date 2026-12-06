/**
 * Склейка нескольких фото в одну картинку для комментария (DTF принимает только одно вложение).
 *
 * Раскладка — дерево разрезов: лист — фото, узел делит прямоугольник на две части по горизонтали (`row`, части
 * рядом) или вертикали (`col`, части друг под другом) в долях `ratio`. Так любое сочетание пропорций заполняет
 * холст без пустот, а пользователь двигает только делители и меняет фото местами.
 */

export type Tree = number | { dir: 'row' | 'col'; ratio: number; a: Tree; b: Tree };
type Node = Exclude<Tree, number>;

/** Формат холста: подбирается под фото или фиксированное отношение сторон */
export type Format = 'auto' | number;

export interface Rect {
	x: number;
	y: number;
	w: number;
	h: number;
}

/** Размеры фото; остальное для раскладки не нужно */
export interface PhotoSize {
	id: number;
	w: number;
	h: number;
}

export interface CollagePhoto extends PhotoSize {
	/** Точка кадрирования внутри ячейки, 0..1 (как `object-position`) */
	fx: number;
	fy: number;
	file: File;
	/** Адрес файла для показа в редакторе; освобождается в `discardCollage` */
	url: string;
}

/** Черновик склейки: живёт у родителя редактора, как текст и вложения */
export interface CollageDraft {
	photos: CollagePhoto[];
	tree: Tree;
	format: Format;
	/** Ширина к высоте холста */
	aspect: number;
}

export interface Split {
	/** Путь от корня: `a`/`b` на каждом шаге; у корня пустой */
	path: string;
	dir: 'row' | 'col';
	rect: Rect;
	ratio: number;
}

/** Больше фото — перебор раскладок дорожает вдвое за каждое */
export const MAX_PHOTOS = 8;
/** Щель между фото в долях ширины холста */
export const GAP = 0.01;
export const MIN_RATIO = 0.12;
export const FORMATS: { label: string; value: Format }[] = [
	{ label: 'Авто', value: 'auto' },
	{ label: '1:1', value: 1 },
	{ label: '4:3', value: 4 / 3 },
	{ label: '3:4', value: 3 / 4 },
	{ label: '16:9', value: 16 / 9 }
];
/** В авто-формате холст не уже 3:5 и не шире 2:1: полоса из десятка фото в комментарии не нужна */
const AUTO_MIN = 0.6;
const AUTO_MAX = 2;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

function aspectOf(photos: PhotoSize[]): (id: number) => number {
	const map = new Map(photos.map((p) => [p.id, p.w / p.h]));
	return (id) => map.get(id) ?? 1;
}

/**
 * Ширина поддерева как функция его высоты, когда фото не режутся: `w = a·h + c`.
 * Щели между фото сдвигают `c`, поэтому «без обрезки» считается точно, а не по голым пропорциям фото.
 */
interface Fit {
	a: number;
	c: number;
}

function fit(tree: Tree, ar: (id: number) => number): Fit {
	if (typeof tree === 'number') return { a: ar(tree), c: 0 };
	const A = fit(tree.a, ar);
	const B = fit(tree.b, ar);
	if (tree.dir === 'row') return { a: A.a + B.a, c: A.c + B.c + GAP };
	// Друг под другом: ширина общая, высоты (и щель) складываются
	const k = 1 / A.a + 1 / B.a;
	return { a: 1 / k, c: (A.c / A.a + B.c / B.a - GAP) / k };
}

/** Доля первой части разреза, при которой обе части в прямоугольнике w×h режутся меньше всего (в «родном» формате — совсем не режутся) */
function splitRatio(node: Node, ar: (id: number) => number, w: number, h: number): number {
	const A = fit(node.a, ar);
	const B = fit(node.b, ar);
	if (node.dir === 'row') {
		const wa = A.a * h + A.c;
		return wa / (wa + B.a * h + B.c);
	}
	const ha = (w - A.c) / A.a;
	return ha / (ha + (w - B.c) / B.a);
}

/** Копия дерева с долями, при которых в прямоугольнике w×h фото режутся меньше всего */
function relaxTree(tree: Tree, ar: (id: number) => number, w: number, h: number): Tree {
	if (typeof tree === 'number') return tree;
	const ratio = splitRatio(tree, ar, w, h);
	if (tree.dir === 'row') {
		const aw = (w - GAP) * ratio;
		return { dir: 'row', ratio, a: relaxTree(tree.a, ar, aw, h), b: relaxTree(tree.b, ar, w - GAP - aw, h) };
	}
	const ah = (h - GAP) * ratio;
	return { dir: 'col', ratio, a: relaxTree(tree.a, ar, w, ah), b: relaxTree(tree.b, ar, w, h - GAP - ah) };
}

export function layout(tree: Tree, aspect: number, gap = GAP): { cells: Map<number, Rect>; splits: Split[] } {
	const cells = new Map<number, Rect>();
	const splits: Split[] = [];
	const walk = (node: Tree, r: Rect, path: string) => {
		if (typeof node === 'number') {
			cells.set(node, r);
			return;
		}
		splits.push({ path, dir: node.dir, rect: r, ratio: node.ratio });
		if (node.dir === 'row') {
			const aw = (r.w - gap) * node.ratio;
			walk(node.a, { ...r, w: aw }, path + 'a');
			walk(node.b, { x: r.x + aw + gap, y: r.y, w: r.w - gap - aw, h: r.h }, path + 'b');
		} else {
			const ah = (r.h - gap) * node.ratio;
			walk(node.a, { ...r, h: ah }, path + 'a');
			walk(node.b, { x: r.x, y: r.y + ah + gap, w: r.w, h: r.h - gap - ah }, path + 'b');
		}
	};
	walk(tree, { x: 0, y: 0, w: 1, h: 1 / aspect }, '');
	return { cells, splits };
}

/** Доля площади, которую съедает обрезка фото до формы ячейки (по площади ячеек); 0 — ничего не режется */
export function cropCost(tree: Tree, photos: PhotoSize[], aspect: number): number {
	const ar = aspectOf(photos);
	let lost = 0;
	let total = 0;
	for (const [id, r] of layout(tree, aspect).cells) {
		const pa = ar(id);
		const ca = r.w / r.h;
		const area = r.w * r.h;
		lost += area * (1 - Math.min(ca, pa) / Math.max(ca, pa));
		total += area;
	}
	return lost / total;
}

function aspectFor(tree: Tree, ar: (id: number) => number, format: Format): number {
	const { a, c } = fit(tree, ar);
	return format === 'auto' ? clamp(a / (1 - c), AUTO_MIN, AUTO_MAX) : format;
}

/** Холст под формат и доли под холст: в «Авто» фото не режутся (пока формат не упёрся в границы) */
function settle(tree: Tree, ar: (id: number) => number, format: Format): { tree: Tree; aspect: number } {
	const aspect = aspectFor(tree, ar, format);
	return { tree: relaxTree(tree, ar, 1, 1 / aspect), aspect };
}

/** Все деревья над ids в заданном порядке: каждый разрез надвое, обеими направлениями */
function shapes(ids: number[]): Tree[] {
	const memo = new Map<string, Tree[]>();
	const go = (i: number, j: number): Tree[] => {
		if (i === j) return [ids[i]];
		const key = `${i}:${j}`;
		let out = memo.get(key);
		if (out) return out;
		out = [];
		for (let k = i; k < j; k++) {
			for (const a of go(i, k)) {
				for (const b of go(k + 1, j)) out.push({ dir: 'row', ratio: 0.5, a, b }, { dir: 'col', ratio: 0.5, a, b });
			}
		}
		memo.set(key, out);
		return out;
	};
	return go(0, ids.length - 1);
}

/**
 * Лучшая раскладка для фото в заданном порядке: перебор всех разрезов, выигрывает наименьшая обрезка.
 * Доли берутся «без обрезки»; если формат фиксирован, ячейки подстраиваются под него.
 * ponytail: потолок — `MAX_PHOTOS`, перебор растёт как 2^n; выше нужен динамический по подмножествам.
 */
export function autoLayout(photos: PhotoSize[], format: Format): { tree: Tree; aspect: number } {
	const ar = aspectOf(photos);
	let best: { tree: Tree; aspect: number } | undefined;
	let bestCost = Infinity;
	for (const shape of shapes(photos.map((p) => p.id))) {
		const laid = settle(shape, ar, format);
		const cost = cropCost(laid.tree, photos, laid.aspect);
		if (cost < bestCost - 1e-9) {
			best = laid;
			bestCost = cost;
		}
	}
	return best!;
}

export function leafOrder(tree: Tree): number[] {
	return typeof tree === 'number' ? [tree] : [...leafOrder(tree.a), ...leafOrder(tree.b)];
}

function replaceLeaf(tree: Tree, id: number, by: Tree): Tree {
	if (typeof tree === 'number') return tree === id ? by : tree;
	return { ...tree, a: replaceLeaf(tree.a, id, by), b: replaceLeaf(tree.b, id, by) };
}

/** Раскладка с новым фото: оно делит пополам ту ячейку, где общая обрезка выходит меньше; порядок фото сохраняется, доли считаются заново */
function insertLeaf(tree: Tree, photos: PhotoSize[], id: number, format: Format): { tree: Tree; aspect: number } {
	const ar = aspectOf(photos);
	let best: { tree: Tree; aspect: number } | undefined;
	let bestCost = Infinity;
	for (const leaf of leafOrder(tree)) {
		for (const dir of ['row', 'col'] as const) {
			const laid = settle(replaceLeaf(tree, leaf, { dir, a: leaf, b: id, ratio: 0.5 }), ar, format);
			const cost = cropCost(laid.tree, photos, laid.aspect);
			if (cost < bestCost - 1e-9) {
				best = laid;
				bestCost = cost;
			}
		}
	}
	return best!;
}

function removeLeaf(tree: Tree, id: number): Tree | null {
	if (typeof tree === 'number') return tree === id ? null : tree;
	const a = removeLeaf(tree.a, id);
	const b = removeLeaf(tree.b, id);
	return a === null ? b : b === null ? a : { ...tree, a, b };
}

/** Фото меняются ячейками; кадрирование остаётся при фото */
export function swapLeaves(tree: Tree, x: number, y: number): Tree {
	if (typeof tree === 'number') return tree === x ? y : tree === y ? x : tree;
	return { ...tree, a: swapLeaves(tree.a, x, y), b: swapLeaves(tree.b, x, y) };
}

function patchSplit(tree: Tree, path: string, patch: (node: Node) => Node): Tree {
	if (typeof tree === 'number') return tree;
	if (!path) return patch(tree);
	return path[0] === 'a' ? { ...tree, a: patchSplit(tree.a, path.slice(1), patch) } : { ...tree, b: patchSplit(tree.b, path.slice(1), patch) };
}

export function setRatio(tree: Tree, path: string, ratio: number): Tree {
	return patchSplit(tree, path, (node) => ({ ...node, ratio: clamp(ratio, MIN_RATIO, 1 - MIN_RATIO) }));
}

/** Один делитель на место: доля, при которой его части режутся меньше всего; остальные делители не трогаются */
export function resetRatio(draft: CollageDraft, path: string): CollageDraft {
	const split = layout(draft.tree, draft.aspect).splits.find((s) => s.path === path);
	if (!split) return draft;
	const ar = aspectOf(draft.photos);
	return { ...draft, tree: patchSplit(draft.tree, path, (node) => ({ ...node, ratio: splitRatio(node, ar, split.rect.w, split.rect.h) })) };
}

/** Куда пришёлся указатель в ячейке: у края — фото встанет рядом с этой стороны, в середине — поменяется местами */
export type Side = 'left' | 'right' | 'top' | 'bottom' | 'center';

export function dropSide(cell: Rect, x: number, y: number): Side {
	const u = (x - cell.x) / cell.w;
	const v = (y - cell.y) / cell.h;
	const edge = Math.min(u, 1 - u, v, 1 - v);
	if (edge > 0.3) return 'center';
	return edge === u ? 'left' : edge === 1 - u ? 'right' : edge === v ? 'top' : 'bottom';
}

/** Перенос фото к другому: рядом с ним с нужной стороны (так же меняется направление разреза) или на его место */
export function movePhoto(draft: CollageDraft, id: number, target: number, side: Side): CollageDraft {
	if (id === target) return draft;
	if (side === 'center') return refit({ ...draft, tree: swapLeaves(draft.tree, id, target) });
	const ar = aspectOf(draft.photos);
	const dir = side === 'left' || side === 'right' ? 'row' : 'col';
	const [a, b] = side === 'left' || side === 'top' ? [id, target] : [target, id];
	const moved = replaceLeaf(removeLeaf(draft.tree, id)!, target, { dir, a, b, ratio: 0.5 });
	return { ...draft, ...settle(moved, ar, draft.format) };
}

/**
 * После обмена фото те же разрезы, но доли заново под пропорции новых соседей: иначе портрет остаётся в ячейке пейзажа.
 * ponytail: доли берутся «без обрезки», что оптимально лишь в автоформате; при заданном формате берётся лучшее из двух, форму не ищем (для этого есть «Заново»).
 */
export function refit(draft: CollageDraft): CollageDraft {
	const next = { ...draft, ...settle(draft.tree, aspectOf(draft.photos), draft.format) };
	return cropCost(next.tree, next.photos, next.aspect) < cropCost(draft.tree, draft.photos, draft.aspect) ? next : draft;
}

export function createDraft(photos: CollagePhoto[], format: Format = 'auto'): CollageDraft {
	return { photos, format, ...autoLayout(photos, format) };
}

/** Раскладка заново (и при смене формата): порядок фото в ячейках, как сейчас, остальное подбирается заново */
export function relayout(draft: CollageDraft, format: Format = draft.format): CollageDraft {
	const byId = new Map(draft.photos.map((p) => [p.id, p]));
	const photos = leafOrder(draft.tree).map((id) => byId.get(id)!);
	return { ...createDraft(photos, format), photos: draft.photos };
}

export function addPhoto(draft: CollageDraft, photo: CollagePhoto): CollageDraft {
	const photos = [...draft.photos, photo];
	return { ...draft, photos, ...insertLeaf(draft.tree, photos, photo.id, draft.format) };
}

/** Без фото; у последнего оставшегося склейки уже нет, вызывающий решает, что с ним делать */
export function removePhoto(draft: CollageDraft, id: number): CollageDraft {
	const photos = draft.photos.filter((p) => p.id !== id);
	const tree = removeLeaf(draft.tree, id)!;
	// Фиксированный формат и доли, выставленные рукой, остаются; «Авто» пересчитывается без обрезки
	return { ...draft, photos, ...(draft.format === 'auto' ? settle(tree, aspectOf(photos), 'auto') : { tree, aspect: draft.format }) };
}

/** Освобождает адреса файлов; возвращает `null`, чтобы писать `collage = discardCollage(collage)` */
export function discardCollage(draft: CollageDraft | null): null {
	for (const photo of draft?.photos ?? []) URL.revokeObjectURL(photo.url);
	return null;
}

/** Меньшую обрезку глазом не видно: двигать там нечего, а смещение на доли пикселя дёргало бы кадр рывками */
export const PAN_MIN = 0.03;

/** Что режется у фото в ячейке: доля лишнего по каждой оси (0 — кадр целиком) */
export function overflow(photo: PhotoSize, cell: Rect): { x: number; y: number } {
	const pa = photo.w / photo.h;
	const ca = cell.w / cell.h;
	return pa > ca ? { x: 1 - ca / pa, y: 0 } : { x: 0, y: 1 - pa / ca };
}

// --- Работа с файлами и холстом (нужен браузер) ---

let nextPhotoId = 0;

/** Картинка без анимации. Анимированные WebP и PNG при склейке застыли бы на первом кадре */
export async function isStillImage(file: File): Promise<boolean> {
	if (!/^image\/(jpeg|png|webp|avif|bmp)$/.test(file.type)) return false;
	if (file.type !== 'image/png' && file.type !== 'image/webp') return true;
	const head = new TextDecoder('latin1').decode(await file.slice(0, 512).arrayBuffer());
	return !/ANIM|acTL/.test(head);
}

/** Читает размеры (с учётом поворота из EXIF); `null`, если браузер файл не открывает — его грузят как обычное вложение */
export async function decodePhoto(file: File): Promise<CollagePhoto | null> {
	const url = URL.createObjectURL(file);
	const img = new Image();
	img.src = url;
	try {
		await img.decode();
	} catch {
		URL.revokeObjectURL(url);
		return null;
	}
	return { id: ++nextPhotoId, w: img.naturalWidth, h: img.naturalHeight, fx: 0.5, fy: 0.5, file, url };
}

/** Часть исходника, видимая в ячейке: то же, что делает `object-fit: cover` с `object-position` */
function sourceRect(photo: PhotoSize & { fx: number; fy: number }, cell: Rect): Rect {
	const o = overflow(photo, cell);
	const w = photo.w * (1 - o.x);
	const h = photo.h * (1 - o.y);
	return { x: (photo.w - w) * photo.fx, y: (photo.h - h) * photo.fy, w, h };
}

/** Длинная сторона итоговой картинки не больше этого: выше DTF и просмотр на телефонах уже не тянут */
export const MAX_SIDE = 4096;

/**
 * Размер итоговой картинки: такой, чтобы лучшее фото ложилось пиксель в пиксель, без потерь и без увеличения.
 * Меньшие фото при этом чуть растягиваются (они и так не резче), а слишком большие склейки ужимаются до `maxSide`.
 */
export function outputSize(draft: CollageDraft, maxSide = MAX_SIDE): { width: number; height: number } {
	const { cells } = layout(draft.tree, draft.aspect);
	let width = 1;
	for (const photo of draft.photos) {
		const cell = cells.get(photo.id)!;
		width = Math.max(width, (photo.w * (1 - overflow(photo, cell).x)) / cell.w);
	}
	const k = Math.min(1, maxSide / Math.max(width, width / draft.aspect));
	return { width: Math.round(width * k), height: Math.round((width * k) / draft.aspect) };
}

/** Рисует часть картинки в прямоугольник, ужимая вдвое за шаг: за один прыжок во много раз получается зерно и «лесенка» */
function drawScaled(ctx: CanvasRenderingContext2D, image: CanvasImageSource, src: Rect, dest: Rect) {
	let from = image;
	let { x, y, w, h } = src;
	while (w / dest.w > 2 || h / dest.h > 2) {
		const step = document.createElement('canvas');
		step.width = Math.max(Math.ceil(w / 2), Math.ceil(dest.w));
		step.height = Math.max(Math.ceil(h / 2), Math.ceil(dest.h));
		const stepCtx = step.getContext('2d')!;
		stepCtx.imageSmoothingQuality = 'high';
		stepCtx.drawImage(from, x, y, w, h, 0, 0, step.width, step.height);
		from = step;
		({ x, y, w, h } = { x: 0, y: 0, w: step.width, h: step.height });
	}
	ctx.drawImage(from, x, y, w, h, dest.x, dest.y, dest.w, dest.h);
}

/**
 * Рисует склейку. Щели прозрачные (WebP); где браузер WebP не кодирует (Safari), выходит JPEG, и щели белые.
 * Границы ячеек — целые пиксели: на дробных соседние фото расплывались бы на стыке.
 */
export async function renderCollage(draft: CollageDraft, maxSide = MAX_SIDE): Promise<{ blob: Blob; width: number; height: number }> {
	const { width, height } = outputSize(draft, maxSide);
	const canvas = document.createElement('canvas');
	canvas.width = width;
	canvas.height = height;
	const ctx = canvas.getContext('2d')!;
	ctx.imageSmoothingQuality = 'high';

	const { cells } = layout(draft.tree, draft.aspect);
	for (const photo of draft.photos) {
		const cell = cells.get(photo.id)!;
		const x0 = Math.round(cell.x * width);
		const y0 = Math.round(cell.y * width);
		const dest = { x: x0, y: y0, w: Math.round((cell.x + cell.w) * width) - x0, h: Math.round((cell.y + cell.h) * width) - y0 };
		const bitmap = await createImageBitmap(photo.file);
		drawScaled(ctx, bitmap, sourceRect(photo, cell), dest);
		bitmap.close();
	}

	// 0.95: на 0.92 заметно мылится мелкий текст скриншотов
	const toBlob = (type: string) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.95));
	const webp = await toBlob('image/webp');
	if (webp?.type === 'image/webp') return { blob: webp, width, height };
	ctx.globalCompositeOperation = 'destination-over';
	ctx.fillStyle = '#fff';
	ctx.fillRect(0, 0, width, height);
	const jpeg = await toBlob('image/jpeg');
	if (!jpeg) throw new Error('Не удалось собрать склейку');
	return { blob: jpeg, width, height };
}
