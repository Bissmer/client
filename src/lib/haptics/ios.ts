import type { Attachment } from 'svelte/attachments';
import { isNative } from '$lib/capacitor';
import { getCurrentPlatform } from '$lib/themes/types';

interface OverlayEntry {
	overlay: HTMLLabelElement;
	container: HTMLElement;
	sync: () => void;
	attrObserver: MutationObserver;
}

const TARGET_SELECTOR = '[data-haptic]:not([data-haptic="false"])';
const overlays = new Map<HTMLElement, OverlayEntry>();
const containerRefs = new WeakMap<HTMLElement, { count: number; prevPosition: string; changed: boolean }>();

let enabled = true;
let started = false;
let rootObserver: MutationObserver | null = null;
let resizeObserver: ResizeObserver | null = null;
let syncTimer = 0;

/** Проверяет доступность нативного HTML-переключателя `<input type="checkbox" switch>` в браузере на iOS */
export function canUseIosSwitchHaptics(): boolean {
	if (typeof window === 'undefined' || typeof document === 'undefined' || typeof HTMLInputElement === 'undefined') {
		return false;
	}
	if (isNative()) return false;
	if (getCurrentPlatform() !== 'ios') return false;
	return 'switch' in HTMLInputElement.prototype;
}

function findContainer(target: HTMLElement): HTMLElement | null {
	let el = target.parentElement;
	while (el && getComputedStyle(el).display === 'contents') {
		el = el.parentElement;
	}
	return el;
}

function acquireContainerPosition(container: HTMLElement) {
	const existing = containerRefs.get(container);
	if (existing) {
		existing.count++;
		return;
	}
	const prevPosition = container.style.position;
	const changed = getComputedStyle(container).position === 'static';
	if (changed) container.style.position = 'relative';
	containerRefs.set(container, { count: 1, prevPosition, changed });
}

function releaseContainerPosition(container: HTMLElement) {
	const ref = containerRefs.get(container);
	if (!ref) return;
	ref.count--;
	if (ref.count <= 0) {
		if (ref.changed) container.style.position = ref.prevPosition;
		containerRefs.delete(container);
	}
}

function nearestHtmlElement(node: Element | null): HTMLElement | null {
	let cur: Element | null = node;
	while (cur && !(cur instanceof HTMLElement)) {
		cur = cur.parentElement;
	}
	return cur;
}

function scheduleSyncAll() {
	if (syncTimer) return;
	const run = () => {
		syncTimer = 0;
		for (const entry of overlays.values()) entry.sync();
	};
	syncTimer = typeof requestAnimationFrame === 'function'
		? requestAnimationFrame(run)
		: (setTimeout(run, 0) as unknown as number);
}

function ensureResizeObserver(): ResizeObserver | null {
	if (typeof ResizeObserver === 'undefined') return null;
	if (!resizeObserver) {
		resizeObserver = new ResizeObserver(() => scheduleSyncAll());
	}
	return resizeObserver;
}

function insertOverlay(target: HTMLElement, container: HTMLElement, overlay: HTMLElement) {
	if (target.parentElement === container) {
		if (!target.previousElementSibling && target.nextElementSibling) {
			target.after(overlay);
		} else if (target.previousElementSibling) {
			target.before(overlay);
		} else {
			target.after(overlay);
		}
		return;
	}
	container.append(overlay);
}

/**
 * Вешает поверх элемента прозрачный `<label>` со спрятанным `<input type="checkbox" switch>`:
 * тап по label переключает switch, и iOS отзывается Taptic Engine.
 * Сам switch поверх элемента класть нельзя: WebKit помечает его touchstart обработанным (ради перетаскивания ползунка),
 * из-за чего скролл, начатый на элементе, не стартует, а отпускание пальца после свайпа превращается в click.
 * У label своей обработки касаний нет: скролл работает, а click приходит только от настоящего тапа.
 */
export function attachIosOverlay(target: HTMLElement): () => void {
	if (!canUseIosSwitchHaptics() || overlays.has(target) || !target.isConnected) {
		return () => {};
	}
	if (target.hasAttribute('data-haptic-overlay') || target.getAttribute('data-haptic') === 'false') {
		return () => {};
	}

	const container = findContainer(target);
	if (!container) return () => {};

	acquireContainerPosition(container);

	const overlay = document.createElement('label');
	overlay.setAttribute('aria-hidden', 'true');
	overlay.setAttribute('data-haptic-overlay', '');
	Object.assign(overlay.style, {
		position: 'absolute',
		margin: '0',
		padding: '0',
		border: '0',
		cursor: 'pointer',
		touchAction: 'manipulation',
		boxSizing: 'border-box',
		zIndex: '1'
	});
	// visibility: hidden — switch не попадает под палец и в фокус, но label всё равно его переключает
	const input = document.createElement('input');
	input.type = 'checkbox';
	input.setAttribute('switch', '');
	Object.assign(input.style, { position: 'absolute', width: '1px', height: '1px', margin: '0', visibility: 'hidden' });
	// Click, который label передаёт switch, не должен всплыть к label и кнопке второй раз
	input.addEventListener('click', (e) => e.stopPropagation());
	overlay.append(input);

	insertOverlay(target, container, overlay);

	overlay.addEventListener('click', (e) => {
		if (e.defaultPrevented) return;
		e.stopPropagation();
		if (!enabled) return;
		if ((target as HTMLButtonElement).disabled || target.getAttribute('aria-disabled') === 'true') return;

		let hit: HTMLElement | null = null;
		if (e.clientX || e.clientY) {
			const prev = overlay.style.pointerEvents;
			overlay.style.pointerEvents = 'none';
			const under = document.elementFromPoint(e.clientX, e.clientY);
			overlay.style.pointerEvents = prev;
			const htmlUnder = nearestHtmlElement(under);
			if (htmlUnder && target.contains(htmlUnder) && htmlUnder !== target) {
				hit = htmlUnder;
			}
		}
		if (!hit) {
			hit = target.matches('input, button, a, [role]')
				? target
				: (target.querySelector<HTMLElement>('input:not([data-haptic-overlay] > input), button, a') ?? target);
		}
		hit.click();
	});

	const sync = () => {
		if (!target.isConnected || !overlay.isConnected) {
			detachIosOverlay(target);
			return;
		}
		const style = getComputedStyle(target);
		const isDisabled =
			!enabled ||
			(target as HTMLButtonElement).disabled ||
			target.getAttribute('aria-disabled') === 'true' ||
			target.hasAttribute('hidden') ||
			style.display === 'none' ||
			style.visibility === 'hidden' ||
			style.pointerEvents === 'none';

		const width = target.offsetWidth;
		const height = target.offsetHeight;
		if (isDisabled || !width || !height) {
			overlay.style.display = 'none';
			return;
		}
		overlay.style.display = 'block';

		let left: number;
		let top: number;
		if (target.offsetParent === container) {
			left = target.offsetLeft;
			top = target.offsetTop;
		} else {
			const tr = target.getBoundingClientRect();
			const cr = container.getBoundingClientRect();
			left = tr.left - cr.left + container.scrollLeft;
			top = tr.top - cr.top + container.scrollTop;
		}

		// Расширенный мобильный хитбокс (например 44x44 через ::after на кнопках оценки и заметках)
		const after = getComputedStyle(target, '::after');
		let hitW = width;
		let hitH = height;
		let expanded = false;
		if (after.content !== 'none' && after.position === 'absolute') {
			const aw = parseFloat(after.width) || 0;
			const ah = parseFloat(after.height) || 0;
			if (aw > hitW) {
				left -= (aw - hitW) / 2;
				hitW = aw;
				expanded = true;
			}
			if (ah > hitH) {
				top -= (ah - hitH) / 2;
				hitH = ah;
				expanded = true;
			}
		}

		overlay.style.left = `${left}px`;
		overlay.style.top = `${top}px`;
		overlay.style.width = `${hitW}px`;
		overlay.style.height = `${hitH}px`;

		const z = parseInt(style.zIndex, 10);
		overlay.style.zIndex = Number.isNaN(z) ? '1' : String(z + 1);

		const br = !expanded ? style.borderRadius : '';
		overlay.style.clipPath = br && br !== '0px' ? `inset(0 round ${br})` : '';
	};

	const ro = ensureResizeObserver();
	ro?.observe(target);
	ro?.observe(container);

	const attrObserver = new MutationObserver(() => sync());
	attrObserver.observe(target, { attributes: true, attributeFilter: ['disabled', 'aria-disabled', 'hidden'] });

	overlays.set(target, { overlay, container, sync, attrObserver });
	sync();

	return () => detachIosOverlay(target);
}

export function detachIosOverlay(target: HTMLElement) {
	const entry = overlays.get(target);
	if (!entry) return;
	overlays.delete(target);
	entry.attrObserver.disconnect();
	resizeObserver?.unobserve(target);
	// Контейнер может использоваться соседними оверлеями: отпускаем наблюдение только когда он больше никому не нужен
	let containerInUse = false;
	for (const other of overlays.values()) {
		if (other.container === entry.container) {
			containerInUse = true;
			break;
		}
	}
	if (!containerInUse) resizeObserver?.unobserve(entry.container);
	entry.overlay.remove();
	releaseContainerPosition(entry.container);
}

function scanTree(root: ParentNode) {
	if (root instanceof HTMLElement && root.matches(TARGET_SELECTOR)) {
		attachIosOverlay(root);
	}
	for (const el of root.querySelectorAll<HTMLElement>(TARGET_SELECTOR)) {
		attachIosOverlay(el);
	}
}

function cleanupDisconnected(root: Node) {
	if (root instanceof HTMLElement) {
		if (overlays.has(root)) detachIosOverlay(root);
		for (const el of root.querySelectorAll<HTMLElement>('[data-haptic]')) {
			if (overlays.has(el)) detachIosOverlay(el);
		}
	}
}

/** Включает или отключает перехват нажатий iOS-оверлеями (синхронизируется с настройкой `haptics`) */
export function setIosHapticsEnabled(next: boolean) {
	enabled = next;
	for (const entry of overlays.values()) entry.sync();
}

/** Запускает глобальное отслеживание `[data-haptic]` элементов на iOS (no-op на других платформах) */
export function startIosHaptics(root: HTMLElement = document.body): () => void {
	if (!canUseIosSwitchHaptics() || started || typeof MutationObserver === 'undefined') {
		return () => {};
	}
	started = true;
	scanTree(root);

	rootObserver = new MutationObserver((mutations) => {
		for (const m of mutations) {
			if (m.type === 'attributes') {
				const el = m.target;
				if (el instanceof HTMLElement) {
					if (el.matches(TARGET_SELECTOR)) attachIosOverlay(el);
					else detachIosOverlay(el);
				}
				continue;
			}
			for (const removed of m.removedNodes) cleanupDisconnected(removed);
			for (const added of m.addedNodes) {
				if (added instanceof HTMLElement) scanTree(added);
			}
		}
	});
	rootObserver.observe(root, {
		childList: true,
		subtree: true,
		attributes: true,
		attributeFilter: ['data-haptic']
	});

	return () => {
		started = false;
		rootObserver?.disconnect();
		rootObserver = null;
		for (const target of [...overlays.keys()]) detachIosOverlay(target);
		resizeObserver?.disconnect();
		resizeObserver = null;
		if (syncTimer) {
			if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(syncTimer);
			else clearTimeout(syncTimer);
			syncTimer = 0;
		}
	};
}

/** Svelte-attachment для явного навешивания iOS switch-оверлея на элемент */
export const hapticOverlay: Attachment<HTMLElement> = (node) => {
	node.setAttribute('data-haptic', '');
	return attachIosOverlay(node);
};
