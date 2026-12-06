<script lang="ts">
	import { onMount, tick, type Snippet } from 'svelte';
	import ThemeLoader, { preloadThemeComponent } from '$lib/themes/ThemeLoader.svelte';
	import { activeTheme } from '$lib/themes/index.svelte';
	import type { ThemeComponents } from '$lib/themes/contract';
	import { closeOverlay } from '$lib/navigation';
	import { assetsReady } from '$lib/ready';
	import { backdropShow, modalShow, modalHide } from './modalMotion';
	import { provideCovered } from './covered';

	/*
	 * Подложка и окно модального оверлея. Подложка появляется сразу, а окно показывается
	 * целиком: сначала грузится компонент темы (preload), потом картинки и шрифты окна.
	 * `load` — ленивый код самого окна, он тоже нужен до показа.
	 * Если окно не готово за SPINNER_DELAY, на подложке появляется спиннер.
	 * Анимации окна берутся из motion активной темы (см. docs/architecture/motion.md).
	 * `covered`: поверх окна открыта страница. Окно остаётся в стеке со своим состоянием, гаснет и не принимает ввод;
	 * содержимое узнаёт об этом через `useCovered()`.
	 */
	let { index, covered = false, preload, load, onready, children }: {
		index: number;
		covered?: boolean;
		preload?: keyof ThemeComponents;
		load?: () => Promise<unknown>;
		onready?: () => void;
		children: Snippet;
	} = $props();

	const SPINNER_DELAY = 300;

	let mounted = $state(false);
	let ready = $state(false);
	let slow = $state(false);
	let body = $state<HTMLElement>();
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
		const timer = setTimeout(() => (slow = true), SPINNER_DELAY);
		(async () => {
			await Promise.all([preload && preloadThemeComponent(activeTheme.chain, preload), load?.()]).catch(() => {});
			mounted = true;
			await tick();
			if (body) await assetsReady(body);
			ready = true;
			await tick();
			if (body) modalShow(body);
			onready?.();
		})();
		return () => clearTimeout(timer);
	});
</script>

<!-- svelte-ignore a11y_click_events_have_key_events -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
	class="modal"
	class:covered
	inert={covered}
	style:z-index={100 + index}
	out:modalHide|global
	{@attach backdropShow}
	onclick={(e) => {
		if (e.target === e.currentTarget) closeOverlay();
	}}
>
	{#if !ready && slow}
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
		background: var(--modal-backdrop, rgba(0, 0, 0, 0.4));
		backdrop-filter: var(--modal-backdrop-filter, blur(4px));
		padding: var(--modal-padding, 20px);
		overflow-x: hidden;
		overflow-y: var(--modal-overflow-y, visible);
		box-sizing: border-box;
		transition:
			background-color 0.45s cubic-bezier(0.2, 0, 0, 1),
			backdrop-filter 0.45s cubic-bezier(0.2, 0, 0, 1),
			opacity 0.3s cubic-bezier(0.2, 0, 0, 1);
	}

	/* Окно и его прокрутка сохраняются, пока поверх него открыта страница: оно гаснет вместе с её появлением */
	.modal.covered {
		opacity: 0;
		pointer-events: none;
	}

	/* Окно настроек гасит затемнение, пока зажат ползунок (SettingsSlider) или окно скрыто кнопкой, чтобы видеть страницу под ним */
	.modal:has(:global([data-slider-drag])),
	.modal:has(:global([data-fade='active'])) {
		background-color: transparent;
		backdrop-filter: none;
		scrollbar-color: transparent transparent;
	}

	.modal:has(:global([data-fade='peek'])) {
		background-color: color-mix(in srgb, var(--modal-backdrop, rgba(0, 0, 0, 0.4)) 35%, transparent);
		backdrop-filter: blur(1.5px);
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
