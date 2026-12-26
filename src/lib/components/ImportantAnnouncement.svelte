<script lang="ts">
	import { announcements, type Announcement } from '$lib/announcements.svelte';
	import { reducedMotion } from '$lib/motion';
	import { openDtfLink } from '$lib/navigation';
	import { cubicOut } from 'svelte/easing';
	import { slide } from 'svelte/transition';

	/*
	 * Важное объявление над лентой. Его рисует ядро, а не тема: оно должно быть видно, даже когда не отвечает DTF
	 * или не загрузились компоненты темы. Поэтому у цветов есть запасные значения, а значок встроен.
	 */
	let { item }: { item: Announcement } = $props();
</script>

<section class="important" aria-label="Важное объявление" transition:slide={{ duration: reducedMotion() ? 0 : 300, easing: cubicOut }}>
	<div class="important__card">
		<svg class="important__icon" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
			<circle cx="12" cy="12" r="9.5" />
			<path d="M12 7v6M12 16.5v.01" />
		</svg>
		<div class="important__body">
			<h2 class="important__title">{item.title}</h2>
			{#if item.text}<p class="important__text">{item.text}</p>{/if}
			<div class="important__actions">
				{#if item.link}
					<a class="important__link" href={item.link} target="_blank" rel="noopener noreferrer" onclick={(e) => openDtfLink(e, item.link!)}>{item.linkText ?? 'Подробнее'}</a>
				{/if}
				<button type="button" class="important__hide" onclick={() => announcements.snooze(item.id)}>Скрыть на сутки</button>
			</div>
		</div>
	</div>
</section>

<style>
	.important {
		width: 100%;
		max-width: var(--content-width, 640px);
		margin: 0 auto;
	}

	/* Отступ внутри блока, а не margin: slide сворачивает его вместе с карточкой */
	.important__card {
		--important-color: #e8930c;
		display: flex;
		gap: 12px;
		margin-top: 12px;
		padding: 16px var(--island-offset-x, 16px);
		border-radius: 8px;
		background: color-mix(in srgb, var(--important-color) 14%, var(--bg-card, #fff));
		color: var(--text-primary, #000);
	}

	.important__icon {
		flex-shrink: 0;
		color: var(--important-color);
	}

	.important__body {
		flex: 1;
		min-width: 0;
		overflow-wrap: break-word;
	}

	.important__title {
		margin: 0;
		font-size: 17px;
		font-weight: 500;
		line-height: 24px;
	}

	.important__text {
		margin: 4px 0 0;
		font-size: 15px;
		line-height: 22px;
		white-space: pre-line;
	}

	.important__actions {
		display: flex;
		flex-wrap: wrap;
		gap: 4px 20px;
		margin-top: 8px;
		font-size: 15px;
		line-height: 28px;
	}

	.important__link {
		color: var(--text-link, #346eb8);
		font-weight: 500;
	}

	.important__hide {
		padding: 0;
		border: 0;
		background: none;
		color: var(--text-secondary, #595959);
		font: inherit;
		cursor: pointer;
	}

	.important__link:hover,
	.important__hide:hover {
		text-decoration: underline;
	}

	@media (max-width: 639px) {
		.important__card {
			margin-top: 0;
			border-radius: 0;
		}
	}
</style>
