<script lang="ts">
	import { onMount, tick, untrack, type Snippet } from 'svelte';
	import ThemeLoader, { preloadThemeComponent } from '$lib/themes/ThemeLoader.svelte';
	import { activeTheme } from '$lib/themes/index.svelte';
	import type { ThemeComponents } from '$lib/themes/contract';
	import { closeOverlay } from '$lib/navigation';
	import { play, playChildren, reducedMotion } from '$lib/motion';
	import { PEEK_FILL, RECEDE_DELAY, waitProgress } from '$lib/pageTransition.svelte';
	import { assetsReady } from '$lib/ready';
	import { swipeBack } from '$lib/swipeBack.svelte';
	import { backdropShow, findUnderScreen, modalHide, modalShow, pinViewport, registerEnterCleanup } from './modalMotion';
	import { provideCovered } from './covered';

	/*
	 * Подложка и окно модального оверлея. Подложка появляется сразу, а окно показывается
	 * целиком: сначала грузится компонент темы (preload), потом картинки и шрифты окна.
	 * `load` — ленивый код самого окна, он тоже нужен до показа.
	 * Если окно не готово за SPINNER_DELAY, на подложке появляется спиннер.
	 * Полноэкранная модалка на мобильном (`fullscreen`) открывается и закрывается тем же переходом, что и обычные страницы.
	 * `covered`: поверх окна открыта страница. Окно остаётся в стеке со своим состоянием, гаснет и не принимает ввод;
	 * содержимое узнаёт об этом через `useCovered()`.
	 */
	let { index, overlayId, fullscreen = false, covered = false, obscured = false, preload, load, onready, children }: {
		index: number;
		overlayId?: string;
		fullscreen?: boolean;
		covered?: boolean;
		obscured?: boolean;
		preload?: keyof ThemeComponents;
		load?: () => Promise<unknown>;
		onready?: () => void;
		children: Snippet;
	} = $props();

	const SPINNER_DELAY = 300;

	let mounted = $state(false);
	let ready = $state(false);
	let slow = $state(false);
	let peeking = $state(false);
	let progress = $state(0);
	let modalEl = $state<HTMLElement>();
	let body = $state<HTMLElement>();
	let peekEl = $state<HTMLElement>();
	let previousFocus: HTMLElement | undefined;

	provideCovered(() => covered);

	$effect.pre(() => {
		if (covered) {
			const focused = document.activeElement;
			if (focused instanceof HTMLElement && body?.contains(focused)) previousFocus = focused;
		} else if (previousFocus) {
			const focused = previousFocus;
			previousFocus = undefined;
			tick().then(() => {
				if (!covered) focused.focus({ preventScroll: true });
			});
		}
	});

	onMount(() => {
		const isFullscreen = untrack(() => fullscreen);
		const id = untrack(() => overlayId);
		let destroyed = false;
		let cleaned = false;
		let receded = false;
		let progressRaf = 0;
		let under: HTMLElement | null = null;
		let restoreUnder: (() => void) | undefined;
		let underRecedeAnim: Animation | undefined;
		let underDepartAnim: Animation | undefined;
		let peekAnim: Animation | undefined;
		let approachAnims: Animation[] = [];
		let recedeTimer: ReturnType<typeof setTimeout> | undefined;
		let unregisterEnter: (() => void) | undefined;

		const stopProgress = () => {
			if (!progressRaf) return;
			cancelAnimationFrame(progressRaf);
			progressRaf = 0;
		};

		const cleanupTransition = () => {
			if (cleaned) return;
			cleaned = true;
			clearTimeout(recedeTimer);
			recedeTimer = undefined;
			stopProgress();
			for (const anim of approachAnims) anim.cancel();
			approachAnims = [];
			underRecedeAnim?.cancel();
			underDepartAnim?.cancel();
			peekAnim?.cancel();
			underRecedeAnim = underDepartAnim = peekAnim = undefined;
			restoreUnder?.();
			restoreUnder = undefined;
			under = null;
			peeking = false;
			modalEl?.removeAttribute('data-entering');
			unregisterEnter?.();
			unregisterEnter = undefined;
		};

		if (isFullscreen && modalEl) {
			unregisterEnter = registerEnterCleanup(modalEl, () => {
				destroyed = true;
				cleanupTransition();
			});
		}
		if (!isFullscreen && modalEl) backdropShow(modalEl);

		const motion = untrack(() => activeTheme.motion);
		if (isFullscreen && !onready && !reducedMotion() && motion?.recede && motion?.approach) {
			recedeTimer = setTimeout(() => {
				recedeTimer = undefined;
				if (destroyed || !modalEl) return;
				receded = true;
				under = findUnderScreen(modalEl);
				restoreUnder = pinViewport(under);
				underRecedeAnim = under ? play(under, motion.recede, 'forwards') : undefined;
				if (motion.peek) {
					peeking = true;
					progress = 0;
					const started = performance.now();
					const step = (now: number) => {
						progress = waitProgress(now - started);
						progressRaf = requestAnimationFrame(step);
					};
					progressRaf = requestAnimationFrame(step);
					tick().then(() => {
						if (!destroyed && peekEl) peekAnim = play(peekEl, motion.peek, 'forwards');
					});
				}
			}, RECEDE_DELAY);
		}

		const spinnerTimer = setTimeout(() => (slow = true), SPINNER_DELAY);

		(async () => {
			await Promise.all([preload && preloadThemeComponent(activeTheme.chain, preload), load?.()]).catch(() => {});
			if (destroyed) return;
			mounted = true;
			await tick();
			if (destroyed) return;
			if (body) await assetsReady(body);
			if (destroyed) return;

			clearTimeout(recedeTimer);
			clearTimeout(spinnerTimer);
			recedeTimer = undefined;

			if (!isFullscreen) {
				ready = true;
				await tick();
				if (!destroyed && body) modalShow(body);
				onready?.();
				return;
			}

			const currentMotion = activeTheme.motion;
			if (onready || reducedMotion() || !currentMotion) {
				cleanupTransition();
				ready = true;
				onready?.();
				return;
			}

			let peekFrom: number | undefined;
			if (receded && peeking && peekEl) {
				stopProgress();
				progress = 1;
				await new Promise((r) => setTimeout(r, PEEK_FILL));
				if (destroyed) return;
				if (peekEl) peekFrom = Math.round(peekEl.getBoundingClientRect().left);
			}

			let approachAnim = receded ? currentMotion.approach : currentMotion.fastApproach;
			if (approachAnim && peekFrom !== undefined && peekEl) {
				approachAnim = { ...approachAnim, keyframes: [{ transform: `translateX(${peekFrom}px)` }, { transform: 'none' }] };
				peekAnim?.cancel();
				peekAnim = play(peekEl, approachAnim, 'forwards');
			}

			const departAnim = receded ? currentMotion.depart : currentMotion.fastDepart;
			if (!under && modalEl) {
				under = findUnderScreen(modalEl);
				restoreUnder = pinViewport(under);
			}

			ready = true;
			await tick();
			if (destroyed) return;

			const anims: Animation[] = [];
			if (body) {
				approachAnims = playChildren(body, approachAnim);
				anims.push(...approachAnims);
			}
			if (under && departAnim) {
				try {
					underRecedeAnim?.commitStyles?.();
				} catch {}
				underRecedeAnim?.cancel();
				underRecedeAnim = undefined;
				const departed = play(under, departAnim, 'forwards');
				if (departed) {
					underDepartAnim = departed;
					anims.push(departed);
				}
			}
			if (peekAnim) anims.push(peekAnim);

			if (anims.length > 0 && modalEl) modalEl.setAttribute('data-entering', '');
			await Promise.all(anims.map((a) => a.finished.catch(() => {})));
			if (!destroyed) cleanupTransition();
		})();

		return () => {
			destroyed = true;
			clearTimeout(spinnerTimer);
			cleanupTransition();
			swipeBack.landModal(id);
		};
	});
</script>

<!-- svelte-ignore a11y_click_events_have_key_events -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
	bind:this={modalEl}
	class="modal"
	class:fullscreen
	class:covered
	data-fullscreen={fullscreen ? '' : undefined}
	data-modal-layer={fullscreen ? overlayId : undefined}
	inert={covered || obscured}
	style:z-index={200 + index}
	out:modalHide|global
	onclick={(e) => {
		if (!fullscreen && e.target === e.currentTarget) closeOverlay();
	}}
>
	{#if fullscreen && peeking}
		<div class="peek" bind:this={peekEl}>
			<ThemeLoader componentName="PagePeek" {progress} />
		</div>
	{/if}
	{#if !ready && slow && !peeking}
		<div class="wait"><ThemeLoader componentName="Spinner" inline /></div>
	{/if}
	<!-- Окно рисуется невидимым, пока не загрузятся его картинки: display: contents не мешает раскладке -->
	<div class="body" class:ready bind:this={body}>
		{#if mounted}
			{@render children()}
		{/if}
	</div>
</div>

<style>
	/* Темы настраивают фон модалок через CSS-переменные (см. dtf2022/theme.css) */
	.modal {
		position: fixed;
		inset: 0;
		display: flex;
		justify-content: center;
		align-items: center;
		background: var(--modal-backdrop, rgba(0, 0, 0, 0.5));
		backdrop-filter: var(--modal-backdrop-filter, blur(4px));
		padding: var(--modal-padding, 20px);
		overflow-x: hidden;
		overflow-y: var(--modal-overflow-y, visible);
		overscroll-behavior: contain;
		box-sizing: border-box;
		transition:
			background-color 0.45s cubic-bezier(0.2, 0, 0, 1),
			backdrop-filter 0.45s cubic-bezier(0.2, 0, 0, 1),
			opacity 0.3s cubic-bezier(0.2, 0, 0, 1);
	}

	/* На мобильном полноэкранные модалки ведут себя как страницы: без затемняющей подложки и полей */
	.modal.fullscreen {
		display: block;
		padding: 0;
		background: transparent;
		backdrop-filter: none;
		overflow: hidden;
	}

	:global(.app[data-gestures]) .modal.fullscreen {
		touch-action: pan-y pinch-zoom;
	}

	/* Окно и его прокрутка сохраняются, пока поверх него открыта страница: оно гаснет вместе с её появлением */
	.modal.covered {
		opacity: 0;
		pointer-events: none;
	}

	/* Окно настроек гасит затемнение, пока зажат ползунок (SettingsSlider) или окно скрыто кнопкой, чтобы видеть страницу под ним */
	.modal:not(.fullscreen):has(:global([data-slider-drag])),
	.modal:not(.fullscreen):has(:global([data-fade='active'])) {
		background-color: transparent;
		backdrop-filter: none;
		scrollbar-color: transparent transparent;
	}

	.modal:not(.fullscreen):has(:global([data-fade='peek'])) {
		background-color: color-mix(in srgb, var(--modal-backdrop, rgba(0, 0, 0, 0.5)) 35%, transparent);
		backdrop-filter: blur(1.5px);
	}

	.peek {
		position: fixed;
		inset: 0;
		z-index: 0;
		pointer-events: none;
		transform: translateX(100%);
	}

	.wait {
		position: fixed;
		inset: 0;
		display: grid;
		place-items: center;
		pointer-events: none;
	}

	/* Спиннеру тем нужна светлая подложка: на затемнённом фоне чёрные точки не видны */
	.wait :global(.spinner-wrapper) {
		border-radius: 8px;
		background: var(--bg-modal, #fff);
	}

	.body {
		display: contents;
		visibility: hidden;
	}

	.body.ready {
		visibility: visible;
	}
</style>
