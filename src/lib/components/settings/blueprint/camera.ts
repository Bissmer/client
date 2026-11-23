/** Камера холста: сдвиг мира в пикселях экрана и масштаб. Точка мира (wx, wy) видна в (x + wx·k, y + wy·k) */
export interface Camera {
	x: number;
	y: number;
	k: number;
}

export const MIN_ZOOM = 0.25;
export const MAX_ZOOM = 3;

const clampZoom = (k: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, k));

/** Масштаб `k` с неподвижной точкой экрана (px, py): под курсором или между пальцами мир не уезжает */
export function zoomAt(cam: Camera, k: number, px: number, py: number): Camera {
	const next = clampZoom(k);
	const ratio = next / cam.k;
	return { x: px - (px - cam.x) * ratio, y: py - (py - cam.y) * ratio, k: next };
}

/** Граница холста: от прямоугольника мира на экране окна `w`×`h` всегда видно не меньше `keep` пикселей по каждой оси */
export function clampToBox(cam: Camera, box: { x: number; y: number; w: number; h: number }, w: number, h: number, keep: number): Camera {
	const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
	return {
		k: cam.k,
		x: clamp(cam.x, keep - (box.x + box.w) * cam.k, w - keep - box.x * cam.k),
		y: clamp(cam.y, keep - (box.y + box.h) * cam.k, h - keep - box.y * cam.k)
	};
}

/** Камера, при которой прямоугольник мира целиком помещается в окно `w`×`h` с полями `pad` и стоит по центру */
export function fitBox(box: { x: number; y: number; w: number; h: number }, w: number, h: number, pad: number, maxZoom = 1): Camera {
	const k = clampZoom(Math.min(maxZoom, (w - 2 * pad) / box.w, (h - 2 * pad) / box.h));
	return { x: w / 2 - (box.x + box.w / 2) * k, y: h / 2 - (box.y + box.h / 2) * k, k };
}
