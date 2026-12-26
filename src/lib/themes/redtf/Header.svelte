<script lang="ts">
	import Header from '../dtf2022/Header.svelte';
	import { themeSettings } from './themeSettings.svelte';

	/* Шапка основы, украшенная по сезону. Код украшений грузится только в сезон */
	let season = $derived(themeSettings.season);
</script>

<Header>
	{#snippet backdrop()}
		{#if season}
			{#await import('./season/Snow.svelte') then { default: Snow }}<Snow />{/await}
		{/if}
	{/snippet}
	{#snippet logoDecor()}
		{#if season}
			{#await import('./season/LogoSnow.svelte') then { default: LogoSnow }}<LogoSnow />{/await}
		{/if}
	{/snippet}
</Header>
