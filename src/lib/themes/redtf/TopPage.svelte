<script lang="ts">
	import { currentUser } from '$lib/api/currentUser.svelte';
	import NetworkErrorState from '$lib/components/NetworkErrorState.svelte';
	import type { ThemeComponents } from '$lib/themes/contract';
	import { subscriptions } from '../dtf2022/actions.svelte';
	import Button from '../dtf2022/ui/Button.svelte';
	import BlogRow from './rightbar/BlogRow.svelte';

	/** Топ блогов целиком: те же строки, что в правой колонке, с кнопкой подписки */
	let { blogs, loading, error, onretry }: ThemeComponents['TopPage'] = $props();
</script>

<div class="top-page">
	<h1 class="top-page__title page-head">Топ блогов</h1>
	{#if error}
		<NetworkErrorState {error} {onretry} />
	{:else if !loading}
		<div class="top-page__list">
			{#each blogs as blog (blog.id)}
				<!-- Без входа DTF присылает isSubscribed не про зрителя, поэтому верим флагу только после входа -->
				{@const was = !!currentUser.value && !!blog.isSubscribed}
				{@const subscribed = subscriptions.isSubscribed(blog.id, was)}
				<BlogRow {blog}>
					{#if blog.id !== currentUser.value?.id}
						<div class="top-page__button">
							<Button variant={subscribed ? 'default' : 'blue'} label={subscribed ? 'Вы подписаны' : 'Подписаться'} onclick={() => subscriptions.toggle(blog.id, was)} />
						</div>
					{/if}
				</BlogRow>
			{/each}
		</div>
	{/if}
</div>

<style>
	.top-page {
		width: 100%;
		max-width: var(--content-width);
		margin: 12px auto 28px;
		padding: 20px;
		border-radius: 8px;
		background: var(--bg-card);
	}

	:global(:root[data-palette='amoled']) .top-page {
		box-shadow: var(--shadow-card);
	}

	.top-page__title {
		margin: 0 0 20px;
		font-size: 22px;
		line-height: 30px;
		font-weight: 500;
	}

	.top-page__list {
		display: flex;
		flex-direction: column;
		gap: 16px;
	}

	.top-page__button {
		--btn-height: 32px;
		--btn-font-size: 13px;
		--btn-offset: 12px;
		flex: none;
	}

	@media (max-width: 639px) {
		.top-page {
			margin-top: 0;
			padding: 16px;
			border-radius: 0;
		}
	}
</style>
