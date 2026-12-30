<script lang="ts">
	/*
	 * Снег на буквах логотипа: накладка в тех же координатах, что знак #redtf_logo. Кладётся внутрь ссылки-логотипа.
	 * Навели или нажали — снег осыпается, потом нарастает снова.
	 */
	import { reducedMotion } from '$lib/motion';

	const caps = [
		'M1.2 20.6C1 18.6 2.6 17.8 4 18c1-1 2.6-.8 3.4-.1 1.2-1 3.2-.9 4 .1 1 .2 1.1 1.8.5 2.4-.9 1-1.9 0-2.9.3-1 .9-2.2.5-3-.1-1 1-2.4 1.4-3.2.7-.8.3-1.5.1-1.6-.7Z',
		'M14.2 22.6c-.8-1.6 1.2-3.4 2.8-4 1.4-1.6 5-1.8 6.6-.6 2 .4 3.8 2.2 3.6 3.8-.2 1.2-1.4.8-2.2 0-1-.8-1.6-.2-2.6-.6-1.2-.6-2.2.6-3.4 0-1.2-.2-2 .8-3 1-.6.8-1.4 1-1.8.4Z',
		'M31 21.8c-.2-2.2 1.4-3.6 3-3.6s3 1.4 2.8 3.4c-.4.8-1.2 0-1.8.2-.8.8-1.6 0-2.2.2-.8.6-1.6.6-1.8-.2Z',
		'M43.5 15c-.3-2.4 1.9-3.4 3.5-3 1.6-1.4 4.4-1.4 5.8-.4 1.8-1.2 4.8-1.2 6.2 0 2.4-.6 4.6.6 5.6 1.8 1.4 1 1.8 2.4.8 3-1.2.4-2-1-3.4-.8-1.6 1.2-3-.4-4.6-.2-1.4 1.8-3.4 1.8-4.6.2-1.8-.6-3 1-4.6.4-1.4-.4-2.2 1-3.4.6-.8-.2-1.2-.8-1.3-1.6Z',
		'M71.6 15c-.4-2.2 1.8-3.4 3.4-3 1.8-1.6 5-1.4 6.4-.4 1.8-1.4 5.2-1.4 6.6-.2 2-.8 4.4-.4 5.4.6 2-.4 3.4 1.2 3 3-.4 1.4-1.6 1-2.4.4-1.4-.2-2 1.6-3.6 1.4-1.4-.4-1.8-1.8-3.4-1.6-1.8.4-2.6 1.2-4.2.4-1.6-.6-2.4 1.8-4.2 1.6-1.4-.2-1.8-2-3.2-1.8-1.4.4-1.8 1.4-2.8 1-.6-.2-.9-.8-1-1.4Z',
		'M98.7 15.2c-.4-2.4 1.8-3.6 3.4-3.2 1.8-1.4 4.6-1.4 6-.3 1.8-1.3 4.8-1.2 6.2 0 1.8-.7 4-.3 4.8.8 1.8-.2 2.7 1.4 2.2 2.8-.5 1.2-1.6.8-2.4.2-1.2 0-1.8 1.4-3.2 1.2-1.4-.4-1.8-1.6-3.2-1.4-1.6.6-2.6 2.2-4.2 1.4-1.2-.6-1.6-1.6-3-1.2-1.4.2-2 1.8-3.6 1.6-1.6-.2-2.8-.5-3-1.9Z'
	];
	// Крошки между буквами: x, y начала и снос в стороны
	const crumbs = [[6, 21, -3], [12, 22, 2], [21, 21, -2], [34, 21, 3], [49, 16, -3], [56, 16, 2], [63, 17, 4], [76, 16, -4], [85, 16, 1], [93, 16, 4], [103, 16, -2], [111, 16, 2], [118, 16, 5]];

	let phase = $state<'rest' | 'fall' | 'grow'>('rest');

	function shakeOnTouch(node: HTMLElement) {
		const logo = node.parentElement!;
		const shake = () => {
			if (phase === 'rest' && !reducedMotion()) phase = 'fall';
		};
		logo.addEventListener('pointerenter', shake);
		return () => logo.removeEventListener('pointerenter', shake);
	}

	/** Последняя буква доиграла: осыпалось — пора нарастать, наросло — можно трясти снова */
	function onanimationend(e: AnimationEvent) {
		if ((e.target as Element).matches('.cap:last-of-type')) phase = phase === 'fall' ? 'grow' : 'rest';
	}
</script>

<span class="logo-snow" aria-hidden="true" {onanimationend} {@attach shakeOnTouch}>
	<svg viewBox="0 0 128 50" class={phase}>
		{#if phase === 'fall'}
			{#each crumbs as [x, y, dx], i (i)}
				<circle class="crumb" cx={x} cy={y} r={0.6 + (i % 3) * 0.25} style:--dx="{dx}px" style:--i={i % 5} />
			{/each}
		{/if}
		{#each caps as d, i (i)}
			<path class="cap" {d} style:--i={i} style:--r="{i % 2 ? 7 : -9}deg" />
		{/each}
	</svg>
</span>

<style>
	/* Ровно поверх знака: поля ссылки-логотипа повторяются */
	.logo-snow {
		position: absolute;
		inset: 0;
		box-sizing: border-box;
		padding: inherit;
		pointer-events: none;
		animation: logo-snow-in 0.6s ease backwards;
	}

	svg {
		display: block;
		width: 100%;
		height: 100%;
		overflow: visible;
		fill: #fff;
		filter: drop-shadow(0 0.7px 0.5px rgb(30 90 150 / 0.4));
	}

	/* На светлой шапке белый снег держит форму обводкой */
	:global(:root[data-theme-mode='light']) svg {
		stroke: rgb(70 145 205 / 0.75);
		stroke-width: 0.6;
	}

	.cap {
		transform-box: fill-box;
		transform-origin: 50% 100%;
	}

	.fall .cap {
		animation: cap-fall 0.75s cubic-bezier(0.5, 0, 0.9, 0.6) calc(var(--i) * 45ms) both;
	}

	.grow .cap {
		animation: cap-grow 7s cubic-bezier(0.2, 0.6, 0.3, 1) calc(1.5s + var(--i) * 350ms) both;
	}

	.crumb {
		opacity: 0;
		animation: crumb-fall 0.75s cubic-bezier(0.4, 0, 0.9, 0.7) calc(var(--i) * 50ms);
	}

	@keyframes logo-snow-in {
		from {
			opacity: 0;
		}
	}

	@keyframes cap-fall {
		20% {
			transform: translateY(-0.8px) rotate(calc(var(--r) * -0.2));
			opacity: 1;
		}
		100% {
			transform: translateY(22px) rotate(var(--r));
			opacity: 0;
		}
	}

	@keyframes cap-grow {
		from {
			transform: scale(0.7, 0);
			opacity: 0;
		}
		15% {
			opacity: 1;
		}
	}

	@keyframes crumb-fall {
		20% {
			opacity: 1;
		}
		100% {
			transform: translate(var(--dx), 24px);
			opacity: 0;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.logo-snow {
			animation: none;
		}
	}
</style>
