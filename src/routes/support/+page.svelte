<script lang="ts">
	import LinkedModal from '$lib/components/overlays/LinkedModal.svelte';
	import type { PageProps } from './$types';
	let { data }: PageProps = $props();
</script>

<LinkedModal modal={data.linkedModal} />
