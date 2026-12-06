<script lang="ts">
	import LinkedModal from '$lib/components/overlays/LinkedModal.svelte';
	import type { PageProps } from './$types';
	let { data }: PageProps = $props();
</script>

<svelte:head>
	<title>Вход - reDTF</title>
</svelte:head>

<LinkedModal modal={data.linkedModal} />
