import { afterEach, expect, it, vi } from 'vitest';
import { positionPopover } from './popoverPosition';

afterEach(() => vi.unstubAllGlobals());

it.each([
	{ top: 650, bottom: 690, viewTop: 0, viewHeight: 800, up: true, maxHeight: '632px' },
	{ top: 280, bottom: 320, viewTop: 100, viewHeight: 600, up: false, maxHeight: '362px' },
	{ top: 220, bottom: 260, viewTop: 100, viewHeight: 300, up: false, maxHeight: '122px' }
])('выбирает сторону и ограничивает высоту по видимой области ($top, $viewHeight)', (geometry) => {
	const list = { scrollHeight: 480, offsetHeight: 320 };
	const menu = {
		parentElement: { getBoundingClientRect: () => geometry },
		querySelector: () => list,
		offsetHeight: 362,
		style: { maxHeight: '' },
		toggleAttribute: vi.fn()
	};
	vi.stubGlobal('window', Object.assign(new EventTarget(), {
		visualViewport: Object.assign(new EventTarget(), { offsetTop: geometry.viewTop, height: geometry.viewHeight })
	}));
	vi.stubGlobal('getComputedStyle', (element: unknown) => element === list
		? { maxHeight: '320px' }
		: { getPropertyValue: () => '10px', scrollMarginTop: '8px', scrollMarginBottom: '8px' });
	vi.stubGlobal('ResizeObserver', class {
		observe() {}
		disconnect() {}
	});
	vi.stubGlobal('cancelAnimationFrame', vi.fn());

	const detach = positionPopover(menu as unknown as HTMLElement);
	expect(menu.toggleAttribute).toHaveBeenCalledWith('data-up', geometry.up);
	expect(menu.style.maxHeight).toBe(geometry.maxHeight);
	detach?.();
});
