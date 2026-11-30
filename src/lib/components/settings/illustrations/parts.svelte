<script lang="ts" module>
	/*
	 * Общие кусочки картинок настроек. Их стили лежат в SettingsIllustration (`.ill`): там же, где размеры и цвета макетов,
	 * поэтому кусочек одинаково выглядит в любой картинке, а картинка может его подправить своим правилом
	 */
	import { REACTIONS } from '$lib/config/reactions';
	import type { SettingValue } from '$lib/themes/types';

	export type Values = Record<string, SettingValue | undefined>;

	/** Реакции на картинке: сердце, огонь, смех — с настоящими значками DTF */
	const SAMPLE_REACTIONS = [
		{ id: 1, count: 31 },
		{ id: 2, count: 8 },
		{ id: 4, count: 3 }
	];

	export { icon, lines, head, card, vote };
</script>

<!-- `outline` — значки лайка и дизлайка: в наборе они контуром без своего цвета обводки -->
{#snippet icon(id: string, outline = false)}
	<svg class={['ico', { 'ico--outline': outline }]} aria-hidden="true"><use href="#{id}"></use></svg>
{/snippet}

{#snippet lines(widths: number[])}
	{#each widths as w, i (i)}
		<i class="line" style:width="{w}%"></i>
	{/each}
{/snippet}

{#snippet head()}
	<span class="head"><i class="ava"></i><i class="line line--name"></i></span>
{/snippet}

<!-- Карточка поста на мини-экране -->
{#snippet card(pic = true)}
	<div class="card">
		<span class="card__head"><i class="ava"></i><i class="line" style:width="28%"></i></span>
		<i class="line line--title" style:width="78%"></i>
		<i class="line" style:width="92%"></i>
		{#if pic}<i class="pic"></i>{/if}
		<span class="card__foot"><i class="dot"></i><i class="dot"></i><i class="dot"></i><i class="dot dot--end"></i></span>
	</div>
{/snippet}

<!--
	Оценки в футере поста, как в приложении. Лайки: лайк слева первым, дизлайк прижат к правому краю, поэтому это два куска
	(`part`). Стрелки: «вниз, число, вверх» или наоборот. Реакции: ряд плашек над футером, кнопок оценки в футере нет
-->
{#snippet vote(v: Values, part: 'like' | 'dislike' | 'rating' | 'reactions')}
	{#if part === 'like'}
		<span class="act vote">{@render icon('v_like', true)}<b>31</b></span>
	{:else if part === 'dislike'}
		<span class="act vote">{@render icon('v_dislike', true)}<b>4</b></span>
	{:else if part === 'rating'}
		<span class={['vote', 'vote--rating', { 'vote--flip': v.arrowsOrder === 'up-down' }]}>
			{@render icon('v_arrow_down')}
			<b class="vote__count">42</b>
			{@render icon('v_arrow_up')}
		</span>
	{:else}
		<span class="reactions">
			{#each SAMPLE_REACTIONS as each (each.id)}
				<span class="pill"><img src={REACTIONS[each.id].url} alt="" /><b>{each.count}</b></span>
			{/each}
			<span class="pill pill--add">{@render icon('v_plus')}</span>
		</span>
	{/if}
{/snippet}
