<script lang="ts" module>
	import { REACTIONS } from '$lib/config/reactions';
	import { quickReactions } from '$lib/storage/reactions.svelte';
	import { themeSettings } from '../themeSettings.svelte';

	/** Действие колонки: ответ, оценка со знаком `sign` или реакция `reaction` */
	export interface SwipeColumnAction {
		label: string;
		icon?: string;
		image?: string;
		sign?: 1 | -1;
		reaction?: number;
	}

	/** Свайп влево по комментарию: ответ, а под ним по порядку — оценка или любимые реакции */
	export function swipeColumnActions(): SwipeColumnAction[] {
		const extra: SwipeColumnAction[] =
			themeSettings.votes === 'reactions'
				? quickReactions().map((id) => ({ label: REACTIONS[id]?.name ?? '', image: REACTIONS[id]?.url, reaction: id }))
				: ([1, -1] as const).map((sign) => ({
						label: sign > 0 ? 'Плюс' : 'Минус',
						icon: themeSettings.votes === 'likes' ? (sign > 0 ? 'v_like' : 'v_dislike') : sign > 0 ? 'v_arrow_up' : 'v_arrow_down',
						sign
					}));
		return [{ label: 'Ответить', icon: 'v_reply' }, ...extra];
	}
</script>

<script lang="ts">
	/*
	 * Колонка действий свайпа по комментарию: выезжает справа вслед за пальцем (`--swipe` от 0 до 1 и `--swipe-y`
	 * ставит жест на слой над колонкой), вид — колонка или барабан, по настройке темы. `slot` — выбранное действие,
	 * `armed` — порог пройден. Рисуют её список комментариев и образец визуального редактора
	 */
	let { actions, armed, slot }: { actions: SwipeColumnAction[]; armed: boolean; slot: number } = $props();

	let drum = $derived(themeSettings.swipeColumn === 'drum');
</script>

{#snippet layer(icons: boolean)}
	{#each actions as action, i}
		{@const d = i - slot}
		<span
			class={[
				'comment-swipe__action',
				icons ? 'comment-swipe__action--icon' : 'comment-swipe__action--bg',
				{
					'comment-swipe__action--extra': i > 0,
					'comment-swipe__action--current': drum && d === 0,
					'comment-swipe__action--far': Math.abs(d) > 1,
					'comment-swipe__action--selected': armed && d === 0
				}
			]}
			style:--slot={i}
			style:--d={d}
			title={icons ? action.label : undefined}
		>
			{#if icons && action.image}
				<img src={action.image} width="24" height="24" alt="" />
			{:else if icons}
				<svg class="icon" width="20" height="20"><use href="#{action.icon}"></use></svg>
			{/if}
		</span>
	{/each}
{/snippet}

<div class={['comment-swipe__column', drum ? 'comment-swipe__column--drum' : 'comment-swipe__column--list', { 'comment-swipe__column--armed': armed }]} style:--sel={slot}>
	{@render layer(false)}
	<span class="comment-swipe__selection"></span>
	{@render layer(true)}
</div>

<style>
	.comment-swipe__column {
		/* Кривая Material 3 (emphasized decelerate): резкий старт, короткая посадка — перескок жёсткий, без «плавания» */
		--emphasized: cubic-bezier(0.05, 0.7, 0.1, 1);
		position: absolute;
		top: var(--swipe-y, 0);
		right: 8px;
		width: 36px;
		opacity: var(--swipe, 0);
		transform: translateX(calc((1 - var(--swipe, 0)) * 24px)) scale(calc(0.6 + 0.4 * var(--swipe, 0)));
	}

	/*
	 * Кнопка из двух слоёв: под выделением — круг, над ним — значок. Выделение — отдельный круг между слоями:
	 * оно чуть тянется за пальцем (`--nudge`), а на соседнее действие перескакивает с кривой Material
	 */
	.comment-swipe__action {
		position: absolute;
		top: calc(var(--slot) * 44px - 18px);
		left: 0;
		display: grid;
		place-items: center;
		width: 36px;
		height: 36px;
		border-radius: 50%;
		color: var(--text-secondary);
		transition:
			opacity 0.18s,
			transform 0.22s var(--emphasized),
			color 0.2s;
	}

	.comment-swipe__action--bg {
		background: var(--bg-secondary);
		box-shadow: 0 1px 4px rgb(0 0 0 / 0.12);
	}

	.comment-swipe__action--icon.comment-swipe__action--selected {
		color: var(--text-on-accent, #fff);
	}

	.comment-swipe__selection {
		position: absolute;
		top: -18px;
		left: 0;
		width: 36px;
		height: 36px;
		border-radius: 50%;
		background: var(--color-blue);
		opacity: 0;
		transform: translateY(calc(var(--sel) * 44px)) scale(0.6);
		translate: 0 var(--nudge, 0px);
		transition:
			opacity 0.15s,
			transform 0.22s var(--emphasized);
	}

	/* Подтяжка идёт за пальцем без задержки, а когда палец перешёл на другое действие, снимается той же кривой, что и перескок */
	:global([data-snap]) > .comment-swipe__column :is(.comment-swipe__selection, .comment-swipe__action) {
		transition-property: opacity, transform, translate, color;
		transition-duration: 0.15s, 0.22s, 0.22s, 0.2s;
		transition-timing-function: ease, var(--emphasized), var(--emphasized), ease;
	}

	.comment-swipe__column--armed .comment-swipe__selection {
		opacity: 1;
		transform: translateY(calc(var(--sel) * 44px)) scale(1.15);
	}

	/* Остальные действия показываются, когда ответ готов: палец может уйти к ним вниз */
	.comment-swipe__column--list:not(.comment-swipe__column--armed) .comment-swipe__action--extra {
		opacity: 0;
		transform: scale(0.6);
	}

	/* Барабан, как в Telegram X: выбранное действие крупно на высоте порога, соседи уменьшены сверху и снизу.
	   Выделение стоит в центре, а за пальцем чуть тянется сам барабан */
	.comment-swipe__column--drum .comment-swipe__action {
		top: -18px;
		transform: translateY(calc(var(--d) * 42px)) scale(0.8);
		translate: 0 calc(-1 * var(--nudge, 0px));
	}

	.comment-swipe__column--drum .comment-swipe__action--current {
		transform: scale(1.3);
	}

	.comment-swipe__column--drum .comment-swipe__selection,
	.comment-swipe__column--drum.comment-swipe__column--armed .comment-swipe__selection {
		translate: none;
		transform: scale(1.3);
	}

	.comment-swipe__column--drum .comment-swipe__action--far,
	.comment-swipe__column--drum:not(.comment-swipe__column--armed) .comment-swipe__action:not(.comment-swipe__action--current) {
		opacity: 0;
		transform: translateY(calc(var(--d) * 32px)) scale(0.5);
	}

	.comment-swipe__column--drum:not(.comment-swipe__column--armed) .comment-swipe__selection {
		transform: scale(0.8);
	}

	.comment-swipe__action img {
		object-fit: contain;
	}
</style>
