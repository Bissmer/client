<script lang="ts">
	import type { Profile } from '$lib/api/types';
	import { profileAnalysis } from '$lib/intelligence/profileAnalysis.svelte';
	import { intelligence } from '$lib/storage/intelligence.svelte';
	import { formatDate } from './format';

	/** Блок «Анализ профиля» под шапкой: по кнопке нейросеть читает посты и комментарии и пишет профиль */
	let { profile }: { profile: Profile } = $props();

	let saved = $derived(profileAnalysis.saved(profile));
	let building = $derived(profileAnalysis.building(profile));
	let error = $derived(profileAnalysis.error(profile));
	let open = $state(true);
</script>

{#if intelligence.enabled}
	<section class="profile-analysis">
		<div class="profile-analysis__head">
			<span class="profile-analysis__title">Анализ профиля</span>
			{#if saved && !building}
				<button type="button" class="profile-analysis__toggle" aria-expanded={open} onclick={() => (open = !open)}>{open ? 'Свернуть' : 'Развернуть'}</button>
			{/if}
		</div>

		{#if building}
			{#if profileAnalysis.streamed}
				<p class="profile-analysis__text">{profileAnalysis.streamed}</p>
			{:else}
				<p class="profile-analysis__hint">Читаю посты и комментарии…</p>
			{/if}
			<div class="profile-analysis__actions">
				<button type="button" class="profile-analysis__pill" onclick={() => profileAnalysis.stop()}>Остановить</button>
			</div>
		{:else if saved}
			{#if open}
				<p class="profile-analysis__text">{saved.text}</p>
				<p class="profile-analysis__hint">
					По {saved.posts} постам и {saved.comments} комментариям, {formatDate(new Date(saved.updatedAt).toISOString())}. Нейросеть может ошибаться.
				</p>
				<div class="profile-analysis__actions">
					<button type="button" class="profile-analysis__pill" disabled={profileAnalysis.busy} onclick={() => profileAnalysis.build(profile)}>Собрать заново</button>
					<button type="button" class="profile-analysis__pill" onclick={() => profileAnalysis.clear(profile)}>Удалить</button>
				</div>
			{/if}
		{:else}
			<p class="profile-analysis__hint">Нейросеть прочитает последние посты и комментарии и опишет интересы, взгляды и манеру — только по тому, что написано.</p>
			<div class="profile-analysis__actions">
				<button type="button" class="profile-analysis__pill profile-analysis__pill--accent" disabled={profileAnalysis.busy} onclick={() => profileAnalysis.build(profile)}>
					Проанализировать
				</button>
			</div>
		{/if}

		{#if error}<p class="profile-analysis__error">{error}</p>{/if}
	</section>
{/if}

<style>
	.profile-analysis {
		min-width: 0;
		padding: 16px 20px;
		border-radius: 8px;
		background: var(--bg-card);
		font-size: 15px;
		line-height: 1.5;
	}

	.profile-analysis__head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		margin-bottom: 6px;
	}

	.profile-analysis__title {
		font-weight: 500;
	}

	.profile-analysis__toggle {
		color: var(--text-muted);
		font-size: 13px;
		cursor: pointer;
	}

	.profile-analysis__text {
		white-space: pre-line;
	}

	.profile-analysis__hint {
		margin-top: 6px;
		color: var(--text-muted);
		font-size: 13px;
	}

	.profile-analysis__actions {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		margin-top: 10px;
	}

	.profile-analysis__pill {
		height: 30px;
		padding: 0 12px;
		border-radius: 15px;
		background: var(--bg-tertiary, rgba(0, 0, 0, 0.05));
		color: var(--text-muted);
		font-size: 13px;
		font-weight: 500;
		cursor: pointer;
	}

	.profile-analysis__pill:disabled {
		opacity: 0.5;
		cursor: default;
	}

	.profile-analysis__pill--accent {
		background: color-mix(in srgb, var(--color-blue, #3584e4) 14%, transparent);
		color: var(--color-blue, #3584e4);
	}

	.profile-analysis__error {
		margin-top: 8px;
		color: var(--color-negative);
		font-size: 13px;
	}

	/* В сетке профиля — над лентой, рядом с правой колонкой */
	@media (min-width: 1000px) {
		.profile-analysis {
			grid-column: 1;
		}
	}

	@media (max-width: 639px) {
		.profile-analysis {
			padding: 14px 16px;
			border-radius: 0;
		}
	}
</style>
