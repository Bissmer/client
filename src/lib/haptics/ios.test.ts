import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as capacitorModule from '$lib/capacitor';
import * as typesModule from '$lib/themes/types';
import {
	canUseIosSwitchHaptics,
	attachIosOverlay,
	detachIosOverlay,
	setIosHapticsEnabled
} from './ios';

class FakeElement {
	tagName: string;
	attributes = new Map<string, string>();
	style: Record<string, string> = {};
	children: FakeElement[] = [];
	parentElement: FakeElement | null = null;
	listeners = new Map<string, Array<(e: any) => void>>();
	isConnected = true;
	tabIndex = 0;
	type = '';
	disabled = false;
	offsetLeft = 10;
	offsetTop = 20;
	offsetWidth = 28;
	offsetHeight = 28;
	scrollLeft = 0;
	scrollTop = 0;
	get offsetParent() {
		return this.parentElement;
	}

	constructor(tag: string) {
		this.tagName = tag.toUpperCase();
	}

	get previousElementSibling(): FakeElement | null {
		if (!this.parentElement) return null;
		const i = this.parentElement.children.indexOf(this);
		return i > 0 ? this.parentElement.children[i - 1] : null;
	}

	get nextElementSibling(): FakeElement | null {
		if (!this.parentElement) return null;
		const i = this.parentElement.children.indexOf(this);
		return i >= 0 && i < this.parentElement.children.length - 1 ? this.parentElement.children[i + 1] : null;
	}

	setAttribute(name: string, val: string) {
		this.attributes.set(name, val);
	}
	getAttribute(name: string) {
		return this.attributes.get(name) ?? null;
	}
	hasAttribute(name: string) {
		return this.attributes.has(name);
	}
	matches(selector: string) {
		return selector.split(',').some((part) => {
			const s = part.trim().toLowerCase();
			if (s === 'input' || s === 'button' || s === 'a') return this.tagName.toLowerCase() === s;
			if (s === '[role]') return this.attributes.has('role');
			return false;
		});
	}
	querySelector(selector: string) {
		return this.children.find((c) => c.matches(selector)) ?? null;
	}
	contains(node: FakeElement | null): boolean {
		if (!node) return false;
		if (node === this) return true;
		return this.children.some((c) => c.contains(node));
	}
	append(...nodes: FakeElement[]) {
		for (const n of nodes) {
			n.parentElement = this;
			this.children.push(n);
		}
	}
	after(node: FakeElement) {
		if (!this.parentElement) return;
		const i = this.parentElement.children.indexOf(this);
		node.parentElement = this.parentElement;
		this.parentElement.children.splice(i + 1, 0, node);
	}
	before(node: FakeElement) {
		if (!this.parentElement) return;
		const i = this.parentElement.children.indexOf(this);
		node.parentElement = this.parentElement;
		this.parentElement.children.splice(i, 0, node);
	}
	remove() {
		if (!this.parentElement) return;
		const i = this.parentElement.children.indexOf(this);
		if (i >= 0) this.parentElement.children.splice(i, 1);
		this.parentElement = null;
	}
	addEventListener(type: string, fn: (e: any) => void) {
		const list = this.listeners.get(type) ?? [];
		list.push(fn);
		this.listeners.set(type, list);
	}
	dispatchClick(extra: Record<string, any> = {}) {
		let stopped = false;
		const event = {
			defaultPrevented: false,
			clientX: 0,
			clientY: 0,
			stopPropagation: () => {
				stopped = true;
			},
			...extra
		};
		for (const fn of this.listeners.get('click') ?? []) fn(event);
		if (!stopped && this.parentElement) {
			this.parentElement.dispatchClick(extra);
		}
	}
	click = vi.fn(() => this.dispatchClick());
}

describe('iOS Switch Haptics Overlay', () => {
	const origWindow = globalThis.window;
	const origDocument = globalThis.document;
	const origHTMLInput = globalThis.HTMLInputElement;
	const origMutationObserver = globalThis.MutationObserver;
	const origGetComputedStyle = globalThis.getComputedStyle;

	let afterStyle = { content: 'none', position: 'static', width: '0px', height: '0px' };

	beforeEach(() => {
		afterStyle = { content: 'none', position: 'static', width: '0px', height: '0px' };

		vi.spyOn(capacitorModule, 'isNative').mockReturnValue(false);
		vi.spyOn(typesModule, 'getCurrentPlatform').mockReturnValue('ios');

		class FakeHTMLInputElement extends FakeElement {}
		Object.defineProperty(FakeHTMLInputElement.prototype, 'switch', {
			value: false,
			configurable: true
		});

		(globalThis as any).window = globalThis;
		(globalThis as any).HTMLInputElement = FakeHTMLInputElement;
		(globalThis as any).HTMLElement = FakeElement;
		(globalThis as any).document = {
			createElement: (tag: string) => (tag === 'input' ? new FakeHTMLInputElement(tag) : new FakeElement(tag)),
			elementFromPoint: vi.fn(() => null)
		};
		(globalThis as any).MutationObserver = class {
			observe() {}
			disconnect() {}
		};
		(globalThis as any).getComputedStyle = (el: FakeElement, pseudo?: string) => {
			if (pseudo === '::after') return afterStyle;
			return {
				display: el.style.display || 'block',
				visibility: el.style.visibility || 'visible',
				pointerEvents: el.style.pointerEvents || 'auto',
				position: el.style.position || 'static',
				zIndex: el.style.zIndex || 'auto',
				borderRadius: el.style.borderRadius || '50%'
			};
		};
		setIosHapticsEnabled(true);
	});

	afterEach(() => {
		vi.restoreAllMocks();
		(globalThis as any).window = origWindow;
		(globalThis as any).document = origDocument;
		(globalThis as any).HTMLInputElement = origHTMLInput;
		(globalThis as any).MutationObserver = origMutationObserver;
		(globalThis as any).getComputedStyle = origGetComputedStyle;
	});

	it('включается только в веб-браузере на iOS при наличии HTMLInputElement.prototype.switch', () => {
		expect(canUseIosSwitchHaptics()).toBe(true);

		vi.spyOn(typesModule, 'getCurrentPlatform').mockReturnValue('android');
		expect(canUseIosSwitchHaptics()).toBe(false);

		vi.spyOn(typesModule, 'getCurrentPlatform').mockReturnValue('ios');
		vi.spyOn(capacitorModule, 'isNative').mockReturnValue(true);
		expect(canUseIosSwitchHaptics()).toBe(false);

		vi.spyOn(capacitorModule, 'isNative').mockReturnValue(false);
		delete (HTMLInputElement.prototype as any).switch;
		expect(canUseIosSwitchHaptics()).toBe(false);
	});

	it('навешивает прозрачный label со спрятанным switch, пробрасывает клик без дублирования и восстанавливает position контейнера', () => {
		const container = new FakeElement('div');
		container.style.position = '';
		const btn = new FakeElement('button');
		btn.style.borderRadius = '50%';
		container.append(btn);

		const parentClick = vi.fn();
		container.addEventListener('click', parentClick);

		const detach = attachIosOverlay(btn as unknown as HTMLElement);

		expect(container.style.position).toBe('relative');
		const overlay = container.children.find((c) => c.hasAttribute('data-haptic-overlay'))!;
		expect(overlay.tagName).toBe('LABEL');
		expect(overlay.getAttribute('aria-hidden')).toBe('true');
		const sw = overlay.children[0];
		expect(sw.type).toBe('checkbox');
		expect(sw.hasAttribute('switch')).toBe(true);
		// Под палец попадает только label: на самом switch WebKit глотает touchstart и ломает скролл
		expect(sw.style.visibility).toBe('hidden');
		expect(overlay.style.width).toBe('28px');
		expect(overlay.style.height).toBe('28px');
		expect(overlay.style.clipPath).toBe('inset(0 round 50%)');

		// Тап по оверлею доходит до кнопки ровно один раз (и один раз всплывает к родителю от самой кнопки)
		overlay.dispatchClick();
		expect(btn.click).toHaveBeenCalledTimes(1);
		expect(parentClick).toHaveBeenCalledTimes(1);

		// Click, который label передаёт switch, не всплывает обратно к label и кнопке
		sw.dispatchClick();
		expect(btn.click).toHaveBeenCalledTimes(1);
		expect(parentClick).toHaveBeenCalledTimes(1);

		// Отключение настройки скрывает оверлей и не пробрасывает клик
		setIosHapticsEnabled(false);
		expect(overlay.style.display).toBe('none');
		overlay.dispatchClick();
		expect(btn.click).toHaveBeenCalledTimes(1);

		detach();
		expect(container.children).toHaveLength(1);
		expect(container.style.position).toBe('');
	});

	it('расширяет хитбокс оверлея до размеров мобильного ::after и точечно кликает вложенный счётчик', () => {
		const container = new FakeElement('div');
		const btn = new FakeElement('button');
		const valueSpan = new FakeElement('span');
		btn.append(valueSpan);
		container.append(btn);

		afterStyle = { content: '""', position: 'absolute', width: '44px', height: '44px' };
		(globalThis as any).document.elementFromPoint = vi.fn(() => valueSpan);
		const btnOnClick = vi.fn();
		btn.addEventListener('click', btnOnClick);

		attachIosOverlay(btn as unknown as HTMLElement);
		const overlay = container.children.find((c) => c.hasAttribute('data-haptic-overlay'))!;

		expect(overlay.style.width).toBe('44px');
		expect(overlay.style.height).toBe('44px');
		expect(overlay.style.left).toBe('2px');
		expect(overlay.style.top).toBe('12px');

		overlay.dispatchClick({ clientX: 20, clientY: 30 });
		expect(valueSpan.click).toHaveBeenCalledTimes(1);
		expect(btnOnClick).toHaveBeenCalledTimes(1);

		detachIosOverlay(btn as unknown as HTMLElement);
	});
});
