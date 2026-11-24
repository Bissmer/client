<script lang="ts">
	import { onMount } from 'svelte';

	let { data } = $props();

	onMount(() => data.show(data.scene));
</script>
