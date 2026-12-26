<script lang="ts">
	import { appear, disappear } from '$lib/themes/appear';
	import { hasSelectionMenu, onSelectionItem, setSelectionItem } from '$lib/capacitor/selectionMenu';
	import { placePill } from './quotePlace';

	/*
	 * «Цитировать» для выделенного текста поста или комментария. В приложении для Android это пункт системного меню
	 * выделения. Браузер свои пункты туда не пускает, поэтому там рядом с выделением встаёт таблетка: только когда оно
	 * закончено, и не под системным меню. На время прокрутки и правки выделения она пропадает
	 */

	const TITLE = 'Цитировать';
	/** Сколько выделение должно простоять без изменений: маркерами на телефоне его двигают рывками */
	const SETTLE_MS = { mouse: 120, touch: 300 };
	/** Тап по таблетке в части браузеров снимает выделение раньше, чем придёт click */
	const CLICK_MS = 300;

	interface Quote {
		/** Ключ комментария или `null`, если цитируют сам пост */
		key: string | null;
		text: string;
	}

	interface Selected extends Quote {
		/** Часть выделения внутри источника */
		range: Range;
		/** Выделяли снизу вверх */
		backward: boolean;
	}

	let {
		section,
		active,
		onquote
	}: {
		/** Секция комментариев: по ней находим экран со своим постом */
		section: HTMLElement | undefined;
		/** Экран виден и писать можно */
		active: boolean;
		onquote: (key: string | null, text: string) => void;
	} = $props();

	let shown = $state.raw<(Selected & { touch: boolean }) | null>(null);
	let pill: HTMLElement | undefined;

	/**
	 * Текст, который можно процитировать: блоки поста (без кнопок и карточки автора под ними) или комментарий,
	 * у которого есть «Ответить» (удалённые и скрытые не подходят)
	 */
	function sourceOf(node: Node): { first: Element; last: Element; key: string | null } | null {
		const from = node instanceof Element ? node : node.parentElement;
		// .post-page — только открытый пост: у карточек рекомендаций внизу экрана блоки такие же
		const post = from?.closest('.post-blocks')?.closest('.post-page');
		if (post) {
			// Вставленная в текст карточка другого поста лежит внутри его блоков: последней она не считается
			const blocks = [...post.querySelectorAll('.post-blocks')].filter((el) => !el.parentElement?.closest('.post-blocks'));
			return { first: blocks[0], last: blocks[blocks.length - 1], key: null };
		}
		const el = from?.closest('.comment-item__text');
		const item = el?.closest('.comment-item');
		if (!el || !item?.querySelector(':scope > .comment-item__content > .comment-item__action')) return null;
		return { first: el, last: el, key: item.id.replace('comment-', '') };
	}

	const squeeze = (value: unknown) => String(value).replace(/\s+/g, '');

	/** Выделение лежит в одном источнике. Края могут выступать за него: тройной щелчок кончается уже в следующем комментарии */
	function read(): Selected | null {
		const selection = getSelection();
		if (!selection || selection.isCollapsed || !selection.rangeCount) return null;
		const whole = selection.getRangeAt(0);
		const source = sourceOf(whole.startContainer) ?? sourceOf(whole.endContainer);
		if (!source || !section?.closest('.post-screen')?.contains(source.first)) return null;
		const range = document.createRange();
		range.setStartBefore(source.first);
		range.setEndAfter(source.last);
		if (whole.compareBoundaryPoints(Range.START_TO_START, range) > 0) range.setStart(whole.startContainer, whole.startOffset);
		if (whole.compareBoundaryPoints(Range.END_TO_END, range) < 0) range.setEnd(whole.endContainer, whole.endOffset);
		// Текст Selection — то, что видно выделенным (без кнопок): снаружи источника его быть не должно
		const text = selection.toString().trim();
		if (!text || squeeze(text).length > squeeze(range).length) return null;
		const backward = selection.anchorNode === whole.endContainer && selection.anchorOffset === whole.endOffset;
		return { key: source.key, text, range, backward };
	}

	function quote({ key, text }: Quote) {
		shown = null;
		getSelection()?.removeAllRanges();
		onquote(key, text);
	}

	$effect(() => {
		if (!active) return;
		let timer: ReturnType<typeof setTimeout> | undefined;
		let touch = matchMedia('(pointer: coarse)').matches;
		let dragging = false;
		/** Выделение или прокрутка менялись, пока мышь была нажата */
		let changed = false;
		let pressed = false;
		const listeners = new AbortController();
		const options = { capture: true, passive: true, signal: listeners.signal };

		function show() {
			const found = read();
			// Системное меню появляется только от пальца, мыши в приложении нужна та же таблетка
			if (!found || (touch && hasSelectionMenu())) return;
			shown = { ...found, touch };
		}

		function update() {
			if (pressed) return;
			clearTimeout(timer);
			shown = null;
			if (dragging) changed = true;
			else if (getSelection()?.isCollapsed === false) timer = setTimeout(show, touch ? SETTLE_MS.touch : SETTLE_MS.mouse);
		}

		document.addEventListener('selectionchange', () => {
			if (hasSelectionMenu()) setSelectionItem(read() ? TITLE : undefined);
			update();
		}, options);
		window.addEventListener('scroll', update, options);
		window.addEventListener('resize', update, options);
		window.addEventListener('pointerdown', (e) => {
			touch = e.pointerType !== 'mouse';
			pressed = !!pill?.contains(e.target as Node);
			if (pressed) return;
			// На полосе прокрутки отпускание мыши не приходит
			dragging = !touch && e.clientX < document.documentElement.clientWidth;
			changed = false;
			// Нажатие мимо прячет таблетку: кнопка под ним может открыть меню или окно, а выделение не снимет
			clearTimeout(timer);
			shown = null;
		}, options);
		for (const type of ['pointerup', 'pointercancel']) {
			window.addEventListener(type, () => {
				dragging = false;
				if (pressed) {
					timer = setTimeout(() => {
						pressed = false;
						update();
					}, CLICK_MS);
				} else if (changed) {
					changed = false;
					update();
				}
			}, options);
		}
		const offItem = onSelectionItem(() => {
			const found = read();
			if (found) quote(found);
		});

		return () => {
			listeners.abort();
			offItem();
			clearTimeout(timer);
			setSelectionItem();
			shown = null;
		};
	});

	const place = ({ range, backward, touch }: NonNullable<typeof shown>) => (el: HTMLElement) => {
		pill = el;
		// Верхний слой: таблетку не обрезают и не сдвигают ни панорама веток, ни переходы страниц
		el.showPopover?.();
		const rects = [...range.getClientRects()].filter((r) => r.width && r.height);
		const style = getComputedStyle(el);
		const spot = rects.length
			? placePill({
					first: rects[0],
					last: rects[rects.length - 1],
					backward,
					touch,
					width: el.offsetWidth,
					height: el.offsetHeight,
					viewWidth: document.documentElement.clientWidth,
					top: parseFloat(style.scrollMarginTop) || 0,
					bottom: innerHeight - (parseFloat(style.scrollMarginBottom) || 0)
				})
			: null;
		if (!spot) el.style.display = 'none';
		else {
			el.style.left = `${spot.left}px`;
			el.style.top = `${spot.top}px`;
			appear('popoverIn')(el);
		}
		return () => {
			if (pill === el) pill = undefined;
		};
	};
</script>

{#if shown}
	{#key shown}
		{@const current = shown}
		<!-- Нажатие не должно снимать выделение -->
		<button
			type="button"
			class="quote-pill"
			popover="manual"
			data-haptic
			onmousedown={(e) => e.preventDefault()}
			onclick={() => quote(current)}
			{@attach place(current)}
			out:disappear|global={'popoverOut'}
		>
			<svg class="icon" width="16" height="16" aria-hidden="true"><use href="#entry_quote"></use></svg>
			{TITLE}
		</button>
	{/key}
{/if}

<style>
	/* Поля — видимая часть экрана между шапкой и нижней панелью: их читает `place` */
	.quote-pill {
		position: fixed;
		inset: auto;
		z-index: 95;
		display: flex;
		align-items: center;
		gap: 8px;
		height: 36px;
		margin: 0;
		padding: 0 14px 0 12px;
		border: 0;
		border-radius: 999px;
		overflow: visible;
		scroll-margin: var(--header-height, 0px) 0 0;
		background: var(--bg-card);
		box-shadow: var(--shadow-dropdown), 0 0 0 1px var(--border-subtle-2);
		color: var(--text-primary);
		font: inherit;
		font-size: 14px;
		font-weight: 500;
		line-height: 20px;
		white-space: nowrap;
		user-select: none;
		cursor: pointer;
	}

	.quote-pill:hover {
		background: var(--bg-card-hover);
	}

	.quote-pill .icon {
		flex-shrink: 0;
		color: var(--color-blue);
	}

	@media (pointer: coarse) {
		.quote-pill {
			height: 40px;
		}

		.quote-pill::after {
			content: '';
			position: absolute;
			inset: -2px 0;
		}
	}

	@media (max-width: 719px) {
		.quote-pill {
			scroll-margin-bottom: var(--mobile-bar-height, 0px);
		}
	}
</style>
