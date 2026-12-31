<script lang="ts">
	import ThemeLoader, { preloadThemeComponent } from '$lib/themes/ThemeLoader.svelte';
	import PostOverlay from '$lib/components/PostOverlay.svelte';
	import ProfileContent from '$lib/components/ProfileContent.svelte';
	import ProfileDetailsContent from '$lib/components/ProfileDetailsContent.svelte';
	import RepostsContent from '$lib/components/RepostsContent.svelte';
	import { loadSettingsOverlay } from '$lib/components/settings/load';
	import TagContent from '$lib/components/TagContent.svelte';
	import SearchContent from '$lib/components/SearchContent.svelte';
	import DraftsContent from '$lib/components/DraftsContent.svelte';
	import TopContent from '$lib/components/TopContent.svelte';
	import BookmarksContent from '$lib/components/BookmarksContent.svelte';
	import NotificationsContent from '$lib/components/NotificationsContent.svelte';
	import MessagesContent from '$lib/components/MessagesContent.svelte';
	import AccountContent from '$lib/components/AccountContent.svelte';
	import EditorOverlay from '$lib/components/overlays/EditorOverlay.svelte';
	import LightboxOverlay from '$lib/components/overlays/LightboxOverlay.svelte';
	import SupportOverlay from '$lib/components/overlays/SupportOverlay.svelte';
	import ContextMenu from '$lib/components/ContextMenu.svelte';
	import { coldLayers, layerHiding, openDtfUrl, overlayReuser, preloadLightbox } from '$lib/navigation';
	import ModalShell from '$lib/components/overlays/ModalShell.svelte';
	import { dotsAtRest, dropSplash, hideSplash, holdSplash, introDone, showWelcomeBackdrop, splashDisabled } from '$lib/splash';
	import { assetsReady, nextPaint, pageReady } from '$lib/ready';
	import { lockScroll } from '$lib/scrollLock';
	import { watchUserScroll } from '$lib/watchUserScroll';
	import { setupCompleted } from '$lib/storage/setup.svelte';
	import { page } from '$app/state';
	import { onMount, tick, untrack } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import { fade } from 'svelte/transition';
	import { dev } from '$app/env';
	import type { ThemeComponents } from '$lib/themes/contract';
	import { MOBILE_BREAKPOINT } from '$lib/themes/types';
	import { cleanupHangingBio } from '$lib/api/sources/bio-auth';
	import { sourceUpdates } from '$lib/api/sources/updates.svelte';
	import { api } from '$lib/api/index.svelte';
	import { radio } from '$lib/radio/player.svelte';
	import { startTracking, type TickContext } from '$lib/storage/stats.svelte';
	import { autoSync, startAutoSync } from '$lib/sync/autoSync';
	import { proxyChangeNotice, settings } from '$lib/storage/settings.svelte';
	import { applyAppIcon, setUnreadBadge } from '$lib/icons';
	import { pwa } from '$lib/pwa.svelte';
	import { push } from '$lib/push.svelte';
	import { initCapacitor, syncBackHandler, updateStatusBar } from '$lib/capacitor';
	import { setIosHapticsEnabled, startIosHaptics } from '$lib/haptics';
	
	import '../app.css';
	import svgSpriteDefs from 'virtual:svg-sprite';
	import { applyPalette, paletteModeSelection, resolvePalette, type PaletteSettings } from '$lib/themes/palette';
	import { activeTheme } from '$lib/themes/index.svelte';
	import { play, playChildren, reducedMotion } from '$lib/motion';
	import { feed } from '$lib/feed.svelte';
	import { loadThemeStyles, themeSettingsSchema } from '$lib/themes/registry';
	import { activeThemeSettings } from '$lib/themes/settings.svelte';
	import { abortTransition, headerBottomOf, holdIncoming, incomingReady, pageTransition, peekPanel, shouldTransition, startTransition } from '$lib/pageTransition.svelte';
	import { currentUser } from '$lib/api/currentUser.svelte';
	import { donationAccount } from '$lib/api/donationAccount.svelte';
	import { notifications } from '$lib/api/notifications.svelte';
	import { messenger } from '$lib/api/messenger.svelte';
	import { authStorage } from '$lib/storage/auth.svelte';
	import { swipeBack, swipeBackGesture } from '$lib/swipeBack.svelte';
	
	let { children } = $props();
	let showWelcome = $state(false);
	// Заставка и приветствие позади: до этого плашке обновления поверх них не место
	let launched = $state(false);
	let WelcomeComp = $state<typeof import('$lib/components/Welcome.svelte').default>();
	let SettingsComp = $state<typeof import('$lib/components/SettingsOverlay.svelte').default>();
	const loadSettings = () => loadSettingsOverlay().then((m) => void (SettingsComp = m.default));

	const mobile = new MediaQuery(`max-width: ${MOBILE_BREAKPOINT}px`);
	const FULLSCREEN_MODALS = new Set<App.OverlayData['type']>(['settings', 'login', 'editor']);
	const startupModal = untrack(() => page.data.linkedModal?.type);
	const { promise: startupModalReady, resolve: markStartupModalReady } = Promise.withResolvers<void>();

	// Компонент темы, который окно должно загрузить до показа (иначе оно мелькает спиннером)
	const MODAL_COMPONENT: Partial<Record<App.OverlayData['type'], keyof ThemeComponents>> = {
		login: 'LoginModal',
		editor: 'EditorScreen'
	};

	// Закрытие страницы-оверлея. Svelte не уничтожает элемент, пока идёт переход, поэтому короткий
	// переход переносит размонтирование (тысячи узлов поста) на кадр позже показа ленты.
	// Анимации ухода у страниц нет: лента под ними показывается сразу и встала бы рядом.
	function deferDestroy(node: HTMLElement) {
		node.style.display = 'none';
		return { duration: 1 };
	}
	
	// Геометрия страницы, которую закрывают: снимается до того, как DOM поменяет слои
	let leaving: { layer: string; rect: DOMRect } | undefined;
	// Конец анимации ухода последней закрытой страницы: после него показывается холодный слой
	let leaveDone: Promise<unknown> | undefined;

	/**
	 * Закрытие страницы с анимацией темы (`pageOut`): страница остаётся на месте, но «прилипает» к окну, пока тает поверх ленты,
	 * которая проявляется под ней. Без анимации темы работает короткий `deferDestroy`.
	 */
	function leavePage(node: HTMLElement) {
		// Страницу увёл свайп «назад»: она уже за краем экрана
		if (swipeBack.swiped(node.dataset.layer)) return deferDestroy(node);
		const anim = activeTheme.motion?.pageOut;
		const screen = node.firstElementChild as HTMLElement | null;
		const from = leaving && leaving.layer === node.dataset.layer ? leaving.rect : undefined;
		if (!anim || reducedMotion() || !screen || !from?.height) return deferDestroy(node);

		// Слой ограничен экраном (длинная страница с размытием иначе рендерилась бы целиком): прокруткой внутри него показываем ту же часть
		const headerBottom = headerBottomOf();
		const top = Math.max(from.top, headerBottom);
		Object.assign(screen.style, { position: 'fixed', top: `${top}px`, left: `${from.left}px`, width: `${from.width}px`, height: `${innerHeight - top}px`, overflow: 'hidden', margin: '0', zIndex: '90', pointerEvents: 'none' });
		if (top !== from.top) screen.scrollTop = top - from.top;
		// Тема может оформить уходящий экран (например, сделать непрозрачным): он уничтожается вместе с атрибутом
		screen.setAttribute('data-leaving', '');
		leaveDone = screen.animate(anim.keyframes, { duration: anim.duration, easing: anim.easing, fill: 'forwards' }).finished.catch(() => {});
		return { duration: anim.duration };
	}

	// «Назад» SvelteKit отдаёт копию состояния из истории: у каждого слоя новый объект с теми же данными. Страницы под
	// ним (профиль, тег) зависят от пропсов через этот объект и заново запускали загрузку: длинная лента строилась с нуля
	// со спиннером и теряла место. Слою с теми же данными возвращаем прежний объект
	const reuseOverlays = overlayReuser();
	let overlays = $derived(reuseOverlays(page.state.overlays || []));

	// Для статистики: где пользователь и какой пост у него открыт (под верхним оверлеем посты не считаются)
	let statsContext = $derived.by((): TickContext => {
		const theme = activeTheme.id;
		const top = overlays.findLast(o => o.presentation === 'page');
		if (top?.type === 'post') return { area: 'post', theme, post: `${top.data.sourceId ?? 'dtf'}_${top.data.postId}` };
		if (top) return { area: top.type === 'profile' || top.type === 'profileDetails' ? 'profile' : 'other', theme };

		const route = page.route.id ?? '';
		if (route === '/') return { area: 'feed', theme };
		if (route.startsWith('/post/')) return { area: 'post', theme, post: `${page.url.searchParams.get('source') || 'dtf'}_${page.params.id}` };
		return { area: route.startsWith('/u/') ? 'profile' : 'other', theme };
	});

	// Determine the topmost 'page' overlay. Layers beneath it should be hidden.
	let topmostPageOverlayIndex = $derived(overlays.findLastIndex(o => o.presentation === 'page'));

	// Лента и страницы до верхней, снизу вверх: расстояние до верха решает, хранит ли слой раскладку
	let pageLayers = $derived(['__feed__', ...overlays.slice(0, topmostPageOverlayIndex + 1).filter(o => o.presentation === 'page').map(o => o.id)]);
	const typeOf = (layer: string) => overlays.find(o => o.id === layer)?.type ?? 'feed';
	// Холодные слои побывали в `deep` и раскладку не хранят. «Назад» на такой слой (`restoreCold`): пока уходит закрытая
	// страница (`wait`), он остаётся скрытым, потом встаёт в поток невидимым (`layout`) и проявляется
	let cold = new Set<string>();
	let restoring = $state<{ layer: string; phase: 'wait' | 'layout' } | null>(null);
	let restoreEpoch = 0;
	const hiddenAs = (layer: string, type: 'feed' | App.OverlayState['type'], shown: boolean) =>
		restoring?.layer === layer && restoring.phase === 'wait' ? 'under' : shown ? undefined : layerHiding(type, pageLayers.length - 1 - pageLayers.indexOf(layer));

	// Метка у детей слоя, по которой его прячет CSS. С `> *` Chrome при каждом показе слоя пересчитывал стили всего его
	// поддерева (страница с 1000 комментариев — десятки тысяч элементов, секунды на телефоне): по универсальному селектору
	// инвалидацию не сузить. Атрибут, а не класс: динамический class Svelte перезаписывает целиком
	const markLayerRoots = (layer: HTMLElement) => {
		const mark = () => {
			for (const child of layer.children) child.setAttribute('data-layer-root', '');
		};
		mark();
		const observer = new MutationObserver(mark);
		observer.observe(layer, { childList: true });
		return () => observer.disconnect();
	};

	// Модалки и просмотр картинок закрывают страницу целиком: она под ними не прокручивается
	// Окно под верхней страницей (настройки → профиль) скрыто и не блокирует её прокрутку
	let hasModalActive = $derived(overlays.some((o, i) => o.presentation !== 'page' && i > topmostPageOverlayIndex));
	// Не `style:overflow` у <svelte:body>: там Svelte его молча отбрасывает
	$effect(() => {
		if (hasModalActive || showWelcome || proxyChangeNotice.items) return lockScroll();
	});
	
	// Scroll Restoration Stack
	let scrollPositions = new Map<string, number>();
	/** Последний обработанный focusNonce открытого поста: смена nonce означает явный переход к комментарию/якорю, а не возврат «Назад» */
	let lastFocusNonces = new Map<string, number>();

	$effect(() => {
		// Очищаем сохранённый скролл для закрытых оверлеев
		const activeIds = new Set(overlays.map((o) => o.id));
		for (const key of scrollPositions.keys()) {
			if (key !== '__feed__' && !activeIds.has(key)) {
				scrollPositions.delete(key);
			}
		}
		for (const key of lastFocusNonces.keys()) {
			if (!activeIds.has(key)) {
				lastFocusNonces.delete(key);
			}
		}
	});
	let activeScrollId = $derived(overlays.findLast(o => o.presentation === 'page')?.id ?? '__feed__');
	let previousScrollId = '__feed__';
	let previousDepth = 0;
	let lastTransitionedTo = '__feed__';
	// Слой, к которому вернулись, отменив переход: его возвращает сам переход, своя анимация появления не нужна
	let returnedTo: string | undefined;

	// Отложенное восстановление прокрутки для слоёв, чьё содержимое подгружается асинхронно
	let pendingScroll: { layer: string; target: number } | undefined;
	let scrollObserver: ResizeObserver | undefined;
	let cancelPendingTimeout: ReturnType<typeof setTimeout> | undefined;
	let stopPendingUserScroll: (() => void) | undefined;

	function stopPendingScroll() {
		pendingScroll = undefined;
		scrollObserver?.disconnect();
		scrollObserver = undefined;
		if (cancelPendingTimeout) {
			clearTimeout(cancelPendingTimeout);
			cancelPendingTimeout = undefined;
		}
		stopPendingUserScroll?.();
		stopPendingUserScroll = undefined;
	}

	function startPendingScroll(layer: string, target: number) {
		stopPendingScroll();
		if (target <= 0 || typeof ResizeObserver === 'undefined' || typeof document === 'undefined') return;

		pendingScroll = { layer, target };

		// Пользователь крутит колесо, свайпает или нажимает клавиши прокрутки — отменяем, чтобы не бороться с жестами
		stopPendingUserScroll = watchUserScroll(stopPendingScroll);

		cancelPendingTimeout = setTimeout(stopPendingScroll, 10_000);

		// Прокрутка ставится прямо в колбэке: он идёт после раскладки того же кадра, до отрисовки. Через rAF позиция
		// вставала кадром позже роста страницы, и на этом кадре был виден её верх. Петли нет: прокрутка размеров не меняет
		scrollObserver = new ResizeObserver(() => {
			if (!pendingScroll || pendingScroll.layer !== activeScrollId) {
				stopPendingScroll();
				return;
			}
			window.scrollTo({ top: pendingScroll.target, left: 0, behavior: 'instant' });
			if (Math.abs(window.scrollY - pendingScroll.target) <= 1) stopPendingScroll();
		});

		if (document.documentElement) scrollObserver.observe(document.documentElement);
		else if (document.body) scrollObserver.observe(document.body);
	}

	/**
	 * Возврат на холодный слой: закрытая страница уходит над экраном ожидания, а слой в это время скрыт и ничего не стоит.
	 * Потом он встаёт в поток невидимым (вся раскладка — одна задача, но уже не поверх анимации), прокрутка доводится, пока
	 * не устоится три кадра подряд (не дольше секунды), и догружаются картинки на экране. Только тогда ожидание гаснет,
	 * а слой проявляется. Любой новый переход меняет эпоху, и восстановление молча бросается
	 */
	async function restoreCold(layer: string, target: number) {
		const epoch = restoreEpoch;
		const alive = () => epoch === restoreEpoch;
		await leaveDone;
		await nextPaint();
		if (!alive()) return;
		restoring = { layer, phase: 'layout' };
		cold.delete(layer);
		await tick();
		const onTarget = () => Math.abs(window.scrollY - target) <= 1;
		window.scrollTo({ top: target, left: 0, behavior: 'instant' });
		const screen = document.querySelector(`[data-layer="${layer}"]`)?.firstElementChild as HTMLElement | null;
		const assets = screen ? assetsReady(screen, 700) : undefined;
		let stable = 0;
		let height = -1;
		for (const start = performance.now(); stable < 3 && performance.now() - start < 1000; ) {
			await new Promise(requestAnimationFrame);
			if (!alive()) return;
			if (!onTarget()) window.scrollTo({ top: target, left: 0, behavior: 'instant' });
			const h = document.documentElement.scrollHeight;
			stable = h === height && onTarget() ? stable + 1 : 0;
			height = h;
		}
		await assets;
		if (!alive()) return;
		restoring = null;
		await tick();
		const motion = activeTheme.motion;
		const el = document.querySelector(`[data-layer="${layer}"]`);
		if (el) playChildren(el, motion?.pageIn ?? motion?.pageBack);
		// Страница дорастёт уже после показа (подгрузка): доводим, как при обычном возврате
		if (!onTarget()) startPendingScroll(layer, target);
	}

	$effect.pre(() => {
		// Save scroll of the outgoing layer before DOM hides it
		if (activeScrollId !== previousScrollId) {
			// Новая страница перехода ещё у верха окна сдвигом, окно стоит на старой: её прокрутка — 0
			// Холодный слой ещё не показан: его прокрутка — та, на которую он вставал
			const scroll = untrack(() => restoring)?.layer === previousScrollId ? (scrollPositions.get(previousScrollId) ?? 0) : pageTransition.isIncoming(previousScrollId) ? 0 : pendingScroll?.layer === previousScrollId ? pendingScroll.target : window.scrollY;
			scrollPositions.set(previousScrollId, scroll);
			const outgoing = document.querySelector(`[data-layer="${previousScrollId}"]`)?.firstElementChild as HTMLElement | null;
			leaving = outgoing ? { layer: previousScrollId, rect: outgoing.getBoundingClientRect() } : undefined;

			untrack(() => {
				const isOpeningPage = overlays.length > previousDepth && overlays[overlays.length - 1]?.presentation === 'page';
				if (isOpeningPage && outgoing && shouldTransition() && lastTransitionedTo !== activeScrollId) {
					lastTransitionedTo = activeScrollId;
					startTransition(previousScrollId, activeScrollId, outgoing);
				} else if (overlays.length < previousDepth) {
					lastTransitionedTo = '__feed__';
					if (pageTransition.active) {
						returnedTo = activeScrollId;
						abortTransition();
					}

				}
				// ponytail: запись в состояние из эффекта — решение нужно до обновления DOM, иначе холодный слой
				// раскладывается в этой же задаче, до первого кадра анимации ухода. Новый переход отменяет прежнее восстановление
				restoreEpoch++;
				const closing = overlays.length < previousDepth;
				restoring = closing && cold.has(activeScrollId) && activeTheme.motion?.pageOut && !reducedMotion() ? { layer: activeScrollId, phase: 'wait' } : null;
				cold = coldLayers(cold, pageLayers.map((layer) => [layer, hiddenAs(layer, typeOf(layer), layer === activeScrollId)]));
			});
		}
	});

	$effect(() => {
		const activeOverlay = topmostPageOverlayIndex >= 0 ? overlays[topmostPageOverlayIndex] : undefined;
		const activeFocusNonce = activeOverlay?.type === 'post' ? activeOverlay.data.focusNonce : undefined;
		const jumpedToTarget = activeFocusNonce !== undefined && lastFocusNonces.get(activeScrollId) !== activeFocusNonce;
		if (activeFocusNonce !== undefined) lastFocusNonces.set(activeScrollId, activeFocusNonce);

		// Restore scroll of the incoming layer after DOM shows it
		if (activeScrollId !== previousScrollId) {
			// Ленту выбрали из-под страницы: у неё своя прокрутка (или начало, если это была та же лента)
			const feedScroll = activeScrollId === '__feed__' ? feed.consumeScrollTarget() : undefined;
			if (feedScroll !== undefined) scrollPositions.set('__feed__', feedScroll);
			const closing = overlays.length < previousDepth;
			// Пост открыли (или повторно перешли из уведомлений) на комментарий/якорь: прокрутку ставит сам пост.
			// При обычном возврате «Назад» focusNonce не меняется — сохраняем позицию чтения
			const hasPostTarget =
				activeOverlay?.type === 'post' &&
				(activeOverlay.data.commentId !== undefined || activeOverlay.data.toComments || activeOverlay.data.anchor !== undefined);
			if (hasPostTarget && (!closing || jumpedToTarget)) {
				scrollPositions.delete(activeScrollId);
			}
			const savedScroll = scrollPositions.get(activeScrollId) || 0;
			const layer = activeScrollId;
			previousScrollId = layer;
			stopPendingScroll();
			// Слой показал свайп «назад»: он уже стоит на месте, анимация появления не нужна
			const landed = swipeBack.land(layer);
			// Холодный слой ещё скрыт: прокрутит и покажет его restoreCold, когда закрытая страница уйдёт
			const restore = untrack(() => restoring)?.layer === layer;
			if (restore) restoreCold(layer, savedScroll);
			// Новая страница перехода встаёт к верху окна сдвигом, а окно прокрутится на неё в конце перехода
			const incoming = pageTransition.isIncoming(layer);
			if (incoming) holdIncoming(document.querySelector(`[data-layer="${layer}"]`)?.firstElementChild as HTMLElement | null);
			// Сразу, до первой отрисовки слоя: иначе на кадр виден верх страницы. После tick позиция ставится ещё раз —
			// SvelteKit при возврате по истории прокручивает сам и может перебить
			else if (!restore && Math.abs(window.scrollY - savedScroll) > 1) {
				window.scrollTo({ top: savedScroll, left: 0, behavior: 'instant' });
			}
			tick().then(() => {
				if (restore) return;
				if (!incoming && Math.abs(window.scrollY - savedScroll) > 1) {
					window.scrollTo({ top: savedScroll, left: 0, behavior: 'instant' });
				}

				// Асинхронный контент (пост, комментарии, профиль) на первом кадре короче экрана и скролл сбивается браузером —
				// доводим его по мере роста страницы
				if (!incoming && savedScroll > 0 && Math.abs(window.scrollY - savedScroll) > 1) {
					startPendingScroll(layer, savedScroll);
				}

				if (landed) return;
				if (returnedTo === layer) {
					returnedTo = undefined;
					return;
				}

				// Если для входящего слоя запущен универсальный переход, анимацией занимается pageTransition
				if (pageTransition.isIncoming(layer)) {
					// Страницы без Reveal: запускаем их через incomingReady напрямую
					const root = document.querySelector(`[data-layer="${layer}"]`)?.firstElementChild as HTMLElement | null;
					if (root && !root.querySelector('.reveal')) incomingReady(layer, root);
					return;
				}

				// Слои сменяются мгновенно, поэтому новый проявляется, а не выскакивает.
				// На проскролленной ленте сдвиг многотысячепиксельного слоя рвёт кадры — берём pageIn (только прозрачность)
				const anim = closing && savedScroll < 300 ? (activeTheme.motion?.pageBack ?? activeTheme.motion?.pageIn) : activeTheme.motion?.pageIn;
				const target = document.querySelector(`[data-layer="${layer}"]`);
				if (target) playChildren(target, anim);
			});
		} else if (jumpedToTarget) {
			stopPendingScroll();
		}
		previousDepth = overlays.length;
	});

	// Стили темы подключаются лениво. data-theme ставится после загрузки стилей, чтобы не было
	// вспышки без оформления. Значение — цепочка тем ("my-fork dtf2022"), стили ищут тему через [data-theme~="..."]
	let themeReady = $state(false);
	$effect(() => {
		const chain = activeTheme.chain;
		let outdated = false;
		loadThemeStyles(chain).then(() => {
			if (!outdated) {
				document.documentElement.setAttribute('data-theme', chain.join(' '));
				themeReady = true;
			}
		});
		return () => (outdated = true);
	});
	
	// Ползунки темы выставляют CSS-переменные корня, флаги — data-атрибуты
	$effect(() => {
		const values = activeThemeSettings().value;
		const vars: Record<string, string> = {};
		for (const field of themeSettingsSchema(activeTheme.id)) {
			if (field.type === 'slider') Object.assign(vars, field.cssVars(Number(values[field.key] ?? field.default)));
		}
		const transparency = values.transparencyEffects !== undefined
			? Boolean(values.transparencyEffects)
			: (typeof window !== 'undefined' ? !window.matchMedia?.('(prefers-reduced-transparency: reduce)').matches : true);
		const dataset = document.documentElement.dataset;
		dataset.transparency = String(transparency);
		// Флаги redtf, в том числе у её форков. mobileTopBar — режим панели экрана вместо общей шапки, остальное решают стили темы
		const redtf = activeTheme.chain.includes('redtf');
		const flags = {
			headerBlur: redtf && values.headerBlur ? 'true' : undefined,
			centeredLayout: redtf && values.centeredLayout ? 'true' : undefined,
			floatingContent: redtf && values.floatingContent ? 'true' : undefined,
			mobileBarBlur: redtf && values.mobileBarBlur ? 'true' : undefined,
			mobileBarFloating: redtf && values.mobileBarFloating ? 'true' : undefined,
			mobileTopBar: redtf && values.mobileTopBar !== 'web' ? (values.mobileTopBarFloating ? 'floating' : 'attached') : undefined
		};
		for (const [name, value] of Object.entries(flags)) if (value) dataset[name] = value;
		const style = document.documentElement.style;
		for (const [name, value] of Object.entries(vars)) style.setProperty(name, value);
		return () => {
			Object.keys(vars).forEach((name) => style.removeProperty(name));
			delete dataset.transparency;
			for (const name in flags) delete dataset[name];
		};
	});

	// Настройки читаются реактивно, эффект синхронизирует только DOM и нативную панель.
	$effect(() => {
		const palettes = activeTheme.palettes;
		const themeValues = activeThemeSettings().value;
		const selection: PaletteSettings = {
			paletteMode: themeValues.paletteMode,
			lightPalette: themeValues.lightPalette,
			darkPalette: themeValues.darkPalette
		};
		const mode = paletteModeSelection(selection.paletteMode);
		const mql = window.matchMedia('(prefers-color-scheme: dark)');
		const update = () => {
			const palette = resolvePalette(palettes, selection, mql.matches);
			applyPalette(palette);
			updateStatusBar(palette.mode === 'dark').catch(() => {});
		};
		update();
		if (mode === 'auto') {
			mql.addEventListener('change', update);
			return () => mql.removeEventListener('change', update);
		}
	});

	// Применение активной иконки приложения (favicon, manifest, capacitor)
	const appIcon = $derived(settings.value.appIcon ?? 'default');
	const customIconData = $derived(settings.value.customIconData);
	$effect(() => {
		applyAppIcon(appIcon, customIconData);
	});

	// Индикатор непрочитанных на favicon вкладки или бейдже PWA
	$effect(() => {
		setUnreadBadge(notifications.unread + messenger.unread);
	});

	// Глобальный жизненный цикл сессии и уведомлений на уровне корня (работает при любом состоянии шапки)
	let prevSessionGen: number | undefined;
	$effect(() => {
		if (authStorage.isAuthenticated) {
			const gen = authStorage.generation;
			if (prevSessionGen !== gen) {
				if (prevSessionGen !== undefined) {
					currentUser.clear();
					donationAccount.clear();
					notifications.clear();
					messenger.clear();
				}
				// Статистика синхронизируется после входа и дальше сама, не чаще раза в полчаса
				currentUser.load().then(autoSync);
				// Веб-пуши этого браузера переходят к новому аккаунту (прежний снял подписку при выходе)
				push.restore();
				prevSessionGen = gen;
			}
			// Эффект срабатывает и при обновлении токенов: connect() при живой подписке ничего не делает
			notifications.connect();
			messenger.connect();
		} else {
			prevSessionGen = undefined;
			currentUser.clear();
			donationAccount.clear();
			notifications.clear();
			messenger.clear();
		}
	});

	// Прокрутка, на которую слой встанет после закрытия страницы над ним. Ленту могли выбрать из-под страницы:
	// её прокрутку забираем сейчас, тогда восстановление при закрытии возьмёт то же значение
	const backSwipe = swipeBackGesture({
		scrollOf(layer) {
			const feedScroll = layer === '__feed__' ? feed.consumeScrollTarget() : undefined;
			if (feedScroll !== undefined) scrollPositions.set('__feed__', feedScroll);
			return scrollPositions.get(layer) || 0;
		},
		isCold: (layer) => cold.has(layer)
	});

	// Когда закрывать нечего и включён предиктивный жест, «Назад» достаётся системе: она сама показывает анимацию выхода на главный экран
	$effect(() => syncBackHandler(settings.value.predictiveBack));
	$effect(() => setIosHapticsEnabled(settings.value.haptics !== false));

	/** Раз в сутки перечитывает манифесты источников; о каждой новой версии один раз сообщает тема */
	const checkSourceUpdates = () => void sourceUpdates.check();

	/** Заставка и приветствие ушли: теперь можно показывать плашки поверх страницы */
	function onLaunched() {
		launched = true;
		checkSourceUpdates();
	}

	onMount(() => {
		initCapacitor();
		// Панель экрана рисуется на первом же кадре: её компонент нужен раньше остальных
		preloadThemeComponent(activeTheme.chain, 'ScreenBar');
		cleanupHangingBio(true);
		pwa.init();
		push.refresh();
		void api.restoreSession();
		// Нажатие на веб-пуш при открытой вкладке: service worker присылает путь, переход — через навигацию
		navigator.serviceWorker?.addEventListener('message', (e) => {
			if (e.data?.type === 'push-open') openDtfUrl(e.data.path);
		});
		const stopTracking = startTracking(() => statsContext);
		const stopAutoSync = startAutoSync();
		const stopIosHaptics = startIosHaptics();
		// Долго открытая вкладка или приложение не перезапускаются: при возвращении проверяем обновления и восстанавливаем сессию
		const onReturn = () => {
			if (document.visibilityState !== 'visible') return;
			void api.restoreSession();
			if (launched) checkSourceUpdates();
		};
		document.addEventListener('visibilitychange', onReturn);

		// Заставка из app.html: тем, кто здесь впервые, она переходит в приветствие, остальным растворяется в готовую страницу
		const welcomeImport = setupCompleted.value ? undefined : import('$lib/components/Welcome.svelte');
		// Ядро интерфейса: шапка, раскладка и панель экрана. Данных DTF повторная заставка не ждёт
		const coreReady = () => Promise.all(['Header', 'MainLayout', 'ScreenBar'].map((name) => preloadThemeComponent(activeTheme.chain, name))).then(nextPaint);
		(async () => {
			if (splashDisabled()) {
				dropSplash();
				return onLaunched();
			}
			if (welcomeImport) await introDone();
			// Если нужен выбор прокси, сначала показываем его: запросы приложения могут ждать ответа.
			// Первый вход ждёт ещё и готовую ленту (или окно), повторный — только ядро
			const ready = !welcomeImport ? coreReady()
				: proxyChangeNotice.items ? nextPaint()
				: startupModal ? startupModalReady.then(nextPaint)
				: page.route.id === '/' ? pageReady() : nextPaint();
			await holdSplash(ready);
			if (!welcomeImport) {
				await hideSplash();
				return onLaunched();
			}
			const [{ default: Welcome }] = await Promise.all([welcomeImport, dotsAtRest()]);
			WelcomeComp = Welcome;
			showWelcomeBackdrop();
			showWelcome = true;
		})();

		// Пока пользователь смотрит ленту, догружаем то, что откроется следующим: пост не должен начинаться со спиннера компонента
		const idle = (window.requestIdleCallback ?? setTimeout)(() => {
			for (const name of ['Post', 'Comments', 'Profile', 'ProfileDetails', 'Notifications', 'Messages', 'AccountPage', 'PagePeek', 'Lightbox'] as const) preloadThemeComponent(activeTheme.chain, name);
			preloadLightbox();
			loadSettings();
		});

		return () => {
			notifications.clear();
			messenger.clear();
			stopTracking();
			stopAutoSync();
			stopIosHaptics();
			document.removeEventListener('visibilitychange', onReturn);
			stopPendingScroll();
			(window.cancelIdleCallback ?? clearTimeout)(idle);
		};
	});
</script>

<svelte:window ononline={() => void api.restoreSession(true)} />

{#snippet overlayContent(overlay: App.OverlayState, depth: number = 0)}
	{#if overlay.type === 'post'}
		<PostOverlay {...overlay.data} {depth} />
	{:else if overlay.type === 'profile'}
		<ProfileContent {...overlay.data} />
	{:else if overlay.type === 'profileDetails'}
		<ProfileDetailsContent {...overlay.data} />
	{:else if overlay.type === 'settings'}
		{#if SettingsComp}
			<SettingsComp {...overlay.data} />
		{/if}
	{:else if overlay.type === 'notifications'}
		<NotificationsContent active={depth === 0} />
	{:else if overlay.type === 'messages'}
		<MessagesContent channelId={overlay.data?.channelId} active={depth === 0} />
	{:else if overlay.type === 'tag'}
		<TagContent {...overlay.data} />
	{:else if overlay.type === 'reposts'}
		<RepostsContent {...overlay.data} />
	{:else if overlay.type === 'search'}
		<SearchContent {...overlay.data} />
	{:else if overlay.type === 'drafts'}
		<DraftsContent />
	{:else if overlay.type === 'top'}
		<TopContent />
	{:else if overlay.type === 'bookmarks'}
		<BookmarksContent />
	{:else if overlay.type === 'account'}
		<AccountContent />
	{:else if overlay.type === 'login'}
		<ThemeLoader componentName="LoginModal" />
	{:else if overlay.type === 'support'}
		<SupportOverlay />
	{:else if overlay.type === 'editor'}
		<EditorOverlay {...overlay.data} />
	{:else if overlay.type === 'lightbox'}
		<ThemeLoader componentName="Lightbox" {...overlay.data}>
			<LightboxOverlay {...overlay.data} />
		</ThemeLoader>
	{/if}
{/snippet}

<div class="app" inert={showWelcome || Boolean(proxyChangeNotice.items)} data-gestures={activeTheme.gestures || undefined} {@attach backSwipe}>
	<ThemeLoader componentName="Header" />

	<ThemeLoader componentName="MainLayout">
		<!-- display: contents — обёртки не должны ломать раскладку темы (flex/grid в MainLayout) -->
		<div
			class="layer"
			data-layer="__feed__"
			data-hidden={hiddenAs('__feed__', 'feed', pageTransition.isOutgoing('__feed__') || topmostPageOverlayIndex < 0 || swipeBack.preview === '__feed__')}
			{@attach markLayerRoots}
		>
			{@render children()}
		</div>

		{#each overlays as overlay, index (overlay.id)}
			{#if overlay.presentation === 'page'}
				<div
					class="layer overlay-wrapper"
					data-layer={overlay.id}
					data-hidden={hiddenAs(overlay.id, overlay.type, pageTransition.isOutgoing(overlay.id) || index >= topmostPageOverlayIndex || swipeBack.preview === overlay.id)}
					style:visibility={pageTransition.isIncoming(overlay.id) && pageTransition.incomingHidden ? 'hidden' : 'visible'}
					data-restoring={restoring?.layer === overlay.id && restoring.phase === 'layout' ? '' : undefined}
					out:leavePage|global
					{@attach markLayerRoots}
				>
					{@render overlayContent(overlay, topmostPageOverlayIndex - index)}
				</div>
			{/if}
		{/each}

		<!-- Клики по старому экрану во время перехода гасит перехватчик: pointer-events у корня длинной ленты
		     пересчитывал стили всего её поддерева (Firefox) -->
		{#if pageTransition.shield}
			<div class="transition-shield" style:top="{pageTransition.shield.top}px" style:left="{pageTransition.shield.left}px" style:width="{pageTransition.shield.width}px"></div>
		{/if}

		<!-- Рядом со слоями: панель встаёт между старым экраном и выезжающим новым -->
		{#if pageTransition.peeking}
			<div class="transition-peek" {@attach peekPanel}>
				<ThemeLoader componentName="PagePeek" progress={pageTransition.progress} />
			</div>
		{/if}
	</ThemeLoader>

	{#each overlays as overlay, index (overlay.id)}
		{#if overlay.presentation === 'modal'}
			<ModalShell
				{index}
				overlayId={overlay.id}
				fullscreen={mobile.current && FULLSCREEN_MODALS.has(overlay.type)}
				covered={index < topmostPageOverlayIndex}
				obscured={index < overlays.length - 1}
				preload={MODAL_COMPONENT[overlay.type]}
				load={overlay.type === 'settings' ? loadSettings : undefined}
				onready={overlay.type === startupModal ? markStartupModalReady : undefined}
			>
				{@render overlayContent(overlay, 0)}
			</ModalShell>
		{:else if overlay.presentation === 'fullscreen'}
			{@render overlayContent(overlay, 0)}
		{/if}
	{/each}

	{#if pageTransition.slow && !pageTransition.peeking}
		<div class="transition-wait">
			<ThemeLoader componentName="Spinner" inline />
		</div>
	{/if}
	<!-- Ожидание холодного слоя: закрытая страница уходит над ним, а гаснет оно вместе с появлением слоя -->
	{#if restoring}
		<div class="transition-wait" out:fade={{ duration: 200 }}>
			<ThemeLoader componentName="Spinner" inline />
		</div>
	{/if}
</div>

{#if showWelcome && WelcomeComp}
	<WelcomeComp ondone={() => { showWelcome = false; onLaunched(); }} />
{/if}

{#if themeReady && proxyChangeNotice.items}
	{#await import('$lib/components/ProxyChangeModal.svelte') then { default: ProxyChangeModal }}
		<ProxyChangeModal items={proxyChangeNotice.items} />
	{/await}
{/if}

{#if radio.modalOpen}
	{#await import('$lib/components/radio/RadioModal.svelte') then { default: RadioModal }}
		<RadioModal />
	{/await}
{/if}

{#if settings.value.debugSafeAreaOverlay}
	{#await import('$lib/components/debug/SafeAreaOverlay.svelte') then { default: SafeAreaOverlay }}
		<SafeAreaOverlay />
	{/await}
{/if}
{#if settings.value.debugHud}
	{#await import('$lib/components/debug/DebugHud.svelte') then { default: DebugHud }}
		<DebugHud />
	{/await}
{/if}

{#if dev}
	<div class="debug-panel">
		<div class="debug-title">Overlay Stack ({overlays.length})</div>
		<div class="debug-item {overlays.length === 0 ? 'active' : ''}">0: feed</div>
		{#each overlays as overlay, i}
			<div class="debug-item {i === overlays.length - 1 ? 'active' : ''}">
				{i + 1}: {overlay.type} <span class="debug-id">({overlay.id})</span>
			</div>
		{/each}
	</div>
{/if}
{#if launched}
	<ThemeLoader componentName="ReloadPrompt" />
{/if}
<ContextMenu />
<svg width="0" height="0" aria-hidden="true" style="position:absolute;overflow:hidden;pointer-events:none">{@html svgSpriteDefs}</svg>

<style>
	.app {
		min-height: 100vh;
	}

	.layer {
		display: contents;
	}

	/* Скрытый слой `under` не рисуется и не занимает места, но браузер хранит его раскладку: показ обходится без
	   пересчёта. Из потока он выведен, чтобы его поля не сдвигали страницу; раскладка содержимого при этом не
	   пересчитывается, пока слой скрыт. Таких слоёв может быть несколько. Прочие страницы глубже (`deep`) раскладку
	   не держат: её память на каждый промежуточный слой не нужна */
	.layer[data-hidden] > :global([data-layer-root]) {
		content-visibility: hidden;
		position: absolute;
	}

	.layer[data-hidden='deep'] {
		display: none;
	}

	/* Холодный слой раскладывается и прокручивается невидимым. !important — поверх видимости, которую экрану
	   выставил переход вперёд */
	.layer[data-restoring] > :global([data-layer-root]) {
		visibility: hidden !important;
	}

	@supports not (content-visibility: hidden) {
		.layer[data-hidden] {
			display: none;
		}
	}

	/* Горизонтальный жест по странице — свайп «назад», вертикальный и щипок остаются браузеру */
	.app[data-gestures] .overlay-wrapper > :global(*) {
		touch-action: pan-y pinch-zoom;
	}

	/* Сдвинутая жестом страница вылезает за правый край. Обрезка у body уходит окну и этого не держит: документ становится
	   шире экрана, мобильный браузер раздвигает окно, и фиксированная нижняя панель уезжает за низ. Обрезаем своим элементом */
	.app[data-gestures] {
		overflow-x: clip;
	}

	/* Над старым экраном, под новым (30) — там, где прежде стоял зафиксированный старый экран */
	.transition-shield {
		position: fixed;
		bottom: 0;
		z-index: 10;
	}

	/* Старый экран под ней, новый выезжает над ней (30) */
	.transition-peek {
		position: fixed;
		inset: 0;
		z-index: 20;
		pointer-events: none;
		transform: translateX(100%);
	}

	.transition-wait {
		position: fixed;
		inset: 0;
		display: grid;
		place-items: center;
		z-index: 85;
		pointer-events: none;
		animation: transition-wait-in 0.3s cubic-bezier(0.165, 0.84, 0.44, 1) backwards;
	}

	.transition-wait :global(.spinner-wrapper) {
		border-radius: 8px;
		background: var(--bg-modal, #fff);
		box-shadow: 0 4px 20px rgba(0, 0, 0, 0.15);
		padding: 16px;
	}

	@keyframes transition-wait-in {
		from {
			opacity: 0;
			transform: scale(0.85);
		}
		to {
			opacity: 1;
			transform: none;
		}
	}

	.debug-panel {
		position: fixed;
		bottom: 20px;
		right: 20px;
		background: rgba(0, 0, 0, 0.85);
		color: #00ffcc;
		padding: 12px 16px;
		border-radius: 8px;
		font-family: monospace;
		font-size: 13px;
		z-index: 10000;
		box-shadow: 0 4px 12px rgba(0,0,0,0.3);
		backdrop-filter: blur(4px);
		pointer-events: none;
	}

	.debug-title {
		color: #fff;
		font-weight: bold;
		margin-bottom: 8px;
		border-bottom: 1px solid rgba(255,255,255,0.2);
		padding-bottom: 4px;
	}

	.debug-item {
		margin-bottom: 4px;
		opacity: 0.5;
	}

	.debug-item.active {
		opacity: 1;
		color: #fff;
		font-weight: bold;
	}

	.debug-id {
		color: #888;
		font-size: 0.9em;
	}
</style>
