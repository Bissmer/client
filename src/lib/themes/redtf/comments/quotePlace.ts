interface Rect {
	left: number;
	right: number;
	top: number;
	bottom: number;
}

const GAP = 8;
const EDGE = 12;
/** Маркеры выделения висят под последней строкой */
const HANDLES = 32;
/** Высота системного меню вместе с зазором: оно встаёт над выделением, а если места нет — под ним */
const SYSTEM_MENU = 64;

/**
 * Где встать кнопке у выделения. Мышь: у того конца, где её отпустили, снаружи текста. Палец: под выделением, ниже
 * маркеров и системного меню. Выделение целиком за краем видимой области — `null`.
 */
export function placeButton({
	first,
	last,
	backward,
	touch,
	width,
	height,
	viewWidth,
	top,
	bottom
}: {
	/** Первая и последняя строки выделения */
	first: Rect;
	last: Rect;
	/** Выделяли снизу вверх */
	backward: boolean;
	touch: boolean;
	width: number;
	height: number;
	viewWidth: number;
	/** Видимая область без шапки и нижней панели */
	top: number;
	bottom: number;
}): { left: number; top: number } | null {
	if (last.bottom <= top || first.top >= bottom) return null;
	let x: number;
	let y: number;
	if (touch) {
		x = (last.left + last.right) / 2;
		y = last.bottom + HANDLES + (first.top - top < SYSTEM_MENU ? SYSTEM_MENU : 0);
	} else {
		x = backward ? first.left : last.right;
		y = backward ? first.top - GAP - height : last.bottom + GAP;
	}
	const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max));
	return {
		left: clamp(x - width / 2, EDGE, viewWidth - width - EDGE),
		top: clamp(y, top + GAP, bottom - height - EDGE)
	};
}
