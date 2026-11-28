<script lang="ts">
	import { resolve } from '$app/paths';
	import type { CommentMedia } from '$lib/api/types';
	import { dtfTargetToPath, parseDtfUrl } from '$lib/dtfLinks';
	import { openDtfLink } from '$lib/navigation';
	import { safeHttpUrl } from '$lib/sanitize';
	import { COMMENT_MEDIA_MAX_HEIGHT, mediaMaxWidth } from '../media';
	import { videoEmbedSrc } from '../post/videoEmbed';
	import UnknownBlock from '../UnknownBlock.svelte';
	import { attachmentImageUrl } from './attachments';

	/**
	 * Вложения комментария, кроме картинок и гифок: карточка ссылки и внешнее видео,
	 * как .andropov_link и .andropov_video у DTF начала 2023. Остальное — заглушка.
	 */
	let {
		media,
		postId,
		commentId,
		sourceId
	}: {
		media: CommentMedia;
		postId?: number | string;
		commentId?: number | string;
		sourceId?: string;
	} = $props();

	let data = $derived(media.data);

	let dtfTarget = $derived(media.type === 'link' && data.url ? parseDtfUrl(data.url) : null);
	let safeUrl = $derived(media.type === 'link' ? safeHttpUrl(data.url) : undefined);
	let href = $derived(dtfTarget ? resolve(dtfTargetToPath(dtfTarget) as any) : safeUrl);
	let hostname = $derived(data.hostname || (safeUrl ? new URL(safeUrl).hostname : ''));
	let linkImage = $derived(attachmentImageUrl(data.image?.data?.uuid, 128));

	let embedSrc = $derived(media.type === 'video' ? videoEmbedSrc(data.external_service, data.time) : null);
	let thumbnail = $derived(data.thumbnail?.data);
	let playing = $state(false);

	function openInApp(e: MouseEvent) {
		if (dtfTarget) openDtfLink(e, data.url!);
	}
</script>

{#if media.type === 'link' && href}
	<a
		class={['comment-link', { 'comment-link--with-image': linkImage }]}
		{href}
		target={dtfTarget ? undefined : '_blank'}
		rel={dtfTarget ? undefined : 'noopener noreferrer nofollow'}
		onclick={openInApp}
		onauxclick={openInApp}
	>
		{#if linkImage}
			<img class="comment-link__image" src={linkImage} alt="" loading="lazy" />
		{/if}
		{#if data.title}
			<span class="comment-link__title">{data.title}</span>
		{/if}
		{#if data.description}
			<span class="comment-link__description">{data.description}</span>
		{/if}
		<span class="comment-link__host">
			<svg width="16" height="16" aria-hidden="true"><use href="#v_go_to"></use></svg>
			{hostname}
		</span>
	</a>
{:else if embedSrc}
	{@const coub = data.external_service?.name === 'coub'}
	<div
		class={['comment-video', { 'comment-video--coub': coub }]}
		style:max-width="{mediaMaxWidth(data.width, data.height, COMMENT_MEDIA_MAX_HEIGHT) || 400}px"
		style:aspect-ratio="{data.width || 16} / {data.height || 9}"
		style:background-color={thumbnail?.color ? `#${thumbnail.color}` : undefined}
	>
		{#if playing}
			<iframe src={embedSrc} title="Видео" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen></iframe>
		{:else}
			{#if thumbnail?.uuid}
				<img src={attachmentImageUrl(thumbnail.uuid, 800)} alt="" loading="lazy" />
			{/if}
			<button type="button" class="comment-video__play" aria-label="Смотреть видео" onclick={() => (playing = true)}>
				{#if data.external_service?.name === 'youtube'}
					<svg class="comment-video__youtube" width="68" height="48" aria-hidden="true"><use href="#ui_youtube"></use></svg>
				{:else}
					<svg width="90" height="90" aria-hidden="true"><use href="#andropov_play_default"></use></svg>
				{/if}
			</button>
		{/if}
	</div>
{:else}
	<UnknownBlock type={media.type} {postId} {commentId} {sourceId} />
{/if}

<style>
	/* content-box, как у DTF: min-height считается без отступов и вмещает плавающую картинку */
	.comment-link {
		display: block;
		box-sizing: content-box;
		max-width: 600px;
		padding: 16px;
		border: 1px solid var(--border-color);
		border-radius: 8px;
		color: var(--text-primary);
		text-decoration: none;
	}

	.comment-link--with-image {
		min-height: 68px;
	}

	.comment-link__image {
		float: right;
		width: 64px;
		max-height: 64px;
		margin-left: 30px;
		border-radius: 2px;
		object-fit: cover;
	}

	/* Правое поле — место под картинку; у DTF оно есть и без неё, и на мобильном */
	.comment-link__title,
	.comment-link__description,
	.comment-link__host {
		padding-right: 94px;
		overflow-wrap: anywhere;
	}

	.comment-link__title {
		display: block;
		margin-bottom: 2px;
		font-size: 15px;
		font-weight: 500;
		line-height: 22px;
	}

	.comment-link__description {
		display: block;
		margin-bottom: 7px;
		font-size: 15px;
		font-weight: 400;
		line-height: 22px;
	}

	.comment-link__host {
		display: flex;
		align-items: center;
		color: var(--text-muted);
		font-size: 13px;
		line-height: 18px;
	}

	.comment-link__host svg {
		flex-shrink: 0;
		margin-right: 5px;
	}

	.comment-video {
		position: relative;
		width: 100%;
		border-radius: var(--comment-embed-radius, 0);
		overflow: hidden;
	}

	.comment-video--coub {
		background-color: #000;
	}

	.comment-video :is(img, iframe, .comment-video__play) {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		border: 0;
	}

	.comment-video img {
		object-fit: cover;
	}

	.comment-video__play {
		display: grid;
		place-items: center;
		padding: 0;
		background: none;
		cursor: pointer;
	}

	.comment-video__play svg {
		fill: rgba(31, 31, 30, 0.71);
		transition: fill 100ms cubic-bezier(0, 0, 0.2, 1);
	}

	.comment-video__play .comment-video__youtube {
		fill: rgba(31, 31, 30, 0.81);
		transition-duration: 200ms;
	}

	.comment-video--coub .comment-video__play svg {
		fill: rgba(0, 0, 0, 0.6);
	}

	@media (hover: hover) {
		.comment-video__play:hover .comment-video__youtube {
			fill: #f00;
		}

		.comment-video--coub .comment-video__play:hover svg {
			fill: #0332ff;
		}
	}

	@media (max-width: 859px) {
		.comment-link {
			padding: 12px;
		}

		.comment-link__description {
			margin-bottom: 5px;
			font-size: 14px;
			line-height: 20px;
		}

		.comment-link__image {
			max-width: 48px;
			max-height: 48px;
			margin-top: 5px;
			margin-left: 10px;
		}
	}
</style>
