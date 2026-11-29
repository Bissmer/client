<script lang="ts">
	import type { Snippet } from 'svelte';
	import Dialog from '$lib/components/Dialog.svelte';
	import { reducedMotion } from '$lib/motion';

	/*
	 * Окно настроек (копия, синхронизация, вход через «О себе», вопрос перед действием): шапка с заголовком, прокручиваемое тело и кнопки внизу. Тело —
	 * столбец блоков с одинаковыми промежутками, группы настроек внутри своих отступов не добавляют. Ширина у этих
	 * окон общая (уже только вопрос перед действием), а высота при смене содержимого меняется плавно.
	 */
	let { title, subtitle, width = '520px', steps, step = 0, flat = false, onClose, children, footer }: {
		title: string;
		subtitle?: string;
		width?: string;
		/** Без черты под шапкой: под ней цветная сцена, и она не должна обрезаться */
		flat?: boolean;
		/** Названия шагов: полоска сверху показывает, где пользователь сейчас */
		steps?: readonly string[];
		step?: number;
		/** Нет — окно закрывается только своими кнопками */
		onClose?: () => void;
		children: Snippet;
		footer?: Snippet;
	} = $props();

	/**
	 * Содержимое сменилось — тело доезжает до новой высоты. Высоту анимирует только это окно: transform исказил бы
	 * содержимое. Готовая grow() не годится: её overflow: clip сбрасывает прокрутку.
	 */
	function glide(inner: HTMLElement) {
		const body = inner.parentElement!;
		let height = body.offsetHeight;
		let animation: Animation | undefined;
		const observer = new ResizeObserver(() => {
			// Посреди прошлой анимации начинаем с того, что сейчас на экране
			const from = animation?.playState === 'running' ? body.offsetHeight : height;
			animation?.cancel();
			body.style.removeProperty('overflow');
			height = body.offsetHeight;
			if (reducedMotion() || Math.abs(height - from) < 2) return;
			// Всё поместится целиком — полоса прокрутки не должна мелькать, пока тело растёт
			if (body.scrollHeight <= body.clientHeight) body.style.overflow = 'hidden';
			animation = body.animate({ height: [`${from}px`, `${height}px`] }, { duration: 320, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' });
			animation.onfinish = () => body.style.removeProperty('overflow');
		});
		observer.observe(inner);
		return () => observer.disconnect();
	}
</script>

<Dialog label={title} {width} flush {onClose}>
	<header class={['head', { 'head--flat': flat }]}>
		<div class="head__row">
			<div class="head__text">
				<h2>{title}</h2>
				{#if subtitle}<p>{subtitle}</p>{/if}
			</div>
			{#if onClose}
				<button class="close" type="button" onclick={onClose} aria-label="Закрыть">
					<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M3.5 3.5l9 9m0-9l-9 9" /></svg>
				</button>
			{/if}
		</div>
		{#if steps}
			<ol class="steps">
				{#each steps as name, i (name)}
					<li class={{ done: i < step, now: i === step }} aria-current={i === step ? 'step' : undefined}>{name}</li>
				{/each}
			</ol>
		{/if}
	</header>

	<div class="body">
		<div class="inner" {@attach glide}>{@render children()}</div>
	</div>

	{#if footer}
		<footer class="foot">{@render footer()}</footer>
	{/if}
</Dialog>

<style>
	.head,
	.foot {
		flex: none;
		padding: 16px 24px;
	}

	.head {
		display: flex;
		flex-direction: column;
		gap: 14px;
		border-bottom: 1px solid var(--st-separator);
	}

	.head--flat {
		padding-bottom: 6px;
		border-bottom-color: transparent;
	}

	.head__row {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 16px;
	}

	h2 {
		font-size: 19px;
		font-weight: 600;
		line-height: 28px;
	}

	.head p {
		color: var(--st-muted);
		font-size: 13px;
		line-height: 19px;
	}

	.close {
		display: grid;
		flex: none;
		place-items: center;
		width: 34px;
		height: 34px;
		margin: -2px -8px 0 0;
		border-radius: 50%;
		color: var(--st-muted);
		cursor: pointer;
		transition: background-color var(--duration-base);
	}

	/* Стили темы (svg { fill }) сильнее атрибутов, поэтому контур задан здесь */
	.close path {
		fill: none;
		stroke: currentColor;
		stroke-width: 1.6;
		stroke-linecap: round;
	}

	.close:hover {
		background: var(--st-button);
	}

	.close:focus-visible {
		outline: 2px solid var(--st-accent);
	}

	/* Шаги: равные полоски с подписями, пройденные и текущий закрашены */
	.steps {
		display: grid;
		grid-auto-flow: column;
		grid-auto-columns: minmax(0, 1fr);
		gap: 6px;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.steps li {
		overflow: hidden;
		padding-top: 8px;
		border-top: 3px solid var(--st-track);
		color: var(--st-muted);
		font-size: 12px;
		line-height: 16px;
		text-overflow: ellipsis;
		white-space: nowrap;
		transition: border-color var(--duration-base);
	}

	.steps li.done {
		border-color: color-mix(in srgb, var(--st-accent) 55%, var(--st-track));
	}

	.steps li.now {
		border-color: var(--st-accent);
		color: var(--st-text);
		font-weight: 500;
	}

	.body {
		/* Насколько цветная сцена выходит за поля тела — до краёв окна */
		--bleed: 24px;
		flex: 0 1 auto;
		min-height: 0;
		overflow-x: hidden;
		overflow-y: auto;
		overscroll-behavior: contain;
		font-size: 14px;
		line-height: 21px;
	}

	.inner {
		display: flex;
		flex-direction: column;
		gap: 16px;
		padding: 18px var(--bleed);
	}

	.inner > :global(.group) {
		margin: 0;
	}

	.foot {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: flex-end;
		gap: 8px;
		border-top: 1px solid var(--st-separator);
	}

	@media (max-width: 560px) {
		.head,
		.foot {
			padding-inline: 16px;
		}

		.body {
			--bleed: 16px;
		}

		.steps li {
			font-size: 0;
		}

		.steps li.now {
			font-size: 12px;
		}

		/* Кнопки делят ширину и не расходятся по двум строкам */
		.foot > :global(button) {
			flex: 1 1 0;
			padding-inline: 12px;
		}
	}
</style>
