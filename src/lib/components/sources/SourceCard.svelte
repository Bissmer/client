<script lang="ts">
	import type { SourceState } from '$lib/api/sources/types';
	import { sourceRegistry } from '$lib/api/sources/registry.svelte';
	import type { ManifestUpdateResult } from '$lib/api/sources/registry.svelte';
	import { sourceStorage } from '$lib/storage/sources.svelte';
	import { sourceUpdates } from '$lib/api/sources/updates.svelte';
	import BioVerification from './BioVerification.svelte';
	import SourcePermissions from './SourcePermissions.svelte';
	import type { ConfirmRequest } from '$lib/components/settings/ConfirmDialog.svelte';
	import ConfirmSlot from '$lib/components/settings/ConfirmSlot.svelte';
	import SettingsButton from '$lib/components/settings/SettingsButton.svelte';
	import Notice from '$lib/components/settings/Notice.svelte';
	import SettingsSwitch from '$lib/components/settings/SettingsSwitch.svelte';

	let { source, onUpdateReady }: {
		source: SourceState;
		/** `false` — в обновлении ничего нового, показывать нечего */
		onUpdateReady?: (sourceId: string, result: ManifestUpdateResult) => boolean;
	} = $props();

	let manifest = $derived(source.manifest);
	/** Версия найденного фоновой проверкой обновления */
	let newVersion = $derived(sourceUpdates.pending(source));
	let hasToken = $derived(!!sourceStorage.getToken(source));
	/** Вход был, но для другого адреса: токен туда не уходит, нужен новый вход */
	let tokenElsewhere = $derived(sourceStorage.tokenElsewhere(source));
	let isUpdating = $state(false);
	let showBioAuth = $state(false);
	let showReview = $state(false);
	let ask = $state.raw<ConfirmRequest | null>(null);
	/** Что вышло из последней проверки обновлений или входа: остаётся в карточке до следующего действия */
	let notice = $state.raw<{ tone: 'info' | 'error'; text: string } | null>(null);

	function toggleEnabled() {
		if (source.needsReview) showReview = true;
		else sourceRegistry.toggleSource(manifest.id, !source.enabled);
	}

	async function handleUpdate() {
		if (isUpdating || !onUpdateReady) return;
		isUpdating = true;
		notice = null;
		try {
			const result = await sourceRegistry.refreshManifest(manifest.id);
			if (!onUpdateReady(manifest.id, result)) notice = { tone: 'info', text: 'Новых обновлений нет.' };
		} catch (err: any) {
			notice = { tone: 'error', text: 'Не получилось проверить обновления: ' + err.message };
		} finally {
			isUpdating = false;
		}
	}

	function removeSource() {
		const { id, name } = manifest;
		ask = {
			title: 'Удалить источник?',
			text: `«${name}» пропадёт из списка, а вход в него забудется.`,
			action: 'Удалить',
			run: () => sourceRegistry.removeSource(id)
		};
	}
	
	function handleAuth() {
		notice = null;
		if (manifest.auth?.type === 'bio_verification') {
			showBioAuth = true;
		} else {
			sourceRegistry.authenticate(manifest.id).catch(err => {
				notice = { tone: 'error', text: 'Войти не получилось: ' + err.message };
			});
		}
	}
	
	function handleRevokeAuth() {
		const { id, name } = manifest;
		ask = {
			title: 'Выйти из источника?',
			text: `reDTF забудет вход в «${name}». Сам источник останется в списке.`,
			action: 'Выйти',
			run: () => sourceRegistry.revokeAuth(id)
		};
	}
</script>

<article class={['card', { 'card--off': !source.enabled }]}>
	<header class="card__header">
		{#if manifest.icon}
			<img src={manifest.icon} alt="" class="card__icon" />
		{/if}
		<div class="card__info">
			<h4 class="card__name">
				{manifest.name}
				<span class="version">v{manifest.version}</span>
			</h4>
			{#if manifest.author}
				<p class="card__meta">
					от
					{#if manifest.author.url && manifest.author.url.startsWith('http')}
						<a class="link" href={manifest.author.url} target="_blank" rel="noopener noreferrer">{manifest.author.name}</a>
					{:else}
						{manifest.author.name}
					{/if}
				</p>
			{/if}
		</div>
		<span class={['pill', source.enabled ? 'pill--ok' : 'pill--off']}>{source.enabled ? 'Подключен' : 'Выключен'}</span>
		<!-- Щелчок уже передвинул переключатель. Пока открыто окно проверки, это учтено в `checked`: после «Отмены» значение изменится и вернёт его назад -->
		<SettingsSwitch checked={source.enabled || showReview} label="Источник {manifest.name} включён" onchange={toggleEnabled} />
	</header>

	<p class="card__description">{manifest.description}</p>
	<p class="card__meta">Адрес: {manifest.api.baseUrl}</p>
	{#if newVersion}
		<p class="card__update">
			{newVersion === manifest.version ? 'Доступно обновление источника' : `Доступна версия ${newVersion}`}
		</p>
	{/if}
	{#if !hasToken && tokenElsewhere !== undefined && manifest.auth?.type !== 'none'}
		<p class="card__meta">Вход выполнен для другого адреса{tokenElsewhere ? ` (${tokenElsewhere})` : ''}. Войдите заново</p>
	{/if}

	<div class="tags">
		{#if source.isBuiltin}
			<span class="tag tag--builtin">Встроенный</span>
		{/if}
		{#each manifest.tags || [] as tag}
			<span class="tag">{tag}</span>
		{/each}
		{#if manifest.auth && manifest.auth.type !== 'none'}
			{#if hasToken}
				<span class="tag tag--ok">Вход выполнен</span>
			{:else}
				<span class="tag tag--warn">Требуется вход</span>
			{/if}
		{/if}
	</div>

	{#if notice}
		<div class="card__notice"><Notice tone={notice.tone}>{notice.text}</Notice></div>
	{/if}

	<footer class="card__footer">
		<SettingsButton>Настроить</SettingsButton>
		<SettingsButton variant={newVersion ? 'suggested' : 'flat'} onclick={handleUpdate} disabled={isUpdating}>
			{isUpdating ? 'Поиск...' : 'Обновить'}
		</SettingsButton>
		{#if manifest.auth && manifest.auth.type !== 'none'}
			{#if hasToken}
				<SettingsButton onclick={handleRevokeAuth}>Выйти</SettingsButton>
			{:else}
				<SettingsButton variant="suggested" onclick={handleAuth}>Войти</SettingsButton>
			{/if}
		{/if}
		{#if !source.isBuiltin}
			<span class="card__spacer"></span>
			<SettingsButton variant="destructive" onclick={removeSource}>Удалить</SettingsButton>
		{/if}
	</footer>
</article>

{#if showReview}
	<SourcePermissions
		{manifest}
		onConfirm={(granted) => {
			sourceRegistry.approveSource(manifest.id, granted);
			showReview = false;
		}}
		onCancel={() => (showReview = false)}
	/>
{/if}

<ConfirmSlot bind:request={ask} />

{#if showBioAuth}
	<BioVerification 
		source={source} 
		onComplete={() => { showBioAuth = false; }} 
		onCancel={() => { showBioAuth = false; }} 
	/>
{/if}

<style>
	.card {
		padding: 20px;
		border-radius: 14px;
		background: var(--st-card);
		box-shadow: var(--st-card-shadow);
		transition: opacity var(--duration-base);
	}

	.card--off {
		opacity: 0.7;
	}

	.card__header {
		display: flex;
		align-items: center;
		gap: 14px;
		margin-bottom: 12px;
	}

	.card__icon {
		flex: none;
		width: 40px;
		height: 40px;
		border-radius: 8px;
		object-fit: cover;
	}

	.card__info {
		flex: 1;
		min-width: 0;
	}

	.card__name {
		display: flex;
		align-items: center;
		gap: 8px;
		font-size: 17px;
		font-weight: 500;
		line-height: 24px;
	}

	.version {
		padding: 0 6px;
		border-radius: 6px;
		background: var(--st-button);
		color: var(--st-muted);
		font-size: 12px;
		font-weight: 500;
	}

	.card__meta {
		overflow-wrap: anywhere;
		color: var(--st-muted);
		font-size: 13px;
		line-height: 19px;
	}

	.card__update {
		margin-top: 4px;
		color: var(--text-link, var(--st-accent));
		font-size: 13px;
		font-weight: 500;
		line-height: 19px;
	}

	.card__description {
		margin-bottom: 6px;
		font-size: 15px;
		line-height: 22px;
	}

	.link {
		color: var(--text-link, var(--st-accent));
	}

	.link:hover {
		text-decoration: underline;
	}

	.pill {
		flex: none;
		padding: 2px 10px;
		border-radius: 12px;
		font-size: 12px;
		font-weight: 500;
	}

	.pill--ok {
		background: color-mix(in srgb, var(--st-ok) 14%, transparent);
		color: var(--st-ok);
	}

	.pill--off {
		background: var(--st-button);
		color: var(--st-muted);
	}

	.tags {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		margin: 12px 0 18px;
	}

	.tags:empty {
		display: none;
	}

	.tag {
		padding: 2px 8px;
		border-radius: 6px;
		background: var(--st-button);
		color: var(--st-muted);
		font-size: 12px;
	}

	.tag--builtin {
		background: color-mix(in srgb, var(--st-accent) 14%, transparent);
		color: var(--st-accent);
		font-weight: 500;
	}

	.tag--ok {
		background: color-mix(in srgb, var(--st-ok) 14%, transparent);
		color: var(--st-ok);
		font-weight: 500;
	}

	.tag--warn {
		background: color-mix(in srgb, #e5a50a 20%, transparent);
		color: #8a5a00;
		font-weight: 500;
	}

	.card__notice {
		margin-bottom: 14px;
	}

	.card__footer {
		display: flex;
		flex-wrap: wrap;
		gap: 10px;
		padding-top: 18px;
		border-top: 1px solid var(--st-separator);
	}

	.card__spacer {
		flex: 1;
	}
</style>
