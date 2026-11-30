<script lang="ts">
	import type { Attachment } from 'svelte/attachments';
	import { reducedMotion } from '$lib/motion';
	import type { ThemeComponents } from '../contract';
	import PostPage from '../dtf2022/post/PostPage.svelte';
	import { blueprintParts } from './blueprintParts';
	import { mediaFade } from './mediaFade';

	/*
	 * Образец страницы поста для визуального редактора: та же страница, что открывается из ленты, но без карточки автора.
	 * Сценарий плавающей панели (её карточка выбрана): образец становится окном, которое медленно листает пост,
	 * и при включённой настройке кнопки подвала плывут у его нижнего края, как у читающего
	 */
	let { post, focus }: ThemeComponents['PostPagePreview'] = $props();

	let reading = $derived(focus === 'floatingActions');

	const VOTES = '.post-footer :is(.post-button--like, .post-button--dislike, .post-footer__rating, .post-reactions), .post-reactions';
	const parts = blueprintParts([
		// Ширина меняет всю страницу: обводка вокруг неё, мелкие части лежат поверх
		['contentWidth', ['.post-page']],
		['floatingContent', ['.post-page']],
		['plusBadges', ['.post-header__badge']],
		['postMediaWidth', ['.media-figure', '.post-block--media .media-frame']],
		['repostsView', ['.post-footer .post-button--repost']],
		['votes', [VOTES]],
		['arrowsSide', ['.post-footer__rating']],
		['arrowsOrder', ['.post-footer__rating']],
		// Плавающая панель — те же кнопки подвала в пилюле у низа экрана
		['floatingActions', ['.post-dock__bar', '.post-page .post-footer']]
	]);

	/** Прокрутка туда и обратно по кругу; низ поста с настоящим подвалом не показываем, там панель не нужна */
	const scrollLoop: Attachment<HTMLElement> = (node) => {
		const range = () => (node.scrollHeight - node.clientHeight) * 0.6;
		if (reducedMotion()) {
			node.scrollTop = range();
			return;
		}
		const start = performance.now();
		let frame = 0;
		const step = (now: number) => {
			const phase = ((now - start) / 7000) % 1;
			node.scrollTop = range() * (0.5 - 0.5 * Math.cos(phase * 2 * Math.PI));
			frame = requestAnimationFrame(step);
		};
		frame = requestAnimationFrame(step);
		return () => {
			cancelAnimationFrame(frame);
			node.scrollTop = 0;
		};
	};
</script>

<div class={['post-page-preview', { 'post-page-preview--reading': reading }]} {@attach parts} {@attach mediaFade} {@attach reading ? scrollLoop : undefined}>
	<PostPage {post} authorCard={false} dock={reading ? 'shown' : false} />
</div>

<style>
	.post-page-preview {
		width: min(var(--content-width, 640px), calc(100vw - 32px));
		overflow: hidden;
		border-radius: 8px;
		background: var(--bg-card);
		color: var(--text-primary);
	}

	/* Окно читающего: ниже страницы, листается само */
	.post-page-preview--reading {
		height: min(420px, 40vh);
	}

	/* Поле страницы рассчитано на карточку автора под футером; без неё низ — как у карточки в ленте: 16px под кнопками */
	.post-page-preview :global(.post-page) {
		padding-bottom: 16px;
	}
</style>
