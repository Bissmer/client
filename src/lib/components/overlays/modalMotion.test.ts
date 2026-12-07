import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { backdropHide, backdropShow, modalHide, modalShow, pinViewport, registerEnterCleanup, skipHide } from './modalMotion';
import { fluent } from '$lib/motion';
import { activeTheme } from '$lib/themes/index.svelte';
import { activeThemeSettings } from '$lib/themes/settings.svelte';

describe('modalMotion', () => {
	beforeEach(() => {
		vi.restoreAllMocks();
		activeTheme.set('redtf');
	});

	afterEach(() => {
		vi.unstubAllGlobals();
		activeThemeSettings().patch({ mobileTransition: 'slide', transitionSpeed: 'smooth' });
	});

	it('backdropShow вызывает animate с backdropIn', () => {
		const animate = vi.fn();
		const el = { animate } as unknown as Element;
		backdropShow(el);
		expect(animate).toHaveBeenCalledTimes(1);
	});

	it('backdropHide вызывает animate с backdropOut и fill: forwards', () => {
		const animate = vi.fn();
		const el = { animate } as unknown as Element;
		backdropHide(el, 240);
		expect(animate).toHaveBeenCalledTimes(1);
		expect(animate).toHaveBeenCalledWith(
			expect.any(Array),
			expect.objectContaining({ duration: 240, fill: 'forwards' })
		);
	});

	it('modalShow анимирует дочерние элементы с modalIn', () => {
		const childAnimate = vi.fn();
		const child = {
			animate: childAnimate,
			children: []
		} as unknown as Element;

		const parent = {
			children: [child]
		} as unknown as Element;

		modalShow(parent);
		expect(childAnimate).toHaveBeenCalledWith(
			fluent.modalIn?.keyframes,
			expect.objectContaining({ duration: fluent.modalIn?.duration, easing: fluent.modalIn?.easing })
		);
	});

	it('modalHide возвращает длительность anim.duration и проигрывает уход подложки и детей', () => {
		const nodeAnimate = vi.fn();
		const childAnimate = vi.fn();
		const child = {
			animate: childAnimate,
			children: []
		} as unknown as HTMLElement;

		const node = {
			animate: nodeAnimate,
			children: [child],
			style: {}
		} as unknown as HTMLElement;

		const res = modalHide(node);
		expect(res.duration).toBe(fluent.modalOut?.duration);
		expect(node.style.pointerEvents).toBe('none');
		expect(node.style.overflow).toBe('hidden');
		expect(nodeAnimate).toHaveBeenCalledTimes(1);
		expect(childAnimate).toHaveBeenCalledTimes(1);
	});

	it('в теме без motion (dtf2022) не анимирует появление и закрывает окно сразу', () => {
		activeTheme.set('dtf2022');
		const animate = vi.fn();
		const child = { animate, children: [] } as unknown as HTMLElement;
		const node = { animate, children: [child], style: {} } as unknown as HTMLElement;

		modalShow(node);
		const res = modalHide(node);

		expect(res.duration).toBe(0);
		expect(animate).not.toHaveBeenCalled();
	});

	it('с data-sheet проигрывает sheetIn / sheetOut и пропускает уход после skipHide', () => {
		const nodeAnimate = vi.fn();
		const childAnimate = vi.fn();
		const child = { animate: childAnimate, children: [] } as unknown as HTMLElement;
		const node = {
			animate: nodeAnimate,
			children: [child],
			style: {},
			hasAttribute: (name: string) => name === 'data-sheet'
		} as unknown as HTMLElement;

		modalShow(node);
		expect(childAnimate).toHaveBeenCalledWith(
			fluent.sheetIn?.keyframes,
			expect.objectContaining({ duration: fluent.sheetIn?.duration, easing: fluent.sheetIn?.easing })
		);

		const res = modalHide(node);
		expect(res.duration).toBe(fluent.sheetOut?.duration);
		expect(childAnimate).toHaveBeenCalledWith(
			fluent.sheetOut?.keyframes,
			expect.objectContaining({ duration: fluent.sheetOut?.duration, easing: fluent.sheetOut?.easing, fill: 'forwards' })
		);

		nodeAnimate.mockClear();
		childAnimate.mockClear();
		skipHide(node);
		expect(modalHide(node).duration).toBe(0);
		expect(nodeAnimate).not.toHaveBeenCalled();
		expect(childAnimate).not.toHaveBeenCalled();
	});

	it('с data-fullscreen проигрывает pageOut и pageBack на нижнем экране без анимации подложки', () => {
		vi.stubGlobal('window', { matchMedia: (q: string) => ({ matches: q.includes('max-width') }), scrollY: 0, innerHeight: 844 });
		activeThemeSettings().patch({ mobileTransition: 'slide', transitionSpeed: 'fast' });

		const underAnimate = vi.fn(() => ({ finished: Promise.resolve() }));
		const underScreen = {
			animate: underAnimate,
			style: {},
			hasAttribute: () => false,
			getBoundingClientRect: () => ({ top: 0, height: 844 })
		} as unknown as HTMLElement;
		vi.stubGlobal('document', {
			documentElement: { dataset: {} },
			querySelector: (s: string) => (s === '[data-layer]:not([data-hidden])' ? { firstElementChild: underScreen } : null)
		});

		const nodeAnimate = vi.fn();
		const childAnimate = vi.fn();
		const child = { animate: childAnimate, children: [] } as unknown as HTMLElement;
		const node = {
			animate: nodeAnimate,
			children: [child],
			style: {},
			previousElementSibling: null,
			hasAttribute: (name: string) => name === 'data-fullscreen',
			querySelector: () => null
		} as unknown as HTMLElement;

		const res = modalHide(node);
		const expectedOut = activeTheme.motion!.pageOut!;
		const expectedBack = activeTheme.motion!.pageBack!;
		expect(res.duration).toBe(expectedOut.duration);
		expect(nodeAnimate).not.toHaveBeenCalled();
		expect(childAnimate).toHaveBeenCalledWith(expectedOut.keyframes, expect.objectContaining({ duration: expectedOut.duration, fill: 'forwards' }));
		expect(underAnimate).toHaveBeenCalledWith(expectedBack.keyframes, expect.objectContaining({ duration: expectedBack.duration }));
	});

	it('с data-fullscreen закрывает сразу, если контент не готов или помечен skipHide', () => {
		vi.stubGlobal('window', { matchMedia: (q: string) => ({ matches: q.includes('max-width') }) });
		const child = { animate: vi.fn(), children: [] } as unknown as HTMLElement;
		const unreadyNode = {
			animate: vi.fn(),
			children: [child],
			style: {},
			hasAttribute: (name: string) => name === 'data-fullscreen',
			querySelector: (s: string) => (s === '.body:not(.ready)' ? {} : null)
		} as unknown as HTMLElement;
		expect(modalHide(unreadyNode).duration).toBe(0);

		const readyNode = {
			animate: vi.fn(),
			children: [child],
			style: {},
			hasAttribute: (name: string) => name === 'data-fullscreen',
			querySelector: () => null
		} as unknown as HTMLElement;
		skipHide(readyNode);
		expect(modalHide(readyNode).duration).toBe(0);
	});

	it('pinViewport возвращает filter, transform и opacity после commitStyles даже у data-modal-layer', () => {
		vi.stubGlobal('window', { innerHeight: 844 });
		const pageEl = {
			style: { filter: '', transform: '', opacity: '', clipPath: '', transformOrigin: '', willChange: '' },
			hasAttribute: () => false,
			getBoundingClientRect: () => ({ top: -100, height: 2000 })
		} as unknown as HTMLElement;

		const restorePage = pinViewport(pageEl)!;
		expect(pageEl.style.clipPath).toContain('inset(100px');
		pageEl.style.filter = 'blur(6px)';
		pageEl.style.opacity = '0.7';
		pageEl.style.transform = 'translateX(-30%)';
		restorePage();
		expect(pageEl.style.filter).toBe('');
		expect(pageEl.style.opacity).toBe('');
		expect(pageEl.style.transform).toBe('');
		expect(pageEl.style.clipPath).toBe('');

		const modalLayer = {
			style: { filter: '', transform: '', opacity: '' },
			hasAttribute: (name: string) => name === 'data-modal-layer',
			getBoundingClientRect: () => ({ top: 0, height: 844 })
		} as unknown as HTMLElement;
		const restoreModal = pinViewport(modalLayer)!;
		modalLayer.style.filter = 'blur(6px)';
		modalLayer.style.opacity = '0.7';
		restoreModal();
		expect(modalLayer.style.filter).toBe('');
		expect(modalLayer.style.opacity).toBe('');
	});

	it('modalHide сбрасывает незавершённую анимацию входа до чтения стилей нижнего экрана', () => {
		vi.stubGlobal('window', { matchMedia: (q: string) => ({ matches: q.includes('max-width') }), scrollY: 0, innerHeight: 844 });
		activeThemeSettings().patch({ mobileTransition: 'slide', transitionSpeed: 'fast' });

		let resolveUnder!: () => void;
		const underScreen = {
			animate: vi.fn(() => ({ finished: new Promise<void>((r) => (resolveUnder = r)) })),
			style: { filter: '', opacity: '', transform: '', clipPath: '', transformOrigin: '', willChange: '' },
			hasAttribute: () => false,
			getBoundingClientRect: () => ({ top: 0, height: 844 })
		} as unknown as HTMLElement;
		vi.stubGlobal('document', {
			documentElement: { dataset: {} },
			querySelector: (s: string) => (s === '[data-layer]:not([data-hidden])' ? { firstElementChild: underScreen } : null)
		});

		const child = { animate: vi.fn(), children: [] } as unknown as HTMLElement;
		const node = {
			animate: vi.fn(),
			children: [child],
			style: {},
			previousElementSibling: null,
			hasAttribute: (name: string) => name === 'data-fullscreen',
			querySelector: () => null
		} as unknown as HTMLElement;

		const staleCleanup = vi.fn();
		const unregisterStale = registerEnterCleanup(node, staleCleanup);
		unregisterStale();
		expect(staleCleanup).not.toHaveBeenCalled();

		const enterRestore = pinViewport(underScreen)!;
		// Имитируем оставшиеся после commitStyles стили незавершённого входа
		underScreen.style.filter = 'blur(6px)';
		underScreen.style.opacity = '0.7';
		const onEnterCleanup = vi.fn(() => enterRestore());
		registerEnterCleanup(node, onEnterCleanup);

		modalHide(node);
		expect(onEnterCleanup).toHaveBeenCalledTimes(1);
		expect(underScreen.style.filter).toBe('');
		// pinViewport внутри modalHide уже должен видеть чистые стили без blur(6px)
		resolveUnder();
		return Promise.resolve().then(() => {
			expect(underScreen.style.filter).toBe('');
			expect(underScreen.style.clipPath).toBe('');
		});
	});
});
