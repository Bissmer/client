import { describe, expect, it } from 'vitest';
import { horizontalWheel } from './reactionScroll';

describe('горизонтальная прокрутка реакций', () => {
	it('оставляет инерцию в ряду на краю и отдаёт странице новый жест', () => {
		class ScrollRow extends EventTarget {
			clientWidth = 100;
			scrollWidth = 160;
			position = 0;
			get scrollLeft() { return this.position; }
			set scrollLeft(value: number) { this.position = Math.max(0, Math.min(60, value)); }
		}
		const row = new ScrollRow();
		const detach = horizontalWheel(row as unknown as HTMLElement);
		const wheel = (timeStamp: number, deltaY: number) => {
			const event = new Event('wheel', { cancelable: true });
			Object.assign(event, { deltaX: 0, deltaY, deltaMode: 0 });
			Object.defineProperty(event, 'timeStamp', { value: timeStamp });
			row.dispatchEvent(event);
			return event.defaultPrevented;
		};

		expect(wheel(0, 70)).toBe(true);
		expect(row.scrollLeft).toBe(60);
		expect(wheel(40, 20)).toBe(true);
		expect(wheel(100, 15)).toBe(true);
		expect(wheel(320, 10)).toBe(false);
		expect(wheel(340, -10)).toBe(true);
		expect(row.scrollLeft).toBe(50);
		detach?.();
	});
});
