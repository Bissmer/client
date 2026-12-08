<script lang="ts">
	import { untrack } from 'svelte';
	import { resolve } from '$app/paths';
	import { api } from '$lib/api/index.svelte';
	import { cssUrl } from '$lib/sanitize';
	import type { IgnoredSubsite } from '$lib/api/types';
	import { animatedAvatar } from '$lib/actions/animatedAvatar.svelte';
	import { openProfile } from '$lib/navigation';
	import { useCovered } from '$lib/components/overlays/covered';
	import SettingsGroup from './SettingsGroup.svelte';

	/*
	 * Серверный чёрный список DTF: пользователи и темы. Кнопка «Убрать» на мобиле становится круглой с крестиком
	 * и всегда остаётся справа. Строка открывает профиль поверх настроек; блокировку там можно снять,
	 * поэтому после возврата в окно список загружается заново.
	 */
	let items = $state<IgnoredSubsite[]>();
	let error = $state<string>();
	let request = 0;

	function load() {
		const mine = ++request;
		api.getIgnoredSubsites().then(
			(value) => {
				if (mine !== request) return;
				items = value;
				error = undefined;
			},
			(e: Error) => {
				if (mine === request) error = e.message;
			}
		);
	}
	load();

	const covered = useCovered();
	let wasCovered = false;
	$effect(() => {
		const hidden = covered();
		if (wasCovered && !hidden) untrack(load);
		wasCovered = hidden;
	});

	let users = $derived(items?.filter((item) => !item.isCommunity) ?? []);
	let communities = $derived(items?.filter((item) => item.isCommunity) ?? []);

	async function restore(item: IgnoredSubsite) {
		if (!items) return;
		const before = items;
		items = items.filter((other) => other.id !== item.id);
		error = undefined;
		try {
			await api.setSubsiteIgnored(item.id, false);
		} catch (e) {
			items = before;
			error = (e as Error).message;
		}
	}
</script>

{#snippet list(title: string, subsites: IgnoredSubsite[])}
	{#if subsites.length}
		<SettingsGroup {title} layout="subgroup">
			{#each subsites as item (item.id)}
				<div class="ignored-row">
					<a
						class="ignored-row__link"
						href={resolve('/u/[id]', { id: String(item.id) })}
						aria-label="Открыть {item.isCommunity ? 'подсайт' : 'профиль'} «{item.name}»"
						onclick={(e) => openProfile(e, item.id)}
					>
						<span class="avatar" style:background-image={cssUrl(item.avatarUrl)} {@attach animatedAvatar(item.avatarUrl)}></span>
						<span class="ignored-row__info">
							<span class="ignored-row__name">{item.name}</span>
							{#if item.description}
								<span class="ignored-row__desc">{item.description}</span>
							{/if}
						</span>
						<svg class="ignored-row__arrow" viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
							<path d="M6 3l5 5-5 5" />
						</svg>
					</a>
					<button
						class="unignore-btn"
						type="button"
						aria-label="Убрать {item.name} из чёрного списка"
						onclick={() => restore(item)}
					>
						<span class="unignore-btn__text">Убрать</span>
						<svg class="unignore-btn__icon" viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
							<path d="M4 4l8 8M12 4l-8 8" />
						</svg>
					</button>
				</div>
			{/each}
		</SettingsGroup>
	{/if}
{/snippet}

{#if items}
	{@render list('Пользователи', users)}
	{@render list('Темы и подсайты', communities)}
	{#if !items.length}
		<p class="status">В аккаунте DTF никого не скрыто.</p>
	{/if}
{:else if !error}
	<p class="status">Загрузка с DTF…</p>
{/if}
{#if error}<p class="status status--error" role="alert">{error}</p>{/if}

<style>
	.ignored-row {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 4px var(--st-row-padding, 20px) 4px 8px;
	}

	.ignored-row:not(:first-child) {
		border-top: 1px solid var(--st-separator);
	}

	.ignored-row__link {
		display: flex;
		align-items: center;
		flex: 1;
		gap: 10px;
		min-width: 0;
		padding: 6px 8px 6px 12px;
		border-radius: 9px;
		color: inherit;
		text-decoration: none;
		transition: background-color var(--duration-base);
	}

	.ignored-row__link:hover,
	.ignored-row__link:active {
		background: var(--st-hover);
	}

	.ignored-row__link:focus-visible,
	.unignore-btn:focus-visible {
		outline: 2px solid var(--st-accent);
		outline-offset: -2px;
	}

	.ignored-row__arrow {
		flex: none;
		color: var(--st-muted);
	}

	.ignored-row__info {
		display: flex;
		flex-direction: column;
		flex: 1;
		min-width: 0;
	}

	.ignored-row__name {
		font-size: 15px;
		line-height: 20px;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.ignored-row__desc {
		color: var(--st-muted);
		font-size: 13px;
		line-height: 18px;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.avatar {
		flex: none;
		width: 36px;
		height: 36px;
		border-radius: 50%;
		background: var(--st-field) 50% 50% / cover no-repeat;
		box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.08);
	}

	/* Кнопка «Убрать»: на десктопе с текстом, на узких экранах круглая с крестиком */
	.unignore-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		flex: none;
		height: 32px;
		padding: 0 14px;
		border-radius: 16px;
		background: var(--st-button);
		color: inherit;
		font-size: 13px;
		font-weight: 500;
		cursor: pointer;
		transition: background-color var(--duration-base), color var(--duration-base);
	}

	.unignore-btn:hover {
		background: var(--st-button-hover);
		color: var(--st-danger);
	}

	.unignore-btn__icon {
		display: none;
	}

	@container (max-width: 719px) {
		.ignored-row__link {
			padding-left: 8px;
		}

		.unignore-btn {
			width: 44px;
			height: 44px;
			padding: 0;
			border-radius: 50%;
		}

		.unignore-btn__text {
			display: none;
		}

		.unignore-btn__icon {
			display: block;
		}
	}

	.status {
		margin: 0 4px;
		color: var(--st-muted);
		font-size: 14px;
	}

	.status--error {
		color: var(--st-danger);
	}
</style>
