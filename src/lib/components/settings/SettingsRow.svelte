<script lang="ts">
	import type { Snippet } from 'svelte';

	/*
	 * Строка группы: слева заголовок и пояснение, справа то, что передали (переключатель, значение, кнопка).
	 * tag="label" делает кликабельной всю строку; `for` называет поле, которое она включает.
	 */
	let { title, subtitle, note, settingKey, value, onclick, tag = 'div', for: htmlFor, prefix, children }: {
		title: string;
		subtitle?: string;
		/** Жёлтая пометка рядом с заголовком */
		note?: string;
		settingKey?: string;
		value?: string;
		onclick?: () => void;
		tag?: 'div' | 'label';
		/** id поля, которое включает строка-метка */
		for?: string;
		prefix?: Snippet;
		children?: Snippet;
	} = $props();
</script>

{#snippet text()}
	{@render prefix?.()}
	<span class="row__text">
		<span class="row__head">
			<span class="row__title">{title}</span>
			{#if note}
				<span class="row__note">{note}</span>
			{/if}
		</span>
		{#if subtitle}
			<span class="row__subtitle">{subtitle}</span>
		{/if}
	</span>
	{@render children?.()}
{/snippet}

{#if onclick}
	<button type="button" class="row" data-setting-key={settingKey} {onclick}>
		{@render text()}
		<span class="row__destination">
			{#if value}<span>{value}</span>{/if}
			<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
				<path d="M6 3l5 5-5 5" />
			</svg>
		</span>
	</button>
{:else}
	<svelte:element this={tag} class="row" data-setting-key={settingKey} for={htmlFor}>
		{@render text()}
	</svelte:element>
{/if}

<style>
	.row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 10px 16px;
		min-height: 60px;
		padding: 12px var(--st-row-padding, 20px);
	}

	label.row,
	button.row {
		position: relative;
		cursor: pointer;
		transition: background-color var(--duration-base);
	}

	label.row:hover,
	button.row:hover {
		background: var(--st-hover);
	}

	button.row {
		width: 100%;
		flex-wrap: nowrap;
		border: 0;
		background: transparent;
		color: inherit;
		font: inherit;
		text-align: start;
	}

	.row:not(:first-child) {
		border-top: 1px solid var(--st-separator);
	}

	button.row:focus-visible {
		outline: 2px solid var(--st-accent);
		outline-offset: -2px;
	}

	button.row .row__text {
		flex: 1 1 0;
	}

	.row__destination {
		display: flex;
		align-items: center;
		gap: 6px;
		max-width: 45%;
		color: var(--st-muted);
		font-size: 13px;
		text-align: end;
		overflow-wrap: anywhere;
	}

	.row__destination svg {
		flex: none;
	}

	.row__text {
		display: flex;
		/* Сколько места занимает текст, прежде чем элементы справа уйдут на следующую строку; страница может задать свой */
		flex: 1 1 var(--row-text-basis, 180px);
		flex-direction: column;
		min-width: 0;
	}

	/* Пометка стоит по центру строки заголовка, а не на его базовой линии */
	.row__head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0 8px;
	}

	.row__title {
		font-size: 15px;
		line-height: 22px;
	}

	.row__note {
		color: var(--st-warn);
		font-size: 13px;
		line-height: 22px;
	}

	.row__subtitle {
		color: var(--st-muted);
		font-size: 13px;
		line-height: 19px;
	}
</style>
