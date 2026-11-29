<script lang="ts">
	import type { Snippet } from 'svelte';

	/* Предупреждение или ошибка в окне и на странице: подложка цвета своего тона */
	let { tone = 'warn', children }: { tone?: 'warn' | 'error' | 'info'; children: Snippet } = $props();
</script>

<div class="notice notice--{tone}" role={tone === 'error' ? 'alert' : tone === 'info' ? 'status' : undefined}>{@render children()}</div>

<style>
	.notice {
		--tone: var(--st-warn);
		padding: 12px 16px;
		border-radius: 12px;
		background: color-mix(in srgb, var(--tone) 13%, transparent);
		font-size: 13px;
		line-height: 19px;
		overflow-wrap: anywhere;
	}

	.notice--error {
		--tone: var(--st-danger);
	}

	.notice--info {
		--tone: var(--st-accent);
	}

	.notice :global(ul) {
		margin: 6px 0 0;
		padding-left: 18px;
	}
</style>
