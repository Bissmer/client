<script lang="ts">
	import { onMount } from 'svelte';
	import { api } from '$lib/api/index.svelte';
	import type { TopBlog } from '$lib/api/types';
	import ThemeLoader, { preloadThemeComponent } from '$lib/themes/ThemeLoader.svelte';
	import { activeTheme } from '$lib/themes/index.svelte';
	import Reveal from './Reveal.svelte';
	import ScreenBar from './ScreenBar.svelte';

	/*
	 * Топ блогов: все места одним ответом, без подгрузки. Разметку рисует компонент темы TopPage;
	 * ссылки на топ тема ставит только вместе с ним.
	 */
	let blogs = $state.raw<TopBlog[]>([]);
	let loading = $state(true);
	let error = $state<unknown>();
	let shown = $state(false);

	async function load() {
		loading = true;
		error = undefined;
		const componentReady = shown ? undefined : preloadThemeComponent(activeTheme.chain, 'TopPage');
		try {
			blogs = await api.getTopBlogs();
		} catch (e) {
			error = e;
		} finally {
			loading = false;
			await componentReady;
			shown = true;
		}
	}

	onMount(load);
</script>

<div class="top-screen">
	<ScreenBar screen="top" title="Топ блогов" />
	<Reveal ready={shown} anim="contentIn">
		<ThemeLoader componentName="TopPage" {blogs} {loading} {error} onretry={load}>
			<p class="top-screen__unsupported">В этой теме топа блогов нет</p>
		</ThemeLoader>
	</Reveal>
</div>

<style>
	.top-screen {
		width: 100%;
	}

	.top-screen__unsupported {
		text-align: center;
		color: var(--text-muted);
	}
</style>
