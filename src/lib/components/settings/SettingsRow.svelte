<script lang="ts">
	import type { Snippet } from 'svelte';

	/*
	 * Строка группы: слева заголовок и пояснение, справа то, что передали (переключатель, значение, кнопка).
	 * tag="label" делает кликабельной всю строку; если в строке есть `action`, нужен `for`, иначе метка нажимала бы кнопку.
	 */
	let { title, subtitle, note, tag = 'div', for: htmlFor, prefix, action, children }: {
		title: string;
		subtitle?: string;
		/** Жёлтая пометка рядом с заголовком */
		note?: string;
		tag?: 'div' | 'label';
		/** id поля, которое включает строка-метка */
		for?: string;
		prefix?: Snippet;
		/** Кнопка рядом с заголовком */
		action?: Snippet;
		children?: Snippet;
	} = $props();
</script>

<svelte:element this={tag} class="row" for={htmlFor}>
	{@render prefix?.()}
	<span class="row__text">
		<span class="row__head">
			<span class="row__title">{title}</span>
			{#if note}
				<span class="row__note">{note}</span>
			{/if}
			{@render action?.()}
		</span>
		{#if subtitle}
			<span class="row__subtitle">{subtitle}</span>
		{/if}
	</span>
	{@render children?.()}
</svelte:element>

<style>
	.row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 10px 16px;
		min-height: 60px;
		padding: 12px 20px;
	}

	.row:not(:first-child) {
		border-top: 1px solid var(--st-separator);
	}

	label.row {
		position: relative;
		cursor: pointer;
		transition: background-color var(--duration-base);
	}

	label.row:hover {
		background: var(--st-hover);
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
