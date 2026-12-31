<script lang="ts">
	import Dialog from '$lib/components/Dialog.svelte';
	import { lockScroll } from '$lib/scrollLock';
	import { PRESET_STATIONS, RADIO_TAGS, searchRadioBrowser, type RadioStation } from '$lib/radio/catalog';
	import { radio } from '$lib/radio/player.svelte';

	$effect(() => lockScroll());

	type TabId = 'presets' | 'catalog' | 'favorites';

	let tab = $state<TabId>('presets');
	let query = $state('');
	let selectedTag = $state('');
	let catalogItems = $state.raw<RadioStation[]>([]);
	let catalogLoading = $state(false);
	let catalogLoaded = $state(false);
	let catalogError = $state<string | null>(null);

	let customName = $state('');
	let customUrl = $state('');
	let customError = $state<string | null>(null);

	let searchAbort: AbortController | null = null;
	let searchTimer: ReturnType<typeof setTimeout> | null = null;

	async function loadCatalog(q = query, tag = selectedTag) {
		searchAbort?.abort();
		const controller = new AbortController();
		searchAbort = controller;
		catalogLoading = true;
		catalogError = null;
		try {
			const list = await searchRadioBrowser({ query: q, tag, limit: 30, signal: controller.signal });
			if (controller.signal.aborted) return;
			catalogItems = list;
			catalogLoaded = true;
		} catch (err) {
			if (err instanceof DOMException && err.name === 'AbortError') return;
			catalogError = err instanceof Error ? err.message : 'Не удалось загрузить каталог';
		} finally {
			if (searchAbort === controller) {
				catalogLoading = false;
			}
		}
	}

	function selectTab(next: TabId) {
		tab = next;
		if (next === 'catalog' && !catalogLoaded && !catalogLoading) {
			void loadCatalog();
		}
	}

	function onQueryInput(e: Event) {
		query = (e.currentTarget as HTMLInputElement).value;
		if (searchTimer) clearTimeout(searchTimer);
		searchTimer = setTimeout(() => void loadCatalog(query, selectedTag), 350);
	}

	function onSearchSubmit(e: SubmitEvent) {
		e.preventDefault();
		if (searchTimer) clearTimeout(searchTimer);
		void loadCatalog(query, selectedTag);
	}

	function toggleTag(tag: string) {
		selectedTag = selectedTag === tag ? '' : tag;
		if (searchTimer) clearTimeout(searchTimer);
		void loadCatalog(query, selectedTag);
	}

	function onAddCustom(e: SubmitEvent) {
		e.preventDefault();
		customError = null;
		try {
			const added = radio.addCustom(customName, customUrl);
			customName = '';
			customUrl = '';
			void radio.play(added);
		} catch (err) {
			customError = err instanceof Error ? err.message : 'Некорректная ссылка';
		}
	}

	function close() {
		searchAbort?.abort();
		if (searchTimer) clearTimeout(searchTimer);
		radio.closeModal();
	}

	let volumePercent = $derived(Math.round((radio.muted ? 0 : radio.volume) * 100));

	let favoritesAndCustom = $derived.by(() => {
		const favIds = new Set(radio.favorites.map((s) => s.id));
		return [...radio.favorites, ...radio.custom.filter((s) => !favIds.has(s.id))];
	});
</script>

{#snippet stationRow(station: RadioStation)}
	{@const isCurrent = radio.station.id === station.id}
	{@const isPlaying = isCurrent && radio.isPlaying}
	{@const isLoading = isCurrent && radio.isLoading}
	{@const fav = radio.isFavorite(station.id)}
	<div class={['station', { 'station--active': isCurrent }]}>
		<button
			type="button"
			class="station__main"
			data-haptic
			onclick={() => void radio.toggle(station)}
		>
			<span class={['station__play', { 'station__play--on': isPlaying || isLoading }]} aria-hidden="true">
				{#if isLoading}
					<span class="spin"></span>
				{:else if isPlaying}
					<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
						<rect x="6" y="5" width="4.5" height="14" rx="1.2" />
						<rect x="13.5" y="5" width="4.5" height="14" rx="1.2" />
					</svg>
				{:else}
					<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
						<path d="M8 5.5v13l11-6.5z" />
					</svg>
				{/if}
			</span>
			<span class="station__meta">
				<span class="station__name">{station.name}</span>
				<span class="station__sub">
					{#if station.tags}{station.tags}{/if}
					{#if station.bitrate}
						{#if station.tags} · {/if}{station.bitrate} kbps
					{/if}
					{#if station.country}
						{#if station.tags || station.bitrate} · {/if}{station.country}
					{/if}
				</span>
			</span>
		</button>

		<div class="station__actions">
			<button
				type="button"
				class={['icon-btn', { 'icon-btn--fav': fav }]}
				aria-label={fav ? 'Убрать из избранного' : 'В избранное'}
				aria-pressed={fav}
				onclick={() => radio.toggleFavorite(station)}
			>
				<svg width="16" height="16" viewBox="0 0 24 24" fill={fav ? 'currentColor' : 'none'} stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true">
					<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
				</svg>
			</button>
			{#if station.source === 'custom'}
				<button
					type="button"
					class="icon-btn icon-btn--danger"
					aria-label="Удалить свой поток"
					onclick={() => radio.removeCustom(station.id)}
				>
					<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
						<path d="M18 6L6 18M6 6l12 12" />
					</svg>
				</button>
			{/if}
		</div>
	</div>
{/snippet}

<Dialog label="Интернет-радио" width="540px" flush onClose={close}>
	<div class="radio-modal">
		<header class="head">
			<div class="head__top">
				<h2 class="head__title">Интернет-радио</h2>
				<button type="button" class="icon-btn" aria-label="Закрыть" onclick={close}>
					<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
						<path d="M18 6L6 18M6 6l12 12" />
					</svg>
				</button>
			</div>

			<div class="now-bar">
				<div class="now-bar__controls">
					<button type="button" class="icon-btn" aria-label="Предыдущая станция" onclick={() => void radio.prev()}>
						<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
							<path d="M6 6h2v12H6zm3.5 6l8.5 6V6z" />
						</svg>
					</button>
					<button
						type="button"
						class={['play-main', { 'play-main--on': radio.isPlaying }]}
						aria-label={radio.isActive ? 'Остановить' : 'Слушать'}
						data-haptic
						onclick={() => void radio.toggle()}
					>
						{#if radio.isLoading}
							<span class="spin"></span>
						{:else if radio.isPlaying}
							<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
								<rect x="6" y="5" width="4.5" height="14" rx="1.2" />
								<rect x="13.5" y="5" width="4.5" height="14" rx="1.2" />
							</svg>
						{:else}
							<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
								<path d="M8 5.5v13l11-6.5z" />
							</svg>
						{/if}
					</button>
					<button type="button" class="icon-btn" aria-label="Следующая станция" onclick={() => void radio.next()}>
						<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
							<path d="M16 6h2v12h-2zM6 18l8.5-6L6 6z" />
						</svg>
					</button>
				</div>

				<div class="now-bar__meta">
					<span class="now-bar__name">{radio.station.name}</span>
					<span
						class={['now-bar__state', { 'now-bar__state--error': radio.status === 'error' }]}
						title={radio.nowPlayingText || undefined}
					>
						{#if radio.error}
							{radio.error}
						{:else if radio.isPlaying}
							{radio.nowPlayingText || 'В эфире'}
						{:else if radio.isLoading}
							Подключение к потоку…
						{:else}
							На паузе
						{/if}
					</span>
				</div>

				<div class="now-bar__vol">
					<button
						type="button"
						class="icon-btn"
						aria-label={radio.muted ? 'Включить звук' : 'Выключить звук'}
						onclick={() => radio.toggleMute()}
					>
						{#if radio.muted || radio.volume === 0}
							<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
								<path d="M11 5L6 9H2v6h4l5 4V5z" />
								<line x1="23" y1="9" x2="17" y2="15" />
								<line x1="17" y1="9" x2="23" y2="15" />
							</svg>
						{:else}
							<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
								<path d="M11 5L6 9H2v6h4l5 4V5z" />
								<path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
							</svg>
						{/if}
					</button>
					<input
						type="range"
						class="vol-slider"
						min="0"
						max="1"
						step="0.05"
						aria-label="Громкость"
						style:--progress="{volumePercent}%"
						value={radio.muted ? 0 : radio.volume}
						oninput={(e) => radio.setVolume(Number((e.currentTarget as HTMLInputElement).value))}
					/>
				</div>
			</div>

			<div class="tabs" role="tablist">
				<button type="button" role="tab" aria-selected={tab === 'presets'} class={['tab', { 'tab--active': tab === 'presets' }]} onclick={() => selectTab('presets')}>
					Подборка
				</button>
				<button type="button" role="tab" aria-selected={tab === 'catalog'} class={['tab', { 'tab--active': tab === 'catalog' }]} onclick={() => selectTab('catalog')}>
					Каталог
				</button>
				<button type="button" role="tab" aria-selected={tab === 'favorites'} class={['tab', { 'tab--active': tab === 'favorites' }]} onclick={() => selectTab('favorites')}>
					Избранное{#if favoritesAndCustom.length} ({favoritesAndCustom.length}){/if}
				</button>
			</div>
		</header>

		<div class="body">
			{#if tab === 'presets'}
				<div class="list">
					{#each PRESET_STATIONS as station (station.id)}
						{@render stationRow(station)}
					{/each}
				</div>
			{:else if tab === 'catalog'}
				<form class="search-form" onsubmit={onSearchSubmit}>
					<input
						type="search"
						class="input"
						placeholder="Поиск по Radio Browser (название станции)…"
						value={query}
						oninput={onQueryInput}
					/>
					<button type="submit" class="act suggested" disabled={catalogLoading}>Найти</button>
				</form>

				<div class="tags" aria-label="Жанры">
					{#each RADIO_TAGS as tag (tag)}
						<button
							type="button"
							class={['tag-chip', { 'tag-chip--active': selectedTag === tag }]}
							onclick={() => toggleTag(tag)}
						>
							#{tag}
						</button>
					{/each}
				</div>

				{#if catalogLoading}
					<p class="empty">Загружаем станции из Radio Browser…</p>
				{:else if catalogError}
					<div class="error-box">
						<p>{catalogError}</p>
						<button type="button" class="act" onclick={() => void loadCatalog()}>Повторить</button>
					</div>
				{:else if catalogItems.length === 0}
					<p class="empty">HTTPS-станций по этому запросу не нашлось</p>
				{:else}
					<div class="list">
						{#each catalogItems as station (station.id)}
							{@render stationRow(station)}
						{/each}
					</div>
				{/if}
			{:else}
				<form class="custom-form" onsubmit={onAddCustom}>
					<div class="custom-form__fields">
						<input
							type="text"
							class="input"
							placeholder="Название станции (необязательно)"
							bind:value={customName}
						/>
						<input
							type="url"
							class="input"
							placeholder="https://… (прямой MP3/AAC/OGG поток)"
							required
							bind:value={customUrl}
						/>
					</div>
					<button type="submit" class="act suggested">Добавить</button>
				</form>
				{#if customError}
					<p class="form-error">{customError}</p>
				{/if}

				{#if favoritesAndCustom.length === 0}
					<p class="empty">Нажмите звёздочку у любой станции или добавьте свою HTTPS-ссылку выше</p>
				{:else}
					<div class="list">
						{#each favoritesAndCustom as station (station.id)}
							{@render stationRow(station)}
						{/each}
					</div>
				{/if}
			{/if}
		</div>
	</div>
</Dialog>

<style>
	.radio-modal {
		display: flex;
		flex-direction: column;
		max-height: 85vh;
		max-height: 85dvh;
	}

	.head {
		flex: none;
		padding: 18px 20px 0;
		border-bottom: 1px solid var(--border-subtle, rgba(0, 0, 0, 0.08));
	}

	.head__top {
		display: flex;
		align-items: center;
		justify-content: space-between;
		margin-bottom: 12px;
	}

	.head__title {
		font-size: 18px;
		font-weight: 600;
		line-height: 24px;
	}

	.now-bar {
		display: flex;
		align-items: center;
		gap: 12px;
		padding: 10px 12px;
		margin-bottom: 14px;
		border-radius: 10px;
		background: var(--bg-tertiary, var(--bg-secondary, rgba(0, 0, 0, 0.04)));
		border: 1px solid var(--border-subtle, rgba(0, 0, 0, 0.06));
	}

	.now-bar__controls {
		display: flex;
		align-items: center;
		gap: 4px;
		flex: none;
	}

	.play-main {
		width: 36px;
		height: 36px;
		border-radius: 50%;
		display: flex;
		align-items: center;
		justify-content: center;
		background: var(--color-blue-tint, rgba(22, 147, 229, 0.14));
		color: var(--color-accent, #1693e5);
		cursor: pointer;
	}

	.play-main--on {
		background: var(--color-accent, #1693e5);
		color: var(--text-on-accent, #fff);
	}

	.now-bar__meta {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.now-bar__name {
		font-size: 14px;
		font-weight: 500;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.now-bar__state {
		font-size: 12px;
		color: var(--text-muted, var(--text-secondary));
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.now-bar__state--error {
		color: var(--color-negative, #e52e3a);
	}

	.now-bar__vol {
		display: flex;
		align-items: center;
		gap: 6px;
		flex: none;
	}

	.vol-slider {
		appearance: none;
		-webkit-appearance: none;
		width: 84px;
		height: 24px;
		margin: 0;
		background: transparent;
		cursor: pointer;
		touch-action: none;
	}

	.vol-slider::-webkit-slider-runnable-track {
		height: 4px;
		border-radius: 2px;
		background: linear-gradient(
			to right,
			var(--color-accent, #1693e5) var(--progress),
			var(--theme-st-track, rgba(128, 128, 128, 0.35)) var(--progress)
		);
	}

	.vol-slider::-moz-range-track {
		height: 4px;
		border-radius: 2px;
		background: linear-gradient(
			to right,
			var(--color-accent, #1693e5) var(--progress),
			var(--theme-st-track, rgba(128, 128, 128, 0.35)) var(--progress)
		);
	}

	.vol-slider::-webkit-slider-thumb {
		appearance: none;
		-webkit-appearance: none;
		width: 15px;
		height: 15px;
		margin-top: -5.5px;
		border: 1px solid rgba(0, 0, 0, 0.15);
		border-radius: 50%;
		background: #fff;
		box-shadow: var(--shadow-slider-thumb, 0 1px 4px rgba(0, 0, 0, 0.4));
		transition: transform 0.12s ease;
	}

	.vol-slider::-moz-range-thumb {
		width: 15px;
		height: 15px;
		border: 1px solid rgba(0, 0, 0, 0.15);
		border-radius: 50%;
		background: #fff;
		box-shadow: var(--shadow-slider-thumb, 0 1px 4px rgba(0, 0, 0, 0.4));
		transition: transform 0.12s ease;
	}

	.vol-slider:active::-webkit-slider-thumb {
		transform: scale(1.12);
	}

	.vol-slider:active::-moz-range-thumb {
		transform: scale(1.12);
	}

	.tabs {
		display: flex;
		gap: 4px;
		overflow-x: auto;
		scrollbar-width: none;
	}

	.tabs::-webkit-scrollbar {
		display: none;
	}

	.tab {
		flex: none;
		white-space: nowrap;
		padding: 8px 14px 10px;
		font-size: 14px;
		font-weight: 500;
		color: var(--text-muted, var(--text-secondary));
		border-bottom: 2px solid transparent;
		cursor: pointer;
		transition: color 0.15s ease, border-color 0.15s ease;
	}

	.tab:hover {
		color: var(--text-primary);
	}

	.tab--active {
		color: var(--color-accent, #1693e5);
		border-bottom-color: var(--color-accent, #1693e5);
	}

	.body {
		flex: 1;
		min-height: 260px;
		overflow-y: auto;
		padding: 14px 20px 20px;
	}

	.search-form {
		display: flex;
		gap: 8px;
		margin-bottom: 10px;
	}

	.input {
		flex: 1;
		min-width: 0;
		height: 38px;
		padding: 0 12px;
		border-radius: 8px;
		border: 1px solid var(--border-color, rgba(0, 0, 0, 0.14));
		background: var(--bg-button, var(--bg-card));
		color: var(--text-primary);
		font-family: inherit;
		font-size: 14px;
	}

	.input:focus {
		outline: 2px solid color-mix(in srgb, var(--color-accent, #1693e5) 35%, transparent);
		border-color: var(--color-accent, #1693e5);
	}

	.tags {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		margin-bottom: 12px;
	}

	.tag-chip {
		padding: 4px 10px;
		border-radius: 14px;
		font-size: 12px;
		color: var(--text-secondary);
		background: var(--bg-secondary, rgba(0, 0, 0, 0.05));
		cursor: pointer;
		transition: background-color 0.15s ease, color 0.15s ease;
	}

	.tag-chip:hover {
		background: var(--bg-button-hover, rgba(0, 0, 0, 0.09));
	}

	.tag-chip--active {
		background: var(--color-accent, #1693e5);
		color: var(--text-on-accent, #fff);
	}

	.custom-form {
		display: flex;
		gap: 8px;
		align-items: flex-start;
		margin-bottom: 12px;
	}

	.custom-form__fields {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 6px;
	}

	.form-error {
		margin-bottom: 10px;
		font-size: 13px;
		color: var(--color-negative, #e52e3a);
	}

	.list {
		display: flex;
		flex-direction: column;
		gap: 4px;
	}

	.station {
		display: flex;
		align-items: center;
		gap: 4px;
		padding: 4px 6px;
		border-radius: 8px;
		transition: background-color 0.15s ease;
	}

	.station:hover {
		background: var(--bg-card-hover, rgba(0, 0, 0, 0.04));
	}

	.station--active {
		background: var(--bg-highlight, rgba(22, 147, 229, 0.1));
	}

	.station__main {
		flex: 1;
		min-width: 0;
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 4px;
		text-align: left;
		color: inherit;
		cursor: pointer;
	}

	.station__play {
		flex: none;
		width: 30px;
		height: 30px;
		border-radius: 7px;
		display: flex;
		align-items: center;
		justify-content: center;
		background: var(--bg-button, var(--bg-secondary, rgba(0, 0, 0, 0.06)));
		border: 1px solid var(--border-subtle, transparent);
		color: var(--text-secondary);
	}

	.station__play--on {
		background: var(--color-accent, #1693e5);
		color: var(--text-on-accent, #fff);
	}

	.station__meta {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.station__name {
		font-size: 14px;
		font-weight: 500;
		line-height: 18px;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.station__sub {
		font-size: 12px;
		line-height: 15px;
		color: var(--text-muted, var(--text-secondary));
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.station__actions {
		display: flex;
		align-items: center;
		gap: 2px;
		flex: none;
	}

	.icon-btn {
		width: 30px;
		height: 30px;
		border-radius: 7px;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		color: var(--text-secondary);
		cursor: pointer;
		transition: background-color 0.15s ease, color 0.15s ease;
	}

	.icon-btn:hover {
		color: var(--text-primary);
		background: var(--bg-button-hover, rgba(0, 0, 0, 0.06));
	}

	.icon-btn--fav {
		color: #e6a100;
	}

	.icon-btn--danger:hover {
		color: var(--color-negative, #e52e3a);
	}

	.empty,
	.error-box {
		padding: 28px 12px;
		text-align: center;
		font-size: 14px;
		color: var(--text-muted, var(--text-secondary));
	}

	.error-box {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 10px;
	}

	.spin {
		width: 14px;
		height: 14px;
		border: 2px solid currentColor;
		border-right-color: transparent;
		border-radius: 50%;
		animation: radio-spin 0.7s linear infinite;
	}

	@keyframes radio-spin {
		to {
			transform: rotate(360deg);
		}
	}

	@media (max-width: 719px) {
		.head {
			padding: 14px 14px 0;
		}

		.body {
			padding: 12px 14px max(16px, env(safe-area-inset-bottom, 0px));
		}

		/* 16px предотвращает автозум iOS Safari при фокусе на поле ввода */
		.input {
			font-size: 16px;
		}

		.station__play {
			width: 36px;
			height: 36px;
		}

		.icon-btn {
			width: 36px;
			height: 36px;
		}

		.tag-chip {
			padding: 6px 12px;
			font-size: 13px;
		}
	}

	@media (max-width: 540px) {
		.now-bar {
			flex-wrap: wrap;
		}

		.now-bar__vol {
			width: 100%;
		}

		.vol-slider {
			flex: 1;
			width: auto;
		}

		.custom-form {
			flex-direction: column;
		}

		.custom-form__fields,
		.custom-form :global(.act) {
			width: 100%;
		}
	}
</style>
