<script lang="ts">
	import type { ThemeComponents } from '../contract';
	import MobileBar from '../dtf2022/MobileBar.svelte';
	import PostCard from '../dtf2022/post/PostCard.svelte';
	import { blueprintParts } from './blueprintParts';
	import { mediaFade } from './mediaFade';

	/*
	 * Образец нижней панели телефона для визуального редактора: панель поверх ленты, которая уходит под неё, — на ней видно
	 * размытие и отступы плавающей панели. Панель закреплена у низа окна, образец служит ей окном (contain)
	 */
	let { post }: ThemeComponents['MobileBarPreview'] = $props();

	const parts = blueprintParts([
		['mobileBarFloating', ['.mobile-bar']],
		['mobileBarBlur', ['.mobile-bar']]
	]);
</script>

<div class="mobile-bar-preview" {@attach parts} {@attach mediaFade}>
	<div class="mobile-bar-preview__feed" aria-hidden="true">
		<PostCard {post} subscribe={false} />
	</div>
	<MobileBar />
</div>

<style>
	.mobile-bar-preview {
		position: relative;
		width: calc(100vw - 32px);
		max-width: 480px;
		height: calc(var(--mobile-bar-height, 56px) + 170px);
		overflow: hidden;
		border-radius: 8px;
		background: var(--bg-main);
		color: var(--text-primary);
		contain: layout;
	}

	/* Низ карточки с картинкой и оценками уходит под панель */
	.mobile-bar-preview__feed {
		position: absolute;
		right: 0;
		bottom: calc(var(--mobile-bar-height, 56px) - 70px);
		left: 0;
		mask-image: linear-gradient(to top, #000 70%, transparent);
	}
</style>
