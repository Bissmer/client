<script lang="ts">
	import { card, icon, lines, type Values } from './parts.svelte';

	/* Телефон: сверху виды верхней панели, снизу нижняя панель */
	let { kind, v }: { kind: 'mobileTopBar' | 'postTitleInBar' | 'hideTopBarOnScroll' | 'mobileBarFloating' | 'mobileBarBlur'; v: Values } = $props();

	let bottom = $derived(kind === 'mobileBarFloating' || kind === 'mobileBarBlur');
</script>

{#if bottom}
	<div
		class={[
			'mock',
			'phone',
			'phone--bottom',
			{ 'phone--floating': v.mobileBarFloating === true, 'phone--blurred': v.mobileBarBlur === true, 'phone--scrolls': kind === 'mobileBarBlur' }
		]}
	>
		<div class="feed">
			<div class="card">
				<i class="line line--title" style:width="74%"></i>
				{@render lines([94])}
				<i class="pic"></i>
			</div>
			{@render card(false)}
		</div>
		<span class="tabs">
			<span class="tabs__item tabs__item--on">{@render icon('v_home')}</span>
			<span class="tabs__item">{@render icon('v_messenger')}</span>
			<span class="tabs__item">{@render icon('v_bell')}</span>
			<span class="tabs__item">{@render icon('v_login')}</span>
		</span>
	</div>
{:else}
	<div class={['mock', 'phone', 'phone--top', { 'phone--reading': kind === 'hideTopBarOnScroll', 'phone--hides': kind === 'hideTopBarOnScroll' && v.hideTopBarOnScroll === true }]}>
		<span class="bar">
			{#if v.mobileTopBar === 'web'}
				{@render icon('v_menu')}
				<b class="logo"><span>re:</span>DTF</b>
				<i class="gap"></i>
				{@render icon('v_search')}
				{@render icon('v_bell')}
				<i class="ava"></i>
			{:else if kind === 'postTitleInBar'}
				{@render icon('v_arrow_left')}
				<b class={['bar__title', { 'bar__title--shown': v.postTitleInBar === true }]}>Трейлер к релизу</b>
				{@render icon('v_share')}
			{:else}
				{@render icon('v_menu')}
				<i class="gap"></i>
				{@render icon('v_search')}
				{@render icon('v_pen')}
			{/if}
		</span>
		<div class="feed">
			{#if kind === 'postTitleInBar'}
				<!-- Заголовок поста уже ушёл вверх: на экране середина текста -->
				<div class="card">
					<i class="pic"></i>
					{@render lines([96, 92, 98, 64, 94, 88])}
				</div>
			{:else}
				{@render card()}
				{@render card()}
			{/if}
		</div>
	</div>
{/if}

<style>
	.phone {
		position: relative;
		display: flex;
		flex-direction: column;
		overflow: hidden;
		width: 68%;
		margin-inline: auto;
		aspect-ratio: 1 / 0.92;
		background: var(--m-screen);
		box-shadow: 0 0 0 1.2cqw var(--m-frame), 0 2cqw 6cqw rgb(0 0 0 / 0.18);
	}

	.phone--top {
		margin-top: 1.2cqw;
		border-radius: 7cqw 7cqw 0 0;
	}

	.phone--bottom {
		margin-bottom: 1.2cqw;
		border-radius: 0 0 7cqw 7cqw;
	}

	.phone :global(.ico) {
		width: 5.4cqw;
		height: 5.4cqw;
	}

	.phone :global(.ava) {
		width: 5cqw;
		height: 5cqw;
	}

	.phone :global(.card) {
		flex: none;
		gap: 2.2cqw;
		padding: 3.4cqw;
		border-radius: 0;
		box-shadow: none;
	}

	.phone :global(.pic) {
		border-radius: 0;
		margin-inline: -3.4cqw;
	}

	.phone :global(.line--title) {
		height: 2.2cqw;
	}

	.phone :global(.dot) {
		width: 2cqw;
		height: 2cqw;
	}

	.feed {
		display: flex;
		flex-direction: column;
		gap: 2.4cqw;
	}

	/* --- Верхняя панель --- */

	.bar {
		position: relative;
		z-index: 1;
		display: flex;
		flex: none;
		align-items: center;
		gap: 3.4cqw;
		height: 12cqw;
		padding-inline: 3.4cqw;
		background: var(--m-card);
		color: var(--st-text);
		box-shadow: 0 0 0 0.6cqw color-mix(in srgb, var(--m-accent) 45%, transparent);
	}

	.phone--top .feed {
		padding-top: 2.4cqw;
	}

	.gap {
		flex: 1;
	}

	.logo {
		font-size: 4.6cqw;
		font-weight: 800;
		letter-spacing: -0.02em;
	}

	.logo span {
		color: var(--m-accent);
	}

	.bar__title {
		flex: 1;
		overflow: hidden;
		min-width: 0;
		font-size: 4.2cqw;
		text-overflow: ellipsis;
		white-space: nowrap;
		opacity: 0;
		transition: opacity var(--m-ease);
	}

	.bar__title--shown {
		opacity: 1;
	}

	/* Чтение: лента уезжает вверх и возвращается, панель по настройке прячется на это время */
	.phone--reading .feed {
		animation: phone-scroll 4.8s cubic-bezier(0.45, 0, 0.55, 1) infinite;
	}

	.phone--hides .bar {
		animation: phone-bar 4.8s cubic-bezier(0.165, 0.84, 0.44, 1) infinite;
	}

	@keyframes phone-scroll {
		0%,
		12% {
			transform: translateY(0);
		}
		45%,
		62% {
			transform: translateY(-26cqw);
		}
		92%,
		100% {
			transform: translateY(0);
		}
	}

	@keyframes phone-bar {
		0%,
		16% {
			transform: translateY(0);
		}
		30%,
		62% {
			transform: translateY(-14cqw);
		}
		74%,
		100% {
			transform: translateY(0);
		}
	}

	/* --- Нижняя панель --- */

	/* Лента лежит под панелью: сквозь размытую панель её видно */
	.phone--bottom .feed {
		position: absolute;
		right: 0;
		bottom: -6cqw;
		left: 0;
	}

	.phone--bottom .feed > :global(:last-child) {
		order: -1;
	}

	.phone--scrolls .feed {
		animation: phone-under 6s ease-in-out infinite alternate;
	}

	@keyframes phone-under {
		from {
			transform: translateY(0);
		}
		to {
			transform: translateY(13cqw);
		}
	}

	.tabs {
		position: relative;
		z-index: 1;
		display: flex;
		align-items: center;
		justify-content: space-around;
		height: 13cqw;
		margin-top: auto;
		background: var(--m-card);
		box-shadow: 0 0 0 0.6cqw color-mix(in srgb, var(--m-accent) 45%, transparent);
		transition: margin var(--m-ease), border-radius var(--m-ease), background-color var(--m-ease);
	}

	.tabs__item {
		display: grid;
		place-items: center;
	}

	.tabs__item--on {
		color: var(--m-accent);
	}

	.phone--floating .tabs {
		margin-inline: 3cqw;
		margin-bottom: 3cqw;
		border-radius: 5cqw;
	}

	.phone--blurred .tabs {
		background: color-mix(in srgb, var(--m-card) 55%, transparent);
		backdrop-filter: blur(1.6cqw) saturate(1.6);
	}

	@media (prefers-reduced-motion: reduce) {
		.feed,
		.bar {
			animation: none !important;
		}
	}
</style>
