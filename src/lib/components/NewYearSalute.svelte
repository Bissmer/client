<script lang="ts">
	/*
	 * Новогодний салют поверх всего приложения. Ничего не перехватывает: нажатие проходит в приложение и убирает салют.
	 * Кто и когда его показывает, решает вызывающий. При «уменьшить движение» остаётся только поздравление.
	 */
	import { onMount } from 'svelte';
	import { fade } from 'svelte/transition';
	import { haptics } from '$lib/haptics';
	import { reducedMotion } from '$lib/motion';

	let { ondone }: { ondone: () => void } = $props();

	const LAUNCHES = 6500;
	const TOTAL = 10_000;
	const COLORS = ['#1693e5', '#6cc8ff', '#ffd166', '#ff5c5c', '#7ee787', '#ffffff', '#ff9ff3'];
	const still = reducedMotion();
	// Перед полуночью (просмотр из настроек) поздравляем с наступающим
	const now = new Date();
	const year = now.getFullYear() + (now.getMonth() > 5 ? 1 : 0);

	onMount(() => {
		const timer = setTimeout(ondone, still ? 5000 : TOTAL);
		return () => clearTimeout(timer);
	});

	interface Spark { x: number; y: number; vx: number; vy: number; age: number; life: number; color: string; size: number }
	interface Rocket { x: number; y: number; vy: number; top: number; color: string; big: boolean }

	function salute(canvas: HTMLCanvasElement) {
		const ctx = canvas.getContext('2d');
		if (!ctx || still) return;
		let width = 0;
		let height = 0;
		const resize = () => {
			const scale = Math.min(devicePixelRatio, 2);
			width = innerWidth;
			height = innerHeight;
			canvas.width = width * scale;
			canvas.height = height * scale;
			ctx.setTransform(scale, 0, 0, scale, 0, 0);
			ctx.lineCap = 'round';
		};
		resize();
		addEventListener('resize', resize);

		const pick = () => COLORS[Math.floor(Math.random() * COLORS.length)];
		let rockets: Rocket[] = [];
		let sparks: Spark[] = [];

		function launch(big: boolean) {
			const top = height * (0.12 + Math.random() * 0.3);
			// Скорость такая, чтобы под тяжестью (400) ракета встала ровно на своей высоте
			rockets.push({ x: width * (0.12 + Math.random() * 0.76), y: height, vy: -Math.sqrt(800 * (height - top)), top, color: pick(), big });
		}

		function burst({ x, y, color, big }: Rocket) {
			const second = pick();
			const ring = !big && Math.random() < 0.3;
			const count = big ? 150 : 90;
			const speed = Math.min(width, height) * (big ? 0.62 : 0.42);
			for (let i = 0; i < count; i++) {
				const angle = (i / count) * Math.PI * 2 + Math.random() * 0.1;
				const v = speed * (ring ? 1 : Math.sqrt(Math.random()) * 1.1);
				sparks.push({ x, y, vx: Math.cos(angle) * v, vy: Math.sin(angle) * v, age: 0, life: 1.1 + Math.random() * (big ? 1.2 : 0.7), color: Math.random() < 0.3 ? second : color, size: big ? 3.2 : 2.6 });
			}
			if (big) haptics.heavy();
			else haptics.tick();
		}

		const start = performance.now();
		let last = start;
		let next = 0;
		let finale = false;
		let frame = requestAnimationFrame(function draw(time) {
			// Вкладка была скрыта — не прыгаем
			const dt = Math.min(0.05, Math.max(0, time - last) / 1000);
			last = time;
			const elapsed = time - start;
			if (elapsed > next && elapsed < LAUNCHES - 1000) {
				launch(Math.random() < 0.2);
				next = elapsed + 260 + Math.random() * 380;
			}
			if (!finale && elapsed > LAUNCHES - 400) {
				finale = true;
				for (let i = 0; i < 4; i++) launch(true);
			}

			ctx.clearRect(0, 0, width, height);
			ctx.globalCompositeOperation = 'lighter';
			rockets = rockets.filter((r) => {
				r.vy += 400 * dt;
				r.y += r.vy * dt;
				ctx.globalAlpha = 0.8;
				ctx.strokeStyle = r.color;
				ctx.lineWidth = 2;
				ctx.beginPath();
				ctx.moveTo(r.x, r.y);
				ctx.lineTo(r.x, r.y - r.vy * 0.05);
				ctx.stroke();
				if (r.vy < -30) return true;
				burst(r);
				return false;
			});
			const drag = Math.exp(-2.1 * dt);
			sparks = sparks.filter((s) => {
				s.age += dt;
				if (s.age >= s.life) return false;
				s.vx *= drag;
				s.vy = s.vy * drag + 95 * dt;
				s.x += s.vx * dt;
				s.y += s.vy * dt;
				const left = 1 - s.age / s.life;
				// К концу искра мерцает
				ctx.globalAlpha = left < 0.4 ? left * (Math.random() < 0.5 ? 1 : 2.4) : 1;
				// Вспышка: первые мгновения искры белые
				ctx.strokeStyle = s.age < 0.12 ? '#fff' : s.color;
				ctx.lineWidth = s.size * (0.4 + 0.6 * left);
				ctx.beginPath();
				ctx.moveTo(s.x, s.y);
				ctx.lineTo(s.x - s.vx * 0.09, s.y - s.vy * 0.09);
				ctx.stroke();
				return true;
			});
			frame = requestAnimationFrame(draw);
		});
		return () => {
			cancelAnimationFrame(frame);
			removeEventListener('resize', resize);
		};
	}

	/** В верхний слой браузера: салют виден и над открытыми окнами, где бы компонент ни стоял */
	const onTop = (node: HTMLElement) => node.showPopover?.();
</script>

<svelte:window onpointerdown={ondone} onkeydown={(e) => e.key === 'Escape' && ondone()} />

<div class="salute" popover="manual" role="status" transition:fade|global={{ duration: 600 }} {@attach onTop}>
	<canvas aria-hidden="true" {@attach salute}></canvas>
	<p class={{ still }}>
		<span>С Новым годом!</span>
		<strong role="img" aria-label={String(year)}>{#each String(year) as digit, i (i)}<b style:--i={i}>{digit}</b>{/each}</strong>
		<span class="thanks">Спасибо, что пользуетесь re:DTF</span>
	</p>
</div>

<style>
	.salute {
		position: fixed;
		inset: 0;
		z-index: 9990;
		display: grid;
		place-items: center;
		width: auto;
		height: auto;
		margin: 0;
		padding: 0;
		border: 0;
		overflow: hidden;
		background: rgb(6 12 28 / 0.82);
		color: #fff;
		pointer-events: none;
	}

	canvas {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
	}

	p {
		position: relative;
		margin: 0;
		text-align: center;
		text-shadow: 0 2px 24px rgb(6 12 28 / 0.6);
	}

	span {
		display: block;
		font-size: clamp(22px, 5vw, 36px);
		font-weight: 500;
		animation: materialize 1.2s cubic-bezier(0.165, 0.84, 0.44, 1) 0.9s backwards;
	}

	strong {
		display: block;
		font-size: clamp(88px, 24vw, 200px);
		font-weight: 800;
		line-height: 1.05;
		letter-spacing: -0.03em;
		font-variant-numeric: tabular-nums;
	}

	.thanks {
		margin-top: 8px;
		font-size: clamp(16px, 4vw, 22px);
		font-weight: 400;
		opacity: 0.85;
		animation-delay: 2.2s;
	}

	b {
		display: inline-block;
		font-weight: inherit;
		animation: materialize 1.1s cubic-bezier(0.165, 0.84, 0.44, 1) calc(1.3s + var(--i) * 0.12s) backwards;
	}

	.still * {
		animation: none;
	}

	@keyframes materialize {
		from {
			opacity: 0;
			filter: blur(14px);
			transform: translateY(24px) scale(0.94);
		}
	}
</style>
