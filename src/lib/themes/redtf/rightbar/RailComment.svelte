<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { Checkmark } from '$lib/api/types';
	import { resolve } from '$app/paths';
	import { animatedAvatar } from '$lib/actions/animatedAvatar.svelte';
	import { preloadIntent } from '$lib/actions/preloadIntent';
	import { cssUrl } from '$lib/sanitize';
	import { getPostPath, getProfilePath, openPost, openProfile } from '$lib/navigation';
	import { authorZoneMenu, profileContextMenu } from '../../dtf2022/actions.svelte';
	import { formatFullDate, formatTime } from '../../dtf2022/format';
	import UserBadge from '../../dtf2022/ui/UserBadge.svelte';

	/*
	 * Компактный комментарий правой колонки (популярные и Live): автор и время, текст до трёх строк,
	 * донат и миниатюры, внизу пост; `votes` — оценка справа от поста.
	 */
	let {
		author,
		date,
		now,
		post,
		commentId,
		postTitle,
		text,
		donation,
		thumbs = [],
		votes
	}: {
		author: { id: number; name: string; avatarUrl?: string; isPlus?: boolean; checkmark?: Checkmark; isVerified?: boolean };
		/** ISO-время комментария */
		date?: string;
		/** Для пересчёта «N минут назад» в живой ленте */
		now?: number;
		post: { id: number; sourceId: string };
		commentId: number;
		postTitle?: string;
		text: string;
		/** Готовая подпись суммы доната */
		donation?: string;
		thumbs?: string[];
		votes?: Snippet;
	} = $props();

	let commentHref = $derived(resolve(getPostPath(post, commentId) as any));
	const openComment = (e: MouseEvent) => openPost(e, post, { commentId });
</script>

<article class="rail-comment">
	<div class="rail-comment__header" {@attach authorZoneMenu(() => author)}>
		<a class="rail-comment__user" href={resolve(getProfilePath(author.id) as any)} onclick={(e) => openProfile(e, author.id)} {@attach profileContextMenu(author)}>
			<span class="rail-comment__avatar" style:background-image={cssUrl(author.avatarUrl)} {@attach animatedAvatar(author.avatarUrl)}></span>
			<span class="rail-comment__name">{author.name}</span>
		</a>
		<UserBadge {author} size={14} />
		{#if author.isVerified}
			<svg class="icon rail-comment__verified" width="12" height="12" aria-label="Подтверждённый аккаунт" role="img"><use href="#ui_verified"></use></svg>
		{/if}
		{#if date}
			<a class="rail-comment__time" href={commentHref} title={formatFullDate(date)} onclick={openComment}>{formatTime(date, false, now)}</a>
		{/if}
	</div>

	<a class="rail-comment__main" href={commentHref} onclick={openComment} use:preloadIntent={post}>
		{#if text}
			<span class="rail-comment__text">{text}</span>
		{/if}
		{#if donation}
			<span class="rail-comment__donation">{donation}</span>
		{/if}
		{#if thumbs.length}
			<span class="rail-comment__thumbs">
				{#each thumbs as src (src)}
					<img {src} alt="" width="40" height="40" loading="lazy" />
				{/each}
			</span>
		{/if}
	</a>

	{#if postTitle || votes}
		<div class="rail-comment__footer">
			{#if postTitle}
				<a class="rail-comment__post" href={resolve(getPostPath(post) as any)} title={postTitle} onclick={(e) => openPost(e, post)} use:preloadIntent={post}>{postTitle}</a>
			{/if}
			{@render votes?.()}
		</div>
	{/if}
</article>

<style>
	.rail-comment {
		display: flex;
		flex-direction: column;
		gap: 6px;
		min-width: 0;
	}

	.rail-comment__header {
		display: flex;
		align-items: center;
		gap: 6px;
		min-width: 0;
	}

	.rail-comment__user {
		display: flex;
		align-items: center;
		gap: 8px;
		min-width: 0;
		color: inherit;
	}

	.rail-comment__avatar {
		flex: none;
		width: 24px;
		height: 24px;
		border-radius: 6px;
		background: var(--border-color) 50% 50% / cover no-repeat;
		box-shadow: inset 0 0 0 1px var(--border-avatar);
	}

	.rail-comment__name {
		overflow: hidden;
		font-size: 14px;
		line-height: 20px;
		font-weight: 500;
		white-space: nowrap;
		text-overflow: ellipsis;
	}

	.rail-comment__verified {
		flex: none;
	}

	.rail-comment__time {
		flex: none;
		margin-left: auto;
		padding-left: 4px;
		color: var(--text-muted);
		font-size: 13px;
		line-height: 18px;
		white-space: nowrap;
	}

	.rail-comment__main {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 8px;
		color: inherit;
	}

	.rail-comment__text {
		display: -webkit-box;
		overflow: hidden;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 3;
		line-clamp: 3;
		font-size: 15px;
		line-height: 22px;
		white-space: pre-line;
		overflow-wrap: anywhere;
	}

	.rail-comment__donation {
		height: 24px;
		padding: 0 12px;
		border-radius: 5px;
		background: var(--color-donate);
		box-shadow: var(--shadow-donate);
		color: var(--text-on-accent);
		font-size: 12px;
		line-height: 24px;
		font-weight: 500;
	}

	.rail-comment__thumbs {
		display: flex;
		gap: 8px;
	}

	.rail-comment__thumbs img {
		border-radius: 6px;
		background: var(--border-color);
		box-shadow: inset 0 0 0 1px var(--border-avatar);
		object-fit: cover;
	}

	.rail-comment__footer {
		display: flex;
		align-items: center;
		gap: 12px;
		min-width: 0;
	}

	.rail-comment__post {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		color: var(--text-muted);
		font-size: 13px;
		line-height: 18px;
		font-weight: 500;
		white-space: nowrap;
		text-overflow: ellipsis;
	}

	@media (hover: hover) {
		.rail-comment__user:hover .rail-comment__name,
		.rail-comment__time:hover,
		.rail-comment__post:hover {
			color: var(--text-link);
		}
	}
</style>
