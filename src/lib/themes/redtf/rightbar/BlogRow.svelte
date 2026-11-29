<script lang="ts">
	import type { Snippet } from 'svelte';
	import { resolve } from '$app/paths';
	import { animatedAvatar } from '$lib/actions/animatedAvatar.svelte';
	import type { TopBlog } from '$lib/api/types';
	import { cssUrl } from '$lib/sanitize';
	import { getProfilePath, openProfile } from '$lib/navigation';
	import { profileContextMenu } from '../../dtf2022/actions.svelte';
	import { formatNumber, plural } from '../../dtf2022/format';
	import UserBadge from '../../dtf2022/ui/UserBadge.svelte';

	/** Строка топа: место и сдвиг за неделю, аватар, блог и подписчики; `children` — кнопка справа на странице топа */
	let { blog, children }: { blog: TopBlog; children?: Snippet } = $props();

	let delta = $derived(blog.prevRank ? blog.prevRank - blog.rank : 0);
</script>

<div class="blog">
	<span class="blog__rank">
		{blog.rank}
		{#if delta}
			<span class={['blog__delta', delta > 0 ? 'blog__delta--up' : 'blog__delta--down']} title="{delta > 0 ? 'Поднялся' : 'Опустился'} на {Math.abs(delta)} за неделю">
				<svg class="icon" width="8" height="8" aria-hidden="true"><use href="#{delta > 0 ? 'v_arrow_up' : 'v_arrow_down'}"></use></svg>{Math.abs(delta)}
			</span>
		{/if}
	</span>
	<a class="blog__link" href={resolve(getProfilePath(blog.id) as any)} onclick={(e) => openProfile(e, blog.id)} {@attach profileContextMenu(blog)}>
		<span class="blog__avatar" style:background-image={cssUrl(blog.avatarUrl)} {@attach animatedAvatar(blog.avatarUrl)}></span>
		<span class="blog__text">
			<span class="blog__name">
				<span>{blog.name}</span>
				<UserBadge author={blog} size={14} />
			</span>
			<span class="blog__subscribers">{formatNumber(blog.subscribersCount)} {plural(blog.subscribersCount, ['подписчик', 'подписчика', 'подписчиков'])}</span>
		</span>
	</a>
	{@render children?.()}
</div>

<style>
	.blog {
		display: flex;
		align-items: center;
		gap: 12px;
		min-width: 0;
	}

	.blog__rank {
		position: relative;
		flex: none;
		width: 20px;
		color: var(--text-muted);
		font-size: 15px;
		line-height: 22px;
		font-variant-numeric: tabular-nums;
		text-align: center;
	}

	/* Сдвиг за неделю стоит над номером, как в топе DTF */
	.blog__delta {
		position: absolute;
		bottom: 100%;
		left: 50%;
		display: inline-flex;
		align-items: center;
		gap: 1px;
		transform: translateX(-50%);
		font-size: 10px;
		line-height: 12px;
		font-weight: 500;
		white-space: nowrap;
	}

	.blog__delta--up {
		color: var(--color-positive);
	}

	.blog__delta--down {
		color: var(--color-negative);
	}

	.blog__link {
		display: flex;
		flex: 1;
		align-items: center;
		gap: 12px;
		min-width: 0;
		color: inherit;
	}

	.blog__avatar {
		flex: none;
		width: 36px;
		height: 36px;
		border-radius: 8px;
		background: var(--border-color) 50% 50% / cover no-repeat;
		box-shadow: inset 0 0 0 1px var(--border-avatar);
	}

	.blog__text {
		display: flex;
		flex-direction: column;
		min-width: 0;
	}

	.blog__name {
		display: flex;
		align-items: center;
		gap: 4px;
		min-width: 0;
		font-size: 15px;
		line-height: 20px;
		font-weight: 500;
	}

	.blog__name span {
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
	}

	.blog__subscribers {
		color: var(--text-muted);
		font-size: 13px;
		line-height: 18px;
	}

	@media (hover: hover) {
		.blog__link:hover .blog__name span {
			color: var(--text-link);
		}
	}
</style>
