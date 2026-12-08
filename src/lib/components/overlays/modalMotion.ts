import { backdropIn, backdropOut, play, playChildren, reducedMotion } from '$lib/motion';
import { activeTheme } from '$lib/themes/index.svelte';

/*
 * Движение модальных окон, общее для оверлеев навигации (ModalShell) и локальных диалогов (Dialog, Popup).
 * Анимации окна берутся из motion активной темы; тема без motion их не проигрывает.
 * Полноэкранные модалки на мобильном (`data-fullscreen`) используют переходы страниц темы (`pageOut` / `pageBack`).
 */

/** Подложка затемняется */
export function backdropShow(backdrop: Element) {
	play(backdrop, backdropIn);
}

/** Подложка плавно светлеет */
export function backdropHide(backdrop: Element, duration?: number) {
	play(backdrop, duration ? { ...backdropOut, duration } : backdropOut, 'forwards');
}

/** Найти экран под полноэкранной модалкой (другую открытую модалку или активный слой страницы) */
export function findUnderScreen(modalEl: Element): HTMLElement | null {
	if (typeof document === 'undefined') return null;
	let prev = modalEl.previousElementSibling;
	while (prev) {
		if (prev.matches?.('.modal[data-fullscreen]:not(.covered)')) return prev as HTMLElement;
		prev = prev.previousElementSibling;
	}
	return (document.querySelector?.('[data-layer]:not([data-hidden])')?.firstElementChild as HTMLElement | null) ?? null;
}

/**
 * Временно ограничить прокрученный экран видимой областью, чтобы `zoom`/`blur` не масштабировали всю длинную ленту,
 * и вернуть затронутые анимацией инлайн-стили (`filter`, `transform`, `opacity` после `commitStyles`) при сбросе.
 */
export function pinViewport(el: HTMLElement | null): (() => void) | undefined {
	if (!el || typeof el.getBoundingClientRect !== 'function') return;
	const prev: Partial<CSSStyleDeclaration> = {
		filter: el.style.filter,
		transform: el.style.transform,
		opacity: el.style.opacity
	};
	if (!el.hasAttribute?.('data-modal-layer')) {
		const rect = el.getBoundingClientRect();
		const winHeight = typeof window !== 'undefined' ? window.innerHeight : 800;
		const clipTop = Math.max(0, -rect.top);
		Object.assign(prev, {
			clipPath: el.style.clipPath,
			transformOrigin: el.style.transformOrigin,
			willChange: el.style.willChange
		});
		Object.assign(el.style, {
			clipPath: `inset(${clipTop}px -100vw ${Math.max(0, rect.height - clipTop - winHeight)}px)`,
			transformOrigin: `50% ${Math.round(clipTop + winHeight * 0.4)}px`,
			willChange: 'transform, opacity'
		});
	}
	return () => Object.assign(el.style, prev);
}

/** Окно появляется. С `data-sheet` на подложке играет выезд шторки снизу (`sheetIn`). Обёртки display: contents не анимируются */
export function modalShow(parent: Element) {
	const anim = parent.hasAttribute?.('data-sheet') ? activeTheme.motion?.sheetIn : activeTheme.motion?.modalIn;
	playChildren(parent, anim);
}

// Svelte вызывает функцию перехода не один раз, а уход должен стартовать однажды
const leaving = new WeakSet<Element>();
// Шторка или полноэкранная модалка, уже уехавшая свайпом, не должна проигрывать уход повторно при размонтировании
const dismissed = new WeakSet<Element>();
// Сброс незавершённой анимации входа (ModalShell), чтобы уход снял blur/clip до запуска pageBack
const enterCleanups = new WeakMap<Element, () => void>();

/** Помечает оверлей как уже закрытый жестом, чтобы `modalHide` вернул `duration: 0` */
export function skipHide(node: Element) {
	dismissed.add(node);
}

/** Регистрирует сброс анимации входа оверлея для вызова при досрочном закрытии; возвращает функцию снятия */
export function registerEnterCleanup(node: Element, cleanup: () => void): () => void {
	enterCleanups.set(node, cleanup);
	return () => {
		if (enterCleanups.get(node) === cleanup) enterCleanups.delete(node);
	};
}

/**
 * Svelte-переход ухода (`out:modalHide|global`): подложка и само окно плавно исчезают.
 * С `data-fullscreen` играет `pageOut` + `pageBack` на нижнем экране, с `data-sheet` — `sheetOut`,
 * без нужного поля у темы окно закрывается сразу (`duration: 0`).
 */
export function modalHide(node: Element) {
	if (dismissed.has(node) || reducedMotion()) return { duration: 0 };
	const abortEnter = enterCleanups.get(node);
	if (abortEnter) {
		enterCleanups.delete(node);
		abortEnter();
	}
	const fullscreen = node.hasAttribute?.('data-fullscreen');
	if (fullscreen && node.querySelector?.('.body:not(.ready)')) return { duration: 0 };
	const motion = activeTheme.motion;
	const anim = fullscreen
		? motion?.pageOut
		: node.hasAttribute?.('data-sheet') ? motion?.sheetOut : motion?.modalOut;
	if (!anim) return { duration: 0 };
	if (!leaving.has(node)) {
		leaving.add(node);
		if ('style' in node && (node as HTMLElement).style) {
			const s = (node as HTMLElement).style;
			s.pointerEvents = 'none';
			s.overflow = 'hidden';
		}
		if (fullscreen) {
			const under = findUnderScreen(node);
			if (under) {
				const scrolled = !under.hasAttribute?.('data-modal-layer') && typeof window !== 'undefined' && (window.scrollY || 0) >= 300;
				const backAnim = scrolled ? motion?.pageIn : (motion?.pageBack ?? motion?.pageIn);
				if (backAnim) {
					const restore = pinViewport(under);
					const underAnim = play(under, backAnim);
					if (restore) {
						if (underAnim) underAnim.finished.then(restore, restore);
						else restore();
					}
				}
			}
		} else {
			backdropHide(node, anim.duration);
		}
		playChildren(node, anim, 'forwards');
	}
	return { duration: anim.duration };
}
