<script lang="ts">
	import { messenger } from '$lib/api/messenger.svelte';
	import { isOnTop } from '$lib/navigation';
	import { pullRefresh } from '$lib/pullRefresh';
	import { authStorage } from '$lib/storage/auth.svelte';
	import ThemeLoader, { isThemeComponentLoaded, preloadThemeComponent } from '$lib/themes/ThemeLoader.svelte';
	import { activeTheme } from '$lib/themes/index.svelte';
	import Reveal from './Reveal.svelte';
	import ScreenBar from './ScreenBar.svelte';

	let { channelId, active = true }: { channelId?: string; active?: boolean } = $props();

	let chatOpen = $state(false);
	const preloaded = isThemeComponentLoaded(activeTheme.chain, 'Messages');
	let shown = $state(preloaded);
	if (!preloaded) preloadThemeComponent(activeTheme.chain, 'Messages').then(() => (shown = true));

	const pull = pullRefresh({
		enabled: () => authStorage.isAuthenticated && active && isOnTop('messages') && !chatOpen,
		refresh: () => messenger.loadChannels(true)
	});
</script>

<div class="messages-screen under-mobile-bar" {@attach activeTheme.gestures ? pull : undefined}>
	<ScreenBar screen="messages" />
	<Reveal ready={shown} anim="contentIn">
		<ThemeLoader componentName="Messages" {channelId} {active} onchatopen={(open) => (chatOpen = open)} />
	</Reveal>
</div>

<style>
	.messages-screen {
		display: flex;
		flex-direction: column;
		flex-grow: 1;
		align-items: center;
		width: 100%;
	}

	.messages-screen > :global(.reveal) {
		display: flex;
		flex-direction: column;
		flex-grow: 1;
		align-items: center;
		width: 100%;
	}

	.messages-screen > :global(.reveal > .stage) {
		display: flex;
		flex-direction: column;
		align-items: center;
		flex-grow: 1;
		width: 100%;
	}
</style>
