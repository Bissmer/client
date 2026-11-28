import type { Attachment } from 'svelte/attachments';
import { createTension } from './haptics';
import { reducedMotion } from './motion';
import { gesturesAllowed } from './swipe';
import { getCurrentDevice } from './themes/types';

/*
 * Обновление жестом: от самого верха страницы палец тянет вниз, и отпускание за порогом обновляет содержимое. Работает на
 * любом сенсорном экране. Что обновлять, говорит страница (`pullRefresh`), как это выглядит — тема (`providePuller`):
 * модуль ведёт только сдвиг. Тема сама решает, двигать ли страницу или, например, вытаскивать таблетку (`PullPill.svelte`).
 * Вертикальный жест браузер забирает себе в прокрутку, поэтому здесь не pointer-события, как в `swipe.ts`, а touch:
 * их движение можно отменить, пока прокрутка не началась. Горизонтальные свайпы при этом идут своим путём.
 */

export interface Puller {
	/**
	 * Взять жест пальцем: сдвиг, с которого он продолжится (0 в покое, текущий — посреди доезда),
	 * или `undefined`, если тема занята (открыта боковая панель, идёт загрузка).
	 * `surface` — узел обновляемого экрана; без него обновление начато не пальцем (`refreshWithIndicator`)
	 */
	grab: (surface?: HTMLElement) => number | undefined;
	/** Палец ведёт: сдвиг `y` px (сопротивление уже учтено), `armed` — отпускание обновит */
	drag: (y: number, armed: boolean) => void;
	/** Отпустили за порогом: встать на место загрузки и ждать */
	hold: () => void;
	/** Закрыть: отпустили до порога, жест отменён или обновление закончилось */
	close: () => void;
}

let puller: Puller | undefined;

/** Тема сообщает, как рисовать обновление. Возвращает отписку */
export function providePuller(p: Puller) {
	puller = p;
	return () => {
		if (puller === p) puller = undefined;
	};
}

/** Сдвиг страницы, после которого отпускание обновляет */
export const THRESHOLD = 72;
/** Ход пальца, после которого понятно, что это жест, а не касание */
const SLOP = 10;
/** Сдвиг, к которому страница стремится, но не доходит: тянется туго */
const MAX = 260;
/** Загрузка не мелькает: щель с ней держится не меньше этого, мс */
const MIN_LOADING = 600;

/** Сдвиг страницы при ходе пальца `d`: сначала чуть медленнее пальца, дальше всё туже */
export const resist = (d: number) => MAX * (1 - 1 / (1 + (0.7 * Math.max(0, d)) / MAX));
/** Ход пальца, которому соответствует сдвиг `y`: жест подхватывает страницу посреди доезда без рывка */
export const unresist = (y: number) => (MAX / 0.7) * (1 / (1 - Math.min(y, MAX - 1) / MAX) - 1);

/** Длительность доезда сдвига после отпускания, мс */
const DURATION = 380;
const easeOut = (t: number) => 1 - (1 - t) ** 3;

/**
 * Сдвиг для темы: под пальцем ставится сразу (`set`), после отпускания доезжает плавно (`to`).
 * `render` получает новое положение и прежнее
 */
export function pullTween(render: (y: number, previous: number) => void) {
	let y = 0;
	let frame = 0;
	function apply(next: number) {
		const previous = y;
		y = next;
		render(y, previous);
	}
	function stop() {
		cancelAnimationFrame(frame);
		frame = 0;
	}
	return {
		get y() {
			return y;
		},
		set(next: number) {
			stop();
			apply(next);
		},
		to(target: number) {
			stop();
			const from = y;
			if (reducedMotion() || from === target) return apply(target);
			const start = performance.now();
			const step = (now: number) => {
				const t = Math.min(1, Math.max(0, (now - start) / DURATION));
				apply(from + (target - from) * easeOut(t));
				frame = t < 1 ? requestAnimationFrame(step) : 0;
			};
			frame = requestAnimationFrame(step);
		},
		/** Бросить доезд и забыть положение, ничего не рисуя: тему убирают */
		reset() {
			stop();
			y = 0;
		}
	};
}

/**
 * Принадлежит ли касание прокрутке внутри страницы (список, панель, меню): она не у своего верха, и палец вниз должен
 * вернуть её, или она держит жест у себя (`overscroll-behavior`). Иначе жест достаётся странице, как у браузера
 */
export function scrollKeepsGesture(el: Element | null | undefined): boolean {
	for (let n = el; n && n !== document.body && n !== document.documentElement; n = n.parentElement) {
		if (n.scrollHeight <= n.clientHeight + 1) continue;
		const style = getComputedStyle(n);
		if (!/auto|scroll/.test(style.overflowY)) continue;
		if (n.scrollTop > 0 || style.overscrollBehaviorY !== 'auto') return true;
	}
	return false;
}

/**
 * На широком экране рядом со страницей стоят шапка, боковые колонки и выпадающие панели: касание по ним не обновляет.
 * Своими считаются сам экран и то, внутри чего он лежит (пустое место вокруг и под ним). На смартфоне колонок нет,
 * а тянуть можно и за панели экрана
 */
const onPage = (surface: Element, el: Element) => getCurrentDevice() === 'mobile' || surface.contains(el) || el.contains(surface);

/** Тема показывает загрузку, пока идёт обновление */
function holdWhile(p: Puller, refresh: () => Promise<unknown>) {
	p.hold();
	const wait = new Promise((done) => setTimeout(done, MIN_LOADING));
	return Promise.all([refresh().catch(() => {}), wait]).then(() => p.close());
}

/**
 * Обновить без жеста (повторным нажатием на вкладку), с той же загрузкой, что после него.
 * Если тема жест не рисует или уже занята, обновление идёт молча
 */
export function refreshWithIndicator(refresh: () => Promise<unknown>): Promise<unknown> {
	const p = puller;
	if (!p || !gesturesAllowed() || p.grab() === undefined) return refresh();
	return holdWhile(p, refresh);
}

export interface PullRefreshOptions {
	/** Можно ли сейчас обновлять: страница на экране и поверх нет окон */
	enabled: () => boolean;
	/** Обновить. Загрузка видна, пока промис не выполнится */
	refresh: () => Promise<unknown>;
}

export function pullRefresh(options: PullRefreshOptions): Attachment<HTMLElement> {
	return (node) => {
		let p: Puller | undefined;
		let start: { x: number; y: number; id: number } | undefined;
		// Узел, которого коснулся палец: touch-события идут ему до самого отпускания. Если лента пересоздала посты, он уже
		// вне страницы и до `node` они не всплывают, поэтому жест слушает их на нём самом
		let target: EventTarget | null = null;
		let pulling = false;
		let armed = false;
		let busy = false;
		let y = 0;
		let frame = 0;
		const tension = createTension('click');

		const touch = (e: TouchEvent) => start && [...e.touches].find((t) => t.identifier === start!.id);

		function render() {
			frame = 0;
			if (pulling) p?.drag(y, armed);
		}

		function listen(on: boolean) {
			const method = on ? 'addEventListener' : 'removeEventListener';
			target?.[method]('touchmove', onMove as EventListener, { passive: false });
			target?.[method]('touchend', onEnd as EventListener);
			target?.[method]('touchcancel', onEnd as EventListener);
			if (!on) target = null;
		}

		function finish(go: boolean) {
			cancelAnimationFrame(frame);
			frame = 0;
			start = undefined;
			listen(false);
			if (!pulling) return;
			pulling = armed = false;
			tension.reset();
			const d = p!;
			if (!go) return d.close();
			busy = true;
			holdWhile(d, options.refresh).then(() => (busy = false));
		}

		function onStart(e: TouchEvent) {
			// Второй палец — это щипок, а не обновление. Касание при живом жесте значит, что отпускание потерялось: жест закрывается
			if (start) return finish(false);
			const t = e.touches[0];
			p = puller;
			const el = e.target instanceof Element ? e.target : (e.target as Node | null)?.parentElement;
			if (
				e.touches.length > 1 ||
				busy ||
				scrollY > 1 ||
				// Увеличенную щипком страницу палец двигает внутри окна
				(window.visualViewport?.scale ?? 1) > 1.01 ||
				!p ||
				!gesturesAllowed() ||
				!options.enabled() ||
				el?.closest('.mobile-bar, [role="dialog"], dialog, input, textarea, select, [contenteditable]') ||
				(el && (!onPage(node, el) || scrollKeepsGesture(el))) ||
				p.grab(node) === undefined
			)
				return;
			start = { x: t.clientX, y: t.clientY, id: t.identifier };
			target = e.target;
			listen(true);
		}

		function onMove(e: TouchEvent) {
			const t = touch(e);
			if (!start || !t) return;
			// Браузер уже ведёт прокрутку. Свой сдвиг поверх неё ускорил бы страницу при развороте пальца.
			if (!e.cancelable) return finish(false);
			const dx = t.clientX - start.x;
			const dy = t.clientY - start.y;
			if (!pulling) {
				if (Math.abs(dx) < SLOP && Math.abs(dy) < SLOP) {
					// Браузер начинает свою пружину раньше нашего порога, и потом её уже не отменить: движение вниз придерживаем сразу.
					// Свайпу лент это не мешает, он ведётся pointer-событиями
					if (dy > 0) e.preventDefault();
					return;
				}
				// Вверх — прокрутка, вбок — свайп лент: жест не наш
				const from = dy > Math.abs(dx) && scrollY <= 1 ? p!.grab(node) : undefined;
				if (from === undefined) return finish(false);
				pulling = true;
				// Страница трогается с места захвата, а не прыгает на величину порога; посреди доезда — с того места, где она сейчас
				start.y = t.clientY - unresist(from);
			}
			e.preventDefault();
			y = resist(t.clientY - start.y);
			armed = tension.move(y, THRESHOLD);
			frame ||= requestAnimationFrame(render);
		}

		function onEnd(e: TouchEvent) {
			if (!start || [...e.changedTouches].every((t) => t.identifier !== start!.id)) return;
			// Последний кадр пальца ещё не нарисован: рисуем его сейчас, а запланированный отменяем. Иначе он придёт после
			// отпускания и снова поставит тему под палец, прервав её доезд
			if (frame) {
				cancelAnimationFrame(frame);
				render();
			}
			finish(e.type === 'touchend' && armed);
		}

		// Браузер должен дождаться установки отменяемого touchmove на элемент под пальцем. Неотменяемый touchstart заставляет
		// его ждать главный поток на каждом касании, а жест начинается только у верха страницы: там слушатель и держим
		let listening = false;
		const sync = () => {
			if (listening === scrollY <= 1) return;
			listening = !listening;
			if (listening) window.addEventListener('touchstart', onStart, { passive: false });
			else window.removeEventListener('touchstart', onStart);
		};
		sync();
		window.addEventListener('scroll', sync, { passive: true });
		return () => {
			finish(false);
			window.removeEventListener('scroll', sync);
			window.removeEventListener('touchstart', onStart);
		};
	};
}
