import { describe, expect, it } from 'vitest';
import { clampToBox, fitBox, MAX_ZOOM, zoomAt } from './camera';

describe('камера холста', () => {
	it('зум не сдвигает точку под курсором и упирается в предел', () => {
		const cam = { x: 40, y: -20, k: 1 };
		const next = zoomAt(cam, 2, 300, 200);
		// точка мира под курсором до и после
		expect((300 - cam.x) / cam.k).toBeCloseTo((300 - next.x) / next.k);
		expect((200 - cam.y) / cam.k).toBeCloseTo((200 - next.y) / next.k);
		expect(zoomAt(cam, 100, 0, 0).k).toBe(MAX_ZOOM);
	});

	it('не даёт увести мир за край окна', () => {
		const box = { x: 0, y: 0, w: 100, h: 100 };
		// далеко влево и вверх: правый и нижний край мира остаются в 20px от левого и верхнего края окна
		expect(clampToBox({ x: -5000, y: -5000, k: 2 }, box, 800, 600, 20)).toEqual({ x: -180, y: -180, k: 2 });
		// далеко вправо: левый край мира в 20px от правого края окна
		expect(clampToBox({ x: 5000, y: 10, k: 1 }, box, 800, 600, 20).x).toBe(780);
		// внутри границ камера не меняется
		expect(clampToBox({ x: 10, y: 10, k: 1 }, box, 800, 600, 20)).toEqual({ x: 10, y: 10, k: 1 });
	});

	it('вписывает прямоугольник по центру окна', () => {
		const cam = fitBox({ x: -500, y: -100, w: 1000, h: 200 }, 600, 400, 50);
		expect(cam.k).toBeCloseTo(0.5);
		expect(cam.x + 0 * cam.k).toBe(300);
		expect(cam.y).toBe(200);
		// маленькое не растягивается больше maxZoom
		expect(fitBox({ x: 0, y: 0, w: 10, h: 10 }, 600, 400, 0).k).toBe(1);
	});
});
