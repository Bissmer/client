<script lang="ts" module>
	/** `busy` — идёт работа, `warn` — ждём решения пользователя или нужно его внимание */
	export type SceneTone = 'idle' | 'busy' | 'ok' | 'warn' | 'error';
	export type SceneIcon = 'user' | 'check' | 'cross' | 'warn' | 'lock' | 'sync' | 'cloud' | 'list' | 'shield';

	export interface SceneFace {
		tone: SceneTone;
		icon: SceneIcon;
		title: string;
		text: string;
	}

	/** Контуры значков состояния в поле 24×24: ими же рисуется карточка синхронизации */
	export const SCENE_PATHS: Record<SceneIcon, string> = {
		user: 'M12 11.500a3.750 3.750 0 1 0 0-7.500 3.750 3.750 0 0 0 0 7.500zM5 20c.7-3.400 3.500-5.200 7-5.200s6.300 1.800 7 5.200',
		check: 'M5 12.500l4.500 4.500L19 7.500',
		cross: 'M7 7l10 10M17 7L7 17',
		warn: 'M12 6v7.500M12 17.500v.01',
		lock: 'M8 10.500V8a4 4 0 0 1 8 0v2.500M6 10.500h12V20H6zM12 14.500v1.500',
		sync: 'M19.500 9A8 8 0 0 0 5 8.500M4.500 15A8 8 0 0 0 19 15.500M5 4v4.500h4.500M19 20v-4.500h-4.500',
		cloud: 'M7 18a4.500 4.500 0 0 1-.5-8.970 6 6 0 0 1 11.600 1.470A3.750 3.750 0 0 1 17.500 18z',
		list: 'M9.500 7H20M9.500 12H20M9.500 17H20M4 7l1 1 2-2M4 12l1 1 2-2M4 17l1 1 2-2',
		shield: 'M12 3.500l7 2.800v5c0 4.400-2.900 7.700-7 9.200-4.100-1.500-7-4.800-7-9.200v-5z'
	};
</script>

<script lang="ts">
	/*
	 * Цветовая сцена состояния окна: значок в круге, мягкое цветное свечение за ним и слова о том, что происходит.
	 * Сцена одна на всё окно и не пересоздаётся между шагами, поэтому цвет переходит плавно. Бесконечно всё движется
	 * только в `busy`; в остальных состояниях свечение стоит на месте. Только вид: состояние приходит снаружи.
	 */
	let { tone, icon, title, text, compact = false }: SceneFace & {
		/** Строкой, а не крупно: на шагах, где главное — поля и списки */
		compact?: boolean;
	} = $props();
</script>

<div class={['scene', `scene--${tone}`, { 'scene--compact': compact }]}>
	<div class="aura" aria-hidden="true"><i></i><i></i><i></i></div>

	<div class="orb" aria-hidden="true">
		<span class="halo"></span>
		<span class="halo halo--late"></span>
		<span class="disc"></span>
		<svg class="ring" viewBox="0 0 80 80">
			<circle class="ring__track" cx="40" cy="40" r="38" />
			<circle class="ring__arc" cx="40" cy="40" r="38" pathLength="100" />
		</svg>
		<!-- Новый значок или тон — новый узел: прорисовка играет заново -->
		{#key `${tone} ${icon}`}
			<svg class={['icon', { 'icon--draw': icon === 'check' || icon === 'cross' }]} viewBox="0 0 24 24">
				<path d={SCENE_PATHS[icon]} pathLength="1" />
			</svg>
		{/key}
	</div>

	<div class="words" role="status">
		{#key title}
			<h3>{title}</h3>
		{/key}
		{#key text}
			<p>{text}</p>
		{/key}
	</div>
</div>

<style>
	.scene {
		--tone: var(--st-accent);
		--tone-2: #33c7de;
		position: relative;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 14px;
		padding: 12px 0 2px;
		text-align: center;
	}

	.scene--ok {
		--tone: var(--st-ok);
		--tone-2: #2bc4a8;
	}

	.scene--warn {
		--tone: var(--st-warn);
		--tone-2: #ff7800;
	}

	.scene--error {
		--tone: var(--st-danger);
		--tone-2: #e66100;
	}

	.scene--compact {
		flex-direction: row;
		gap: 14px;
		padding: 2px 0;
		text-align: start;
	}

	/* --- Свечение: три пятна с мягкими краями. Цвет — background-color, поэтому переходит плавно без @property --- */

	.aura {
		position: absolute;
		inset: -18px calc(-1 * var(--bleed, 24px)) -14px;
		overflow: hidden;
		pointer-events: none;
		-webkit-mask-image: linear-gradient(transparent, #000 22%, #000 62%, transparent);
		mask-image: linear-gradient(transparent, #000 22%, #000 62%, transparent);
	}

	.aura i {
		position: absolute;
		top: 50%;
		left: 50%;
		width: 260px;
		height: 220px;
		margin: -120px 0 0 -130px;
		background-color: var(--tone);
		-webkit-mask-image: radial-gradient(closest-side, #000, transparent);
		mask-image: radial-gradient(closest-side, #000, transparent);
		opacity: 0.3;
		transform: translate(-22%, -4%);
		transition: background-color 700ms ease, opacity 700ms ease;
	}

	.aura i:nth-child(2) {
		background-color: var(--tone-2);
		opacity: 0.22;
		transform: translate(30%, 6%) scale(0.9);
	}

	.aura i:nth-child(3) {
		width: 200px;
		height: 170px;
		margin: -105px 0 0 -100px;
		opacity: 0.2;
		transform: translate(4%, 10%);
	}

	/* В низкой строке прямая маска дала бы видимый край: свечение гаснет овалом вокруг значка */
	.scene--compact .aura {
		-webkit-mask-image: radial-gradient(240px 54% at 48px 50%, #000 20%, transparent);
		mask-image: radial-gradient(240px 54% at 48px 50%, #000 20%, transparent);
	}

	.scene--compact .aura i {
		left: 40px;
		opacity: 0.2;
	}

	.scene--compact .aura i:nth-child(2) {
		opacity: 0.14;
	}

	/* Пока идёт работа, пятна плавают; в остальных состояниях анимация стоит на паузе там, где остановилась */
	.aura i:nth-child(1) {
		animation: drift-a 7s ease-in-out infinite alternate paused;
	}

	.aura i:nth-child(2) {
		animation: drift-b 9s ease-in-out infinite alternate paused;
	}

	.aura i:nth-child(3) {
		animation: drift-c 5.5s ease-in-out infinite alternate paused;
	}

	.scene--busy .aura i {
		animation-play-state: running;
	}

	@keyframes drift-a {
		from {
			transform: translate(-22%, -4%);
		}
		to {
			transform: translate(26%, 8%) scale(1.15);
		}
	}

	@keyframes drift-b {
		from {
			transform: translate(30%, 6%) scale(0.9);
		}
		to {
			transform: translate(-28%, -6%) scale(1.1);
		}
	}

	@keyframes drift-c {
		from {
			transform: translate(4%, 10%);
		}
		to {
			transform: translate(-10%, -14%) scale(1.3);
		}
	}

	/* --- Круг со значком --- */

	.orb {
		position: relative;
		display: grid;
		flex: none;
		place-items: center;
		width: 76px;
		height: 76px;
		color: var(--tone);
		transition: color 500ms ease;
	}

	.scene--compact .orb {
		width: 48px;
		height: 48px;
	}

	.disc,
	.halo,
	.ring {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		border-radius: 50%;
	}

	.disc {
		inset: 6px;
		width: auto;
		height: auto;
		background-color: var(--tone);
		opacity: 0.17;
		transition: background-color 500ms ease;
	}

	.scene--compact .disc {
		inset: 4px;
	}

	/* Стили темы (svg { fill }) сильнее атрибутов, поэтому fill и stroke заданы здесь */
	.ring circle {
		fill: none;
		stroke: currentColor;
		stroke-width: 2.5;
		stroke-linecap: round;
	}

	.ring__track {
		opacity: 0.26;
	}

	.ring__arc {
		opacity: 0;
		stroke-dasharray: 28 72;
		transition: opacity 300ms ease;
	}

	.scene--busy .ring {
		animation: spin 1.5s linear infinite;
	}

	.scene--busy .ring__arc {
		opacity: 1;
	}

	@keyframes spin {
		to {
			transform: rotate(360deg);
		}
	}

	.icon {
		position: relative;
		width: 34px;
		height: 34px;
		animation: pop 360ms cubic-bezier(0.2, 0.9, 0.3, 1.3) both;
	}

	.scene--compact .icon {
		width: 22px;
		height: 22px;
	}

	.icon path {
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
		stroke-linecap: round;
		stroke-linejoin: round;
	}

	.icon--draw path {
		stroke-width: 2.4;
		stroke-dasharray: 1;
		animation: draw 520ms 120ms ease-out both;
	}

	@keyframes pop {
		from {
			opacity: 0;
			transform: scale(0.6);
		}
		to {
			opacity: 1;
			transform: scale(1);
		}
	}

	@keyframes draw {
		from {
			stroke-dashoffset: 1;
		}
		to {
			stroke-dashoffset: 0;
		}
	}

	/* Волны от круга: идут, пока идёт работа, и один раз — при успехе */
	.halo {
		border: 1.5px solid var(--tone);
		opacity: 0;
		pointer-events: none;
	}

	.scene--busy .halo {
		animation: ripple 2.6s ease-out infinite;
	}

	.scene--busy .halo--late {
		animation-delay: 1.3s;
	}

	.scene--ok .halo {
		animation: ripple 900ms ease-out 1;
	}

	.scene--ok .halo--late {
		animation: ripple 900ms 180ms ease-out 1;
	}

	@keyframes ripple {
		from {
			opacity: 0.55;
			transform: scale(0.85);
		}
		to {
			opacity: 0;
			transform: scale(1.75);
		}
	}

	/* Провал — короткое «нет», ожидание решения — один толчок */
	.scene--error .orb {
		animation: shake 480ms ease-in-out 1;
	}

	.scene--warn .orb {
		animation: nudge 600ms ease-in-out 1;
	}

	@keyframes shake {
		20% {
			transform: translateX(-7px);
		}
		40% {
			transform: translateX(6px);
		}
		60% {
			transform: translateX(-4px);
		}
		80% {
			transform: translateX(2px);
		}
	}

	@keyframes nudge {
		45% {
			transform: scale(1.08);
		}
	}

	/* --- Слова --- */

	.words {
		position: relative;
		min-width: 0;
		overflow-wrap: anywhere;
	}

	h3 {
		font-size: 19px;
		font-weight: 600;
		line-height: 26px;
		text-wrap: balance;
		animation: rise 320ms ease both;
	}

	p {
		max-width: 38ch;
		margin: 4px auto 0;
		color: var(--st-muted);
		font-size: 13.5px;
		line-height: 20px;
		text-wrap: pretty;
		animation: rise 320ms 40ms ease both;
	}

	.scene--compact h3 {
		font-size: 16px;
		line-height: 22px;
	}

	.scene--compact p {
		margin: 0;
		max-width: none;
		font-size: 13px;
		line-height: 19px;
	}

	@keyframes rise {
		from {
			opacity: 0;
			transform: translateY(6px);
		}
		to {
			opacity: 1;
			transform: translateY(0);
		}
	}

	/* «Уменьшить движение»: остаётся только дуга-индикатор — без неё не видно, что идёт работа */
	@media (prefers-reduced-motion: reduce) {
		.aura i,
		.halo,
		.scene .orb,
		.icon,
		.icon--draw path,
		h3,
		p {
			animation: none !important;
		}
	}
</style>
