<script lang="ts">
	import { radio } from '$lib/radio/player.svelte';

	let subtitle = $derived(
		radio.status === 'playing'
			? radio.nowPlayingText || 'В эфире'
			: radio.status === 'loading'
				? 'Подключение…'
				: radio.status === 'error'
					? 'Ошибка потока'
					: 'Интернет-радио'
	);

	let volumePercent = $derived(Math.round((radio.muted ? 0 : radio.volume) * 100));

	function onToggle(e: MouseEvent) {
		e.stopPropagation();
		void radio.toggle();
	}

	function onMute(e: MouseEvent) {
		e.stopPropagation();
		radio.toggleMute();
	}

	function onVolumeInput(e: Event) {
		e.stopPropagation();
		radio.setVolume(Number((e.currentTarget as HTMLInputElement).value));
	}
</script>

<div class={['radio-mini', { 'radio-mini--playing': radio.isPlaying, 'radio-mini--error': radio.status === 'error' }]}>
	<div class="radio-mini__row">
		<button
			type="button"
			class="radio-mini__play"
			aria-label={radio.isActive ? 'Остановить радио' : `Включить ${radio.station.name}`}
			data-haptic
			onclick={onToggle}
		>
			{#if radio.isLoading}
				<span class="radio-mini__spinner" aria-hidden="true"></span>
			{:else if radio.isPlaying}
				<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
					<rect x="6" y="5" width="4.5" height="14" rx="1.2" />
					<rect x="13.5" y="5" width="4.5" height="14" rx="1.2" />
				</svg>
			{:else}
				<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
					<path d="M8 5.5v13l11-6.5z" />
				</svg>
			{/if}
		</button>

		<button
			type="button"
			class="radio-mini__info"
			aria-label="Выбрать радиостанцию"
			title={radio.nowPlayingText ? `${radio.station.name} · ${radio.nowPlayingText}` : radio.station.name}
			data-opens-modal
			onclick={() => radio.openModal()}
		>
			<span class="radio-mini__name">{radio.station.name}</span>
			<span class="radio-mini__status">
				{#if radio.isPlaying}
					<span class="radio-mini__bars" aria-hidden="true"><i></i><i></i><i></i></span>
				{/if}
				<span class="radio-mini__status-text">{subtitle}</span>
			</span>
		</button>
	</div>

	{#if radio.isActive || radio.status === 'paused'}
		<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
		<div
			class="radio-mini__controls"
			onclick={(e) => e.stopPropagation()}
			onpointerdown={(e) => e.stopPropagation()}
			ontouchstart={(e) => e.stopPropagation()}
		>
			<button
				type="button"
				class="radio-mini__icon-btn"
				aria-label={radio.muted ? 'Включить звук' : 'Выключить звук'}
				onclick={onMute}
			>
				{#if radio.muted || radio.volume === 0}
					<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
						<path d="M11 5L6 9H2v6h4l5 4V5z" />
						<line x1="23" y1="9" x2="17" y2="15" />
						<line x1="17" y1="9" x2="23" y2="15" />
					</svg>
				{:else}
					<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
						<path d="M11 5L6 9H2v6h4l5 4V5z" />
						<path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
					</svg>
				{/if}
			</button>
			<input
				type="range"
				class="radio-mini__volume"
				min="0"
				max="1"
				step="0.05"
				aria-label="Громкость радио"
				style:--progress="{volumePercent}%"
				value={radio.muted ? 0 : radio.volume}
				oninput={onVolumeInput}
			/>
		</div>
	{/if}
</div>

<style>
	.radio-mini {
		margin: 0 10px 10px;
		padding: 8px;
		border-radius: 10px;
		background: var(--bg-card);
		border: 1px solid var(--border-subtle-2, rgba(0, 0, 0, 0.08));
		transition: border-color 0.2s ease, background-color 0.2s ease;
	}

	.radio-mini--playing {
		border-color: color-mix(in srgb, var(--color-accent, #1693e5) 35%, transparent);
	}

	.radio-mini--error .radio-mini__status {
		color: var(--color-negative, #e52e3a);
	}

	.radio-mini__row {
		display: flex;
		align-items: center;
		gap: 8px;
		min-width: 0;
	}

	.radio-mini__play {
		flex: none;
		width: 34px;
		height: 34px;
		border-radius: 8px;
		display: flex;
		align-items: center;
		justify-content: center;
		background: var(--color-blue-tint, rgba(22, 147, 229, 0.14));
		color: var(--color-accent, #1693e5);
		cursor: pointer;
		transition: background-color 0.15s ease, transform 0.12s ease;
	}

	.radio-mini__play:hover {
		background: color-mix(in srgb, var(--color-accent, #1693e5) 22%, transparent);
	}

	.radio-mini__play:active {
		transform: scale(0.95);
	}

	.radio-mini--playing .radio-mini__play {
		background: var(--color-accent, #1693e5);
		color: var(--text-on-accent, #fff);
	}

	.radio-mini__info {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 2px;
		padding: 2px 4px;
		border-radius: 6px;
		text-align: left;
		color: inherit;
		cursor: pointer;
		transition: background-color 0.15s ease;
	}

	.radio-mini__info:hover {
		background: var(--bg-card-hover, rgba(0, 0, 0, 0.05));
	}

	.radio-mini__name {
		width: 100%;
		font-size: 13px;
		font-weight: 500;
		line-height: 16px;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		color: var(--text-primary);
	}

	.radio-mini__status {
		display: flex;
		align-items: center;
		gap: 5px;
		width: 100%;
		min-width: 0;
		font-size: 11px;
		line-height: 14px;
		color: var(--text-muted, var(--text-secondary));
	}

	.radio-mini__status-text {
		min-width: 0;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.radio-mini--playing .radio-mini__status {
		color: var(--color-accent, #1693e5);
	}

	.radio-mini__bars {
		display: inline-flex;
		align-items: flex-end;
		gap: 1.5px;
		height: 10px;
	}

	.radio-mini__bars i {
		display: block;
		width: 2px;
		height: 4px;
		border-radius: 1px;
		background: currentColor;
		animation: radio-eq 0.9s ease-in-out infinite alternate;
	}

	.radio-mini__bars i:nth-child(2) {
		animation-delay: 0.25s;
	}

	.radio-mini__bars i:nth-child(3) {
		animation-delay: 0.5s;
	}

	@keyframes radio-eq {
		from {
			height: 3px;
		}
		to {
			height: 10px;
		}
	}

	.radio-mini__spinner {
		width: 15px;
		height: 15px;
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

	.radio-mini__controls {
		display: flex;
		align-items: center;
		gap: 6px;
		margin-top: 7px;
		padding-top: 7px;
		border-top: 1px solid var(--border-subtle, rgba(0, 0, 0, 0.06));
	}

	.radio-mini__icon-btn {
		flex: none;
		width: 24px;
		height: 24px;
		display: flex;
		align-items: center;
		justify-content: center;
		border-radius: 5px;
		color: var(--text-secondary);
		cursor: pointer;
	}

	.radio-mini__icon-btn:hover {
		color: var(--text-primary);
		background: var(--bg-card-hover, rgba(0, 0, 0, 0.05));
	}

	.radio-mini__volume {
		appearance: none;
		-webkit-appearance: none;
		flex: 1;
		min-width: 0;
		height: 24px;
		margin: 0;
		background: transparent;
		cursor: pointer;
		touch-action: none;
	}

	.radio-mini__volume::-webkit-slider-runnable-track {
		height: 4px;
		border-radius: 2px;
		background: linear-gradient(
			to right,
			var(--color-accent, #1693e5) var(--progress),
			var(--theme-st-track, rgba(128, 128, 128, 0.35)) var(--progress)
		);
	}

	.radio-mini__volume::-moz-range-track {
		height: 4px;
		border-radius: 2px;
		background: linear-gradient(
			to right,
			var(--color-accent, #1693e5) var(--progress),
			var(--theme-st-track, rgba(128, 128, 128, 0.35)) var(--progress)
		);
	}

	.radio-mini__volume::-webkit-slider-thumb {
		appearance: none;
		-webkit-appearance: none;
		width: 14px;
		height: 14px;
		margin-top: -5px;
		border: 1px solid rgba(0, 0, 0, 0.15);
		border-radius: 50%;
		background: #fff;
		box-shadow: var(--shadow-slider-thumb, 0 1px 4px rgba(0, 0, 0, 0.4));
		transition: transform 0.12s ease;
	}

	.radio-mini__volume::-moz-range-thumb {
		width: 14px;
		height: 14px;
		border: 1px solid rgba(0, 0, 0, 0.15);
		border-radius: 50%;
		background: #fff;
		box-shadow: var(--shadow-slider-thumb, 0 1px 4px rgba(0, 0, 0, 0.4));
		transition: transform 0.12s ease;
	}

	.radio-mini__volume:active::-webkit-slider-thumb {
		transform: scale(1.12);
	}

	.radio-mini__volume:active::-moz-range-thumb {
		transform: scale(1.12);
	}

	@media (max-width: 719px) {
		.radio-mini__play {
			width: 38px;
			height: 38px;
		}

		.radio-mini__icon-btn {
			width: 30px;
			height: 30px;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.radio-mini__bars i,
		.radio-mini__spinner {
			animation: none;
		}
	}
</style>
