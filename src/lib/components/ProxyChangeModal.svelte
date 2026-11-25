<script lang="ts">
	import Dialog from '$lib/components/Dialog.svelte';
	import { logout } from '$lib/push.svelte';
	import { proxyChangeNotice, type ProxyChangeItem } from '$lib/storage/settings.svelte';

	let { items }: { items: ProxyChangeItem[] } = $props();

	function exit() {
		logout();
		proxyChangeNotice.resolve();
	}
</script>

<Dialog label="Обновились встроенные прокси" width="440px">
	<h2 class="title">Обновились встроенные прокси</h2>
	<p class="desc">
		В приложении изменились адреса включённых встроенных прокси. Запросы через прокси (обновление входа и поиск) приостановлены до вашего выбора.
	</p>

	<ul class="list">
		{#each items as item (item.id)}
			<li class="item">
				<span class="item__name">{item.name}</span>
				<span class="item__urls">
					<span class="url--old">{item.oldUrl || 'не задан'}</span>
					<span aria-hidden="true">→</span>
					<span class="url--new">{item.newUrl || 'удалён из сборки'}</span>
				</span>
			</li>
		{/each}
	</ul>

	<div class="actions">
		<button type="button" class="act" onclick={exit}>Выйти</button>
		<button type="button" class="act suggested" onclick={() => proxyChangeNotice.resolve()} {@attach (el) => el.focus({ preventScroll: true })}>Хорошо</button>
	</div>
</Dialog>

<style>
	.title {
		font-size: 19px;
		font-weight: 600;
		line-height: 24px;
	}

	.desc {
		color: var(--text-muted);
		font-size: 14px;
		line-height: 20px;
	}

	.list {
		display: flex;
		flex-direction: column;
		gap: 8px;
		list-style: none;
	}

	.item {
		display: flex;
		flex-direction: column;
		gap: 4px;
		padding: 10px 12px;
		border-radius: 10px;
		background: var(--bg-secondary);
		font-size: 13px;
	}

	.item__name {
		font-weight: 600;
	}

	.item__urls {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px;
		font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
		font-size: 12px;
		word-break: break-all;
	}

	.url--old {
		color: var(--text-muted);
		text-decoration: line-through;
	}

	.url--new {
		color: var(--color-blue);
	}

	.actions {
		display: flex;
		justify-content: flex-end;
		gap: 10px;
	}
</style>
