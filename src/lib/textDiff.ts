/** Кусок сравнения двух текстов: без изменений, добавлен или убран */
export interface DiffPart {
	type: 'same' | 'add' | 'del';
	text: string;
}

/** Больше клеток таблицы не строим: такой текст проще показать заменённым целиком */
const MAX_CELLS = 4_000_000;
/** Если общего меньше этой доли, пословная разница — каша: показываем замену целиком */
const MIN_COMMON = 0.25;

const tokenize = (text: string) => text.match(/[\p{L}\p{N}]+|\s+|[^\p{L}\p{N}\s]/gu) ?? [];

/** Замена целиком: «было» и «стало» на разных строках, иначе слова слипаются */
function whole(before: string, after: string): DiffPart[] {
	const parts: DiffPart[] = [
		{ type: 'del', text: before },
		{ type: 'same', text: before && after ? '\n' : '' },
		{ type: 'add', text: after }
	];
	return parts.filter((part) => part.text);
}

/** Пословная разница `before` → `after` (наибольшая общая подпоследовательность слов) */
export function diffWords(before: string, after: string): DiffPart[] {
	if (before === after) return before ? [{ type: 'same', text: before }] : [];
	const a = tokenize(before);
	const b = tokenize(after);

	// Общие начало и конец не участвуют в таблице: обычная правка трогает середину
	let start = 0;
	while (start < a.length && start < b.length && a[start] === b[start]) start++;
	let end = 0;
	while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;

	const x = a.slice(start, a.length - end);
	const y = b.slice(start, b.length - end);
	if ((x.length + 1) * (y.length + 1) > MAX_CELLS) return whole(before, after);

	const width = y.length + 1;
	const lcs = new Uint32Array((x.length + 1) * width);
	for (let i = x.length - 1; i >= 0; i--) {
		for (let j = y.length - 1; j >= 0; j--) {
			lcs[i * width + j] =
				x[i] === y[j] ? lcs[(i + 1) * width + j + 1] + 1 : Math.max(lcs[(i + 1) * width + j], lcs[i * width + j + 1]);
		}
	}

	const ops: [DiffPart['type'], string][] = a.slice(0, start).map((token) => ['same', token]);
	let i = 0;
	let j = 0;
	while (i < x.length || j < y.length) {
		if (i < x.length && j < y.length && x[i] === y[j]) {
			ops.push(['same', x[i]]);
			i++;
			j++;
		} else if (j >= y.length || (i < x.length && lcs[(i + 1) * width + j] >= lcs[i * width + j + 1])) {
			ops.push(['del', x[i++]]);
		} else {
			ops.push(['add', y[j++]]);
		}
	}
	for (const token of a.slice(a.length - end)) ops.push(['same', token]);

	const common = ops.reduce((sum, [type, text]) => sum + (type === 'same' && text.trim() ? text.length : 0), 0);
	if (common < MIN_COMMON * Math.min(before.replace(/\s/g, '').length, after.replace(/\s/g, '').length)) return whole(before, after);

	// Соседние изменения склеиваем, чтобы «было» и «стало» шли целыми фразами: пробел между ними уходит в обе стороны
	const parts: DiffPart[] = [];
	let removed = '';
	let added = '';
	const flush = () => {
		if (removed) parts.push({ type: 'del', text: removed });
		if (added) parts.push({ type: 'add', text: added });
		removed = added = '';
	};
	ops.forEach(([type, text], index) => {
		if (type === 'del') removed += text;
		else if (type === 'add') added += text;
		else if ((removed || added) && !text.trim() && ops[index + 1] && ops[index + 1][0] !== 'same') {
			removed += text;
			added += text;
		} else {
			flush();
			const last = parts.at(-1);
			if (last?.type === 'same') last.text += text;
			else parts.push({ type: 'same', text });
		}
	});
	flush();
	return parts;
}
