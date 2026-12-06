<script lang="ts">
	import { page } from '$app/state';
	import ProfileDetailsContent from '$lib/components/ProfileDetailsContent.svelte';

	let id = $derived(/^\d+$/.test(page.params.id ?? '') ? Number(page.params.id) : page.params.id ?? '');
	let section = $derived<'subscribers' | 'subscriptions' | undefined>(page.params.page === 'subscribers' ? 'subscribers' : page.params.page === 'subscriptions' ? 'subscriptions' : undefined);
	let pageTitle = $state('Загрузка... - reDTF');
</script>

<svelte:head>
	<title>{pageTitle}</title>
</svelte:head>

{#key `${id}/${section}`}
	<ProfileDetailsContent profileId={id} page={section} onLoaded={(title) => (pageTitle = `${title} - reDTF`)} />
{/key}
