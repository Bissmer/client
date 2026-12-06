<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { Block } from '$lib/api/types';
	import { embedToPost } from '$lib/api/embed';
	import { safeHttpUrl, sanitizeHtml } from '$lib/sanitize';
	import { linkifyHashtags } from '$lib/hashtags';
	import { fromAction, type Attachment } from 'svelte/attachments';
	import { lazyVideo } from '$lib/actions/lazyVideo';
	import { mediaContextMenu } from '$lib/actions/mediaContextMenu';
	import MediaGate from '$lib/components/MediaGate.svelte';
	import { feedImageWidth } from '$lib/dataSaver.svelte';
	import { getLeonardoUrl, isAnimatedMedia, isGifMedia } from '$lib/api/utils';
	import { resolve } from '$app/paths';
	import { openDtfLink, openLightbox, preloadLightbox } from '$lib/navigation';
	import { settings } from '$lib/storage/settings.svelte';
	import { parseDtfUrl, dtfTargetToPath } from '$lib/dtfLinks';
	import PostCard from './PostCard.svelte';
	import UnknownBlock from '../UnknownBlock.svelte';
	import ThemeLoader from '../../ThemeLoader.svelte';
	import PersonBlock from './PersonBlock.svelte';
	import QuizBlock from './QuizBlock.svelte';
	import SpotifyBlock from './SpotifyBlock.svelte';
	import { spotifyEmbedSrc } from './spotify';
	import { videoEmbedSrc } from './videoEmbed';
	import { FEED_MEDIA_MAX_HEIGHT, isWideMedia, mediaMaxWidth, mediaPreviewUrl } from '../media';
	import { themeSettings } from '../themeSettings.svelte';
	import { tagLinksContextMenu } from '../actions.svelte';

	/*
	 * Блоки редактора DTF. Каждый блок — .post-block.post-block--{тип}.
	 * Варианты: card — превью в ленте, page — страница поста, embed — встроенный пост на странице.
	 * в исходной вёрстке есть только заголовок, текст, медиа и встроенный пост —
	 * для остальных типов стили минимальные.
	 */
	let {
		blocks,
		title,
		editorial = false,
		afterTitle,
		warning,
		updating = false,
		variant,
		postId,
		sourceId,
		evictMedia = false,
		mediaLink,
		inert = false
	}: {
		blocks: Block[];
		/** Заголовок поста — первым блоком */
		title?: string;
		/** Материал редакции: галочка после заголовка */
		editorial?: boolean;
		/** Дополнительное содержимое перед предупреждением и блоками поста */
		afterTitle?: Snippet;
		/** Плашка редакции после заголовка («Обновление») */
		warning?: { title: string; text: string };
		/** Материал дополняется: пометка «Дополняется» после последнего блока */
		updating?: boolean;
		variant: 'card' | 'page' | 'embed';
		postId?: number | string;
		sourceId?: string;
		evictMedia?: boolean;
		/** Ссылка на пост поверх медиа, несущая его меню: до общей ссылки карточки под ней правый щелчок не доходит */
		mediaLink?: Snippet<[Attachment<HTMLElement>]>;
		/** Содержимое под размытием: ни нажать, ни дойти клавиатурой */
		inert?: boolean;
	} = $props();

	const HEADINGS = ['h2', 'h3', 'h4'];
	const GALLERY_LIMIT = 5;
	const thumbEls: Record<string, HTMLImageElement | undefined> = {};

	// Галочка липнет к последнему слову, чтобы не оказаться на строке одна (как .content-title__last-word)
	let titleParts = $derived.by(() => {
		const text = title?.trim() ?? '';
		const split = text.lastIndexOf(' ') + 1;
		return { head: text.slice(0, split), last: text.slice(split) };
	});

	const sanitize = (html: string) => sanitizeHtml(html ?? '');
	/** Текст записи: `#теги` в нём — ссылки на страницу тега; санитизация всегда последним шагом */
	const withTags = (html: string) => sanitize(linkifyHashtags(html ?? ''));

	function handleContainerClick(e: MouseEvent) {
		if (e.button !== 0 && e.button !== 1) return;
		const a = (e.target as Element)?.closest?.('a');
		const href = a?.getAttribute('href');
		if (href) openDtfLink(e, href);
	}

	// Внешние плееры (YouTube, Coub) подгружаем только по клику; ключ — адрес плеера
	let playingVideos = $state<Record<string, boolean>>({});

	/*
	 * hidden у блока DTF — это спойлер (см. editor/tools/SpoilerTune.ts), а не «не показывать».
	 * Как у DTF: каждый скрытый блок — под плашкой «Содержание скрыто» своего размера, по клику плашка исчезает.
	 */
	let revealed = $state<Record<number, boolean>>({});

	/** Низкий блок (меньше столбца из текста и кнопки) — плашка в одну строку, как .block-hidden--low у DTF */
	const LOW_HIDDEN_HEIGHT = 60;
	const lowWhenShort = (el: HTMLElement) => {
		const observer = new ResizeObserver(() => el.toggleAttribute('data-low', el.offsetHeight < LOW_HIDDEN_HEIGHT));
		observer.observe(el);
		return () => observer.disconnect();
	};

	/** Что делает нажатие на картинку: на странице поста всегда просмотр, в карточке и встроенном посте — по настройке */
	let mediaClick = $derived(variant === 'page' ? 'image' : settings.value.feedMediaClick);

	/** Медиа по ширине текста: 'content' — только на странице поста, 'everywhere' — ещё в ленте и встроенных постах */
	let mediaInContent = $derived(
		themeSettings.postMediaWidth === 'everywhere' || (variant === 'page' && themeSettings.postMediaWidth === 'content')
	);

	/** На странице поста горизонтальное медиа не ограничивается по высоте (см. media.ts) */
	const isWideOnPage = (data: any) => variant === 'page' && isWideMedia(data?.width, data?.height);

	function figureClass(data: any) {
		if (variant === 'card') return ['post-block post-block--media', { 'media-figure--rounded': mediaInContent }];
		return [
			'media-figure',
			{
				'media-figure--column': variant === 'page' && (mediaInContent || !isWideOnPage(data)),
				'media-figure--rounded': mediaInContent
			}
		];
	}

	// Без srcset/sizes: Blink удерживает ViewportChangeListener в MediaQueryMatcher на оторванном <img>, не давая выгрузить закрытый слой поста
	const pageImageWidth = () =>
		typeof window !== 'undefined' && Math.min(window.innerWidth, 1024) * (window.devicePixelRatio || 1) > 1024 ? 2048 : 1024;

</script>

<!--
	Слой поверх одиночной картинки или GIF. Он выше ссылки на пост из PostCard; при 'post' вместо него рисуется mediaLink.
-->
{#snippet mediaCover(data: any, gif: boolean, menu?: Attachment<HTMLElement>)}
	{#if mediaClick === 'image'}
		<button
			class="media-placeholder__zoom"
			aria-label="Открыть изображение"
			onpointerenter={preloadLightbox}
			onclick={(e) =>
				openLightbox(
					[{ ...data, video: gif, gif }],
					0,
					gif ? undefined : (e.currentTarget.previousElementSibling as HTMLImageElement)
				)}
			{@attach menu}
		></button>
	{:else if mediaClick === 'none'}
		<div class="media-placeholder__block" {@attach menu}></div>
	{/if}
{/snippet}

<!--
	Рамка (серые поля, если картинка уже колонки) → заглушка с пропорциями и цветом → img/video.
	Размеры берём из данных картинки, ограничение высоты — как на DTF (см. media.ts).
-->
{#snippet placeholder(data: any, kind: 'video' | undefined, content: Snippet)}
	{@const maxWidth = mediaMaxWidth(data?.width, data?.height, isWideOnPage(data) ? Infinity : FEED_MEDIA_MAX_HEIGHT)}
	<div class="media-frame" style:--media-max-w={maxWidth ? `${maxWidth}px` : '100%'}>
		<div
			class={['media-placeholder', kind && `media-placeholder--${kind}`, data?.base64preview && 'media-placeholder--preview']}
			style:--media-w={data?.width || 16}
			style:--media-h={data?.height || 9}
			style:--media-bg={data?.color ? `#${data.color}` : undefined}
			style:--media-preview={mediaPreviewUrl(data?.base64preview)}
		>
			{@render content()}
		</div>
	</div>
{/snippet}

{#snippet figure(image: any, caption: string | undefined, anchorId?: string)}
	<figure class={figureClass(image.data)} id={anchorId}>
		{#snippet content()}
			{#if isAnimatedMedia(image)}
				{#if !evictMedia}
					{@const gif = isGifMedia(image)}
					{@const menu = mediaContextMenu({ ...image.data, kind: gif ? 'gif' : 'video' })}
					<!-- Меню GIF в карточке висит на слое поверх ролика: на ссылке на пост или на mediaCover -->
					{@const overlaid = gif && variant !== 'page' && (mediaClick !== 'post' || !!mediaLink)}
					<MediaGate media={image.data} kind={gif ? 'gif' : 'video'} fill {menu} stillWidth={variant === 'page' ? 800 : feedImageWidth(800)}>
						<video
							src={getLeonardoUrl(image.data.uuid, { format: 'mp4' })}
							muted
							loop
							playsinline
							preload="metadata"
							controls={!!image.data.has_audio}
							{@attach fromAction(lazyVideo)}
							{@attach overlaid ? undefined : menu}
						></video>
						{#if overlaid}
							{#if mediaClick === 'post'}
								{@render mediaLink?.(menu)}
							{:else}
								{@render mediaCover(image.data, true, menu)}
							{/if}
						{/if}
					</MediaGate>
				{/if}
			{:else}
				{#if !evictMedia}
					<img
						src={getLeonardoUrl(image.data.uuid, { width: variant === 'page' ? pageImageWidth() : feedImageWidth() })}
						alt={caption || ''}
						loading="lazy"
					/>
				{/if}
				{#if !evictMedia}
					{@const menu = mediaContextMenu({ ...image.data, kind: 'image' })}
					{#if mediaClick === 'post'}
						{@render mediaLink?.(menu)}
					{:else}
						{@render mediaCover(image.data, false, menu)}
					{/if}
				{/if}
			{/if}
		{/snippet}
		{@render placeholder(image.data, undefined, content)}
		{#if caption}
			<figcaption class="media-caption">{@html sanitize(caption)}</figcaption>
		{/if}
	</figure>
{/snippet}

{#snippet renderBlock(block: Block, covered = false)}
	{@const anchorId = variant === 'page' ? (block.anchor || block.data?.anchor)?.trim() || undefined : undefined}
	{#if block.type === 'text'}
		{@const html = withTags(block.data.text)}
		<div class="post-block post-block--text" id={anchorId} {@attach tagLinksContextMenu(html)}>{@html html}</div>
	{:else if block.type === 'header'}
		<svelte:element this={HEADINGS.includes(block.data.style) ? block.data.style : 'h2'} class="post-block post-block--header" id={anchorId}>
			{@html sanitize(block.data.text)}
		</svelte:element>
	{:else if block.type === 'media'}
		{@const items = (block.data.items ?? []).filter((item: any) => item?.image?.data?.uuid)}
		{#if items.length > 1}
			{@const tiles = items.slice(0, GALLERY_LIMIT)}
			<figure class={figureClass(undefined)} id={anchorId}>
				<!-- Без mediaLink при 'post' inert пропускает нажатие сквозь кадры к ссылке на пост -->
				<div class={['media-gallery', `media-gallery--${tiles.length}`]} inert={covered || evictMedia || (mediaClick === 'post' && !mediaLink)}>
					{#each tiles as { image }, i}
						{@const video = isAnimatedMedia(image)}
						{@const more = i === GALLERY_LIMIT - 1 ? items.length - GALLERY_LIMIT : 0}
						<!-- Кнопка — только когда кадр открывает просмотр; иначе это рамка с меню, а нажатие получает mediaLink или никто -->
						{@const opens = mediaClick === 'image'}
						{@const menu = mediaContextMenu({ ...image.data, kind: video ? (isGifMedia(image) ? 'gif' : 'video') : 'image' })}
						<svelte:element
							this={opens ? 'button' : 'div'}
							role={opens ? 'button' : 'group'}
							class="media-gallery__tile"
							style:background-color={image.data.color ? `#${image.data.color}` : undefined}
							aria-label="{opens ? 'Открыть кадр' : 'Кадр'} {i + 1} из {items.length}{more ? `, ещё ${more}` : ''}"
							onpointerenter={opens ? preloadLightbox : undefined}
							onclick={opens
								? () =>
										openLightbox(
											items.map(({ image, title }: any) => ({ ...image.data, video: isAnimatedMedia(image), gif: isGifMedia(image), caption: title })),
											i,
											tiles.map(({ image }: any) => thumbEls[image.data.uuid] ?? null)
										)
								: undefined}
							{@attach mediaClick === 'post' && mediaLink ? undefined : menu}
						>
							{#if !evictMedia}
								<img bind:this={thumbEls[image.data.uuid]} src={getLeonardoUrl(image.data.uuid, { width: variant === 'page' ? 680 : feedImageWidth(680), format: video ? 'jpg' : undefined })} alt="" loading="lazy" />
							{/if}
							{#if more}
								<span class="media-gallery__more" aria-hidden="true">+{more}</span>
							{:else if video}
								<svg class="icon-play" width="48" height="48" aria-hidden="true"><use href="#andropov_play_default"></use></svg>
							{/if}
							{#if mediaClick === 'post' && !evictMedia}
								{@render mediaLink?.(menu)}
							{/if}
						</svelte:element>
					{/each}
				</div>
			</figure>
		{:else if items.length === 1}
			{@const { image, title } = items[0]}
			{@render figure(image, title, anchorId)}
		{:else if anchorId}
			<div id={anchorId} class="post-block post-anchor"></div>
		{/if}
	{:else if block.type === 'video' && block.data.video?.data}
		{@const video = block.data.video.data}
		{@const embedSrc = videoEmbedSrc(video.external_service)}
		<figure class={figureClass(video.thumbnail?.data ?? video)} id={anchorId}>
			{#snippet content()}
				{#if embedSrc && playingVideos[embedSrc]}
					<iframe
						src={embedSrc}
						title={block.data.title || 'Видео'}
						allow="autoplay; encrypted-media; picture-in-picture"
						allowfullscreen
					></iframe>
				{:else}
					{#if video.thumbnail?.data?.uuid && !evictMedia}
						<img src={getLeonardoUrl(video.thumbnail.data.uuid, { width: variant === 'page' ? 1024 : feedImageWidth() })} alt="" loading="lazy" />
					{/if}
					<button
						class="media-placeholder__play"
						aria-label="Смотреть: {block.data.title || 'видео'}"
						onclick={() => embedSrc && (playingVideos[embedSrc] = true)}
					>
						<svg class="icon-play" width="48" height="48" aria-hidden="true">
							<use href="#andropov_play_default"></use>
						</svg>
					</button>
				{/if}
			{/snippet}
				{@render placeholder(video.thumbnail?.data ?? video, 'video', content)}
			</figure>
		{:else if block.type === 'quote'}
			<blockquote class="post-block post-block--quote" id={anchorId}>
				{@html sanitize(block.data.text)}
				{#if block.data.subline1}
					<footer class="post-block__subline">{@html sanitize(block.data.subline1)}</footer>
				{/if}
			</blockquote>
		{:else if block.type === 'list'}
			<svelte:element this={block.data.type === 'OL' ? 'ol' : 'ul'} class="post-block post-block--list" id={anchorId}>
				{#each block.data.items ?? [] as item}
					{@const html = withTags(item)}
					<li {@attach tagLinksContextMenu(html)}>{@html html}</li>
				{/each}
			</svelte:element>
		{:else if block.type === 'delimiter'}
			<div class="post-block post-block--delimiter" id={anchorId} role="separator">***</div>
		{:else if block.type === 'code'}
			<pre class="post-block post-block--code" id={anchorId}><code>{block.data.text}</code></pre>
		{:else if block.type === 'link' && block.data.link?.data}
			{@const link = block.data.link.data}
			{@const dtfTarget = parseDtfUrl(link.url)}
			{@const safeUrl = dtfTarget ? undefined : safeHttpUrl(link.url)}
			<div class="post-block post-block--link" id={anchorId}>
				{#if dtfTarget}
					<a
						href={resolve(dtfTargetToPath(dtfTarget) as any)}
						onclick={(e) => openDtfLink(e, link.url)}
						onauxclick={(e) => openDtfLink(e, link.url)}
					>{link.title || link.hostname || link.url}</a>
				{:else if safeUrl}
					<a href={safeUrl} target="_blank" rel="noopener noreferrer">{link.title || link.hostname || link.url}</a>
				{:else}
					<span>{link.title || link.hostname || link.url}</span>
				{/if}
			</div>
		{:else if block.type === 'osnovaEmbed' && block.data.osnovaEmbed?.data}
			{#if variant === 'page' && !block.data.osnovaEmbed.data.isNotAvailable}
				<div class="post-block post-block--embed" id={anchorId}>
					<PostCard post={embedToPost(block.data.osnovaEmbed.data)} embed />
				</div>
			{/if}
		{:else if block.type === 'audio'}
			<div class="post-block post-block--audio"><ThemeLoader componentName="AudioBlock" data={block.data} /></div>
		{:else if block.type === 'quiz'}
			<div class="post-block post-block--quiz"><QuizBlock data={block.data} {postId} {sourceId} /></div>
		{:else if block.type === 'person'}
			<div class="post-block post-block--person"><PersonBlock data={block.data} /></div>
		{:else if block.type === 'spotify' && spotifyEmbedSrc(block.data.spotify?.data?.box_data)}
			<div class="post-block post-block--spotify" id={anchorId}>
				<SpotifyBlock src={spotifyEmbedSrc(block.data.spotify.data.box_data)!} />
			</div>
		{:else if variant === 'page'}
			<div class="post-block" id={anchorId}>
				<UnknownBlock type={block.type} {postId} {sourceId} />
			</div>
		{/if}
{/snippet}

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div
	class={['post-blocks', `post-blocks--${variant}`]}
	{inert}
	onclick={handleContainerClick}
	onauxclick={handleContainerClick}
>
	{#if title?.trim()}
		<div class="post-block post-block--title">
			{#if editorial}
				{titleParts.head}<span class="post-block__last-word">{titleParts.last}&nbsp;<span class="post-block__tick" role="img" aria-label="Материал редакции" title="Материал редакции"><svg width="24" height="24" aria-hidden="true"><use href="#v_editorial"></use></svg></span></span>
			{:else}
				{title.trim()}
			{/if}
		</div>
	{/if}

	{@render afterTitle?.()}

	{#if warning}
		{@const html = withTags(warning.text)}
		<div class="post-block post-block--warning" {@attach tagLinksContextMenu(html)}>
			<span class="post-block__warning-title">{warning.title}</span>
			{@html html}
		</div>
	{/if}

	{#each blocks as block, index}
		{#if !block.hidden || revealed[index]}
			{@render renderBlock(block)}
		{:else}
			<!-- Класс варианта нужен, чтобы блок внутри плашки получил те же отступы, что и снаружи -->
			<div class={['post-hidden', `post-blocks--${variant}`]} {@attach lowWhenShort}>
				<div class="post-hidden__cover">
					<div class="post-hidden__inner">
						<div class="post-hidden__text">Содержание скрыто</div>
						<button class="post-hidden__button" onclick={() => (revealed[index] = true)}>
							<svg width="20" height="20" aria-hidden="true"><use href="#v_eye"></use></svg>
							Показать
						</button>
					</div>
				</div>
				{@render renderBlock(block, true)}
			</div>
		{/if}
	{/each}

	{#if updating}
		<div class="post-block post-block--updating">
			<svg width="16" height="16" aria-hidden="true"><use href="#v_pencil_solid"></use></svg>Дополняется
		</div>
	{/if}
</div>

<style>
	/*
	 * Правила вариантов page/embed пишем через «>»: встроенный пост — это тот же
	 * компонент внутри страницы, и правила страницы не должны протекать в него.
	 */
	.post-block {
		max-width: var(--content-width);
		scroll-margin-top: calc(var(--header-height, 60px) + 8px);
	}

	/* Исключаем --embed, чтобы цвет и подчёркивание ссылок не протекали в шапку встроенного PostCard */
	.post-block:not(.post-block--embed) :global(a) {
		color: var(--text-link);
		border-bottom: 1px solid var(--border-link);
		cursor: pointer;
	}

	/* Ссылки на теги доступны поверх общей ссылки карточки на пост. */
	:is(.post-block--text, .post-block--list, .post-block--warning) :global(a[data-context-menu]) {
		position: relative;
		z-index: 1;
	}

	/* .content-title__last-word из архива: слово и галочка держатся вместе, длинное слово всё равно переносится */
	.post-block__last-word {
		display: inline-block;
		word-break: break-word;
	}

	/* Галочка редакции: .content-editorial-tick из архива (у встроенного поста иконка 20px) */
	.post-block__tick {
		display: inline-block;
		margin-top: -4px;
		margin-left: -2px;
		line-height: 0;
		vertical-align: middle;
		color: var(--color-accent);
	}

	.post-block__tick svg {
		fill: currentColor;
	}

	.post-blocks--embed .post-block__tick svg {
		width: 20px;
		height: 20px;
	}

	.post-block--title {
		margin-top: 12px;
		margin-bottom: 12px;
		font-size: 22px;
		font-weight: 500;
		line-height: 30px;
		overflow-wrap: break-word;
	}

	/* Карточки (лента и встроенный пост) — с внутренними отступами; медиа — на всю ширину карточки */
	.post-blocks--card > .post-block:where(:not(.post-block--media, .post-block--audio, .post-block--quiz)),
	.post-blocks--embed > .post-block:where(:not(.post-block--audio, .post-block--quiz)) {
		padding-left: var(--island-offset-x, 16px);
		padding-right: var(--island-offset-x, 16px);
	}

	.post-blocks--card > .post-block--title,
	.post-blocks--embed > .post-block--title {
		margin-top: 10px;
		margin-bottom: 8px;
	}

	.post-blocks--card > figure,
	.post-blocks--embed > figure {
		margin-top: 12px;
		margin-bottom: 12px;
	}

	/* У DTF после заголовка медиа отстоит на 13px */
	.post-blocks--card > .post-block--title + figure,
	.post-blocks--embed > .post-block--title + figure {
		margin-top: 13px;
	}

	.post-blocks--card > figure:last-child,
	.post-blocks--embed > figure:last-child {
		margin-bottom: 4px;
	}

	/* Страница поста и встроенный пост; в карточке ленты отступ нужен только между блоками (последний текст прижат к футеру) */
	.post-blocks--page > .post-block,
	.post-blocks--embed > .post-block,
	.post-blocks--card > .post-block:not(.post-block--title, :last-child) {
		margin-bottom: 12px;
	}

	/* На странице медиа идёт на всю ширину .post-page, а не колонки текста */
	.post-blocks--page > .media-figure {
		width: 100cqw;
		margin: 24px 0 24px 50%;
		transform: translateX(-50%);
	}

	/*
	 * Квадратные и вертикальные — в колонке текста (у DTF — .l-island-b).
	 * в исходной вёрстке этого нет — max-width: 100% !important на странице
	 * растягивал любое фото на всю ширину; правило взято из архива dtf.ru.
	 */
	.post-blocks--page > .media-figure--column {
		width: 100%;
		margin-left: 0;
		transform: none;
	}

	.media-figure--rounded > .media-frame,
	.media-figure--rounded > .media-gallery {
		border-radius: 8px;
		overflow: hidden;
	}

	/* В ленте и встроенном посте медиа по ширине текста: боковые поля те же, что у него. Поля подписи уже даёт фигура */
	.post-blocks--card > .media-figure--rounded,
	.post-blocks--embed > .media-figure--rounded {
		padding-inline: var(--island-offset-x, 16px);
	}

	.post-blocks--card > .media-figure--rounded > .media-caption,
	.post-blocks--embed > .media-figure--rounded > .media-caption {
		padding-inline: 0;
	}

	/* Медиа */
	/* Раскладка .gall из архива DTF. На мобильном меняются высоты, пропорции и порядок рядов из пяти кадров. */
	.media-gallery {
		--gallery-gap: 4px;
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		grid-auto-rows: 338px;
		gap: var(--gallery-gap);
		background: var(--bg-card);
	}

	.media-gallery--3,
	.media-gallery--4 {
		grid-template-columns: minmax(0, calc(70% - var(--gallery-gap))) minmax(0, 1fr);
	}

	.media-gallery--3 { grid-auto-rows: 215px; }
	.media-gallery--4 { grid-auto-rows: 142px; }
	.media-gallery--3 > :first-child { grid-row: span 2; }
	.media-gallery--4 > :first-child { grid-row: span 3; }

	.media-gallery--5 {
		grid-template-columns: repeat(6, minmax(0, 1fr));
		grid-template-rows: 280px 150px;
	}

	.media-gallery--5 > * { grid-column: span 2; }
	.media-gallery--5 > :nth-child(-n + 2) { grid-column: span 3; }

	.media-gallery__tile {
		position: relative;
		z-index: 1;
		min-width: 0;
		background: var(--bg-media-frame);
		cursor: var(--gallery-cursor, pointer);
	}

	div.media-gallery__tile {
		cursor: default;
	}

	.media-gallery__tile img {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		object-fit: cover;
	}

	.media-gallery__tile::after {
		content: '';
		position: absolute;
		inset: 0;
		box-shadow: inset 0 2px 11px rgb(0 0 0 / 10%);
		pointer-events: none;
	}

	.media-gallery__tile:focus-visible::after {
		z-index: 1;
		outline: 2px solid var(--color-accent);
		outline-offset: -2px;
	}

	.media-gallery__more {
		position: absolute;
		inset: 0;
		display: grid;
		place-items: center;
		background: rgb(0 0 0 / 50%);
		color: white;
		font-size: 40px;
	}

	.media-figure {
		display: flex;
		flex-direction: column;
		scroll-margin-top: calc(var(--header-height, 60px) + 8px);
	}

	/*
	 * Рамка как .content-image у DTF: если картинка уже колонки, по бокам видны серые поля,
	 * а сверху и снизу — 8px. Отступ включается только когда --media-max-w меньше ширины
	 * колонки: процент в padding считается от ширины, clamp режет его до 0 или 8px.
	 */
	.media-frame {
		display: flex;
		align-items: center;
		justify-content: center;
		padding-block: clamp(0px, (100% - var(--media-max-w)) * 1000, 8px);
		background-color: var(--bg-media-frame);
	}

	.media-placeholder {
		position: relative;
		width: 100%;
		max-width: var(--media-max-w, 100%);
		aspect-ratio: var(--media-w) / var(--media-h);
		background: var(--media-bg);
		overflow: hidden;
	}

	.media-placeholder :is(img, video, iframe) {
		position: absolute;
		top: 0;
		left: 0;
		width: 100%;
		height: 100%;
		border: 0;
	}

	/* Видео с кнопками и плеер YouTube поднимаем над ссылкой на пост (.post-link в PostCard), иначе клик по ним открывает пост */
	.media-placeholder :is(video[controls], iframe) {
		z-index: 2;
	}

	.media-placeholder--video {
		cursor: pointer;
	}

	.media-placeholder__play,
	.media-placeholder__zoom,
	.media-placeholder__block {
		position: absolute;
		inset: 0;
		z-index: 2;
		cursor: pointer;
	}

	.media-placeholder__zoom {
		cursor: zoom-in;
	}

	.media-placeholder__block {
		cursor: default;
	}

	.icon-play {
		position: absolute;
		top: 50%;
		left: 50%;
		transform: translate(-50%, -50%);
		width: 48px;
		height: 48px;
	}

	.media-caption {
		margin-top: 8px;
		font-size: 0.9em;
		color: var(--text-caption);
	}

	.media-caption :global(a) {
		color: var(--text-link);
		border-bottom: 1px solid var(--border-link);
		cursor: pointer;
	}

	.post-blocks--card .media-caption,
	.post-blocks--embed .media-caption {
		padding: 0 var(--island-offset-x, 16px);
	}

	/* На странице поста подписи полноширинных медиа выравниваются по ширине контента */
	.post-blocks--page > .media-figure:not(.media-figure--column) > .media-caption {
		width: 100%;
		max-width: min(var(--inner-content-width), calc(100% - 2 * var(--text-gap, 0px)));
		margin-inline: auto;
		box-sizing: border-box;
	}

	/* Плеер и опрос интерактивны: поднимаем над ссылкой на пост в карточке, иначе клик открывает пост */
	.post-block--audio,
	.post-block--quiz,
	.post-block--spotify {
		position: relative;
		z-index: 2;
	}

	/* figure у DTF: на странице отступ 24px, в карточке 12px; в карточке плеер с боковыми полями, как текст */
	.post-blocks--page > .post-block--spotify {
		margin-block: 24px;
	}

	.post-blocks--card > .post-block--spotify,
	.post-blocks--embed > .post-block--spotify {
		margin-top: 12px;
	}

	.post-blocks--card > .post-block--audio :global(.audio-block),
	.post-blocks--embed > .post-block--audio :global(.audio-block) {
		border-left: 0;
		border-right: 0;
	}

	.post-blocks--card > .post-block--audio,
	.post-blocks--card > .post-block--quiz,
	.post-blocks--card > .post-block--person,
	.post-blocks--embed > .post-block--audio,
	.post-blocks--embed > .post-block--quiz {
		margin-top: 12px;
	}

	/* Блоки, которых нет в исходной вёрстке */
	.post-block--header {
		font-size: 20px;
		font-weight: 500;
		line-height: 28px;
	}

	.post-block--quote {
		border-left: 3px solid var(--border-subtle-3);
		padding-left: 16px;
	}

	.post-blocks--card > .post-block--quote,
	.post-blocks--embed > .post-block--quote {
		margin-left: 20px;
		padding-left: 16px;
	}

	/* Плашка «Обновление» от редакции: .block-warning из архива 2023 (фон #fffbe7, поля 20px, до 859px — 16px) */
	.post-block--warning {
		padding: 20px;
		background: var(--bg-warning, #fffbe7);
		overflow-wrap: break-word;
	}

	.post-block__warning-title {
		display: inline-block;
		margin-right: 2px;
		font-weight: 700;
	}

	@media (max-width: 859px) {
		.media-gallery {
			--gallery-gap: 3px;
			grid-auto-rows: 214px;
		}

		.media-gallery--3,
		.media-gallery--4 {
			grid-template-columns: minmax(0, calc(60% - var(--gallery-gap))) minmax(0, 1fr);
			grid-auto-rows: 105px;
		}

		.media-gallery--3 > :first-child { height: 214px; }
		.media-gallery--4 > :first-child { height: 323px; }
		.media-gallery--3 { min-height: 214px; }
		.media-gallery--4 { min-height: 323px; }

		.media-gallery--5 { grid-template-rows: 160px 150px; }
		.media-gallery--5 > :nth-child(-n + 3) { grid-column: span 2; }
		.media-gallery--5 > :nth-child(n + 4) { grid-column: span 3; }
		.media-gallery__more { font-size: 34px; }

		.post-block--warning {
			padding: 16px;
		}
	}

	/* «Дополняется»: .content__updating из архива 2023 — серый текст и карандаш, который «пишет» */
	.post-blocks > .post-block--updating {
		margin: 8px 0;
		color: var(--text-muted);
	}

	.post-block--updating svg {
		position: relative;
		top: 1px;
		margin-right: 0.5em;
		fill: currentColor;
		transform-origin: 30% 60%;
		animation: post-updating-pencil 4.5s infinite cubic-bezier(0.45, 0.05, 0.55, 0.95);
	}

	@keyframes post-updating-pencil {
		0%,
		20%,
		45%,
		60%,
		80%,
		100% {
			transform: translate3d(0, 0, 0) rotate(0);
		}

		5%,
		25%,
		50%,
		65%,
		85% {
			transform: rotate(-15deg);
		}

		15%,
		40%,
		55%,
		75%,
		90%,
		95% {
			transform: translate3d(7px, 0, 0) rotate(-15deg);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.post-block--updating svg {
			animation: none;
		}
	}

	.post-block__subline {
		margin-top: 4px;
		color: var(--text-muted);
		font-size: 15px;
	}

	.post-block--list {
		margin: 12px 0;
		padding-left: 1.5em;
	}

	.post-block--list li {
		margin: 10px 0;
	}

	.post-blocks--card > .post-block--list,
	.post-blocks--embed > .post-block--list {
		padding-left: calc(var(--island-offset-x, 16px) + 1.5em);
	}

	.post-block--delimiter {
		text-align: center;
		letter-spacing: 0.5em;
		color: var(--text-muted);
	}

	.post-block--code {
		overflow-x: auto;
		padding: 12px 16px;
		border-radius: 8px;
		background: var(--bg-secondary);
		font-size: 14px;
		line-height: 20px;
	}

	/* Скрытый блок (спойлер): плашка поверх блока того же размера, как .block-hidden у DTF */
	.post-hidden {
		position: relative;
		z-index: 1;
	}

	.post-hidden__cover,
	.post-hidden__inner {
		display: flex;
		align-items: center;
	}

	.post-hidden__cover {
		position: absolute;
		inset: 0;
		z-index: 5;
		justify-content: center;
		overflow: hidden;
		background-color: var(--bg-hidden-block);
		font-size: 15px;
		line-height: 22px;
	}

	.post-hidden__inner {
		flex-direction: column;
	}

	.post-hidden:global([data-low]) .post-hidden__inner {
		flex-direction: row;
	}

	.post-hidden__text {
		margin-bottom: 16px;
	}

	.post-hidden:global([data-low]) .post-hidden__text {
		margin: 0 12px;
	}

	.post-hidden__button {
		display: flex;
		align-items: center;
		margin: 0 12px;
		padding: 0;
		border: 0;
		background: none;
		color: var(--color-accent);
		font: inherit;
		cursor: pointer;
	}

	.post-hidden__button svg {
		margin-right: 6px;
		fill: currentColor;
	}

	@media (hover: hover) {
		.post-hidden__button:hover {
			opacity: 0.8;
		}
	}

	/*
	 * Медиа на всю ширину страницы: растягиваем саму плашку, а фигуру внутри возвращаем в её рамки,
	 * иначе плашка (шириной с колонку) оставит края картинки открытыми.
	 */
	.post-hidden.post-blocks--page:has(> .media-figure:not(.media-figure--column)) {
		width: 100cqw;
		margin-left: 50%;
		transform: translateX(-50%);
	}

	.post-hidden.post-blocks--page > .media-figure:not(.media-figure--column) {
		width: 100%;
		margin-left: 0;
		transform: none;
	}

	.post-hidden:has(> .media-figure--rounded) > .post-hidden__cover {
		border-radius: 8px;
	}

	/* В ленте и встроенном посте плашка спойлера — по размеру картинки, а не карточки */
	.post-hidden:is(.post-blocks--card, .post-blocks--embed):has(> .media-figure--rounded) > .post-hidden__cover {
		inset-inline: var(--island-offset-x, 16px);
	}

	@media (max-width: 859px) {
		.post-blocks--page > .post-block--title {
			margin-top: 8px;
		}

		.post-blocks--card > .post-block--title,
		.post-blocks--embed > .post-block--title {
			margin-top: 12px;
		}
	}

	@media (max-width: 639px) {
		.post-blocks--page > .media-figure:not(.media-figure--column) > .media-caption {
			padding-inline: 16px;
		}
	}
</style>
