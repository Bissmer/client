/*
 * Универсальный переход между страницами (Recede → Hold → Approach).
 * Старый экран уходит вглубь при ожидании сети (>80мс), при задержке >1.5с плавно размывается и «дышит»,
 * а при готовности нового экрана плавно передает ему фокус.
 * Для быстрых переходов (из кэша) экран не отдаляется, а сразу плавно сменяется (fastDepart + fastApproach).
 * Анимации задаются данными темы (ThemeMotion).
 */

import { activeTheme } from '$lib/themes/index.svelte';
import { fluent, play, playClipped, reducedMotion, type Anim } from '$lib/motion';
import { resumeLazyVideos } from '$lib/actions/lazyVideo';
import { nextPaint } from '$lib/ready';
import { untrack } from 'svelte';
import type { Attachment } from 'svelte/attachments';

export interface ClickOrigin {
	rect: DOMRect;
	point: { x: number; y: number };
}

const RECEDE_DELAY = 80; // Задержка перед отдалением старого экрана: быстрые переходы (из кэша) не дёргаются
const SLOW_DELAY = 1500; // Порог перехода в фазу Hold (живое размытие + спиннер)
const FAIL_SAFE_TIMEOUT = 12000; // Предохранитель от вечного зависания при сбое сети
const PEEK_FILL = 180; // Сколько индикатор панели доливается до конца, прежде чем страница выедет

/** Расчётный прогресс ожидания (честного у запроса нет): быстро набирает и замедляется, не доходя до 90% */
export const waitProgress = (ms: number) => 0.9 * (1 - Math.exp(-ms / 1500));

let active = $state(false);
let slow = $state(false);
let receded = false;
let outgoingId = $state<string | null>(null);
let incomingId = $state<string | null>(null);
let incomingHidden = $state(true);
let peeking = $state(false);
let progress = $state(0);

let currentOrigin: ClickOrigin | null = null;
let failSafeTimer: ReturnType<typeof setTimeout> | undefined;

let outgoingScreen: HTMLElement | null = null;
let restoreIncoming: (() => void) | null = null;
let restoreOutgoing: (() => void) | null = null;
// Входящий экран, сдвинутый к верху окна (`holdIncoming`), и куда встанет его верх, когда окно прокрутится в 0
let heldScreen: HTMLElement | null = null;
let realignIncoming: (() => void) | null = null;
let landingTop = 0;
// Область старого экрана, где клики гасит перехватчик (его рисует layout): так было, пока экран фиксировался
let shield = $state<{ top: number; left: number; width: number } | null>(null);
let unblockScroll: (() => void) | null = null;

let currentRecedeAnim: Animation | undefined;
let currentWaitAnim: Animation | undefined;
let currentBreatheAnim: Animation | undefined;
let currentDepartAnim: Animation | undefined;
let currentIncomingAnim: Animation | undefined;
let currentReturnAnim: Animation | undefined;
let currentPeekAnim: Animation | undefined;
let peekEl: HTMLElement | null = null;
let progressRaf = 0;

let transitionEpoch = 0;
let recedeTimer: ReturnType<typeof setTimeout> | undefined;
let slowTimer: ReturnType<typeof setTimeout> | undefined;
let hadHoldBlur = false;

function clearTimers(all = true) {
	if (all && failSafeTimer) {
		clearTimeout(failSafeTimer);
		failSafeTimer = undefined;
	}
	if (recedeTimer) {
		clearTimeout(recedeTimer);
		recedeTimer = undefined;
	}
	if (slowTimer) {
		clearTimeout(slowTimer);
		slowTimer = undefined;
	}
}

/** Проверить, поддерживает ли текущая тема анимацию перехода */
export function shouldTransition(): boolean {
	if (typeof window === 'undefined') return false;
	if (reducedMotion()) {
		console.warn('[reDTF] Переход между страницами пропущен: в системе активен prefers-reduced-motion');
		return false;
	}
	const m = activeTheme.motion;
	return Boolean(m?.recede && m?.approach);
}

/** Запомнить элемент и координаты клика */
export function markOrigin(e: MouseEvent) {
	if (typeof window === 'undefined') return;

	const target = e.currentTarget as HTMLElement | null;
	const rect = target ? target.getBoundingClientRect() : new DOMRect(e.clientX, e.clientY, 0, 0);

	currentOrigin = {
		rect,
		point: { x: e.clientX, y: e.clientY }
	};
}

/**
 * Нижняя граница общей шапки: зафиксированный экран не заходит под неё. Панели экранов шапкой не считаются, иначе экран
 * обрежется по панели соседа. Скрытая шапка (`display: none`) даёт 0
 */
export function headerBottomOf(): number {
	const headerEl = typeof document !== 'undefined' ? document.querySelector('header.header') : null;
	return headerEl ? Math.round(headerEl.getBoundingClientRect().bottom) : 0;
}

/** Временно зафиксировать экран по размерам окна. `headerBottom` задаёт нижнюю границу шапки (0 — заходить под шапку) */
export function freeze(screen: HTMLElement, rect: DOMRect, headerBottom: number): () => void {
	const top = Math.max(rect.top, headerBottom);
	const winHeight = typeof window !== 'undefined' ? window.innerHeight : 800;
	const prev = {
		position: screen.style.position,
		top: screen.style.top,
		left: screen.style.left,
		width: screen.style.width,
		height: screen.style.height,
		overflow: screen.style.overflow,
		margin: screen.style.margin,
		zIndex: screen.style.zIndex,
		pointerEvents: screen.style.pointerEvents,
		transformOrigin: screen.style.transformOrigin,
		filter: screen.style.filter,
		opacity: screen.style.opacity,
		transform: screen.style.transform,
		willChange: screen.style.willChange
	};

	Object.assign(screen.style, {
		position: 'fixed',
		top: `${top}px`,
		left: `${rect.left}px`,
		width: `${rect.width}px`,
		height: `${winHeight - top}px`,
		overflow: 'hidden',
		margin: '0',
		zIndex: '10',
		pointerEvents: 'none',
		willChange: 'transform, opacity'
	});
	// Запись scrollTop заставляет браузер сразу пересчитать раскладку всей страницы: без сдвига её не трогаем
	if (top !== rect.top) screen.scrollTop = top - rect.top;

	return () => {
		Object.assign(screen.style, prev);
	};
}

const marginTop = (el: Element) => (typeof getComputedStyle === 'function' ? parseFloat(getComputedStyle(el).marginTop) || 0 : 0);

// Пока идёт переход, окно не прокручивается: оно ещё стоит на старом экране, а тот обрезан по окну
const stopScroll = (e: Event) => e.preventDefault();
function blockScroll() {
	if (typeof window === 'undefined' || !window.addEventListener) return null;
	window.addEventListener('wheel', stopScroll, { passive: false });
	window.addEventListener('touchmove', stopScroll, { passive: false });
	return () => {
		window.removeEventListener('wheel', stopScroll);
		window.removeEventListener('touchmove', stopScroll);
	};
}

/**
 * Входящий экран смонтирован в потоке после старого (окно на старом экране): сдвигаем его туда, где он встанет, когда
 * старый скроется, а окно прокрутится в 0. Место — то, что занимал старый экран, с поправкой на свой отступ сверху.
 * Сдвиг — относительным позиционированием, а не transform: так содержимое выравнивается по пикселям как на месте,
 * и в конце перехода текст не вздрагивает на пиксель
 */
export function holdIncoming(screen: HTMLElement | null | undefined) {
	if (!active || !screen || screen === heldScreen) return;
	releaseIncoming();
	heldScreen = screen;
	// position — до чтений: экран ещё не раскладывался, и смена позиционирования ничего не стоит
	screen.style.position = 'relative';
	let shift = landingTop + marginTop(screen) - screen.getBoundingClientRect().top;
	screen.style.top = `${shift}px`;
	// Старый экран над новым может поменять высоту (дорисовались карточки ниже окна, догрузилась лента), и новый уехал бы
	// вместе с потоком. Место в потоке без анимаций даёт offsetTop: если оно сдвинулось относительно окна, сдвиг возвращаем
	const at = screen.offsetTop - (window.scrollY || 0);
	realignIncoming = () => {
		const moved = screen.offsetTop - (window.scrollY || 0) - at;
		if (Math.abs(moved) < 1) return;
		shift -= moved;
		screen.style.top = `${shift}px`;
	};
}

function releaseIncoming() {
	realignIncoming = null;
	heldScreen?.style.removeProperty('position');
	heldScreen?.style.removeProperty('top');
	heldScreen = null;
}

/** Запустить переход от старого слоя к новому */
export function startTransition(fromId: string, toId: string, screenEl: HTMLElement) {
	// Страницу открыли поверх ещё едущей: прежний переход обрывается, его старый экран прячется сразу, а окно встаёт
	// на верх прежней новой страницы. Иначе старый экран остался бы в потоке над ней
	cleanup(active);

	if (!shouldTransition()) return;

	active = true;
	slow = false;
	receded = false;
	incomingHidden = true;
	outgoingId = fromId;
	incomingId = toId;
	outgoingScreen = screenEl;
	hadHoldBlur = false;
	if (typeof document !== 'undefined') document.documentElement.setAttribute('data-transitioning', '');

	const headerBottom = headerBottomOf();
	const rect = screenEl.getBoundingClientRect();
	const top = Math.max(rect.top, headerBottom);
	const winHeight = typeof window !== 'undefined' ? window.innerHeight : 800;
	const visibleHeight = Math.max(100, winHeight - top);

	// Старый экран остаётся в потоке, и окно до конца перехода не прокручивается: новый экран встаёт к верху окна сдвигом
	// (`holdIncoming`). Смена position/overflow/pointer-events у корня длинной ленты стоила вынужденной раскладки всей ленты
	// (телефон) и пересоздания её фреймов (Firefox). Видимую часть держит обрезка — как прежде окно зафиксированного экрана;
	// по бокам она с запасом, чтобы не срезать тень и ореол размытия
	const clipTop = top - rect.top;
	const scroll = typeof window !== 'undefined' ? window.scrollY || 0 : 0;
	// `dy` — на сколько окно сдвинула привязка прокрутки (scroll anchoring), сам переход его не двигает
	const clip = (height: number, dy: number) => `inset(${clipTop + dy}px -100vw ${Math.max(0, height - clipTop - dy - (winHeight - top))}px)`;
	const style = screenEl.style;
	const prev = { clipPath: style.clipPath, transformOrigin: style.transformOrigin, willChange: style.willChange };
	Object.assign(style, {
		clipPath: clip(rect.height, 0),
		// Оптический центр масштабирования по оси глубины Z
		transformOrigin: `50% ${Math.round(clipTop + visibleHeight * 0.4)}px`,
		willChange: 'transform, opacity'
	});
	// Высота старого экрана в потоке может поменяться: обрезка идёт за его видимой частью, новый экран остаётся на месте
	const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(([entry]) => {
		style.clipPath = clip(entry.borderBoxSize?.[0]?.blockSize ?? screenEl.offsetHeight, (window.scrollY || 0) - scroll);
		realignIncoming?.();
	}) : undefined;
	observer?.observe(screenEl);
	restoreOutgoing = () => {
		observer?.disconnect();
		Object.assign(style, prev);
	};
	landingTop = rect.top + scroll - marginTop(screenEl);
	shield = { top, left: rect.left, width: rect.width };
	unblockScroll = blockScroll();

	// Предохранитель от зависания при упавшей сети
	failSafeTimer = setTimeout(() => {
		if (active) abortTransition(true);
	}, FAIL_SAFE_TIMEOUT);

	const motion = activeTheme.motion;

	// Фаза Recede: уход вглубь запускается, только если новый экран не успел открыться за RECEDE_DELAY.
	// Быстрые переходы (из кэша / предзагруженные) не отдаляются и сразу переходят к fastDepart + fastApproach.
	recedeTimer = setTimeout(() => {
		recedeTimer = undefined;
		if (!active || outgoingId !== fromId || !outgoingScreen) return;
		receded = true;
		if (motion?.recede) {
			currentRecedeAnim = play(outgoingScreen, motion.recede, 'forwards');
		}
		if (motion?.peek) startPeek();
	}, RECEDE_DELAY);

	// Таймер Hold: если загрузка дольше SLOW_DELAY
	slowTimer = setTimeout(() => {
		if (!active || outgoingId !== fromId) return;
		slow = true;
		hadHoldBlur = Boolean(motion?.wait);

		// Плавно нарастает размытие
		const waitAnim = motion?.wait;
		if (waitAnim && outgoingScreen) {
			currentWaitAnim = play(outgoingScreen, waitAnim, 'forwards');
			currentWaitAnim?.finished.then(() => {
				if (!active || outgoingId !== fromId || !outgoingScreen) return;
				// Дыхание на чистых transform и opacity
				const breatheAnim = motion?.breathe;
				if (breatheAnim) {
					currentBreatheAnim = play(outgoingScreen, breatheAnim);
				}
			}).catch(() => {});
		}
	}, SLOW_DELAY);
}

/** Показать панель будущей страницы (её рисует layout, пока `peeking`) и запустить расчётный прогресс */
function startPeek() {
	peeking = true;
	progress = 0;
	const start = performance.now();
	const step = (now: number) => {
		progress = waitProgress(now - start);
		progressRaf = requestAnimationFrame(step);
	};
	progressRaf = requestAnimationFrame(step);
}

function stopProgress() {
	if (!progressRaf) return;
	cancelAnimationFrame(progressRaf);
	progressRaf = 0;
}

/** Аттач обёртки панели: выдвигает её анимацией `peek` темы */
export const peekPanel: Attachment<HTMLElement> = (node) => {
	peekEl = node;
	currentPeekAnim = play(node, untrack(() => activeTheme.motion?.peek), 'forwards');
	return () => {
		if (peekEl === node) peekEl = null;
	};
};

/** Сообщить, что входящий слой готов к показу */
export async function incomingReady(layerId: string, incomingScreen: HTMLElement): Promise<void> {
	if (!active || incomingId !== layerId || !outgoingScreen || !activeTheme.motion) {
		return;
	}

	clearTimers(false);
	// Обычно layout уже сдвинул экран при монтировании; здесь — если корень экрана появился позже
	holdIncoming(incomingScreen);

	// Останавливаем дыхание
	if (currentBreatheAnim) {
		currentBreatheAnim.cancel();
		currentBreatheAnim = undefined;
	}

	const isFast = !receded;
	const motion = activeTheme.motion;
	const promises: Promise<unknown>[] = [];
	const epoch = transitionEpoch;

	// Панель ожидания: индикатор доливается до конца, затем страница выезжает с позиции панели вместе с ней
	let peekFrom: number | undefined;
	if (!isFast && peeking && peekEl) {
		stopProgress();
		progress = 1;
		await new Promise((r) => setTimeout(r, PEEK_FILL));
		if (epoch !== transitionEpoch || !peekEl) return;
		peekFrom = Math.round(peekEl.getBoundingClientRect().left);
	}

	// 1. Подготовка и запуск появления нового экрана
	let approachAnim = isFast ? (motion?.fastApproach ?? fluent.fastApproach) : motion?.approach;
	if (approachAnim && peekFrom !== undefined && peekEl) {
		approachAnim = { ...approachAnim, keyframes: [{ transform: `translateX(${peekFrom}px)` }, { transform: 'none' }] };
		currentPeekAnim?.cancel();
		currentPeekAnim = play(peekEl, approachAnim, 'forwards');
	}
	if (approachAnim) {
		const incomingRect = incomingScreen.getBoundingClientRect();
		const visibleTop = Math.max(0, incomingRect.top);
		const winHeight = typeof window !== 'undefined' ? window.innerHeight : 800;
		const visibleHeight = Math.max(100, winHeight - visibleTop);
		const originY = Math.round(visibleHeight * 0.4);

		// position: relative уже поставил holdIncoming и снимет его в конце перехода
		incomingScreen.style.zIndex = '30';
		incomingScreen.style.minHeight = `${visibleHeight}px`;
		incomingScreen.style.transformOrigin = `50% ${originY}px`;
		incomingScreen.style.willChange = 'transform, opacity';

		let keyframes: Keyframe[] = approachAnim.keyframes.map((kf) => ({ ...kf }));
		if (!isFast && hadHoldBlur && peekFrom === undefined) {
			keyframes = keyframes.map((kf, i, arr) => {
				const progress = i / (arr.length - 1);
				const blur = Math.round(14 * (1 - progress));
				return { ...kf, filter: `blur(${blur}px)` };
			});
		}

		const anim: Anim = {
			keyframes,
			duration: approachAnim.duration,
			easing: approachAnim.easing
		};

		currentIncomingAnim = playClipped(incomingScreen, anim, 'forwards');
		// Сбрасывает и cleanup: отклонённый позже `finished` затёр бы стили, которые экрану выставил следующий переход
		restoreIncoming = () => {
			restoreIncoming = null;
			for (const p of ['z-index', 'min-height', 'transform-origin', 'will-change', 'filter']) incomingScreen.style.removeProperty(p);
		};
		if (currentIncomingAnim) promises.push(currentIncomingAnim.finished.then(() => restoreIncoming?.(), () => {}));
	}

	// Делаем входящий экран видимым: он уже начал анимацию с 0-го кадра, исключая вспышку
	incomingHidden = false;
	const parentLayer = incomingScreen.closest('[data-layer]') as HTMLElement | null;
	if (parentLayer) {
		parentLayer.style.visibility = 'visible';
	}
	incomingScreen.style.visibility = 'visible';

	// 2. Анимация ухода старого экрана (одновременно с появлением нового)
	if (outgoingScreen) {
		if (isFast) {
			const fastDepartAnim = motion?.fastDepart ?? fluent.fastDepart;
			if (fastDepartAnim) {
				currentRecedeAnim?.cancel();
				currentRecedeAnim = undefined;

				currentDepartAnim = play(outgoingScreen, fastDepartAnim, 'forwards');
				if (currentDepartAnim) promises.push(currentDepartAnim.finished.catch(() => {}));
			}
		} else if (motion?.depart) {
			try {
				currentRecedeAnim?.commitStyles?.();
				currentWaitAnim?.commitStyles?.();
			} catch {}
			currentRecedeAnim?.cancel();
			currentWaitAnim?.cancel();

			currentDepartAnim = play(outgoingScreen, motion.depart, 'forwards');
			if (currentDepartAnim) promises.push(currentDepartAnim.finished.catch(() => {}));
		}
	}

	await Promise.all(promises);
	if (epoch !== transitionEpoch) return;

	// Завершение перехода
	cleanup(true);
}

/**
 * Отмена перехода при нажатии «Назад» до завершения. `stay` — новая страница остаётся (сбой сети): в конце окно
 * прокрутится на неё. Иначе её уводит закрытие, и сдвиг снимается сразу: `leavePage` ставит её на место сам
 */
export function abortTransition(stay = false) {
	if (!active || !outgoingScreen) return;

	const epoch = ++transitionEpoch;
	clearTimers();
	if (!stay) releaseIncoming();
	// Возврат начинается с того вида, до которого старый экран успел уйти, а не со скачка на место
	try {
		currentRecedeAnim?.commitStyles?.();
		currentWaitAnim?.commitStyles?.();
		currentBreatheAnim?.commitStyles?.();
	} catch {}
	currentBreatheAnim?.cancel();
	currentRecedeAnim?.cancel();
	currentWaitAnim?.cancel();
	currentDepartAnim?.cancel();
	currentIncomingAnim?.cancel();
	stopProgress();

	if (!receded) {
		cleanup();
		return;
	}

	// Панель ожидания уезжает обратно за край
	const peekBack = currentPeekAnim;
	if (peekBack) peekBack.reverse();

	// Возврат к нормальному виду старого экрана
	const anim = outgoingScreen.animate([
		{ transform: 'none', opacity: 1, filter: 'none' }
	], {
		duration: 250,
		easing: 'cubic-bezier(0.165, 0.84, 0.44, 1)'
	});
	currentReturnAnim = anim;

	Promise.allSettled([anim.finished, peekBack?.finished]).finally(() => {
		if (epoch !== transitionEpoch) return;
		anim.cancel();
		cleanup();
	});
}

function cleanup(hideOutgoing = false) {
	transitionEpoch++;
	clearTimers();
	currentRecedeAnim?.cancel();
	currentRecedeAnim = undefined;

	currentWaitAnim?.cancel();
	currentWaitAnim = undefined;

	currentBreatheAnim?.cancel();
	currentBreatheAnim = undefined;

	currentDepartAnim?.cancel();
	currentDepartAnim = undefined;

	currentIncomingAnim?.cancel();
	currentIncomingAnim = undefined;
	restoreIncoming?.();

	currentReturnAnim?.cancel();
	currentReturnAnim = undefined;

	stopProgress();
	currentPeekAnim?.cancel();
	currentPeekAnim = undefined;
	peeking = false;
	progress = 0;

	if (outgoingScreen) {
		if (hideOutgoing) {
			const parentLayer = outgoingScreen.closest('[data-layer]') as HTMLElement | null;
			parentLayer?.toggleAttribute('data-hidden', true);
		}
		outgoingScreen.style.removeProperty('filter');
		outgoingScreen.style.removeProperty('transform');
		outgoingScreen.style.removeProperty('opacity');
	}
	restoreOutgoing?.();
	restoreOutgoing = null;
	shield = null;
	unblockScroll?.();
	unblockScroll = null;

	// Новая страница остаётся: старая уже скрыта (или скроется в этом же сбросе), окно переходит на верх новой
	const land = hideOutgoing || heldScreen !== null;
	releaseIncoming();
	if (land && typeof window !== 'undefined') window.scrollTo?.({ top: 0, left: 0, behavior: 'instant' });

	if (typeof document !== 'undefined') {
		document.documentElement.removeAttribute('data-transitioning');
		// Видео стартуют кадром позже, чтобы не совпасть с монтированием комментариев
		nextPaint().then(resumeLazyVideos);
	}
	outgoingScreen = null;
	active = false;
	slow = false;
	receded = false;
	incomingHidden = true;
	outgoingId = null;
	incomingId = null;
	currentOrigin = null;
	hadHoldBlur = false;
}

export const pageTransition = {
	get active() {
		return active;
	},
	get slow() {
		return slow;
	},
	get outgoingId() {
		return outgoingId;
	},
	get incomingId() {
		return incomingId;
	},
	get incomingHidden() {
		return incomingHidden;
	},
	/** Панель будущей страницы выдвинута (тема задала `peek`): layout рисует её вместо спиннера */
	get peeking() {
		return peeking;
	},
	/** Расчётный прогресс ожидания для панели, 0…1; 1 — страница готова и сейчас выедет */
	get progress() {
		return progress;
	},
	/** Где layout держит перехватчик кликов поверх старого экрана (`null` — перехода нет) */
	get shield() {
		return shield;
	},
	isOutgoing(id: string) {
		return active && outgoingId === id;
	},
	isIncoming(id: string) {
		return active && incomingId === id;
	}
};
