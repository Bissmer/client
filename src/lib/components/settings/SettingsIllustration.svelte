<script lang="ts" module>
	import CommentArt from './illustrations/CommentArt.svelte';
	import DeskArt from './illustrations/DeskArt.svelte';
	import MessengerArt from './illustrations/MessengerArt.svelte';
	import PhoneArt from './illustrations/PhoneArt.svelte';
	import PostArt from './illustrations/PostArt.svelte';
	import RightBarArt from './illustrations/RightBarArt.svelte';
	import VoteArt from './illustrations/VoteArt.svelte';

	/** Ключ настройки → картинка */
	const ART = {
		votes: 'vote',
		arrowsSide: 'vote',
		arrowsOrder: 'vote',
		centeredLayout: 'desk',
		contentWidth: 'desk',
		floatingContent: 'desk',
		postMediaWidth: 'post',
		repostsView: 'post',
		floatingActions: 'post',
		rightBar: 'rightBar',
		mobileTopBar: 'phone',
		postTitleInBar: 'phone',
		hideTopBarOnScroll: 'phone',
		mobileBarFloating: 'phone',
		mobileBarBlur: 'phone',
		pinnedBackground: 'comment',
		remarkView: 'comment',
		swipeColumn: 'comment',
		messengerStyle: 'messenger'
	} as const;

	/**
	 * Настройки со схематичной картинкой. Варианты таких радио рисуются плитками с картинкой,
	 * у переключателя и ползунка картинка стоит над строкой и меняется вслед за значением.
	 */
	export const illustrated = new Set<string>(Object.keys(ART));

	/** Подпись состояния переключателя: [выключен, включён] */
	const captions: Record<string, [string, string]> = {
		centeredLayout: ['Колонки у краёв окна', 'Всё собрано по центру'],
		floatingContent: ['Сплошной лист', 'Отдельные карточки'],
		floatingActions: ['Кнопки в конце поста', 'Кнопки всегда под рукой'],
		postTitleInBar: ['Панель без заголовка', 'Заголовок поста в панели'],
		hideTopBarOnScroll: ['Панель всегда на месте', 'Прячется, пока листаете'],
		mobileBarFloating: ['Панель во всю ширину', 'Отдельная плашка с отступами'],
		mobileBarBlur: ['Панель непрозрачная', 'Страница видна сквозь панель'],
		pinnedBackground: ['Только значок закрепа', 'Значок и подложка']
	};
</script>

<script lang="ts">
	import { activeThemeSettings } from '$lib/themes/settings.svelte';
	import type { SettingValue } from '$lib/themes/types';

	/*
	 * Схематичная картинка настройки: мини-макет интерфейса из нейтральных фигур в цветах окна настроек.
	 * Значение своей настройки берётся из пропса (плитка показывает свой вариант), остальные — сохранённые,
	 * чтобы картинки на странице сходились между собой. Сами макеты лежат в illustrations/ по группам, здесь —
	 * общие размеры, цвета и кусочки (parts.svelte)
	 */
	let { key, value }: { key: string; value: SettingValue } = $props();

	let v = $derived({ ...activeThemeSettings().value, [key]: value } as Record<string, SettingValue | undefined>);

	let art = $derived(ART[key as keyof typeof ART]);
	let caption = $derived(captions[key]?.[value === true ? 1 : 0]);
	// Ключ уже отобран по ART: каждой группе достаётся только свой
	let kind = $derived(key as never);
</script>

<div class="ill">
	{#if art === 'vote'}
		<VoteArt {v} />
	{:else if art === 'desk'}
		<DeskArt {kind} {v} />
	{:else if art === 'post'}
		<PostArt {kind} {v} />
	{:else if art === 'rightBar'}
		<RightBarArt {v} />
	{:else if art === 'phone'}
		<PhoneArt {kind} {v} />
	{:else if art === 'comment'}
		<CommentArt {kind} {v} />
	{:else if art === 'messenger'}
		<MessengerArt {v} />
	{/if}
</div>

{#if caption}
	<span class="caption">{caption}</span>
{/if}

<style>
	/*
	 * Все размеры в cqw — доля ширины картинки: она одинаково читается и в плитке, и в широкой карточке.
	 * Общие правила кусочков весят один класс (`.ill`, остальное в :where): любое правило картинки группы их перебивает,
	 * в каком бы порядке стили ни попали в сборку
	 */
	.ill {
		width: 100%;
		container-type: inline-size;
	}

	:global(.ill > :where(.mock)) {
		--m-screen: color-mix(in srgb, var(--st-text) 4%, var(--st-bg));
		--m-card: var(--st-card);
		--m-quote: color-mix(in srgb, #000 22%, var(--st-card));
		--m-frame: color-mix(in srgb, var(--st-text) 18%, var(--st-card));
		--m-line: color-mix(in srgb, var(--st-text) 14%, transparent);
		--m-line-strong: color-mix(in srgb, var(--st-text) 26%, transparent);
		--m-ring: color-mix(in srgb, var(--st-text) 7%, transparent);
		--m-accent: var(--st-accent);
		--m-glow: color-mix(in srgb, var(--st-accent) 14%, transparent);
		--m-shadow: 0 0 0 1px var(--m-ring), 0 0.4cqw 1.2cqw rgb(0 0 0 / 0.06);
		--m-ease: 520ms cubic-bezier(0.3, 0.75, 0.2, 1);

		position: relative;
		width: 100%;
		color: var(--st-muted);
		font-size: 4.6cqw;
		line-height: 1;
		text-align: left;
		pointer-events: none;
		user-select: none;
	}

	/* В светлой палитре карточка белая: подложке репоста хватает лёгкого затемнения */
	:global(:root[data-theme-mode='light'] .ill > .mock) {
		--m-quote: color-mix(in srgb, #000 6%, var(--st-card));
	}

	:global(.ill :where(i)) {
		display: block;
		flex: none;
		font-style: normal;
	}

	:global(.ill :where(b)) {
		font-weight: 600;
	}

	:global(.ill :where(.line)) {
		height: 1.5cqw;
		border-radius: 1cqw;
		background: var(--m-line);
	}

	:global(.ill :where(.line--title)) {
		height: 2.6cqw;
		background: var(--m-line-strong);
	}

	:global(.ill :where(.line--h1)) {
		height: 2.2cqw;
		background: var(--m-line-strong);
	}

	:global(.ill :where(.line--name)) {
		width: 26cqw;
		height: 2.4cqw;
	}

	:global(.ill :where(.ava)) {
		width: 7cqw;
		height: 7cqw;
		border-radius: 50%;
		background: linear-gradient(135deg, color-mix(in srgb, var(--m-accent) 45%, #fff), color-mix(in srgb, var(--m-accent) 80%, #000));
	}

	:global(.ill :where(.head, .card__head)) {
		display: flex;
		align-items: center;
		gap: 2.4cqw;
	}

	:global(.ill :where(.dot)) {
		width: 1.2cqw;
		height: 1.2cqw;
		border-radius: 50%;
		background: var(--m-line-strong);
	}

	:global(.ill :where(.card)) {
		display: flex;
		flex-direction: column;
		gap: 1cqw;
		padding: 1.4cqw;
		border-radius: 1cqw;
		background: var(--m-card);
		box-shadow: var(--m-shadow);
	}

	:global(.ill :where(.card__foot)) {
		display: flex;
		align-items: center;
		gap: 3cqw;
	}

	:global(.ill :where(.dot--end)) {
		margin-left: auto;
	}

	/* Картинка поста: небо, солнце и горы из градиентов */
	:global(.ill :where(.pic)) {
		position: relative;
		overflow: hidden;
		aspect-ratio: 2 / 1;
		border-radius: 2cqw;
		background: linear-gradient(170deg, color-mix(in srgb, var(--m-accent) 30%, #fff), color-mix(in srgb, var(--m-accent) 70%, #fff));
		transition: margin var(--m-ease), border-radius var(--m-ease);
	}

	:global(.ill :where(.pic)::before) {
		content: '';
		position: absolute;
		top: 18%;
		right: 22%;
		width: 14%;
		aspect-ratio: 1;
		border-radius: 50%;
		background: #fff8;
	}

	:global(.ill :where(.pic)::after) {
		content: '';
		position: absolute;
		inset: 35% 0 0;
		background: color-mix(in srgb, var(--m-accent) 75%, #000);
		clip-path: polygon(0 100%, 0 70%, 24% 28%, 42% 62%, 64% 10%, 100% 70%, 100% 100%);
		opacity: 0.55;
	}

	:global(.ill :where(.ico)) {
		display: block;
		flex: none;
		width: 7cqw;
		height: 7cqw;
		fill: currentColor;
	}

	:global(.ill :where(.ico--outline)) {
		fill: none;
		stroke: currentColor;
	}

	/* Лист поста крупным планом */
	:global(.ill :where(.mock--sheet)) {
		display: flex;
		flex-direction: column;
		gap: 3cqw;
		padding: 6cqw;
		border-radius: 4cqw;
		background: var(--m-card);
		box-shadow: var(--m-shadow);
	}

	:global(.ill :where(.comment)) {
		display: flex;
		gap: 2.6cqw;
	}

	:global(.ill :where(.comment__body)) {
		display: flex;
		flex: 1;
		flex-direction: column;
		gap: 1.8cqw;
		padding-top: 0.6cqw;
	}

	/* Футер поста и оценки в нём */
	:global(.ill :where(.foot, .foot__group, .act, .vote, .reactions, .pill)) {
		display: flex;
		align-items: center;
	}

	:global(.ill :where(.foot)) {
		justify-content: space-between;
		gap: 4cqw;
		margin-top: 2cqw;
	}

	:global(.ill :where(.foot__group)) {
		gap: 5cqw;
	}

	:global(.ill :where(.act)) {
		gap: 1.4cqw;
		border-radius: 99px;
	}

	:global(.ill :where(.vote)) {
		gap: 1.8cqw;
		color: var(--st-muted);
	}

	:global(.ill :where(.vote--rating .vote__count)) {
		color: var(--color-positive, var(--st-ok));
	}

	:global(.ill :where(.vote--flip)) {
		flex-direction: row-reverse;
	}

	:global(.ill :where(.reactions)) {
		gap: 2cqw;
	}

	:global(.ill :where(.pill)) {
		justify-content: center;
		gap: 1.4cqw;
		min-width: 9.6cqw;
		height: 9.6cqw;
		padding: 0 2.4cqw 0 1.8cqw;
		border-radius: 99px;
		background: var(--st-button);
		box-sizing: border-box;
	}

	:global(.ill :where(.pill img)) {
		width: 6cqw;
		height: 6cqw;
		object-fit: contain;
	}

	:global(.ill :where(.pill--add)) {
		padding: 0;
	}

	.ill :global(.pill--add .ico) {
		width: 5cqw;
		height: 5cqw;
	}

	.caption {
		position: absolute;
		top: 12px;
		left: 12px;
		padding: 4px 10px;
		border-radius: 99px;
		background: color-mix(in srgb, var(--st-card) 85%, transparent);
		color: var(--st-text);
		font-size: 12px;
		font-weight: 500;
		line-height: 16px;
		box-shadow: var(--st-card-shadow-soft);
		backdrop-filter: blur(8px);
	}

	@media (prefers-reduced-motion: reduce) {
		.ill :global(*) {
			transition: none !important;
		}
	}
</style>
