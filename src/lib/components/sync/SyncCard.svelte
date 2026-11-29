<script lang="ts" module>
	/** Цвет и значок состояния */
	export type SyncTone = 'ok' | 'busy' | 'warn' | 'error' | 'off';
</script>

<script lang="ts">
	import type { Snippet } from 'svelte';
	import { SCENE_PATHS, type SceneIcon } from '$lib/components/settings/StatusScene.svelte';

	/*
	 * Карточка состояния синхронизации: крупный значок, что происходит и что нажать. Ниже, в той же карточке, —
	 * то, что к состоянию относится (выбор групп). Только вид: состояние и действия приходят снаружи.
	 */
	let { tone, title, text, actions, children }: {
		tone: SyncTone;
		title: string;
		text: string;
		actions?: Snippet;
		children?: Snippet;
	} = $props();

	const ICONS: Record<SyncTone, SceneIcon> = { ok: 'check', busy: 'sync', warn: 'warn', error: 'cross', off: 'cloud' };
</script>

<section class="card card--{tone}">
	<div class="head">
		<span class="badge" aria-hidden="true">
			<svg class={{ spin: tone === 'busy' }} viewBox="0 0 24 24" width="24" height="24"><path d={SCENE_PATHS[ICONS[tone]]} /></svg>
		</span>
		<div class="head__text" role="status">
			<h3>{title}</h3>
			<p>{text}</p>
		</div>
		{#if actions}
			<div class="actions">{@render actions()}</div>
		{/if}
	</div>
	{#if children}
		<div class="body">{@render children()}</div>
	{/if}
</section>

<style>
	.card {
		--tone: var(--st-accent);
		margin-bottom: 36px;
		border-radius: 14px;
		background: var(--st-card);
		box-shadow: var(--st-card-shadow);
	}

	.card--ok {
		--tone: var(--st-ok);
	}

	.card--warn {
		--tone: var(--st-warn);
	}

	.card--error {
		--tone: var(--st-danger);
	}

	.head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 12px 16px;
		padding: 20px;
		border-radius: 14px 14px 0 0;
		background: linear-gradient(color-mix(in srgb, var(--tone) 9%, transparent), transparent);
	}

	.badge {
		display: grid;
		flex: none;
		place-items: center;
		width: 48px;
		height: 48px;
		border-radius: 50%;
		background: color-mix(in srgb, var(--tone) 18%, transparent);
		color: var(--tone);
	}

	.badge path {
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
		stroke-linecap: round;
		stroke-linejoin: round;
	}

	.spin {
		animation: spin 1.2s linear infinite;
	}

	@keyframes spin {
		to {
			transform: rotate(360deg);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.spin {
			animation: none;
		}
	}

	.head__text {
		flex: 1 1 200px;
		min-width: 0;
	}

	h3 {
		font-size: 17px;
		font-weight: 600;
		line-height: 24px;
	}

	p {
		color: var(--st-muted);
		font-size: 13px;
		line-height: 19px;
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}

	.body {
		padding: 16px 20px 20px;
		border-top: 1px solid var(--st-separator);
	}

	/* В состояниях без выбора групп полосы под шапкой нет */
	.body:not(:has(*)) {
		display: none;
	}

	@media (max-width: 560px) {
		.head,
		.body {
			padding-inline: 14px;
		}

		/* На телефоне кнопка занимает всю ширину под текстом */
		.actions {
			flex-basis: 100%;
		}

		.actions > :global(*) {
			flex: 1;
		}
	}
</style>
