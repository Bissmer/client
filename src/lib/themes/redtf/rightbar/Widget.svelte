<script lang="ts" generics="T">
	import { untrack, type Snippet } from 'svelte';
	import Preloader from '../../dtf2022/ui/Preloader.svelte';

	/*
	 * Остров правой колонки в языке блоков профиля DTF 2022: заголовок, содержимое и ссылка внизу.
	 * С `load` сам грузит данные: пока ждёт — кольцо, при ошибке — причина и «Повторить».
	 */
	let {
		title,
		load,
		children,
		footer
	}: { title: string; load?: () => Promise<T>; children: Snippet<[T]>; footer?: Snippet } = $props();

	let data = $state(untrack(() => load?.()));
</script>

<section class="widget" aria-label={title}>
	<h2 class="widget__title">{title}</h2>
	{#await data}
		<div class="widget__state"><Preloader /></div>
	{:then value}
		{@render children(value as T)}
		{@render footer?.()}
	{:catch error}
		<div class="widget__state">
			<span>{error instanceof Error ? error.message : 'Не удалось загрузить'}</span>
			<button type="button" class="widget__retry" onclick={() => (data = load?.())}>Повторить</button>
		</div>
	{/await}
</section>

<style>
	.widget {
		display: flex;
		flex-direction: column;
		min-width: 0;
		padding: 15px 20px 16px;
		border-radius: 8px;
		background: var(--bg-card);
	}

	:global(:root[data-palette='amoled']) .widget {
		box-shadow: var(--shadow-card);
	}

	.widget__title {
		margin: -3px 0 16px;
		font-size: 16px;
		line-height: 24px;
		font-weight: 500;
	}

	.widget__state {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 4px;
		min-height: 96px;
		color: var(--text-muted);
		font-size: 14px;
		line-height: 20px;
		text-align: center;
	}

	.widget__retry {
		color: var(--text-link);
		font-weight: 500;
		cursor: pointer;
	}

	@media (hover: hover) {
		.widget__retry:hover {
			color: var(--color-danger);
		}
	}
</style>
