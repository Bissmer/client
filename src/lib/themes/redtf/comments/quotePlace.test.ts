import { describe, expect, it } from 'vitest';
import { placeButton } from './quotePlace';

const line = (top: number, left = 100, right = 300) => ({ left, right, top, bottom: top + 24 });
const base = { backward: false, touch: false, width: 120, height: 36, viewWidth: 390, top: 60, bottom: 750 };

describe('placeButton', () => {
	it('мышь: у конца, где её отпустили, и снаружи текста', () => {
		expect(placeButton({ ...base, first: line(300), last: line(348, 20, 200) })).toEqual({ left: 140, top: 380 });
		expect(placeButton({ ...base, backward: true, first: line(300), last: line(348) })).toEqual({ left: 40, top: 256 });
	});

	it('палец: ниже маркеров, а если над выделением нет места для системного меню — и ниже него', () => {
		expect(placeButton({ ...base, touch: true, first: line(300), last: line(300) })?.top).toBe(356);
		expect(placeButton({ ...base, touch: true, first: line(80), last: line(80) })?.top).toBe(200);
	});

	it('не выходит за видимую область и прячется вместе с выделением', () => {
		expect(placeButton({ ...base, first: line(700), last: line(740, 300, 385) })).toEqual({ left: 258, top: 702 });
		expect(placeButton({ ...base, first: line(0), last: line(30) })).toBeNull();
		expect(placeButton({ ...base, first: line(760), last: line(800) })).toBeNull();
	});
});
