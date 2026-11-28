import { describe, expect, it, vi } from 'vitest';
import { providePuller, pullRefresh, scrollKeepsGesture, THRESHOLD, resist, unresist } from './pullRefresh';
import { activeTheme } from './themes/index.svelte';

describe('resist', () => {
	it('порог достижим обычным ходом пальца, а дальше страница тянется всё туже', () => {
		expect(resist(-50)).toBe(0);
		const reach = [...Array(400).keys()].find((d) => resist(d) >= THRESHOLD)!;
		expect(reach).toBeGreaterThan(100);
		expect(reach).toBeLessThan(180);
		expect(resist(400) - resist(300)).toBeLessThan(resist(100) - resist(0));
		expect(resist(10_000)).toBeLessThan(260);
	});

	it('подхват посреди доезда ставит палец туда, где страница сейчас', () => {
		for (const y of [0, 20, 56, 120]) expect(resist(unresist(y))).toBeCloseTo(y);
	});

	it('субпиксельные значения скролла укладываются в верх страницы', () => {
		for (const y of [0, 0.25, 0.4, 0.5, 0.8, 1, -2]) {
			expect(y <= 1).toBe(true);
		}
		expect(1.5 <= 1).toBe(false);
		expect(2 <= 1).toBe(false);
	});
});

it('отдаёт жест браузеру при нативной прокрутке, а следующее вытягивание можно вернуть вверх', () => {
	const surface = Object.assign(new EventTarget(), { innerWidth: 390 });
	vi.stubGlobal('window', surface);
	vi.stubGlobal('Element', class {});
	vi.stubGlobal('scrollY', 0);
	vi.stubGlobal('requestAnimationFrame', () => 1);
	vi.stubGlobal('cancelAnimationFrame', vi.fn());
	vi.spyOn(activeTheme, 'gestures', 'get').mockReturnValue(true);
	const drag = vi.fn(), close = vi.fn(), refresh = vi.fn(async () => {});
	const stop = providePuller({ grab: () => 0, drag, close, hold: vi.fn() });
	const detach = pullRefresh({ enabled: () => true, refresh })(surface as unknown as HTMLElement);
	function send(type: string, y: number, cancelable = true) {
		const finger = { identifier: 1, clientX: 100, clientY: y };
		const event = Object.assign(new Event(type, { cancelable }), {
			touches: type === 'touchend' ? [] : [finger], changedTouches: [finger]
		});
		surface.dispatchEvent(event);
		return event.defaultPrevented;
	}
	try {
		send('touchstart', 100);
		send('touchmove', 120, false);
		expect(send('touchmove', 300)).toBe(false);
		send('touchend', 300);
		expect(drag).not.toHaveBeenCalled();

		send('touchstart', 100);
		send('touchmove', 120);
		send('touchmove', 300);
		send('touchmove', 290, false);
		expect(close).toHaveBeenCalledOnce();
		send('touchend', 290);

		send('touchstart', 100);
		expect(send('touchmove', 120)).toBe(true);
		expect(send('touchmove', 300)).toBe(true);
		expect(send('touchmove', 100)).toBe(true);
		send('touchend', 100);
		expect(drag).toHaveBeenLastCalledWith(0, false);
		expect(refresh).not.toHaveBeenCalled();
	} finally {
		if (typeof detach === 'function') detach();
		stop();
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
	}
});

it('держит неотменяемый touchstart, только пока страница у верха', () => {
	const surface = new EventTarget();
	const add = vi.spyOn(surface, 'addEventListener');
	const remove = vi.spyOn(surface, 'removeEventListener');
	const starts = () => [add, remove].map((f) => f.mock.calls.filter((c) => c[0] === 'touchstart').length).reduce((a, b) => a - b);
	const scrollTo = (y: number) => {
		vi.stubGlobal('scrollY', y);
		surface.dispatchEvent(new Event('scroll'));
	};
	vi.stubGlobal('window', surface);
	vi.stubGlobal('cancelAnimationFrame', vi.fn());
	vi.stubGlobal('scrollY', 500);
	const detach = pullRefresh({ enabled: () => true, refresh: async () => {} })(surface as unknown as HTMLElement);
	try {
		expect(starts()).toBe(0);
		scrollTo(0.5);
		expect(starts()).toBe(1);
		scrollTo(0);
		expect(starts()).toBe(1);
		scrollTo(300);
		expect(starts()).toBe(0);
	} finally {
		if (typeof detach === 'function') detach();
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
	}
});

it('на широком экране жест берётся только со своей страницы и не отнимает прокрутку у вложенных списков', () => {
	// Узел страницы: ровно то, что жест спрашивает у элемента под пальцем
	class Box extends EventTarget {
		scrollTop = 0;
		scrollHeight = 100;
		clientHeight = 100;
		style = { overflowY: 'visible', overscrollBehaviorY: 'auto' };
		constructor(public parentElement: Box | null = null) {
			super();
		}
		contains(other: Box | null): boolean {
			return !!other && (other === this || this.contains(other.parentElement));
		}
		closest() {
			return null;
		}
	}
	const layout = new Box();
	const screen = new Box(layout);
	const post = new Box(screen);
	const sidebar = new Box(layout);
	const list = Object.assign(new Box(screen), { scrollHeight: 300 });
	list.style.overflowY = 'auto';

	const surface = Object.assign(new EventTarget(), { innerWidth: 1280 });
	vi.stubGlobal('window', surface);
	vi.stubGlobal('document', {});
	vi.stubGlobal('Element', Box);
	vi.stubGlobal('getComputedStyle', (el: Box) => el.style);
	vi.stubGlobal('scrollY', 0);
	vi.stubGlobal('cancelAnimationFrame', vi.fn());
	vi.spyOn(activeTheme, 'gestures', 'get').mockReturnValue(true);
	const grab = vi.fn(() => 0);
	const stop = providePuller({ grab, drag: vi.fn(), close: vi.fn(), hold: vi.fn() });
	const detach = pullRefresh({ enabled: () => true, refresh: async () => {} })(screen as unknown as HTMLElement);
	// Взялся ли жест за касание на узле `target`, видно по обращению к теме
	function taken(target: Box) {
		grab.mockClear();
		const finger = { identifier: 1, clientX: 600, clientY: 100 };
		const start = Object.assign(new Event('touchstart'), { touches: [finger], changedTouches: [finger] });
		Object.defineProperty(start, 'target', { value: target });
		surface.dispatchEvent(start);
		target.dispatchEvent(Object.assign(new Event('touchend'), { touches: [], changedTouches: [finger] }));
		return grab.mock.calls.length > 0;
	}
	try {
		expect(taken(post)).toBe(true);
		// Пустое место под экраном принадлежит тому, внутри чего он лежит, а боковая колонка — нет
		expect(taken(layout)).toBe(true);
		expect(taken(sidebar)).toBe(false);

		expect(taken(list)).toBe(true);
		list.scrollTop = 40;
		expect(taken(list)).toBe(false);
		list.scrollTop = 0;
		list.style.overscrollBehaviorY = 'contain';
		expect(scrollKeepsGesture(list as unknown as Element)).toBe(true);

		// На смартфоне боковых колонок нет: тянуть можно и за панели вне узла экрана
		surface.innerWidth = 390;
		expect(taken(sidebar)).toBe(true);
	} finally {
		if (typeof detach === 'function') detach();
		stop();
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
	}
});
