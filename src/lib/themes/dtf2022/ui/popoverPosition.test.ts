import { afterEach, expect, it, vi } from 'vitest';
import { positionPopover } from './popoverPosition';

afterEach(() => vi.unstubAllGlobals());

function runPosition(options: {
	top?: number;
	bottom?: number;
	left?: number;
	right?: number;
	viewTop?: number;
	viewHeight?: number;
	viewLeft?: number;
	viewWidth?: number;
	menuWidth?: number;
	align?: 'right' | 'left' | 'center';
}) {
	const {
		top = 200,
		bottom = 240,
		left = 300,
		right = 340,
		viewTop = 0,
		viewHeight = 800,
		viewLeft = 0,
		viewWidth = 400,
		menuWidth = 180,
		align = 'right'
	} = options;
	const list = { scrollHeight: 480, offsetHeight: 320 };
	const classes = new Set(align === 'right' ? [] : [`popover--${align}`]);
	const menu = {
		parentElement: { getBoundingClientRect: () => ({ top, bottom, left, right }) },
		querySelector: () => list,
		classList: { contains: (name: string) => classes.has(name) },
		offsetHeight: 362,
		offsetWidth: menuWidth,
		style: { maxHeight: '', translate: '' },
		toggleAttribute: vi.fn()
	};
	vi.stubGlobal('window', Object.assign(new EventTarget(), {
		visualViewport: Object.assign(new EventTarget(), { offsetTop: viewTop, height: viewHeight, offsetLeft: viewLeft, width: viewWidth })
	}));
	vi.stubGlobal('getComputedStyle', (element: unknown) => element === list
		? { maxHeight: '320px' }
		: {
				getPropertyValue: (prop: string) => (prop === '--popover-gap' ? '10px' : '0px'),
				scrollMarginTop: '8px',
				scrollMarginBottom: '8px',
				scrollMarginLeft: '8px',
				scrollMarginRight: '8px'
			});
	vi.stubGlobal('ResizeObserver', class {
		observe() {}
		disconnect() {}
	});
	vi.stubGlobal('cancelAnimationFrame', vi.fn());

	const detach = positionPopover(menu as unknown as HTMLElement);
	detach?.();
	return menu;
}

it.each([
	{ top: 650, bottom: 690, viewTop: 0, viewHeight: 800, up: true, maxHeight: '632px' },
	{ top: 280, bottom: 320, viewTop: 100, viewHeight: 600, up: false, maxHeight: '362px' },
	{ top: 220, bottom: 260, viewTop: 100, viewHeight: 300, up: false, maxHeight: '122px' }
])('выбирает сторону и ограничивает высоту по видимой области ($top, $viewHeight)', (geometry) => {
	const menu = runPosition(geometry);
	expect(menu.toggleAttribute).toHaveBeenCalledWith('data-up', geometry.up);
	expect(menu.style.maxHeight).toBe(geometry.maxHeight);
});

it.each([
	// align=right у левого края -> переворачивается вправо без сдвига
	{ align: 'right' as const, left: 16, right: 56, menuWidth: 180, viewWidth: 390, flipX: true, translate: '' },
	// align=right у правого края -> остаётся на месте
	{ align: 'right' as const, left: 334, right: 374, menuWidth: 180, viewWidth: 390, flipX: false, translate: '' },
	// align=left у правого края -> переворачивается влево без сдвига
	{ align: 'left' as const, left: 310, right: 350, menuWidth: 180, viewWidth: 390, flipX: true, translate: '' },
	// align=right посередине узкого экрана -> переворачивается и поджимается к правому краю
	{ align: 'right' as const, left: 150, right: 190, menuWidth: 260, viewWidth: 360, flipX: true, translate: '-58px 0' },
	// align=center у левого края -> не переворачивается, сдвигается вправо внутрь экрана
	{ align: 'center' as const, left: 20, right: 60, menuWidth: 240, viewWidth: 390, flipX: false, translate: '88px 0' }
])('удерживает меню в пределах экрана по горизонтали ($align, left=$left)', ({ flipX, translate, ...geometry }) => {
	const menu = runPosition(geometry);
	expect(menu.toggleAttribute).toHaveBeenCalledWith('data-flip-x', flipX);
	expect(menu.style.translate).toBe(translate);
});
