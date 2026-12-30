<script lang="ts">
	/*
	 * Идущий снег: три слоя разной глубины. Слой — повторяющаяся плитка хлопьев, которая едет ровно на свою высоту
	 * и начинает сначала, поэтому работает только компоновщик, без кадров в JS. Лежит под содержимым родителя: тому нужны
	 * position и свой контекст наложения. Густоту ведёт --density (0…1).
	 */
	let { wind = false }: { wind?: boolean } = $props();
</script>

<div class={['snow', { 'snow--wind': wind }]} aria-hidden="true"><i></i><i></i><i></i></div>

<style>
	.snow {
		--c: #fff;
		--d: var(--density, 1);
		position: absolute;
		inset: 0;
		z-index: -1;
		overflow: hidden;
		border-radius: inherit;
		pointer-events: none;
		animation: snow-in 1s ease backwards;
	}

	/* Белый снег на светлой панели не виден */
	:global(:root[data-theme-mode='light']) .snow {
		--c: #85c0ea;
	}

	.snow i {
		position: absolute;
		/* Запас на высоту плитки сверху и на снос по бокам: край слоя не виден */
		inset: calc(-1 * var(--h)) -7px 0 calc(-1 * var(--w));
		background-size: var(--w) var(--h);
		animation:
			snow-fall var(--t) linear infinite,
			snow-sway calc(var(--t) * 0.7) ease-in-out infinite alternate;
	}

	.snow i:nth-child(1) {
		--w: 170px;
		--h: 90px;
		--t: 11s;
		opacity: calc(0.55 * min(1, var(--d) * 3));
		background-image:
			radial-gradient(circle at 12px 14px, var(--c) 0.7px, transparent 1.3px),
			radial-gradient(circle at 47px 62px, var(--c) 0.8px, transparent 1.4px),
			radial-gradient(circle at 83px 30px, var(--c) 0.7px, transparent 1.3px),
			radial-gradient(circle at 121px 76px, var(--c) 0.8px, transparent 1.4px),
			radial-gradient(circle at 152px 45px, var(--c) 0.7px, transparent 1.3px);
	}

	.snow i:nth-child(2) {
		--w: 230px;
		--h: 110px;
		--t: 9s;
		opacity: calc(0.75 * clamp(0, (var(--d) - 0.2) * 2.5, 1));
		background-image:
			radial-gradient(circle at 25px 80px, var(--c) 1.1px, transparent 1.9px),
			radial-gradient(circle at 78px 24px, var(--c) 1.2px, transparent 2px),
			radial-gradient(circle at 139px 92px, var(--c) 1px, transparent 1.8px),
			radial-gradient(circle at 196px 51px, var(--c) 1.2px, transparent 2px);
	}

	.snow i:nth-child(3) {
		--w: 310px;
		--h: 130px;
		--t: 7s;
		opacity: calc(0.9 * clamp(0, (var(--d) - 0.5) * 2, 1));
		background-image:
			radial-gradient(circle at 51px 37px, var(--c) 1.6px, transparent 2.7px),
			radial-gradient(circle at 164px 104px, var(--c) 1.5px, transparent 2.6px),
			radial-gradient(circle at 262px 68px, var(--c) 1.8px, transparent 2.9px);
	}

	/* Проявляет метель сама густота: щель открыта меньше секунды */
	.snow--wind {
		animation: none;
	}

	/* Метель: плитка едет наискосок, ровно на свой размер по обеим осям */
	.snow--wind i {
		animation: snow-wind calc(var(--t) * 0.17) linear infinite;
	}

	/* И втрое гуще: та же плитка ещё дважды, со сдвигом */
	.snow--wind i::before,
	.snow--wind i::after {
		content: '';
		position: absolute;
		inset: 0;
		background: inherit;
		background-position: 61px 43px;
	}

	.snow--wind i::after {
		background-position: 118px 71px;
	}

	/* Переход между страницами: видеокарта занята им, снег ждёт */
	:global(:root[data-transitioning]) .snow i {
		animation-play-state: paused;
	}

	:global(:root[data-transparency='false']) .snow {
		display: none;
	}

	@keyframes snow-in {
		from {
			opacity: 0;
		}
	}

	@keyframes snow-fall {
		to {
			transform: translateY(var(--h));
		}
	}

	@keyframes snow-sway {
		from {
			translate: -7px;
		}
		to {
			translate: 7px;
		}
	}

	@keyframes snow-wind {
		to {
			transform: translate(var(--w), var(--h));
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.snow,
		.snow i {
			animation: none;
		}
	}
</style>
