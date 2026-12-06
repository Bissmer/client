/*
 * Заставка из app.html: при первом входе логотип и размытая подложка приветствия, при повторных знак re:d,
 * который заполняется цветом. Здесь только управление ею, оформление лежит в app.html.
 * Подробнее: docs/architecture/splash.md.
 */

/** Сколько заставка показывается от начала загрузки страницы: за это время логотип успевает появиться */
const MIN_SHOW = 1300;

const splash = () => document.getElementById('splash');
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Через столько от начала загрузки страницы заставка предлагает не ждать */
const HINT_AFTER = 7500;

/** Заставка отключена: в нативной оболочке и установленном PWA есть системная (решает ранний скрипт app.html) */
export const splashDisabled = () => document.documentElement.dataset.splash === 'none';

/** Убрать заставку сразу, без растворения */
export const dropSplash = () => splash()?.remove();

/** Минимальное время показа прошло */
export const introDone = () => wait(MIN_SHOW - performance.now());

/**
 * Держит заставку, пока не выполнится ready. Если загрузка затянулась, показывает подсказку
 * с кнопкой «Пропустить»: она отпускает заставку, не дожидаясь ready.
 */
export async function holdSplash(ready: Promise<unknown>) {
	const hint = splash()?.querySelector<HTMLElement>('.splash-hint');
	if (!hint) return ready;
	const timer = setTimeout(() => hint.setAttribute('data-show', ''), HINT_AFTER - performance.now());
	const skipped = new Promise((resolve) => hint.querySelector('button')?.addEventListener('click', resolve, { once: true }));
	await Promise.race([ready, skipped]);
	clearTimeout(timer);
	hint.removeAttribute('data-show');
}

/**
 * Дождаться, пока точки логотипа закончат очередной цикл парения: двигать логотип посреди движения нельзя,
 * он дёрнется. Без анимации (уменьшить движение) ждать нечего.
 */
export function dotsAtRest(): Promise<void> {
	const dot = splash()?.querySelector('.dot');
	if (!dot || matchMedia('(prefers-reduced-motion: reduce)').matches) return Promise.resolve();
	return new Promise((resolve) => {
		const done = () => {
			clearTimeout(timer);
			dot.removeEventListener('animationiteration', done);
			resolve();
		};
		const timer = setTimeout(done, 1800);
		dot.addEventListener('animationiteration', done);
	});
}

/** Перевести заставку в приветствие: логотип уезжает наверх, фон размывается */
export const showWelcomeBackdrop = () => splash()?.setAttribute('data-state', 'welcome');

/**
 * Знак повторного входа доигрывает заполнение, если приложение загрузилось раньше: уходить недокрашенным нельзя,
 * а ждать полную длительность незачем — остаток сжимается до FILL_FINISH. У первого входа знак скрыт, анимаций нет.
 */
const FILL_FINISH = 300;
async function fillDone(el: HTMLElement) {
	const runs = el.querySelector('.splash-mark')?.getAnimations({ subtree: true })
		.filter((run) => run.effect?.getTiming().iterations !== Infinity) ?? [];
	const left = Math.max(0, ...runs.map((run) => {
		const timing = run.effect!.getComputedTiming();
		return Number(timing.endTime) - Number(timing.localTime ?? 0);
	}));
	if (!left) return;
	// Окно заливки и знак внутри него едут навстречу друг другу: скорость у всех одна
	runs.forEach((run) => run.updatePlaybackRate(Math.max(1, left / FILL_FINISH)));
	// В фоновой вкладке анимации стоят: не ждём их дольше, чем при обычном ускорении
	await Promise.race([Promise.all(runs.map((run) => run.finished.catch(() => {}))), wait(FILL_FINISH + 200)]);
}

/** Убрать заставку: дождаться заполнения знака, растворить и удалить из DOM */
export async function hideSplash() {
	const el = splash();
	if (!el) return;
	await fillDone(el);
	el.setAttribute('data-leaving', '');
	await wait(700);
	el.remove();
}
