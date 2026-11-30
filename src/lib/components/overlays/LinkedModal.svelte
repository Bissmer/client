<script lang="ts">
	import { onMount } from 'svelte';
	import { openLinkedModal } from '$lib/navigation';
	import DelayedSpinner from '$lib/themes/DelayedSpinner.svelte';

	let { modal }: { modal: App.OverlayData } = $props();
	onMount(() => {
		void openLinkedModal(modal);
	});
</script>

<DelayedSpinner />
