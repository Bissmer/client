<script lang="ts">
	import { onMount } from 'svelte';
	import type { ToastAction, ToastType } from './notify.svelte';

	let {
		type,
		message,
		actions = [],
		// Плашке с кнопкой нужно время, чтобы успеть нажать
		lifeTime = actions.length ? 6000 : 3000,
		onhide
	}: {
		type: ToastType;
		message: string;
		actions?: ToastAction[];
		lifeTime?: number;
		onhide: () => void;
	} = $props();

	type Phase = '' | 'shown' | 'hidden' | 'swiped';

	let phase = $state<Phase>('');
	let contentHeight = $state(22);
	let grabFrom = $state<number | null>(null);
	let hideTimer: ReturnType<typeof setTimeout> | undefined;

	// Пока плашка не показана или показана — своя высота, потом схлопывается
	let height = $derived(phase === '' || phase === 'shown' ? `${Math.max(22, contentHeight) + 22}px` : '0');

	function setPhase(next: Phase) {
		if (next === 'hidden' || next === 'swiped') setTimeout(onhide, 600);
		phase = next;
	}

	onMount(() => {
		const showTimer = setTimeout(() => {
			setPhase('shown');
			hideTimer = setTimeout(() => setPhase('hidden'), lifeTime);
		}, 100);
		return () => {
			clearTimeout(showTimer);
			clearTimeout(hideTimer);
		};
	});

	// Смахивание вправо мышью или пальцем
	function swipe(e: PointerEvent) {
		if (grabFrom === null || e.clientX - grabFrom <= 20) return;
		clearTimeout(hideTimer);
		setPhase('swiped');
		grabFrom = null;
	}
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
	class={['notify-item', `notify-item--${type}`, phase && `notify-item--${phase}`, { 'notify-item--grab': grabFrom !== null }]}
	style:height
	role={type === 'error' ? 'alert' : 'status'}
	onpointerdown={(e) => (grabFrom = e.clientX)}
	onpointerup={() => (grabFrom = null)}
	onpointermove={swipe}
>
	<svg class="notify-item__icon icon" width="24" height="24" aria-hidden="true">
		<use href="#{type === 'error' ? 'v_cancel' : type === 'info' ? 'v_info' : 'v_success'}"></use>
	</svg>
	<div class="notify-item__content" bind:offsetHeight={contentHeight}>
		<p>{message}</p>
		{#if actions.length}
			<div class={['notify-item__actions', { 'notify-item__actions--multiple': actions.length > 1 }]}>
				{#each actions as action (action)}
					<button
						type="button"
						class="notify-item__action"
						onclick={() => {
							action.onclick();
							clearTimeout(hideTimer);
							setPhase('hidden');
						}}
					>
						{action.label}
					</button>
				{/each}
			</div>
		{/if}
	</div>
	<button type="button" class="notify-item__close" aria-label="Закрыть" onclick={() => setPhase('hidden')}>
		<svg class="icon" width="20" height="20" aria-hidden="true">
			<use href="#v_cross"></use>
		</svg>
	</button>
</div>

<style>
	.notify-item {
		position: relative;
		display: flex;
		align-items: center;
		width: 100%;
		box-sizing: border-box;
		margin-bottom: 0;
		padding: 11px 42px 11px 46px;
		border-radius: 8px;
		background: var(--bg-card);
		box-shadow: var(--shadow-toast);
		color: var(--text-primary);
		font-size: 0;
		opacity: 0;
		transform: translateX(120%);
		user-select: none;
		touch-action: pan-y;
		z-index: 1000;
	}

	.notify-item--grab {
		cursor: grab;
	}

	.notify-item--shown {
		margin-bottom: 16px;
		opacity: 1;
		transform: translateX(0%);
		transition:
			height 350ms ease,
			margin 350ms ease,
			transform 350ms 175ms cubic-bezier(0.175, 0.885, 0.32, 1.15),
			opacity 350ms cubic-bezier(0.2, 0, 0.2, 1);
	}

	.notify-item--hidden {
		height: 0;
		margin-bottom: 0;
		opacity: 0;
		transition:
			height 175ms 350ms ease,
			margin 175ms 350ms ease,
			opacity 350ms linear;
	}

	.notify-item--swiped {
		height: 0;
		margin-bottom: 0;
		opacity: 0;
		transform: translateX(120%);
		transition:
			height 350ms 175ms ease,
			margin 350ms 175ms ease,
			transform 525ms ease,
			opacity 350ms ease;
	}

	.notify-item__icon {
		position: absolute;
		left: 12px;
		top: 10px;
		flex: 0 0 auto;
		margin-right: 10px;
	}

	/* У значков успеха и ошибки свой цвет, значок сведений рисуется currentColor */
	.notify-item--info .notify-item__icon {
		color: var(--color-blue, #4683d9);
	}

	.notify-item__close {
		position: absolute;
		right: 12px;
		top: 12px;
		color: var(--text-placeholder);
		cursor: pointer;
	}

	.notify-item__close::after {
		content: '';
		position: absolute;
		top: 50%;
		left: 50%;
		width: 32px;
		height: 32px;
		transform: translate(-50%, -50%);
	}

	@media (pointer: coarse), (max-width: 859px) {
		.notify-item__close::after {
			width: 44px;
			height: 44px;
		}
	}

	.notify-item__content {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 4px 8px;
		width: 100%;
		min-width: 0;
		font-size: 15px;
		line-height: 22px;
		overflow-wrap: anywhere;
	}

	.notify-item__actions {
		display: flex;
		flex-wrap: wrap;
		gap: 4px 8px;
		max-width: 100%;
	}

	.notify-item__actions--multiple {
		flex-basis: 100%;
	}

	.notify-item__action {
		max-width: 100%;
		padding: 2px 8px;
		border-radius: 4px;
		background: var(--color-blue-tint);
		color: var(--text-link);
		font: inherit;
		font-weight: 500;
		cursor: pointer;
	}

	.notify-item__action:hover {
		background: color-mix(in srgb, var(--color-blue-tint), var(--text-link) 12%);
	}

	.notify-item__action:focus-visible {
		outline: 2px solid currentColor;
		outline-offset: 2px;
	}
</style>
