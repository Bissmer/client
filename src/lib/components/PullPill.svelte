<script lang="ts">
	import { page } from '$app/state';
	import { providePuller, pullTween, THRESHOLD } from '$lib/pullRefresh';

	/*
	 * Обновление жестом на большом сенсорном экране: страница стоит, а из-под шапки вытягивается таблетка. Кольцо в ней
	 * заполняется вместе с жестом; за порогом таблетка предлагает отпустить, а после отпускания встаёт на место и крутит
	 * кольцо до конца обновления. Годится любой теме с жестами: смонтируйте компонент в её каркасе. Цвета — переменные темы,
	 * верхний край — `--header-height`
	 */

	/** Высота таблетки: в покое она целиком спрятана за верхним краем */
	const HEIGHT = 40;
	/** Отступ от шапки на пороге и во время загрузки */
	const GAP = 16;
	/** Доля хода пальца за порогом, на которую таблетка идёт дальше */
	const OVERSHOOT = 0.25;
	/** Дуга кольца (из 100) на пороге и во время загрузки */
	const ARC = 78;
	const SPINNING_ARC = 28;

	const LABELS = {
		pull: 'Потяните, чтобы перезагрузить',
		armed: 'Отпустите, чтобы перезагрузить',
		loading: 'Перезагружаем…'
	} as const;
	type Phase = keyof typeof LABELS;

	let phase = $state<Phase>('pull');
	let y = $state(0);
	/** Середина обновляемого экрана по горизонтали: рядом с боковыми колонками она не совпадает с серединой окна */
	let center = $state<number>();
	/** Экран, который обновляется. Ушли с него — таблетка не должна висеть над чужим */
	let origin = $state('');

	// Ленты различаются только параметрами адреса, страницы поверх них — оверлеями
	const place = () => `${page.url?.pathname}${page.url?.search}|${page.state.overlays?.at(-1)?.id ?? ''}`;

	let progress = $derived(Math.min(1, y / THRESHOLD));
	let offset = $derived(-HEIGHT + (HEIGHT + GAP) * progress + Math.max(0, y - THRESHOLD) * OVERSHOOT);

	$effect(() => {
		const tween = pullTween((next) => (y = next));
		const stop = providePuller({
			grab(surface) {
				if (phase === 'loading' && tween.y) return;
				const rect = surface?.getBoundingClientRect();
				center = rect?.width ? rect.left + rect.width / 2 : undefined;
				origin = place();
				return tween.y;
			},
			drag(next, armed) {
				phase = armed ? 'armed' : 'pull';
				tween.set(next);
			},
			hold() {
				phase = 'loading';
				tween.to(THRESHOLD);
			},
			// Подпись при уходе не меняется: следующий жест выставит свою
			close: () => tween.to(0)
		});
		return () => {
			stop();
			tween.reset();
			y = 0;
		};
	});
</script>

<div class="pull-pill" aria-hidden="true" hidden={!y || origin !== place()}>
	<div
		class={['pull-pill__body', `pull-pill__body--${phase}`]}
		style:left={center === undefined ? '50%' : `${center}px`}
		style:transform="translate3d(-50%, {offset}px, 0) scale({0.9 + 0.1 * progress})"
		style:opacity={Math.min(1, progress * 2)}
	>
		<svg class="pull-pill__ring" viewBox="0 0 20 20" width="20" height="20" style:rotate={phase === 'loading' ? undefined : `${y * 2.5 - 90}deg`}>
			<circle class="pull-pill__track" cx="10" cy="10" r="8" />
			<circle class="pull-pill__arc" cx="10" cy="10" r="8" pathLength="100" stroke-dasharray="{phase === 'loading' ? SPINNING_ARC : ARC * progress} 100" />
		</svg>
		<!-- Подписи стоят друг на друге: ширина таблетки по самой длинной и не прыгает посреди жеста -->
		<span class="pull-pill__labels">
			{#each Object.entries(LABELS) as [key, label] (key)}
				<span class={['pull-pill__label', { 'pull-pill__label--current': key === phase }]}>{label}</span>
			{/each}
		</span>
	</div>
</div>

<style>
	/* Окно под шапкой: таблетка выезжает из-за его верхнего края, а не поверх шапки. Поверх страницы и её липких панелей,
	   но под шапкой и окнами */
	.pull-pill {
		position: fixed;
		top: var(--header-height, 0px);
		left: 0;
		right: 0;
		height: 160px;
		overflow: hidden;
		z-index: 90;
		pointer-events: none;
	}

	.pull-pill[hidden] {
		display: none;
	}

	.pull-pill__body {
		position: absolute;
		top: 0;
		display: flex;
		align-items: center;
		gap: 10px;
		height: 40px;
		padding: 0 18px 0 12px;
		border-radius: 999px;
		background: var(--bg-card, #fff);
		/* Кромка нужна там, где таблетка лежит на карточке того же цвета: тени на тёмном фоне почти не видно */
		box-shadow: var(--shadow-dropdown, 0 4px 16px rgba(0, 0, 0, 0.18)), 0 0 0 1px var(--border-subtle-2, rgba(128, 128, 128, 0.24));
		color: var(--text-secondary, #595959);
		font-size: 14px;
		line-height: 20px;
		font-weight: 500;
		white-space: nowrap;
		user-select: none;
		transition: color var(--duration-base, 200ms) ease;
	}

	.pull-pill__body--armed,
	.pull-pill__body--loading {
		color: var(--text-primary, #000);
	}

	.pull-pill__ring {
		flex-shrink: 0;
		fill: none;
		stroke-width: 2.5;
	}

	.pull-pill__track {
		stroke: var(--text-primary, #000);
		opacity: 0.12;
	}

	.pull-pill__arc {
		stroke: var(--text-secondary, #595959);
		stroke-linecap: round;
		transition: stroke var(--duration-base, 200ms) ease;
	}

	.pull-pill__body--armed .pull-pill__arc,
	.pull-pill__body--loading .pull-pill__arc {
		stroke: var(--color-accent, #4683d9);
	}

	.pull-pill__body--loading .pull-pill__ring {
		animation: pull-pill-spin 0.8s linear infinite;
	}

	.pull-pill__labels {
		display: grid;
		justify-items: center;
	}

	.pull-pill__label {
		grid-area: 1 / 1;
		opacity: 0;
		transition: opacity var(--duration-base, 200ms) ease;
	}

	.pull-pill__label--current {
		opacity: 1;
	}

	@keyframes pull-pill-spin {
		to {
			rotate: 360deg;
		}
	}
</style>
