<script lang="ts">
	import type { ThemeComponents } from '../contract';
	import { asset } from '$app/paths';
	import { openDtfLink, openOverlay } from '$lib/navigation';
	import { matchPostFilter } from '$lib/storage/filter.svelte';
	import { isPostHidden } from './actions.svelte';
	import { formatFullDate, formatTime } from './format';
	import PostCard from './post/PostCard.svelte';
	import { notify } from './ui/notify.svelte';
	import Popover from './ui/Popover.svelte';

	/*
	 * Анонс проекта первым постом «Популярного». Опубликованный на DTF — обычная карточка поста с пометкой закрепа и двумя
	 * лишними пунктами в меню. Остальные похожи на пост, но без автора, оценок и страницы: карточка целиком ведёт по ссылке или никуда.
	 */
	let { announcement, post, onhide, onnever }: ThemeComponents['Announcement'] = $props();

	const never = () => {
		onnever();
		notify.success('Анонсы выключены', {
			label: 'Настройки',
			onclick: () => openOverlay({ type: 'settings', data: { section: 'interface', page: 'interface-content' } })
		});
	};
	const menu = [
		{ value: 'hide', label: 'Скрыть до следующего анонса', icon: 'v_eye', group: 'announcement', onselect: () => onhide() },
		{ value: 'never', label: 'Не показывать анонсы', icon: 'v_cross', group: 'announcement', onselect: never }
	];
	let menuOpen = $state(false);
</script>

{#if post}
	<!-- Скрытое пользователем (сам пост, его автор, тег) не возвращается и под видом анонса -->
	{#if !isPostHidden(post) && !matchPostFilter(post)}
		<PostCard post={{ ...post, isPinned: true }} {menu} />
	{/if}
{:else}
	<article class={['announcement', { 'announcement--open': menuOpen }]}>
		<div class="announcement__header">
			<img class="announcement__logo" src={asset('logo.svg')} alt="" width="22" height="22" />
			<span class="announcement__name">reDTF</span>
			<span class="announcement__label">Анонс</span>
			{#if announcement.date}
				<time class="announcement__date" datetime={announcement.date} title={formatFullDate(announcement.date)}>{formatTime(announcement.date)}</time>
			{/if}
			<div class="announcement__menu">
				<Popover bind:open={menuOpen} items={menu} onselect={(value) => menu.find((item) => item.value === value)?.onselect()} width="max-content" label="Действия с анонсом">
					<button type="button" class="announcement__etc" title="Больше" aria-expanded={menuOpen} onclick={() => (menuOpen = !menuOpen)}>
						<svg class="icon" width="16" height="20" aria-hidden="true"><use href="#v_etc"></use></svg>
					</button>
				</Popover>
			</div>
		</div>

		<div class="announcement__content">
			<h2 class="announcement__title">{announcement.title}</h2>
			{#if announcement.text}<p class="announcement__text">{announcement.text}</p>{/if}
			{#if announcement.image}<img class="announcement__image" src={announcement.image} alt="" />{/if}
			{#if announcement.link}
				<a class="announcement__link" href={announcement.link} target="_blank" rel="noopener noreferrer" onclick={(e) => openDtfLink(e, announcement.link!)}>
					{announcement.linkText ?? 'Подробнее'}
					<svg class="icon" width="16" height="16" aria-hidden="true"><use href="#v_external"></use></svg>
				</a>
			{/if}
		</div>
	</article>
{/if}

<style>
	.announcement {
		width: 100%;
		max-width: var(--content-width);
		margin: 28px auto 0;
		padding: 16px var(--island-offset-x, 16px);
		border-radius: 8px;
		background: linear-gradient(180deg, color-mix(in srgb, var(--color-accent) 12%, transparent), transparent 140px) var(--bg-card);
	}

	.announcement--open {
		position: relative;
		z-index: 20;
	}

	.announcement__header {
		display: flex;
		align-items: center;
		gap: 8px;
		height: 24px;
		font-size: 15px;
		line-height: 22px;
		white-space: nowrap;
	}

	.announcement__logo {
		border-radius: 6px;
	}

	.announcement__name {
		font-weight: 500;
	}

	.announcement__label {
		color: var(--color-accent);
	}

	.announcement__date {
		margin-left: 6px;
		color: var(--text-muted);
	}

	.announcement__menu {
		margin-left: auto;
	}

	.announcement__etc {
		position: relative;
		display: flex;
		align-items: center;
		color: var(--text-muted);
		cursor: pointer;
	}

	.announcement__etc::after {
		content: '';
		position: absolute;
		inset: -12px -14px;
	}

	.announcement__etc:hover,
	.announcement__etc[aria-expanded='true'] {
		color: var(--text-primary);
	}

	.announcement__content {
		position: relative;
		overflow-wrap: break-word;
	}

	.announcement__title {
		margin: 12px 0 0;
		font-size: 22px;
		font-weight: 500;
		line-height: 30px;
	}

	.announcement__text {
		margin: 8px 0 0;
		font-size: 17px;
		line-height: 26px;
		white-space: pre-line;
	}

	.announcement__image {
		display: block;
		max-width: 100%;
		max-height: 600px;
		margin: 12px auto 0;
		border-radius: 8px;
	}

	.announcement__link {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		margin-top: 12px;
		color: var(--text-link);
		font-size: 17px;
		font-weight: 500;
		line-height: 26px;
	}

	/* Нажатие в любом месте содержимого открывает ссылку, как у карточки поста */
	.announcement__link::after {
		content: '';
		position: absolute;
		inset: 0;
	}

	@media (max-width: 859px) {
		.announcement {
			margin-top: 20px;
		}
	}

	@media (max-width: 639px) {
		.announcement {
			border-radius: 0;
		}
	}
</style>
