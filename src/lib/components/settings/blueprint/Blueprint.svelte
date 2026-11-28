<script lang="ts" module>
	// Последний открытый элемент: общий вход в редактор возвращает к нему (до перезагрузки)
	let lastId: string | undefined;
</script>

<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';
	import type { Attachment } from 'svelte/attachments';
	import { on } from 'svelte/events';
	import { MediaQuery } from 'svelte/reactivity';
	import { fade, fly, slide } from 'svelte/transition';
	import { currentUser } from '$lib/api/currentUser.svelte';
	import { badges } from '$lib/badges.svelte';
	import { createTension, haptics } from '$lib/haptics';
	import { reducedMotion } from '$lib/motion';
	import { endPreview, preview } from '$lib/storage/persisted.svelte';
	import { remarks } from '$lib/storage/remarks.svelte';
	import { DISTANCE, gesturesAllowed, glide as springTo, rubber, settle, swipe, translate, type Glide } from '$lib/swipe';
	import ThemeLoader from '$lib/themes/ThemeLoader.svelte';
	import { hasTouchInput, type SettingValue } from '$lib/themes/types';
	import SettingsIcon from '../SettingsIcon.svelte';
	import { sliderReady } from '../SettingsSlider.svelte';
	import SettingsSwitch from '../SettingsSwitch.svelte';
	import type { DeclarativeFieldEntry } from '../settingsConfig';
	import { clampToBox, fitBox, MAX_ZOOM, MIN_ZOOM, zoomAt, type Camera } from './camera';
	import { BLUEPRINTS, blueprintGroups, hasCallout, shortTitle, variantOf, type BlueprintId, type CalloutSide } from './config';
	import { SAMPLE_REMARK, SAMPLE_REMARK_USER, sampleComments, samplePost } from './sample';

	/*
	 * Визуальный редактор настроек («блюпринт»): в центре живой образец элемента из активной темы, вокруг карточки
	 * настроек, от каждой линия к части образца, которую она меняет. На широком экране это холст, который двигается мышью,
	 * колесом, тачпадом и пальцами; на узком — образец сверху и лист карточек снизу, который листается вбок.
	 * Наведение на вариант показывает его на образце без сохранения, «Как было» на время нажатия возвращает значения
	 * до редактора; изменения можно отменить. Элементы (`ids`: шапка, пост, комментарии…) переключаются вкладками в панели
	 * (на телефоне — рядом вкладок под ней и смахиванием образца), варианты элемента («В ленте», «В посте») — переключателем
	 * под вкладками. Значения «как было» и история правок общие для всех. Тактильный отклик — как в остальном приложении:
	 * тик на выборе и смене элемента, натяжение и щелчок у свайпа, мягкий отклик у отмены
	 */
	let {
		ids,
		id,
		entries,
		focus,
		onclose
	}: { ids: BlueprintId[]; id?: BlueprintId; entries: DeclarativeFieldEntry[]; focus?: string; onclose: () => void } = $props();

	type Side = CalloutSide;
	type Rect = { x: number; y: number; w: number; h: number };
	type Step = { id: BlueprintId; label: string; items: { entry: DeclarativeFieldEntry; prev: SettingValue }[] };

	const SIDES: Side[] = ['left', 'right', 'top', 'bottom'];
	const vertical = (side: Side) => side === 'top' || side === 'bottom';
	const SLOP = 4;
	const GRID = 24;
	// Каналы предпросмотра: наведение на вариант, сравнение с тем, что было до редактора, палитра образца, данные образца
	const HOVER = 'blueprint:hover';
	const COMPARE = 'blueprint:compare';
	const PALETTE = 'blueprint:palette';
	const SAMPLE = 'blueprint:sample';

	const narrowQuery = new MediaQuery('max-width: 719px');
	let narrow = $derived(narrowQuery.current);
	// Вкладки элементов в панели не помещаются между «Готово» и инструментами: на среднем окне вместо них выпадающий список
	const compactQuery = new MediaQuery('max-width: 1023px');

	const start = untrack(() => [id, lastId].find((each) => each && ids.includes(each as BlueprintId)) as BlueprintId | undefined) ?? untrack(() => ids[0]);
	let current = $state(start);
	lastId = start;
	let config = $derived(BLUEPRINTS[current]);
	// Вкладки: варианты одного элемента идут одной вкладкой, она помнит, какой вариант открывали последним
	let groups = $derived(blueprintGroups(ids));
	let group = $derived(groups.find((each) => each.ids.includes(current)) ?? groups[0]);
	const lastVariant = new Map<string, BlueprintId>([[BLUEPRINTS[start].title, start]]);
	// Высота панели над холстом: варианты элемента висят под ней и тоже закрывают холст
	let bar = $derived(group.ids.length > 1 ? 96 : 56);
	let byKey = $derived(new Map(entries.map((entry) => [entry.field.key, entry])));
	let liveCards = $derived(
		config.callouts.flatMap((callout) => {
			const entry = byKey.get(callout.key);
			return entry ? [{ ...callout, entry }] : [];
		})
	);
	// Пока вариант показывается наведением, набор карточек не меняется: иначе зависимая карточка появлялась бы под курсором
	let frozen = $state.raw<typeof liveCards>();
	let cards = $derived(frozen ?? liveCards);
	let indexOf = $derived(new Map(cards.map((card, i) => [card.key, i + 1])));
	const touch = hasTouchInput();

	// Вид образца: свой комментарий (если вошли), длинные имена, палитра (показывается всему приложению до закрытия редактора)
	let own = $state(true);
	let longNames = $state(false);
	let samplePalette = $state<string>();
	let comments = $derived(sampleComments(currentUser.value, badges.plusSample, { own, longNames }));
	let post = $derived(samplePost({ longNames }));
	let paletteEntry = $derived(byKey.get('palette'));
	let palettes = $derived(paletteEntry?.field.type === 'radio' ? paletteEntry.field.options.filter((option) => option.value !== 'auto') : []);

	// Значения до редактора по всем элементам: к ним возвращает кнопка «Как было»
	const initial = new Map(
		untrack(() => entries.filter((entry) => ids.some((each) => hasCallout(each, entry.field.key))).map((entry) => [entry.field.key, entry.getValue()]))
	);

	let root = $state<HTMLElement>();
	let viewport = $state<HTMLElement>();
	let stage = $state<HTMLElement>();
	let subject = $state<HTMLElement>();
	let sheet = $state<HTMLElement>();

	let cam = $state<Camera>({ x: 0, y: 0, k: 1 });
	let ready = $state(false);
	// Пользователь сам двигал холст: при смене размеров окна больше не вписываем всё заново
	let moved = $state(false);
	let dragging = $state(false);

	let frameW = $state(0);
	// Узкий экран: видимая часть образца (он прокручивается, если длиннее места над листом); обводки за ней не рисуем
	let sampleArea = $state<Rect>({ x: 0, y: 0, w: 0, h: 0 });
	let subjectBox = $state<Rect>({ x: 0, y: 0, w: 0, h: 0 });
	let cardBoxes = $state<Record<string, Rect>>({});
	let anchors = $state<{ keys: string[]; box: Rect }[]>([]);
	// Части без карточки (настройки нет у темы или она скрыта) не обводим
	// Мелкие идут последними: их область нажатия лежит поверх соседней крупной (значок Плюса рядом с заметкой)
	let shownAnchors = $derived(
		anchors.filter((anchor) => anchor.keys.some((key) => indexOf.has(key))).sort((a, b) => b.box.w * b.box.h - a.box.w * a.box.h)
	);

	let hovered = $state<string[]>([]);
	// Карточка, с которой работают: образец разыгрывает сценарий её настройки (прокрутка, жест). На телефоне — карточка в центре листа,
	// на холсте — последняя, на которую навели или перешли фокусом: уход мыши к образцу сценарий не обрывает
	let picked = $state<string>();
	let active = $state(0);
	let scene = $derived(narrow ? cards[active]?.key : picked);
	let menuOpen = $state(false);
	let pickerOpen = $state(false);
	let comparing = $state(false);
	let flash = $state<{ key: string; n: number }>();
	let pulse = $state<{ key: string; n: number }>();

	let history = $state.raw<Step[]>([]);
	let toast = $state<{ label: string; n: number }>();
	let toastTimer = 0;

	const boxesOf = (key: string) => anchors.filter((anchor) => anchor.keys.includes(key)).map((anchor) => anchor.box);

	/** Часть образца, к которой ведёт выноска: из нескольких (лайк и дизлайк) — ближняя к стороне карточки */
	function targetOf(key: string, side: Side): Rect | undefined {
		const boxes = boxesOf(key);
		if (!boxes.length) return undefined;
		const closer: Record<Side, (a: Rect, b: Rect) => boolean> = {
			left: (a, b) => a.x < b.x,
			right: (a, b) => a.x + a.w > b.x + b.w,
			top: (a, b) => a.y < b.y,
			bottom: (a, b) => a.y + a.h > b.y + b.h
		};
		return boxes.reduce((best, box) => (closer[side](box, best) ? box : best));
	}

	// --- Замеры: на холсте в координатах сцены (масштаб 1), на узком экране — относительно окна редактора ---

	let frame = 0;
	let focused = false;
	const schedule = () => (frame ||= requestAnimationFrame(measure));

	function measure() {
		frame = 0;
		const base = narrow ? root : stage;
		if (!base || !subject) return;
		const s = base.getBoundingClientRect();
		// Фактический масштаб на экране: состояние камеры могло обновиться, а стиль ещё нет
		const k = narrow ? 1 : s.width / (base.offsetWidth || 1) || 1;
		const rel = (r: DOMRect): Rect => ({ x: (r.left - s.left) / k, y: (r.top - s.top) / k, w: r.width / k, h: r.height / k });
		frameW = base.clientWidth;
		const area = narrow && base.querySelector('.bp-narrow__sample');
		if (area) sampleArea = rel(area.getBoundingClientRect());
		subjectBox = rel(subject.getBoundingClientRect());
		cardBoxes = Object.fromEntries(
			[...base.querySelectorAll<HTMLElement>('.bp-card')].map((el) => [el.dataset.key, rel(el.getBoundingClientRect())])
		);
		// Скрытые части (панель, которой на этом виде нет) без размеров: к ним не ведём
		anchors = [...subject.querySelectorAll<HTMLElement>('[data-blueprint]')]
			.map((el) => ({ keys: (el.dataset.blueprint ?? '').split(' '), box: rel(el.getBoundingClientRect()) }))
			.filter((anchor) => anchor.box.w > 0 || anchor.box.h > 0);
		if (!subjectBox.w) return;
		if (!narrow && !moved) cam = fitted();
		ready = true;
		// Пришли из обычной страницы по «Показать на образце»: один раз ведём к этой настройке
		if (focus && !focused && anchors.length) {
			focused = true;
			const key = focus;
			requestAnimationFrame(() => reveal(key));
		}
	}

	// Образец перестраивается от настроек (и при загрузке темы), карточки меняют высоту, лист и образец прокручиваются:
	// перемеряем на следующем кадре. Подписка только на образец, карточки и размеры, не на свои линии, иначе замер сам себя запускал бы
	const observe: Attachment<HTMLElement> = (node) => {
		const resize = new ResizeObserver(schedule);
		resize.observe(node);
		for (const el of node.querySelectorAll('.bp-col, .bp-band, .bp-sheet, .bp-subject')) resize.observe(el);
		const mutations = new MutationObserver(schedule);
		const target = node.querySelector('.bp-subject');
		if (target) mutations.observe(target, { childList: true, subtree: true, characterData: true, attributeFilter: ['class', 'data-blueprint', 'style'] });
		// Въезд нового элемента и проявление сдвигают образец: перемеряем и по их концу
		const offEnd = on(node, 'transitionend', schedule);
		const offAnimation = on(node, 'animationend', schedule);
		const offScroll = on(node, 'scroll', schedule, { capture: true });
		schedule();
		return () => {
			resize.disconnect();
			mutations.disconnect();
			offEnd();
			offAnimation();
			offScroll();
			cancelAnimationFrame(frame);
			frame = 0;
		};
	};

	// Окно плавно расширяется при открытии: пока холст не трогали, камера едет вместе с ним
	const followSize: Attachment<HTMLElement> = (node) => {
		const resize = new ResizeObserver(() => {
			if (!moved && ready) cam = fitted();
		});
		resize.observe(node);
		return () => resize.disconnect();
	};

	function union(boxes: Rect[]): Rect {
		const x = Math.min(...boxes.map((b) => b.x));
		const y = Math.min(...boxes.map((b) => b.y));
		return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y };
	}

	const contentBox = () => union([subjectBox, ...Object.values(cardBoxes)]);

	/** Камера, при которой прямоугольник сцены целиком виден под панелью */
	function framing(box: Rect, pad: number, maxZoom = 1): Camera {
		const w = viewport?.clientWidth ?? 0;
		const h = (viewport?.clientHeight ?? 0) - bar;
		const next = fitBox(box, w, h, pad, maxZoom);
		return { ...next, y: next.y + bar };
	}

	const fitted = () => framing(contentBox(), 40);

	// --- Движение камеры ---

	let glide = 0;
	let zoomFrame = 0;
	function stopGlide() {
		cancelAnimationFrame(glide);
		cancelAnimationFrame(zoomFrame);
		glide = zoomFrame = 0;
		zoomTarget = 0;
	}

	// Плавный зум колесом мыши: щелчки копят целевой масштаб, камера догоняет его с затуханием
	let zoomTarget = 0;
	let zoomPoint = { x: 0, y: 0 };
	function smoothZoom(factor: number, point: { x: number; y: number }) {
		cancelAnimationFrame(glide);
		glide = 0;
		zoomTarget = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, (zoomTarget || cam.k) * factor));
		zoomPoint = point;
		if (reducedMotion()) {
			cam = bounded(zoomAt(cam, zoomTarget, point.x, point.y));
			zoomTarget = 0;
			return;
		}
		if (zoomFrame) return;
		let last = performance.now();
		const step = (now: number) => {
			const dt = Math.min(40, now - last);
			last = now;
			const k = cam.k + (zoomTarget - cam.k) * (1 - 0.7 ** (dt / 16));
			const done = Math.abs(zoomTarget - k) / zoomTarget < 0.002;
			cam = bounded(zoomAt(cam, done ? zoomTarget : k, zoomPoint.x, zoomPoint.y));
			if (done) zoomTarget = zoomFrame = 0;
			else zoomFrame = requestAnimationFrame(step);
		};
		zoomFrame = requestAnimationFrame(step);
	}

	/** Камера в границах холста: от образца с карточками на экране всегда остаётся заметная часть, далеко не улететь */
	function bounded(next: Camera): Camera {
		if (!viewport || !subjectBox.w) return next;
		const w = viewport.clientWidth;
		const h = viewport.clientHeight;
		return clampToBox(next, contentBox(), w, h, Math.min(160, w / 3, h / 3));
	}

	const pan = (dx: number, dy: number) => (cam = bounded({ ...cam, x: cam.x + dx, y: cam.y + dy }));

	/** Плавный перелёт камеры (кнопки масштаба, «вписать», переход к карточке) */
	function flyTo(target: Camera, duration = 420) {
		stopGlide();
		target = bounded(target);
		if (reducedMotion()) {
			cam = target;
			return;
		}
		const from = cam;
		const start = performance.now();
		const step = (now: number) => {
			const u = Math.min(1, (now - start) / duration);
			const e = 1 - (1 - u) ** 3;
			cam = { x: from.x + (target.x - from.x) * e, y: from.y + (target.y - from.y) * e, k: from.k + (target.k - from.k) * e };
			glide = u < 1 ? requestAnimationFrame(step) : 0;
		};
		glide = requestAnimationFrame(step);
	}

	function zoomBy(factor: number) {
		if (!viewport) return;
		moved = true;
		flyTo(zoomAt(cam, cam.k * factor, viewport.clientWidth / 2, (viewport.clientHeight + bar) / 2), 260);
	}

	function fitAll() {
		moved = false;
		flyTo(fitted());
	}

	/** Поставить прямоугольник сцены в центр экрана, не мельче `minZoom` */
	function centerOn(box: Rect, minZoom = 0.8) {
		if (!viewport) return;
		moved = true;
		const k = Math.max(cam.k, minZoom);
		const w = viewport.clientWidth;
		const h = viewport.clientHeight - bar;
		flyTo({ k, x: w / 2 - (box.x + box.w / 2) * k, y: bar + h / 2 - (box.y + box.h / 2) * k });
	}

	const bump = (state: { key: string; n: number } | undefined, key: string) => ({ key, n: (state?.n ?? 0) + 1 });

	/** К карточке: на холсте камера летит к ней, на узком экране лист прокручивается до неё */
	function showCard(keys: string[]) {
		const key = keys.find((k) => indexOf.has(k));
		if (!key) return;
		haptics.tick();
		pulse = bump(pulse, key);
		if (narrow) return scrollSheet(key);
		if (cardBoxes[key]) centerOn(cardBoxes[key]);
	}

	function showAnchor(key: string) {
		const card = cards.find((c) => c.key === key);
		const target = card && targetOf(key, card.side);
		if (target && !narrow) centerOn(target, 1);
		haptics.tick();
		flash = bump(flash, key);
	}

	/** Настройка целиком: часть образца и её карточка в одном кадре */
	function reveal(key: string) {
		const card = cards.find((c) => c.key === key);
		if (!card) return;
		flash = bump(flash, key);
		pulse = bump(pulse, key);
		if (narrow) return scrollSheet(key);
		const target = targetOf(key, card.side);
		if (!cardBoxes[key]) return;
		moved = true;
		flyTo(framing(union(target ? [target, cardBoxes[key]] : [cardBoxes[key]]), 48));
	}

	/** Клавиатурный фокус ушёл на карточку за краем холста: подвозим её, не меняя масштаб */
	function revealFocused(e: FocusEvent, key: string) {
		if (narrow || !viewport || !(e.target as Element).matches(':focus-visible')) return;
		const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
		const v = viewport.getBoundingClientRect();
		if (r.left >= v.left && r.right <= v.right && r.top >= v.top + bar && r.bottom <= v.bottom) return;
		centerOn(cardBoxes[key], cam.k);
	}

	// --- Переключение элементов ---

	/**
	 * Другой элемент: образец и карточки сменяются целиком (холст и лист пересоздаются), камера вписывает новый образец.
	 * Старые замеры сбрасываются сразу, иначе первый кадр провёл бы новые выноски к старым частям
	 */
	function switchTo(next: BlueprintId, { silent = false, from = 0 } = {}) {
		pickerOpen = false;
		if (next === current) return;
		if (!silent) haptics.tick();
		enter = from;
		lastVariant.set(BLUEPRINTS[next].title, next);
		endHover();
		menuOpen = false;
		hovered = [];
		picked = undefined;
		flash = pulse = undefined;
		anchors = [];
		cardBoxes = {};
		subjectBox = { x: 0, y: 0, w: 0, h: 0 };
		moved = false;
		active = 0;
		current = lastId = next;
	}

	function cycle(step: number) {
		const i = ids.indexOf(current);
		switchTo(ids[(i + step + ids.length) % ids.length], { from: Math.sign(step) });
	}

	function openGroup(each: { title: string; ids: BlueprintId[] }) {
		const next = lastVariant.get(each.title) ?? each.ids[0];
		switchTo(next, { from: Math.sign(ids.indexOf(next) - ids.indexOf(current)) });
	}

	// Выбранная вкладка в ряду на телефоне всегда видна: ряд прокручивается к ней
	// Высота ряда вкладок и вариантов под панелью на телефоне: на неё ниже опускается образец
	let navHeight = $derived(narrow ? (groups.length > 1 ? 44 : 0) + (group.ids.length > 1 ? 44 : 0) : 0);

	const intoView: Attachment<HTMLElement> = (node) => {
		node.scrollIntoView({ block: 'nearest', inline: 'center', behavior: reducedMotion() ? 'instant' : 'smooth' });
	};

	// --- Смахивание образца на телефоне: соседний элемент, как у свайпа лент ---

	let gestures = $derived(gesturesAllowed());
	// Сдвиг образца пальцем и сторона, откуда въезжает новый элемент (-1 слева, 1 справа, 0 — просто проявляется)
	let swipeX = $state(0);
	let enter = $state(0);
	let swipeWidth = $state(1);
	let swipeOffset = 0;
	let flight: Glide | undefined;
	const tension = createTension('click');
	const neighbor = (dir: number) => ids[ids.indexOf(current) + dir];

	const sampleSwipe = swipe({
		// Жест начинается только на образце: лист карточек листается сам
		start(e) {
			if (!narrow || ids.length < 2 || !root) return false;
			const r = root.getBoundingClientRect();
			const x = e.clientX - r.left;
			const y = e.clientY - r.top;
			return x >= sampleArea.x && x <= sampleArea.x + sampleArea.w && y >= sampleArea.y && y <= sampleArea.y + sampleArea.h;
		},
		begin() {
			flight?.stop();
			swipeWidth = Math.max(1, root?.clientWidth ?? 1);
			tension.reset();
			menuOpen = pickerOpen = false;
			return true;
		},
		move(x) {
			swipeOffset = x;
			// За первым и последним элементом соседа нет: образец тянется с сопротивлением и возвращается
			const has = !!neighbor(x > 0 ? -1 : 1);
			swipeX = has ? x : rubber(x, swipeWidth);
			tension.move(Math.abs(swipeX), swipeWidth * DISTANCE, has);
		},
		end(_x, v) {
			const dir = v === null ? 0 : settle(swipeOffset, v, swipeWidth);
			const target = dir ? neighbor(dir) : undefined;
			if (target && !tension.armed) haptics.tick();
			flight?.stop();
			flight = springTo(swipeX, target ? -dir * swipeWidth : 0, v ?? 0, (x) => (swipeX = x), () => {
				swipeX = 0;
				if (target) switchTo(target, { silent: true, from: dir });
			});
			return flight.finish;
		},
		destroy() {
			flight?.stop();
			swipeX = 0;
		}
	});

	// --- Лист карточек на узком экране ---

	// Лист прокручивается сам (к карточке нажатой части): карточки, мимо которых он едет, не щёлкают
	let autoScroll = 0;

	function scrollSheet(key: string) {
		const el = sheet?.querySelector<HTMLElement>(`.bp-card[data-key="${key}"]`);
		if (!sheet || !el) return;
		clearTimeout(autoScroll);
		autoScroll = window.setTimeout(() => (autoScroll = 0), reducedMotion() ? 0 : 700);
		sheet.scrollTo({ left: el.offsetLeft - (sheet.clientWidth - el.offsetWidth) / 2, behavior: reducedMotion() ? 'instant' : 'smooth' });
	}

	function onsheetscroll() {
		if (!sheet) return;
		moved = true;
		const center = sheet.scrollLeft + sheet.clientWidth / 2;
		const distances = [...sheet.children].map((el) => Math.abs((el as HTMLElement).offsetLeft + (el as HTMLElement).offsetWidth / 2 - center));
		const next = distances.indexOf(Math.min(...distances));
		if (next === active) return;
		active = next;
		// Карточка встала в центр листа: щелчок, как деление барабана
		if (!autoScroll) haptics.selectionChanged();
		// Длинный образец подкручивается к части новой карточки, чтобы линия вела к видимому
		const key = cards[next]?.key;
		const part = key && subject?.querySelector(`[data-blueprint~="${key}"]`);
		if (part) part.scrollIntoView({ block: 'nearest', behavior: reducedMotion() ? 'instant' : 'smooth' });
	}

	/** Линия от части образца к карточке в центре листа: вбок до края экрана, вниз вдоль края, в заголовок карточки */
	let sheetWire = $derived.by(() => {
		const item = cards[active];
		const card = item && cardBoxes[item.key];
		const box = item && boxesOf(item.key)[0];
		if (!narrow || !card || !box) return undefined;
		const left = box.x + box.w / 2 < frameW / 2;
		const gx = left ? 8 : frameW - 8;
		const ax = left ? box.x - 4 : box.x + box.w + 4;
		const ay = box.y + box.h / 2;
		const ex = left ? card.x : card.x + card.w;
		const ey = card.y + 20;
		return { d: `M${ax} ${ay}H${gx}V${ey}H${ex}`, ax, ay, ex, ey };
	});

	// --- Жесты холста: один указатель двигает холст, два пальца ещё и масштабируют ---

	const pointers = new Map<number, { x: number; y: number }>();
	let downAt = { x: 0, y: 0 };
	let velocity = { x: 0, y: 0 };
	let lastMove = 0;
	// Отпущенный после сдвига указатель не должен нажать то, над чем остановился
	let swallowClick = false;

	function local(e: { clientX: number; clientY: number }) {
		const r = viewport!.getBoundingClientRect();
		return { x: e.clientX - r.left, y: e.clientY - r.top };
	}

	function onpointerdown(e: PointerEvent) {
		if (!pointers.size) swallowClick = false;
		menuOpen = pickerOpen = false;
		if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 1) return;
		// Кнопки и переключатели карточек нажимаются как обычно; холст тянется за пустое место, образец и тело карточки
		if (e.button === 0 && (e.target as Element).closest('button, input, label, a')) return;
		stopGlide();
		const p = local(e);
		pointers.set(e.pointerId, p);
		if (pointers.size === 1) {
			downAt = p;
			velocity = { x: 0, y: 0 };
			lastMove = e.timeStamp;
		}
		if (e.button === 1) e.preventDefault();
	}

	function onpointermove(e: PointerEvent) {
		const prev = pointers.get(e.pointerId);
		if (!prev) return;
		const p = local(e);

		if (pointers.size === 1) {
			if (!dragging) {
				if (Math.hypot(p.x - downAt.x, p.y - downAt.y) < SLOP) return;
				startDrag(e);
			}
			const dt = Math.max(1, e.timeStamp - lastMove);
			velocity = { x: velocity.x * 0.4 + ((p.x - prev.x) / dt) * 0.6, y: velocity.y * 0.4 + ((p.y - prev.y) / dt) * 0.6 };
			lastMove = e.timeStamp;
			pan(p.x - prev.x, p.y - prev.y);
		} else {
			const other = [...pointers].find(([pid]) => pid !== e.pointerId)?.[1];
			if (!other) return;
			if (!dragging) startDrag(e);
			const mid = (a: typeof p) => ({ x: (a.x + other.x) / 2, y: (a.y + other.y) / 2 });
			const dist = (a: typeof p) => Math.hypot(a.x - other.x, a.y - other.y);
			const from = mid(prev);
			const to = mid(p);
			const next = bounded(zoomAt({ ...cam, x: cam.x + to.x - from.x, y: cam.y + to.y - from.y }, (cam.k * dist(p)) / Math.max(1, dist(prev)), to.x, to.y));
			// Щипок упёрся в предел масштаба: щелчок упора
			if (next.k !== cam.k && (next.k === MIN_ZOOM || next.k === MAX_ZOOM)) haptics.tick();
			cam = next;
			velocity = { x: 0, y: 0 };
		}
		pointers.set(e.pointerId, p);
	}

	function startDrag(e: PointerEvent) {
		dragging = true;
		moved = true;
		swallowClick = true;
		viewport?.setPointerCapture(e.pointerId);
	}

	function onpointerup(e: PointerEvent) {
		if (!pointers.delete(e.pointerId)) return;
		if (pointers.size) {
			// Второй палец отпущен: оставшийся продолжает двигать холст с того места, где стоит
			velocity = { x: 0, y: 0 };
			return;
		}
		// Бросок (палец или мышь отпущены на ходу) докатывает холст; остановились перед отпусканием — без доката
		const fling = dragging && e.type === 'pointerup' && e.timeStamp - lastMove < 80 && !reducedMotion();
		dragging = false;
		if (fling) coast(e.pointerType === 'touch');
	}

	/** Инерция после броска: холст катится и плавно тормозит. У мыши докат короче и начинается с броска посильнее */
	function coast(touch: boolean) {
		const scale = touch ? 1 : 0.7;
		let vx = velocity.x * scale;
		let vy = velocity.y * scale;
		if (Math.hypot(vx, vy) < (touch ? 0.15 : 0.3)) return;
		const friction = touch ? 0.995 : 0.99;
		let last = performance.now();
		const step = (now: number) => {
			const dt = Math.min(40, now - last);
			last = now;
			const decay = friction ** dt;
			vx *= decay;
			vy *= decay;
			const before = cam;
			pan(vx * dt, vy * dt);
			// Упёрлись в границу холста: по этой оси катиться дальше некуда
			if (cam.x === before.x) vx = 0;
			if (cam.y === before.y) vy = 0;
			glide = Math.hypot(vx, vy) > 0.02 ? requestAnimationFrame(step) : 0;
		};
		glide = requestAnimationFrame(step);
	}

	// Колесо мыши плавно масштабирует под курсором, прокрутка тачпада двигает холст, щипок тачпада (приходит с ctrlKey) масштабирует сразу.
	// ponytail: мышь от тачпада отличаем по крупному шагу без deltaX; быстрый бросок по тачпаду изредка может сойти за колесо.
	// Обработчик не пассивный, иначе браузер прокрутит страницу или увеличит весь сайт
	const wheel: Attachment<HTMLElement> = (node) =>
		on(
			node,
			'wheel',
			(e: WheelEvent) => {
				e.preventDefault();
				moved = true;
				const unit = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? node.clientHeight : 1;
				const dy = e.deltaY * unit;
				const p = local(e);
				const mouse = e.deltaMode !== 0 || (e.deltaX === 0 && Math.abs(dy) >= 50);
				if (e.shiftKey && mouse) {
					stopGlide();
					pan(-dy, 0);
				} else if (mouse) {
					smoothZoom(1.12 ** (-dy / 100), p);
				} else if (e.ctrlKey || e.metaKey) {
					stopGlide();
					cam = bounded(zoomAt(cam, cam.k * Math.exp(-Math.max(-50, Math.min(50, dy)) * 0.01), p.x, p.y));
				} else {
					stopGlide();
					pan(-e.deltaX * unit, -dy);
				}
			},
			{ passive: false }
		);

	function swallow(e: MouseEvent) {
		if (!swallowClick) return;
		swallowClick = false;
		e.stopPropagation();
		e.preventDefault();
	}

	function onkeydown(e: KeyboardEvent) {
		if (e.target !== viewport) return;
		const step = 60;
		const moves: Record<string, () => void> = {
			ArrowLeft: () => pan(step, 0),
			ArrowRight: () => pan(-step, 0),
			ArrowUp: () => pan(0, step),
			ArrowDown: () => pan(0, -step),
			'+': () => zoomBy(1.25),
			'=': () => zoomBy(1.25),
			'-': () => zoomBy(0.8),
			'0': fitAll
		};
		const move = moves[e.key];
		if (!move) return;
		e.preventDefault();
		if (e.key.startsWith('Arrow')) moved = true;
		move();
	}

	/** Escape закрывает меню или редактор, Ctrl+Z отменяет, цифры ведут к карточке с этим номером, [ и ] переключают элемент */
	function onwindowkeydown(e: KeyboardEvent) {
		if (e.defaultPrevented) return;
		if (e.key === 'Escape') {
			if (menuOpen || pickerOpen) menuOpen = pickerOpen = false;
			else onclose();
			return;
		}
		if ((e.target as Element | null)?.closest?.('input:not([type=checkbox], [type=radio]), textarea, [contenteditable]')) return;
		if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.code === 'KeyZ') {
			e.preventDefault();
			undo();
		} else if (!e.ctrlKey && !e.metaKey && !e.altKey && ids.length > 1 && (e.code === 'BracketLeft' || e.code === 'BracketRight')) {
			e.preventDefault();
			cycle(e.code === 'BracketLeft' ? -1 : 1);
		} else if (!e.ctrlKey && !e.metaKey && !e.altKey && /^[1-9]$/.test(e.key)) {
			const card = cards[Number(e.key) - 1];
			if (!card) return;
			e.preventDefault();
			showCard([card.key]);
		}
	}

	// --- Значения: смена, предпросмотр наведением, сравнение, отмена, сброс ---

	// Вариант, на который навели: карточка показывает сохранённое значение, образец — наведённое
	let hoverBase = $state<{ key: string; value: SettingValue }>();
	const shownValue = (entry: DeclarativeFieldEntry) => (hoverBase?.key === entry.field.key ? hoverBase.value : entry.getValue());

	function hoverOption(entry: DeclarativeFieldEntry, value: SettingValue | undefined) {
		if (comparing) return;
		const key = entry.field.key;
		const base = shownValue(entry);
		if (value === undefined || value === base) return endHover();
		if (hoverBase?.key !== key) {
			endHover();
			hoverBase = { key, value: base };
			frozen = cards;
			// Образец под наведением меняет размер: камера больше не вписывает всё сама, иначе карточка уехала бы из-под курсора
			moved = true;
		}
		preview(HOVER, () => entry.setValue(value));
	}

	function endHover() {
		if (!hoverBase) return;
		endPreview(HOVER);
		hoverBase = undefined;
		frozen = undefined;
	}

	let changedSinceOpen = $derived([...initial].some(([key, value]) => byKey.get(key) && shownValue(byKey.get(key)!) !== value));
	let resettable = $derived(cards.filter((card) => shownValue(card.entry) !== card.entry.field.default));

	function setComparing(on: boolean) {
		if (on === comparing || (on && !changedSinceOpen)) return;
		comparing = on;
		if (on) haptics.click();
		else haptics.soft();
		if (!on) return endPreview(COMPARE);
		endHover();
		preview(COMPARE, () => {
			for (const [key, value] of initial) byKey.get(key)?.setValue(value);
		});
	}

	function setPalette(value: string | undefined) {
		const entry = paletteEntry;
		samplePalette = value;
		if (value && entry) preview(PALETTE, () => entry.setValue(value));
		else endPreview(PALETTE);
	}

	function showToast(label: string) {
		toast = { label, n: (toast?.n ?? 0) + 1 };
		clearTimeout(toastTimer);
		toastTimer = window.setTimeout(() => (toast = undefined), 5000);
	}

	/**
	 * Записать значения и запомнить шаг для отмены. Нажатая карточка не должна уезжать из-под курсора, когда рядом
	 * появляются или пропадают зависимые карточки и меняется длина пояснений: если раскладка её сдвинула, камера сдвигается обратно
	 */
	async function apply(changes: { entry: DeclarativeFieldEntry; value: SettingValue }[], label: string | undefined) {
		const first = changes[0]?.entry.field.key;
		const el = !narrow && first ? stage?.querySelector<HTMLElement>(`.bp-card[data-key="${first}"]`) : null;
		const before = el?.getBoundingClientRect();
		endHover();
		const real = changes.filter(({ entry, value }) => entry.getValue() !== value);
		if (!real.length) return;
		const items = real.map(({ entry }) => ({ entry, prev: entry.getValue() }));
		// После первой правки камера больше не вписывает всё сама: иначе новая карточка сдвигала бы холст
		moved = true;
		for (const { entry, value } of real) entry.setValue(value);
		if (label) {
			history = [...history, { id: current, label, items }];
			showToast(label);
		}
		if (first) flash = bump(flash, first);
		await tick();
		if (!before || !el?.isConnected) return;
		// Карточка в ряду над или под образцом сдвигается и вбок: ряд стоит по центру
		const after = el.getBoundingClientRect();
		const dx = after.left - before.left;
		const dy = after.top - before.top;
		if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) pan(-dx, -dy);
	}

	const change = (entry: DeclarativeFieldEntry, value: SettingValue) => apply([{ entry, value }], `Изменено: ${entry.field.title}`);

	/** Два-три коротких варианта помещаются в одну строку карточки сегментами: карточка ниже, листу и образцу больше места */
	const segmented = (type: string, options: { title: string }[]) =>
		type === 'radio' && options.length <= 3 && options.every((option) => shortTitle(option.title).length <= (options.length === 2 ? 16 : 11));

	/** Выбор варианта в карточке: тик, как у переключения вкладок (переключатель щёлкает сам) */
	function pick(entry: DeclarativeFieldEntry, value: SettingValue) {
		if (entry.getValue() !== value) haptics.tick();
		void change(entry, value);
	}

	function resetOne(entry: DeclarativeFieldEntry) {
		haptics.soft();
		void change(entry, entry.field.default);
	}

	function resetAll() {
		menuOpen = false;
		haptics.double();
		void apply(resettable.map((card) => ({ entry: card.entry, value: card.entry.field.default })), 'Настройки сброшены');
	}

	function undo() {
		const step = history.at(-1);
		if (!step) return;
		history = history.slice(0, -1);
		clearTimeout(toastTimer);
		toast = undefined;
		haptics.soft();
		// Правка была на другом элементе: возвращаемся к нему, чтобы отмену было видно
		switchTo(step.id, { silent: true });
		void apply([...step.items].reverse().map(({ entry, prev }) => ({ entry, value: prev })), undefined);
	}

	onMount(() => {
		// Свой бейдж Плюса у образца берётся из каталога DTF
		if (byKey.has('plusBadges')) void badges.load();
		// Заметка автору образца видна, пока открыт редактор, и не сохраняется
		preview(SAMPLE, () => remarks.patch({ [SAMPLE_REMARK_USER]: SAMPLE_REMARK }));
		return () => {
			stopGlide();
			flight?.stop();
			clearTimeout(toastTimer);
			clearTimeout(autoScroll);
			for (const channel of [HOVER, COMPARE, PALETTE, SAMPLE]) endPreview(channel);
		};
	});

	// --- Геометрия выносок на холсте ---

	/**
	 * Линия от карточки к части образца: горизонталь до своей «шины» у края образца, вертикаль, горизонталь до края образца
	 * и дальше внутрь к части (у рядов сверху и снизу — то же, повёрнутое на четверть). Если часть на дальней половине образца,
	 * внутренний отрезок виден только у подсвеченной выноски, чтобы линии не перечёркивали образец
	 */
	function wire(key: string, side: Side, lane: number) {
		const card = cardBoxes[key];
		const anchor = targetOf(key, side);
		if (!card || !anchor || !subjectBox.w) return undefined;
		if (vertical(side)) {
			const top = side === 'top';
			const sx = card.x + card.w / 2;
			const sy = top ? card.y + card.h : card.y;
			const edge = top ? subjectBox.y : subjectBox.y + subjectBox.h;
			const bus = top ? edge - 28 - lane * 9 : edge + 28 + lane * 9;
			const ax = anchor.x + anchor.w / 2;
			const ay = top ? anchor.y - 4 : anchor.y + anchor.h + 4;
			const middle = subjectBox.y + subjectBox.h / 2;
			const far = top ? anchor.y + anchor.h / 2 > middle : anchor.y + anchor.h / 2 < middle;
			return { outer: `M${sx} ${sy}V${bus}H${ax}V${edge}`, inner: `M${ax} ${edge}V${ay}`, far, sx, sy, ax, ay };
		}
		const left = side === 'left';
		const sx = left ? card.x + card.w : card.x;
		const sy = card.y + 25;
		const edge = left ? subjectBox.x : subjectBox.x + subjectBox.w;
		const bus = left ? edge - 28 - lane * 9 : edge + 28 + lane * 9;
		const ax = left ? anchor.x - 4 : anchor.x + anchor.w + 4;
		const ay = anchor.y + anchor.h / 2;
		const middle = subjectBox.x + subjectBox.w / 2;
		const far = left ? anchor.x + anchor.w / 2 > middle : anchor.x + anchor.w / 2 < middle;
		return { outer: `M${sx} ${sy}H${bus}V${ay}H${edge}`, inner: `M${edge} ${ay}H${ax}`, far, sx, sy, ax, ay };
	}

	/** Номера у края образца, по одному на строку: выноски к частям на одной высоте делят номер (`2·3`) */
	let pins = $derived.by(() => {
		const out: { keys: string[]; label: string; side: Side; x: number; y: number }[] = [];
		if (!subjectBox.w) return out;
		const edges: Record<Side, (anchor: Rect) => { x: number; y: number }> = {
			left: (a) => ({ x: subjectBox.x, y: a.y + a.h / 2 }),
			right: (a) => ({ x: subjectBox.x + subjectBox.w, y: a.y + a.h / 2 }),
			top: (a) => ({ x: a.x + a.w / 2, y: subjectBox.y }),
			bottom: (a) => ({ x: a.x + a.w / 2, y: subjectBox.y + subjectBox.h })
		};
		for (const item of cards) {
			const anchor = targetOf(item.key, item.side);
			if (!anchor) continue;
			const at = edges[item.side](anchor);
			let pin = out.find((p) => p.side === item.side && Math.abs(p.x - at.x) < 20 && Math.abs(p.y - at.y) < 12);
			if (!pin) {
				pin = { keys: [], label: '', side: item.side, ...at };
				out.push(pin);
			}
			pin.keys.push(item.key);
			pin.label = pin.keys.map((key) => num(indexOf.get(key))).join('·');
		}
		return out;
	});

	const num = (n: number | undefined) => String(n ?? 0);
	const lit = (key: string) => hovered.includes(key) || (narrow && cards[active]?.key === key);
</script>

<svelte:window onkeydown={onwindowkeydown} />

{#snippet card(item: (typeof cards)[number], lane: number)}
	{@const field = item.entry.field}
	{@const value = shownValue(item.entry)}
	<section
		class="bp-card"
		role="group"
		transition:slide={{ duration: reducedMotion() || narrow ? 0 : 240 }}
		aria-label={field.title}
		data-key={item.key}
		data-lit={lit(item.key) || undefined}
		style:--lane={lane}
		onpointerenter={() => {
			hovered = [item.key];
			picked = item.key;
		}}
		onpointerleave={() => (hovered = [])}
		onfocusin={(e) => {
			hovered = [item.key];
			picked = item.key;
			revealFocused(e, item.key);
		}}
		onfocusout={() => (hovered = [])}
	>
		{#key pulse?.key === item.key ? pulse.n : 0}
			<span class={['bp-card__pulse', { 'bp-card__pulse--on': pulse?.key === item.key }]} aria-hidden="true"></span>
		{/key}
		<header class="bp-card__head">
			<span class="bp-card__index">{num(indexOf.get(item.key))}</span>
			<h3 class="bp-card__title">{field.title}</h3>
			{#if value !== field.default && field.type !== 'toggle'}
				<button class="bp-card__icon" type="button" aria-label="Сбросить" title="Сбросить" onclick={() => resetOne(item.entry)} transition:fade={{ duration: 120 }}>
					<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
						<path d="M3 3.5v3h3" />
						<path d="M3.4 6.5A5 5 0 1 1 3 9.5" />
					</svg>
				</button>
			{/if}
			<button class="bp-card__icon" type="button" aria-label="Показать на образце" title="Показать на образце" onclick={() => showAnchor(item.key)}>
				<SettingsIcon name="locate" />
			</button>
			<!-- Переключатель стоит в заголовке: карточка вкл/выкл — одна строка и пояснение -->
			{#if field.type === 'toggle'}
				<span class="bp-card__switch">
					<SettingsSwitch label={field.title} checked={value === true} onchange={(next) => change(item.entry, next)} />
				</span>
			{/if}
		</header>

		{#if field.type === 'toggle'}
			{#if field.description}
				<p class="bp-card__hint">{field.description}</p>
			{/if}
		{:else}
			<!-- Ползунок здесь — список своих значений: так у них есть предпросмотр наведением, как у вариантов -->
			{@const options = field.type === 'slider' ? field.steps.map((step) => ({ value: step, title: `${step}${field.unit ?? ''}`, description: field.description })) : field.options}
			{@const selected = options.find((option) => option.value === value)}
			{@const compact = segmented(field.type, options)}
			<!-- Наведение мышью показывает вариант на образце; уход со списка возвращает сохранённый. Фокус — у самих вариантов.
			     Два-три коротких варианта стоят сегментами в одну строку, остальные — списком -->
			<!-- svelte-ignore a11y_interactive_supports_focus -->
			<div
				class={compact ? 'bp-segments' : 'bp-list'}
				role="radiogroup"
				aria-label={field.title}
				onpointerleave={() => hoverOption(item.entry, undefined)}
				{@attach field.type === 'slider' ? sliderReady : undefined}
			>
				{#each options as option (option.value)}
					<button
						class={compact ? 'bp-segment' : 'bp-row'}
						type="button"
						role="radio"
						aria-checked={option.value === value}
						title={compact && option.value === field.default ? 'По умолчанию' : undefined}
						data-default={(compact && option.value === field.default) || undefined}
						data-previewing={!compact && hoverBase?.key === item.key && option.value !== value ? true : undefined}
						onpointerenter={(e) => e.pointerType === 'mouse' && hoverOption(item.entry, option.value)}
						onclick={() => pick(item.entry, option.value)}
					>
						{#if compact}
							{shortTitle(option.title)}
						{:else}
							<span class="bp-row__title">
								{shortTitle(option.title)}
								{#if option.value === field.default}<span class="bp-row__default">· по умолчанию</span>{/if}
							</span>
							<svg class="bp-row__check" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
								<path d="M3 8.5l3.2 3.2L13 4.8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
							</svg>
						{/if}
					</button>
				{/each}
			</div>
			{#if selected?.description}
				<p class="bp-card__hint">{selected.description}</p>
			{/if}
		{/if}
	</section>
{/snippet}

{#snippet sampleView()}
	<!-- Каждый образец берёт из данных своё: ветку комментариев или пост -->
	<div class="bp-subject" bind:this={subject} inert>
		<ThemeLoader componentName={config.component} {comments} {post} focus={scene} />
	</div>
{/snippet}

<!-- Обводки частей образца: нажатие ведёт к карточке, наведение подсвечивает выноску. Прозрачная рамка шире части — под палец -->
{#snippet anchorRects()}
	{#each shownAnchors as anchor, i (i)}
		<rect
			class={['bp-anchor', { 'bp-anchor--lit': anchor.keys.some(lit) }]}
			x={anchor.box.x - 4}
			y={anchor.box.y - 4}
			width={anchor.box.w + 8}
			height={anchor.box.h + 8}
			rx="5"
		/>
		<rect
			class="bp-anchor-hit"
			role="button"
			tabindex="-1"
			aria-label="Настройка этой части"
			x={anchor.box.x - 10}
			y={anchor.box.y - 10}
			width={anchor.box.w + 20}
			height={anchor.box.h + 20}
			onpointerenter={(e) => e.pointerType === 'mouse' && (hovered = anchor.keys)}
			onpointerleave={() => (hovered = [])}
			onclick={() => showCard(anchor.keys)}
			onkeydown={(e) => e.key === 'Enter' && showCard(anchor.keys)}
		/>
	{/each}

	{#if flash}
		{#key flash.n}
			{#each boxesOf(flash.key) as box, i (i)}
				<rect class="bp-flash" x={box.x - 4} y={box.y - 4} width={box.w + 8} height={box.h + 8} rx="5" />
			{/each}
		{/key}
	{/if}
{/snippet}

<!-- Варианты элемента («В ленте», «В посте»): сегменты под вкладками -->
{#snippet variantSwitch()}
	{#if group.ids.length > 1}
		<div class="bp-osd bp-tabs bp-variants" role="tablist" aria-label="Вариант элемента">
			{#each group.ids as each (each)}
				<button
					class="bp-tab"
					type="button"
					role="tab"
					aria-selected={each === current}
					onclick={() => switchTo(each, { from: Math.sign(ids.indexOf(each) - ids.indexOf(current)) })}
				>
					{variantOf(each)}
				</button>
			{/each}
		</div>
	{/if}
{/snippet}

<div
	class="bp"
	data-narrow={narrow || undefined}
	data-comparing={comparing || undefined}
	data-swipe={(narrow && gestures && ids.length > 1) || undefined}
	data-swiping={swipeX !== 0 || undefined}
	style:--bp-nav="{navHeight}px"
	bind:this={root}
	{@attach narrow && gestures ? sampleSwipe : undefined}
	in:fade|global={{ duration: 320, delay: 140 }}
	out:fade|global={{ duration: 180 }}
>
	{#if narrow}
		<!-- Узкий экран: вкладки элементов рядом под панелью (ряд листается), под ними варианты элемента -->
		{#if navHeight}
			<nav class="bp-nav" aria-label="Элемент интерфейса">
				{#if groups.length > 1}
					<div class="bp-chips" role="tablist">
						{#each groups as each (each.title)}
							<button
								class="bp-chips__tab"
								type="button"
								role="tab"
								aria-selected={each === group}
								onclick={() => openGroup(each)}
								{@attach each === group ? intoView : undefined}
							>
								{each.title}
							</button>
						{/each}
					</div>
				{/if}
				{@render variantSwitch()}
			</nav>
		{/if}
		<!-- Образец сверху без масштаба, карточки листом снизу; линия ведёт от части к карточке в центре листа.
		     Образец смахивается вбок к соседнему элементу. Нажатие мимо меню закрывает его. Другой элемент — новый лист с начала -->
		{#key current}
			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<div class="bp-narrow" onpointerdown={() => (menuOpen = pickerOpen = false)} {@attach observe}>
				<div
					class="bp-narrow__sample"
					style:--enter={enter}
					style:transform={swipeX ? translate(swipeX) : undefined}
					style:opacity={swipeX ? 1 - Math.min(0.6, Math.abs(swipeX) / swipeWidth) : undefined}
				>
					{@render sampleView()}
				</div>
				<div class="bp-sheet" bind:this={sheet} onscroll={onsheetscroll}>
					{#each cards as item, i (item.key)}
						{@render card(item, i)}
					{/each}
				</div>
				<!-- Указатель листа: сколько настроек у элемента и какая в центре; нажатие ведёт к карточке -->
				{#if cards.length > 1}
					<div class="bp-dots" role="tablist" aria-label="Настройки элемента">
						{#each cards as item, i (item.key)}
							<button
								class="bp-dots__dot"
								type="button"
								role="tab"
								aria-selected={i === active}
								aria-label={item.entry.field.title}
								onclick={() => {
									if (i !== active) haptics.tick();
									scrollSheet(item.key);
								}}
							></button>
						{/each}
					</div>
				{/if}
			</div>
		{/key}
		<svg class="bp-wires bp-wires--narrow" aria-hidden="true">
			<clipPath id="bp-sample-area">
				<rect x={sampleArea.x} y={sampleArea.y} width={sampleArea.w} height={sampleArea.h} />
			</clipPath>
			<g clip-path="url(#bp-sample-area)">
				{@render anchorRects()}
			</g>
			{#if sheetWire}
				<g class="bp-wire bp-wire--lit">
					<path d={sheetWire.d} />
					<circle cx={sheetWire.ax} cy={sheetWire.ay} r="2.5" />
					<circle cx={sheetWire.ex} cy={sheetWire.ey} r="2.5" />
				</g>
			{/if}
		</svg>
	{:else}
		<!-- Холст: фокус нужен для клавиш (стрелки, плюс, минус, ноль), указатель двигает его целиком -->
		<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
		<div
			class="bp-viewport"
			data-dragging={dragging || undefined}
			role="application"
			aria-label="Холст визуального редактора: стрелки двигают, плюс и минус меняют масштаб, ноль вписывает всё, цифры ведут к карточкам"
			tabindex="0"
			bind:this={viewport}
			{onpointerdown}
			{onpointermove}
			{onpointerup}
			onpointercancel={onpointerup}
			onclickcapture={swallow}
			{onkeydown}
			{@attach wheel}
			{@attach followSize}
		>
			<div
				class="bp-grid"
				aria-hidden="true"
				style:--cell="{GRID * cam.k * (cam.k < 0.5 ? 2 : 1)}px"
				style:background-position="{cam.x}px {cam.y}px"
			></div>

			<div class="bp-world" class:bp-world--ready={ready} style:transform="translate({cam.x}px, {cam.y}px) scale({cam.k})">
				{#key current}
				<div class="bp-stage" bind:this={stage} {@attach observe}>
					{@render sampleView()}

					<svg class="bp-wires" data-hovering={hovered.length > 0 || undefined} aria-hidden="true">
						{@render anchorRects()}

						{#each SIDES as side (side)}
							{#each cards.filter((c) => c.side === side) as item, lane (item.key)}
								{@const w = wire(item.key, side, lane)}
								{#if w}
									<g class={['bp-wire', { 'bp-wire--lit': lit(item.key), 'bp-wire--far': w.far }]}>
										<path d={w.outer} />
										<path class="bp-wire__inner" d={w.inner} />
										<circle cx={w.sx} cy={w.sy} r="2.5" />
										<circle class="bp-wire__inner" cx={w.ax} cy={w.ay} r="2.5" />
									</g>
								{/if}
							{/each}
						{/each}

						<!-- Номера на краю образца, где в него входят выноски: нажатие ведёт к карточке -->
						{#each pins as pin (pin.label)}
							{@const width = 12 + pin.label.length * 6.2}
							<g
								class={['bp-pin', { 'bp-pin--lit': pin.keys.some(lit) }]}
								role="button"
								tabindex="-1"
								transform="translate({pin.x - width / 2} {pin.y - 9})"
								onpointerenter={() => (hovered = pin.keys)}
								onpointerleave={() => (hovered = [])}
								onclick={() => showCard(pin.keys)}
								onkeydown={(e) => e.key === 'Enter' && showCard(pin.keys)}
							>
								<rect class="bp-pin__hit" x="-8" y="-8" width={width + 16} height="34" />
								<rect width={width} height="18" rx="9" />
								<text x={width / 2} y="12.5">{pin.label}</text>
							</g>
						{/each}
					</svg>

					<!-- Колонки по бокам образца и ряды над и под ним; пустые остаются в разметке: за ними следит замер -->
					{#each SIDES as side (side)}
						<div class={[vertical(side) ? 'bp-band' : 'bp-col', `bp-side--${side}`]}>
							{#each cards.filter((c) => c.side === side) as item, lane (item.key)}
								{@render card(item, lane)}
							{/each}
						</div>
					{/each}
				</div>
				{/key}
			</div>
		</div>
	{/if}

	<header class="bp-bar">
		<button class="bp-btn bp-osd bp-back" type="button" onclick={onclose}>
			<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
				<path d="M10 3L5 8l5 5" />
			</svg>
			<span>Готово</span>
		</button>
		<div class="bp-heading">
			{#if groups.length > 1 && !narrow && !compactQuery.current}
				<!-- Элементы вкладками; [ и ] переключают их с клавиатуры -->
				<div class="bp-osd bp-tabs" role="tablist" aria-label="Элемент интерфейса">
					{#each groups as each (each.title)}
						<button class="bp-tab" type="button" role="tab" aria-selected={each === group} title="Переключить элемент: [ и ]" onclick={() => openGroup(each)}>
							{each.title}
						</button>
					{/each}
				</div>
			{:else if groups.length > 1 && !narrow}
				<!-- Вкладки не помещаются: заголовок открывает список элементов -->
				<div class="bp-menu bp-picker">
					<button class="bp-btn bp-picker__button" type="button" aria-haspopup="listbox" aria-expanded={pickerOpen} onclick={() => (pickerOpen = !pickerOpen)}>
						<span class="bp-heading__title">{config.title}</span>
						<svg class={['bp-picker__chevron', { 'bp-picker__chevron--open': pickerOpen }]} viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
							<path d="M4 6l4 4 4-4" />
						</svg>
					</button>
					{#if pickerOpen}
						<div class="bp-popover bp-popover--center" role="listbox" aria-label="Элемент интерфейса" transition:fade={{ duration: 120 }}>
							{#each groups as each (each.title)}
								<button class="bp-row" type="button" role="option" aria-selected={each === group} data-selected={each === group || undefined} onclick={() => openGroup(each)}>
									<span class="bp-row__title">{each.title}</span>
									<svg class="bp-row__check" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
										<path d="M3 8.5l3.2 3.2L13 4.8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
									</svg>
								</button>
							{/each}
						</div>
					{/if}
				</div>
			{:else}
				<!-- На телефоне элементы во вкладках под панелью: в заголовке — сам редактор -->
				<h2 class="bp-heading__title">{narrow && groups.length > 1 ? 'Визуальный редактор' : config.title}</h2>
				<span class="bp-heading__subtitle">Визуальный редактор</span>
			{/if}
			{#if !narrow}
				<div class="bp-heading__variants">{@render variantSwitch()}</div>
			{/if}
		</div>
		<div class="bp-osd bp-tools">
			<!-- «Как было»: пока кнопка нажата, образец и карточки показывают значения до редактора -->
			<button
				class="bp-btn bp-btn--icon"
				type="button"
				aria-label="Как было: удерживайте"
				title="Удерживайте, чтобы увидеть, как было до редактора"
				aria-pressed={comparing}
				disabled={!changedSinceOpen && !comparing}
				onpointerdown={(e) => {
					e.preventDefault();
					setComparing(true);
				}}
				onpointerup={() => setComparing(false)}
				onpointerleave={() => setComparing(false)}
				onpointercancel={() => setComparing(false)}
				onkeydown={(e) => (e.key === ' ' || e.key === 'Enter') && !e.repeat && setComparing(true)}
				onkeyup={() => setComparing(false)}
				onblur={() => setComparing(false)}
				oncontextmenu={(e) => e.preventDefault()}
			>
				<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true">
					<rect x="2" y="3" width="12" height="10" rx="2" />
					<path d="M8 1.5v13" stroke-linecap="round" />
					<path d="M8 3h4a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H8z" fill="currentColor" stroke="none" opacity="0.35" />
				</svg>
			</button>
			<div class="bp-menu">
				<button
					class="bp-btn bp-btn--icon"
					type="button"
					aria-label="Образец и сброс"
					title="Образец и сброс"
					aria-expanded={menuOpen}
					onclick={() => (menuOpen = !menuOpen)}
				>
					<svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true">
						<circle cx="3.5" cy="8" r="1.3" />
						<circle cx="8" cy="8" r="1.3" />
						<circle cx="12.5" cy="8" r="1.3" />
					</svg>
				</button>
				{#if menuOpen}
					<div class="bp-popover" transition:fade={{ duration: 120 }}>
						<p class="bp-popover__title">Образец</p>
						{#if currentUser.value && current === 'comments'}
							<label class="bp-row">
								<span class="bp-row__title">Мой комментарий</span>
								<SettingsSwitch checked={own} onchange={(next) => (own = next)} />
							</label>
						{/if}
						<label class="bp-row">
							<span class="bp-row__title">Длинные имена</span>
							<SettingsSwitch checked={longNames} onchange={(next) => (longNames = next)} />
						</label>
						{#if palettes.length > 1}
							<p class="bp-popover__title">Палитра</p>
							<div role="radiogroup" aria-label="Палитра образца">
								{#each [{ value: undefined, title: 'Как в приложении' }, ...palettes] as option (option.value ?? '')}
									<button class="bp-row" type="button" role="radio" aria-checked={samplePalette === option.value} onclick={() => setPalette(option.value)}>
										<span class="bp-row__title">{option.title}</span>
										<svg class="bp-row__check" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
											<path d="M3 8.5l3.2 3.2L13 4.8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
										</svg>
									</button>
								{/each}
							</div>
						{/if}
						<span class="bp-popover__sep" aria-hidden="true"></span>
						<button class="bp-row" type="button" disabled={!resettable.length} onclick={resetAll}>
							<span class="bp-row__title">Сбросить всё</span>
						</button>
					</div>
				{/if}
			</div>
			{#if !narrow}
				<span class="bp-tools__sep" aria-hidden="true"></span>
				<button class="bp-btn bp-btn--icon" type="button" aria-label="Уменьшить" onclick={() => zoomBy(0.8)}>
					<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M3.5 8h9" /></svg>
				</button>
				<span class="bp-zoom-value">{Math.round(cam.k * 100)}%</span>
				<button class="bp-btn bp-btn--icon" type="button" aria-label="Увеличить" onclick={() => zoomBy(1.25)}>
					<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M3.5 8h9M8 3.5v9" /></svg>
				</button>
				<button class="bp-btn bp-btn--icon" type="button" aria-label="Вписать всё" title="Вписать всё (0)" onclick={fitAll}>
					<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
						<path d="M2 5.5V2h3.5M10.5 2H14v3.5M14 10.5V14h-3.5M5.5 14H2v-3.5" />
					</svg>
				</button>
			{/if}
		</div>
	</header>

	<!-- Нижняя плашка: «как было», затем отмена последней правки, затем подсказка до первого движения -->
	<div class="bp-bottom" aria-live="polite">
		{#if comparing}
			<p class="bp-chip bp-chip--accent" transition:fly={{ y: 8, duration: 160 }}>Как было до редактора</p>
		{:else if toast}
			{#key toast.n}
				<p class="bp-chip" in:fly={{ y: 8, duration: 160 }}>
					<span>{toast.label}</span>
					{#if history.length}
						<button class="bp-chip__action" type="button" onclick={undo}>Отменить</button>
					{/if}
				</p>
			{/key}
		{:else if !moved}
			<p class="bp-chip bp-chip--hint" out:fade={{ duration: 300 }}>
				{#if narrow && gestures && ids.length > 1}
					Листайте карточки, смахните образец — откроется соседний элемент
				{:else if narrow}
					Листайте карточки, нажмите на часть образца — откроется её настройка
				{:else if touch}
					Двигайте холст пальцем, масштаб — двумя пальцами. Номер на образце ведёт к его настройке
				{:else}
					Перетаскивайте холст мышью, колесо меняет масштаб. Наведите на вариант — он покажется на образце
				{/if}
			</p>
		{/if}
	</div>
</div>

<style>
	/* Холст: графит с синим акцентом у тёмной палитры приложения, бумага у светлой; оформление в духе libadwaita: спокойные карточки-списки,
	   плоские кнопки на подложках поверх холста, акцент только у выбранного, подсвеченного и вспышки */
	.bp {
		--bp-bg: #1c1c1f;
		--bp-dot: rgba(255, 255, 255, 0.07);
		--bp-dot-major: rgba(255, 255, 255, 0.14);
		--bp-line: rgba(255, 255, 255, 0.26);
		--bp-card: #2c2c30;
		--bp-border: rgba(255, 255, 255, 0.07);
		--bp-hover: rgba(255, 255, 255, 0.06);
		--bp-active: rgba(255, 255, 255, 0.1);
		--bp-text: #ffffff;
		--bp-muted: rgba(255, 255, 255, 0.55);
		--bp-accent: #78aeed;
		--bp-on-accent: #1c1c1f;
		--bp-shadow: rgba(0, 0, 0, 0.32);

		position: absolute;
		inset: 0;
		z-index: 3;
		overflow: hidden;
		background: var(--bp-bg);
		color: var(--bp-text);
		font-family: var(--font-family, system-ui, sans-serif);
		transition: background-color 300ms ease;
	}

	:global(:root[data-theme-mode='light']) .bp {
		--bp-bg: #ebebed;
		--bp-dot: rgba(0, 0, 0, 0.09);
		--bp-dot-major: rgba(0, 0, 0, 0.18);
		--bp-line: rgba(0, 0, 0, 0.28);
		--bp-card: #ffffff;
		--bp-border: rgba(0, 0, 0, 0.07);
		--bp-hover: rgba(0, 0, 0, 0.045);
		--bp-active: rgba(0, 0, 0, 0.08);
		--bp-text: #1e1e1e;
		--bp-muted: rgba(0, 0, 0, 0.55);
		--bp-accent: #3584e4;
		--bp-on-accent: #ffffff;
		--bp-shadow: rgba(0, 0, 0, 0.1);
	}

	.bp-viewport {
		position: absolute;
		inset: 0;
		overflow: hidden;
		outline: none;
		cursor: grab;
		touch-action: none;
		user-select: none;
		-webkit-user-select: none;
	}

	.bp-viewport[data-dragging] {
		cursor: grabbing;
	}

	.bp-viewport:focus-visible {
		box-shadow: inset 0 0 0 2px color-mix(in srgb, var(--bp-accent) 50%, transparent);
	}

	/* Сетка точек едет и масштабируется вместе с холстом; каждая пятая точка ярче. Проявляется чуть позже окна */
	.bp-grid {
		position: absolute;
		inset: 0;
		background-image:
			radial-gradient(circle, var(--bp-dot-major) 1.1px, transparent 1.6px),
			radial-gradient(circle, var(--bp-dot) 0.9px, transparent 1.4px);
		background-size:
			calc(var(--cell) * 5) calc(var(--cell) * 5),
			var(--cell) var(--cell);
		pointer-events: none;
		animation: fadeIn 900ms 220ms cubic-bezier(0.2, 0, 0, 1) both;
	}

	@keyframes fadeIn {
		from {
			opacity: 0;
		}
	}

	.bp-world {
		position: absolute;
		top: 0;
		left: 0;
		transform-origin: 0 0;
		opacity: 0;
		transition: opacity 260ms ease;
	}

	.bp-world--ready {
		opacity: 1;
	}

	.bp-stage {
		position: relative;
		width: max-content;
	}

	/* Новый элемент проявляется: холст пересоздаётся при переключении */
	.bp-subject,
	.bp-wires {
		animation: fadeIn 320ms cubic-bezier(0.2, 0, 0, 1) both;
	}

	.bp-subject {
		position: relative;
		z-index: 1;
		border-radius: 8px;
		box-shadow:
			0 0 0 1px var(--bp-border),
			0 12px 40px var(--bp-shadow);
	}

	/* Линии рисуются в координатах сцены; толщина на экране не зависит от масштаба */
	.bp-wires {
		position: absolute;
		top: 0;
		left: 0;
		z-index: 2;
		width: 1px;
		height: 1px;
		overflow: visible;
		pointer-events: none;
	}

	.bp-wires :is(path, rect, circle) {
		vector-effect: non-scaling-stroke;
	}

	.bp-anchor {
		fill: none;
		stroke: var(--bp-line);
		stroke-width: 1;
		stroke-dasharray: 3 3;
		transition: stroke 160ms, fill 160ms;
	}

	/* Подсвеченная часть — только рамкой, без заливки: под частью видно, что меняет настройка (размытие, прозрачность, цвет) */
	.bp-anchor--lit {
		stroke: var(--bp-accent);
		stroke-width: 1.5;
		stroke-dasharray: none;
	}

	/* «Как было» показывает образец чистым: без рамок частей */
	.bp[data-comparing] :is(.bp-anchor, .bp-flash) {
		opacity: 0;
	}

	.bp-anchor-hit {
		fill: transparent;
		cursor: pointer;
		pointer-events: all;
		outline: none;
	}

	.bp-wire path {
		fill: none;
		stroke: var(--bp-line);
		stroke-width: 1;
		transition: stroke 160ms, opacity 160ms;
	}

	.bp-wire circle {
		fill: var(--bp-line);
		transition: fill 160ms, opacity 160ms;
	}

	.bp-wires[data-hovering] .bp-wire:not(.bp-wire--lit) {
		opacity: 0.4;
	}

	/* Часть на дальней половине образца: внутрь ведём только подсвеченную выноску, пунктиром */
	.bp-wire--far .bp-wire__inner {
		opacity: 0;
	}

	.bp-wire--far.bp-wire--lit .bp-wire__inner {
		opacity: 1;
		stroke-dasharray: 4 3;
	}

	.bp-wire--lit path {
		stroke: var(--bp-accent);
		stroke-width: 1.5;
	}

	.bp-wire--lit circle {
		fill: var(--bp-accent);
	}

	/* Вспышка изменённой части: рамка расходится и гаснет. Без заливки, чтобы не закрывать саму перемену */
	.bp-flash {
		fill: none;
		stroke: var(--bp-accent);
		stroke-width: 2;
		transform-box: fill-box;
		transform-origin: center;
		animation: flash 900ms cubic-bezier(0.2, 0, 0, 1) forwards;
	}

	@keyframes flash {
		to {
			stroke: transparent;
			transform: scale(1.08);
		}
	}

	.bp-pin {
		cursor: pointer;
		pointer-events: auto;
	}

	.bp-pin rect {
		fill: var(--bp-card);
		stroke: var(--bp-line);
		stroke-width: 1;
		transition: fill 160ms, stroke 160ms;
	}

	.bp-pin .bp-pin__hit {
		fill: transparent;
		stroke: none;
	}

	.bp-pin text {
		fill: var(--bp-muted);
		font: 600 11px var(--font-family, system-ui, sans-serif);
		font-variant-numeric: tabular-nums;
		text-anchor: middle;
		transition: fill 160ms;
	}

	.bp-pin--lit rect:not(.bp-pin__hit) {
		fill: var(--bp-accent);
		stroke: var(--bp-accent);
	}

	.bp-pin--lit text {
		fill: var(--bp-on-accent);
	}

	/* Колонки карточек по бокам образца. Стоят от верха образца: карточка, появившаяся ниже, не двигает те, что выше */
	.bp-col {
		position: absolute;
		top: 0;
		z-index: 3;
		display: flex;
		flex-direction: column;
		width: 280px;
	}

	/* Отступ — полем карточки, а не gap колонки: его тоже плавно раскрывает переход появления */
	.bp-col .bp-card:not(:first-child) {
		margin-top: 12px;
	}

	.bp-side--left {
		right: calc(100% + 128px);
	}

	.bp-side--right {
		left: calc(100% + 128px);
	}

	/* Ряды карточек над и под широким образцом (шапка): по центру, ближе к образцу — край ряда */
	.bp-band {
		position: absolute;
		left: 50%;
		z-index: 3;
		display: flex;
		gap: 12px;
		transform: translateX(-50%);
	}

	.bp-band .bp-card {
		flex: none;
		width: 280px;
	}

	.bp-side--top {
		bottom: calc(100% + 128px);
		align-items: flex-end;
	}

	.bp-side--bottom {
		top: calc(100% + 128px);
		align-items: flex-start;
	}

	/* Узкий экран: образец по центру свободного места, под ним лист карточек с прилипанием к центру */
	.bp-narrow {
		position: absolute;
		inset: 0;
		display: flex;
		flex-direction: column;
		padding-top: calc(56px + env(safe-area-inset-top, 0px) + var(--bp-nav, 0px));
	}

	/* Новый элемент въезжает с той стороны, куда смахнули (--enter: -1, 1), или просто проявляется (0) */
	.bp-narrow__sample {
		display: grid;
		flex: 1;
		place-items: center;
		min-height: 0;
		padding: 12px 16px;
		overflow: auto;
		animation: sampleIn 300ms cubic-bezier(0.2, 0, 0, 1) backwards;
	}

	@keyframes sampleIn {
		from {
			opacity: 0;
			transform: translateX(calc(var(--enter, 0) * 48px));
		}
	}

	/* Образец смахивается пальцем: вертикаль остаётся прокрутке, горизонталь — жесту. Пока он едет, рамки и линия спрятаны */
	.bp[data-swipe] :is(.bp-narrow__sample, .bp-wires--narrow, .bp-anchor-hit) {
		touch-action: pan-y;
	}

	.bp-wires--narrow {
		transition: opacity 120ms;
	}

	.bp[data-swiping] .bp-wires--narrow {
		opacity: 0;
	}

	/* Вкладки элементов под панелью: ряд листается вбок, выбранная — акцентом; под ним варианты элемента */
	.bp-nav {
		position: absolute;
		top: calc(56px + env(safe-area-inset-top, 0px));
		right: 0;
		left: 0;
		z-index: 4;
		display: flex;
		flex-direction: column;
		align-items: center;
	}

	.bp-chips {
		display: flex;
		gap: 6px;
		box-sizing: border-box;
		width: 100%;
		height: 44px;
		padding: 2px 12px 8px;
		overflow-x: auto;
		overscroll-behavior-x: contain;
		scrollbar-width: none;
	}

	.bp-chips::-webkit-scrollbar {
		display: none;
	}

	.bp-chips__tab {
		flex: none;
		height: 34px;
		padding: 0 14px;
		border-radius: 17px;
		background: var(--bp-card);
		box-shadow: 0 0 0 1px var(--bp-border);
		color: var(--bp-muted);
		font-size: 14px;
		font-weight: 600;
		white-space: nowrap;
		cursor: pointer;
		transition: background-color 140ms, color 140ms;
	}

	.bp-chips__tab:first-child {
		margin-left: auto;
	}

	.bp-chips__tab:last-child {
		margin-right: auto;
	}

	.bp-chips__tab[aria-selected='true'] {
		background: var(--bp-accent);
		color: var(--bp-on-accent);
		box-shadow: none;
	}

	.bp-chips__tab:focus-visible {
		outline: 2px solid color-mix(in srgb, var(--bp-accent) 60%, transparent);
		outline-offset: 2px;
	}

	.bp-nav .bp-variants {
		margin-bottom: 6px;
	}

	.bp-narrow .bp-subject {
		max-width: 100%;
	}

	.bp-sheet {
		display: flex;
		flex: none;
		align-items: flex-end;
		gap: 12px;
		padding: 12px 24px 6px;
		overflow-x: auto;
		overscroll-behavior-x: contain;
		scroll-snap-type: x mandatory;
		scrollbar-width: none;
	}

	.bp-sheet::-webkit-scrollbar {
		display: none;
	}

	/* Точки под листом, выбранная — вытянутой пилюлей. Кнопка шире точки: в неё попадает палец. Ниже — место плашки */
	.bp-dots {
		display: flex;
		flex: none;
		justify-content: center;
		margin-bottom: calc(68px + env(safe-area-inset-bottom, 0px));
	}

	.bp-dots__dot {
		display: grid;
		place-items: center;
		width: 18px;
		height: 20px;
		cursor: pointer;
		transition: width 200ms cubic-bezier(0.2, 0, 0, 1);
	}

	.bp-dots__dot::before {
		content: '';
		width: 6px;
		height: 6px;
		border-radius: 3px;
		background: var(--bp-muted);
		opacity: 0.5;
		transition:
			width 200ms cubic-bezier(0.2, 0, 0, 1),
			background-color 200ms,
			opacity 200ms;
	}

	.bp-dots__dot[aria-selected='true'] {
		width: 30px;
	}

	.bp-dots__dot[aria-selected='true']::before {
		width: 18px;
		background: var(--bp-accent);
		opacity: 1;
	}

	.bp-dots__dot:focus-visible {
		outline: 2px solid color-mix(in srgb, var(--bp-accent) 60%, transparent);
		outline-offset: -2px;
		border-radius: 6px;
	}

	.bp-sheet .bp-card {
		flex: 0 0 100%;
		cursor: auto;
		scroll-snap-align: center;
	}

	.bp-wires--narrow {
		z-index: 3;
	}

	/* Карточка как группа строк libadwaita: заголовок, список вариантов с галочкой, пояснение снизу */
	.bp-card {
		position: relative;
		border-radius: 12px;
		background: var(--bp-card);
		box-shadow:
			0 0 0 1px var(--bp-border),
			0 1px 3px var(--bp-shadow),
			0 8px 24px color-mix(in srgb, var(--bp-shadow) 60%, transparent);
		cursor: grab;
		animation: fadeIn 420ms calc(260ms + var(--lane) * 50ms) cubic-bezier(0.2, 0, 0, 1) both;
		transition: box-shadow 160ms;
	}

	.bp-card[data-lit] {
		box-shadow:
			0 0 0 1px color-mix(in srgb, var(--bp-accent) 70%, transparent),
			0 1px 3px var(--bp-shadow),
			0 8px 24px color-mix(in srgb, var(--bp-shadow) 60%, transparent);
	}

	.bp-card__pulse {
		position: absolute;
		inset: 0;
		border-radius: inherit;
		pointer-events: none;
	}

	.bp-card__pulse--on {
		animation: cardPulse 1100ms cubic-bezier(0.2, 0, 0, 1) 300ms;
	}

	@keyframes cardPulse {
		0% {
			box-shadow: 0 0 0 0 color-mix(in srgb, var(--bp-accent) 60%, transparent);
		}
		100% {
			box-shadow: 0 0 0 14px transparent;
		}
	}

	.bp-card__head {
		display: flex;
		align-items: center;
		gap: 4px;
		padding: 10px 8px 6px 14px;
	}

	.bp-card__index {
		flex: none;
		min-width: 20px;
		height: 20px;
		margin-right: 6px;
		padding: 0 5px;
		border-radius: 10px;
		background: var(--bp-hover);
		color: var(--bp-muted);
		font-size: 11px;
		font-weight: 600;
		line-height: 20px;
		text-align: center;
		font-variant-numeric: tabular-nums;
		box-sizing: border-box;
		transition: background-color 160ms, color 160ms;
	}

	.bp-card[data-lit] .bp-card__index {
		background: var(--bp-accent);
		color: var(--bp-on-accent);
	}

	.bp-card__title {
		flex: 1;
		min-width: 0;
		font-size: 14px;
		font-weight: 600;
		line-height: 20px;
	}

	.bp-card__icon {
		display: grid;
		flex: none;
		place-items: center;
		width: 28px;
		height: 28px;
		border-radius: 50%;
		color: var(--bp-muted);
		cursor: pointer;
		transition: background-color 140ms, color 140ms;
	}

	.bp-card__icon :global(.glyph) {
		width: 14px;
		height: 14px;
	}

	.bp-card__icon:hover {
		background: var(--bp-hover);
		color: var(--bp-text);
	}

	.bp-list {
		display: flex;
		flex-direction: column;
		gap: 1px;
		padding: 0 6px 6px;
	}

	.bp-card__switch {
		display: flex;
		margin-left: 4px;
	}

	/* Сегменты в духе Adwaita: варианты в одной плашке, выбранный — акцентом; точка под вариантом по умолчанию */
	.bp-segments {
		display: flex;
		gap: 2px;
		margin: 2px 10px 10px;
		padding: 2px;
		border-radius: 10px;
		background: var(--bp-hover);
	}

	.bp-segment {
		position: relative;
		flex: 1 1 0;
		min-width: 0;
		height: 34px;
		padding: 0 6px;
		overflow: hidden;
		border-radius: 8px;
		color: var(--bp-text);
		font-size: 13px;
		font-weight: 500;
		text-overflow: ellipsis;
		white-space: nowrap;
		cursor: pointer;
		transition: background-color 140ms, color 140ms;
	}

	.bp-segment:hover {
		background: var(--bp-hover);
	}

	.bp-segment[aria-checked='true'] {
		background: var(--bp-accent);
		color: var(--bp-on-accent);
		font-weight: 600;
	}

	.bp-segment[data-default]::after {
		content: '';
		position: absolute;
		bottom: 4px;
		left: 50%;
		width: 3px;
		height: 3px;
		border-radius: 50%;
		background: currentColor;
		opacity: 0.5;
		transform: translateX(-50%);
	}

	.bp-segment:focus-visible {
		outline: 2px solid color-mix(in srgb, var(--bp-accent) 60%, transparent);
		outline-offset: -2px;
	}

	.bp-row {
		display: flex;
		align-items: center;
		gap: 10px;
		width: 100%;
		min-height: 36px;
		padding: 6px 8px;
		border-radius: 8px;
		color: var(--bp-text);
		font-size: 13.5px;
		line-height: 18px;
		text-align: left;
		cursor: pointer;
		box-sizing: border-box;
		transition: background-color 140ms;
	}

	.bp-row:hover {
		background: var(--bp-hover);
	}

	.bp-row:active {
		background: var(--bp-active);
	}

	.bp-row:disabled {
		color: var(--bp-muted);
		background: none;
		cursor: default;
	}

	/* Вариант, который сейчас показан на образце наведением: галочка-призрак */
	.bp-row[data-previewing] .bp-row__check {
		opacity: 0.35;
	}

	.bp-row__title {
		flex: 1;
		min-width: 0;
	}

	.bp-row__default {
		color: var(--bp-muted);
		white-space: nowrap;
	}

	.bp-row__check {
		flex: none;
		color: var(--bp-accent);
		opacity: 0;
	}

	.bp-row:is([aria-checked='true'], [data-selected]) .bp-row__check {
		opacity: 1;
	}

	/* Две строки под пояснение заранее: при смене варианта карточка почти не меняет высоту */
	.bp-card__hint {
		min-height: calc(2 * 16px + 19px);
		margin: 0;
		padding: 8px 14px 11px;
		border-top: 1px solid var(--bp-border);
		color: var(--bp-muted);
		font-size: 12px;
		line-height: 16px;
	}

	.bp-row:focus-visible,
	.bp-card__icon:focus-visible,
	.bp-btn:focus-visible {
		outline: 2px solid color-mix(in srgb, var(--bp-accent) 60%, transparent);
		outline-offset: -2px;
	}

	/* Панель поверх холста: заголовок (или вкладки элементов) ровно по центру окна, кнопки на подложках по краям — боковые
	   колонки равные, поэтому разная ширина «Готово» и инструментов центр не сдвигает. Между ними холст остаётся доступен */
	.bp-bar {
		position: absolute;
		top: 0;
		right: 0;
		left: 0;
		z-index: 4;
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
		align-items: center;
		gap: 12px;
		height: 56px;
		padding: 0 12px;
		padding-top: env(safe-area-inset-top, 0px);
		pointer-events: none;
	}

	.bp-bar > :not(.bp-heading) {
		pointer-events: auto;
	}

	.bp-osd {
		border-radius: 10px;
		background: var(--bp-card);
		box-shadow:
			0 0 0 1px var(--bp-border),
			0 2px 8px var(--bp-shadow);
	}

	.bp-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 6px;
		height: 34px;
		padding: 0 12px;
		border-radius: 8px;
		color: var(--bp-text);
		font-size: 14px;
		font-weight: 600;
		cursor: pointer;
		transition: background-color 140ms, color 140ms, opacity 140ms;
	}

	.bp-btn:hover {
		background: var(--bp-hover);
	}

	.bp-btn:active,
	.bp-btn[aria-pressed='true'] {
		background: var(--bp-active);
	}

	.bp-btn[aria-pressed='true'] {
		color: var(--bp-accent);
	}

	.bp-btn:disabled {
		opacity: 0.4;
		background: none;
		cursor: default;
	}

	.bp-btn--icon {
		width: 34px;
		padding: 0;
		touch-action: none;
		-webkit-touch-callout: none;
	}

	.bp-back {
		justify-self: start;
		padding-left: 8px;
	}

	.bp-heading {
		position: relative;
		display: flex;
		flex-direction: column;
		align-items: center;
		min-width: 0;
		text-align: center;
	}

	/* Варианты элемента висят под вкладками, не меняя высоту панели */
	.bp-heading__variants {
		position: absolute;
		top: calc(100% + 8px);
		left: 50%;
		transform: translateX(-50%);
	}

	.bp-variants .bp-tab {
		height: 30px;
		padding: 0 12px;
		font-size: 13px;
	}

	.bp-heading__title {
		max-width: 100%;
		overflow: hidden;
		font-size: 15px;
		font-weight: 700;
		line-height: 20px;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.bp-heading__subtitle {
		color: var(--bp-muted);
		font-size: 12px;
		line-height: 16px;
	}

	/* Вкладки элементов: сегменты на подложке, выбранный — акцентом */
	.bp-tabs {
		display: flex;
		gap: 2px;
		padding: 2px;
		pointer-events: auto;
	}

	.bp-tab {
		height: 34px;
		padding: 0 14px;
		border-radius: 8px;
		color: var(--bp-muted);
		font-size: 14px;
		font-weight: 600;
		white-space: nowrap;
		cursor: pointer;
		transition: background-color 140ms, color 140ms;
	}

	.bp-tab:hover {
		background: var(--bp-hover);
		color: var(--bp-text);
	}

	.bp-tab[aria-selected='true'] {
		background: var(--bp-active);
		color: var(--bp-accent);
	}

	.bp-tab:focus-visible {
		outline: 2px solid color-mix(in srgb, var(--bp-accent) 60%, transparent);
		outline-offset: -2px;
	}

	.bp-picker {
		max-width: 100%;
		pointer-events: auto;
	}

	.bp-picker__button {
		max-width: 100%;
		gap: 4px;
	}

	.bp-picker__chevron {
		flex: none;
		color: var(--bp-muted);
		transition: transform 160ms;
	}

	.bp-picker__chevron--open {
		transform: rotate(180deg);
	}

	.bp-popover--center {
		right: auto;
		left: 50%;
		width: 200px;
		transform: translateX(-50%);
	}

	.bp-tools {
		display: flex;
		justify-self: end;
		align-items: center;
		gap: 2px;
		padding: 2px;
	}

	.bp-tools__sep {
		width: 1px;
		height: 18px;
		margin: 0 3px;
		background: var(--bp-border);
	}

	.bp-zoom-value {
		min-width: 46px;
		color: var(--bp-muted);
		font-size: 13px;
		font-weight: 500;
		text-align: center;
		font-variant-numeric: tabular-nums;
	}

	.bp-menu {
		position: relative;
	}

	.bp-popover {
		position: absolute;
		top: calc(100% + 8px);
		right: -2px;
		display: flex;
		flex-direction: column;
		gap: 1px;
		width: 240px;
		max-height: calc(100dvh - 120px);
		padding: 6px;
		overflow-y: auto;
		border-radius: 12px;
		background: var(--bp-card);
		box-shadow:
			0 0 0 1px var(--bp-border),
			0 6px 24px var(--bp-shadow);
	}

	.bp-popover__title {
		margin: 6px 8px 2px;
		color: var(--bp-muted);
		font-size: 12px;
		font-weight: 600;
		line-height: 16px;
	}

	.bp-popover__sep {
		height: 1px;
		margin: 4px 2px;
		background: var(--bp-border);
	}

	/* Нижняя плашка: подсказка, отмена правки или «как было» */
	.bp-bottom {
		position: absolute;
		bottom: calc(16px + env(safe-area-inset-bottom, 0px));
		left: 50%;
		z-index: 4;
		display: grid;
		max-width: calc(100% - 32px);
		transform: translateX(-50%);
		pointer-events: none;
	}

	.bp-chip {
		display: flex;
		grid-area: 1 / 1;
		align-items: center;
		gap: 12px;
		margin: 0;
		padding: 8px 16px;
		border-radius: 18px;
		background: var(--bp-card);
		box-shadow:
			0 0 0 1px var(--bp-border),
			0 2px 8px var(--bp-shadow);
		color: var(--bp-text);
		font-size: 13px;
		line-height: 18px;
		text-align: center;
		pointer-events: auto;
	}

	.bp-chip--hint {
		color: var(--bp-muted);
		pointer-events: none;
		animation: fadeIn 500ms 700ms both;
	}

	.bp-chip--accent {
		background: var(--bp-accent);
		color: var(--bp-on-accent);
		font-weight: 600;
	}

	.bp-chip__action {
		margin: -4px -8px -4px 0;
		padding: 4px 8px;
		border-radius: 8px;
		color: var(--bp-accent);
		font-weight: 600;
		white-space: nowrap;
		cursor: pointer;
	}

	.bp-chip__action:hover {
		background: var(--bp-hover);
	}

	@media (max-width: 719px) {
		.bp-heading__subtitle,
		.bp-back span {
			display: none;
		}

		.bp-back {
			width: 34px;
			padding: 0;
		}

		.bp-bottom {
			bottom: calc(14px + env(safe-area-inset-bottom, 0px));
			width: max-content;
		}

		.bp-chip {
			font-size: 12.5px;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.bp-grid,
		.bp-card,
		.bp-chip--hint,
		.bp-narrow__sample {
			animation: none;
		}
	}
</style>
