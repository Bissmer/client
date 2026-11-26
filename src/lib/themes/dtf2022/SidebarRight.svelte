<script lang="ts">
	import LiveColumn from './live/LiveColumn.svelte';
	import { themeSettings } from './themeSettings.svelte';
</script>

<aside class="sidebar-right">
	{#if themeSettings.liveEnabled}
		<LiveColumn />
	{/if}
</aside>

<style>
	.sidebar-right {
		width: var(--sidebar-right-width);
		justify-self: end;
	}

	@media (max-width: 1179px) {
		.sidebar-right {
			display: none;
		}
	}
</style>
