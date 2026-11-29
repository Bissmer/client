<script lang="ts">
	import Notice from '$lib/components/settings/Notice.svelte';
	import type { BioNote, BioStepRow } from './bioLogin.svelte';

	/* Этапы входа через «О себе» одной карточкой и под ней — что с кодом в профиле. Только вид */
	let { steps, note }: { steps: BioStepRow[]; note?: BioNote } = $props();

	const PATHS = { done: 'M4 8.500l2.800 2.800L12 5.500', fail: 'M5 5l6 6M11 5l-6 6', left: 'M8 4v5M8 12v.01' } as const;
</script>

<ol class="list">
	{#each steps as step, i (i)}
		<li class="step step--{step.state}" aria-current={step.state === 'now' ? 'step' : undefined}>
			<span class="mark" aria-hidden="true">
				{#if step.state === 'done' || step.state === 'fail' || step.state === 'left'}
					<svg viewBox="0 0 16 16" width="14" height="14"><path d={PATHS[step.state]} /></svg>
				{/if}
			</span>
			<span class="text">
				<span class="label">{step.label}</span>
				{#if step.detail}
					<span class="detail">{step.detail}</span>
				{/if}
				{#if step.attempts}
					<span class="attempts">
						<span class="attempts__dots" aria-hidden="true">
							{#each { length: step.attempts.total } as _, n (n)}
								<i class={{ past: n + 1 < step.attempts.current, current: n + 1 === step.attempts.current }}></i>
							{/each}
						</span>
						Попытка {step.attempts.current} из {step.attempts.total}
					</span>
				{/if}
			</span>
		</li>
	{/each}
</ol>

{#if note?.tone === 'warn'}
	<Notice>
		{note.text}
		{#if note.code}
			<code class="code">{note.code}</code>
		{/if}
	</Notice>
{:else if note}
	<p class="plain">{note.text}</p>
{/if}

<style>
	.list {
		margin: 0;
		padding: 6px 0;
		border-radius: 14px;
		background: var(--st-card);
		box-shadow: var(--st-card-shadow);
		list-style: none;
	}

	.step {
		position: relative;
		display: flex;
		gap: 12px;
		padding: 8px 16px;
	}

	/* Нитка между отметками: закрашивается за пройденным шагом */
	.step:not(:last-child)::after {
		position: absolute;
		top: 32px;
		bottom: -6px;
		left: 26px;
		width: 2px;
		border-radius: 1px;
		background: var(--st-separator);
		content: '';
		transition: background-color 500ms ease;
	}

	.step--done:not(:last-child)::after {
		background: color-mix(in srgb, var(--st-ok) 55%, transparent);
	}

	.mark {
		--mark: var(--st-track);
		position: relative;
		display: grid;
		flex: none;
		place-items: center;
		width: 22px;
		height: 22px;
		border-radius: 50%;
		box-shadow: inset 0 0 0 2px var(--mark);
		color: #fff;
		transition: background-color 350ms ease, box-shadow 350ms ease;
	}

	.step--done .mark {
		--mark: var(--st-ok);
		background: var(--mark);
	}

	.step--fail .mark {
		--mark: var(--st-danger);
		background: var(--mark);
	}

	.step--left .mark {
		--mark: var(--st-warn);
		background: var(--mark);
	}

	.step--now .mark {
		--mark: var(--st-accent);
	}

	/* Идущий шаг — точка, которая дышит */
	.step--now .mark::before {
		width: 10px;
		height: 10px;
		border-radius: 50%;
		background: var(--st-accent);
		content: '';
		animation: beat 1.4s ease-in-out infinite;
	}

	@keyframes beat {
		50% {
			opacity: 0.45;
			transform: scale(0.65);
		}
	}

	.mark svg {
		animation: appear 300ms cubic-bezier(0.2, 0.9, 0.3, 1.3) both;
	}

	@keyframes appear {
		from {
			opacity: 0;
			transform: scale(0.4);
		}
		to {
			opacity: 1;
			transform: scale(1);
		}
	}

	/* Стили темы (svg { fill }) сильнее атрибутов, поэтому контур задан здесь */
	.mark path {
		fill: none;
		stroke: currentColor;
		stroke-width: 2.2;
		stroke-linecap: round;
		stroke-linejoin: round;
	}

	.text {
		display: flex;
		flex-direction: column;
		gap: 2px;
		min-width: 0;
		font-size: 14px;
		line-height: 22px;
	}

	.step--todo .label {
		color: var(--st-muted);
	}

	.step--now .label {
		font-weight: 500;
	}

	.detail,
	.attempts {
		color: var(--st-muted);
		font-size: 12.5px;
		line-height: 18px;
	}

	.attempts {
		display: flex;
		align-items: center;
		gap: 8px;
	}

	.attempts__dots {
		display: flex;
		gap: 4px;
	}

	.attempts i {
		width: 6px;
		height: 6px;
		border-radius: 50%;
		background: var(--st-track);
		transition: background-color 300ms ease;
	}

	.attempts i.past {
		background: color-mix(in srgb, var(--st-accent) 50%, var(--st-track));
	}

	.attempts i.current {
		background: var(--st-accent);
	}

	.code {
		display: block;
		width: fit-content;
		max-width: 100%;
		margin-top: 8px;
		padding: 4px 10px;
		border-radius: 8px;
		background: var(--st-field);
		font-size: 13px;
		overflow-wrap: anywhere;
		user-select: all;
	}

	.plain {
		color: var(--st-muted);
		font-size: 13px;
		line-height: 19px;
		text-align: center;
		text-wrap: pretty;
	}

	@media (prefers-reduced-motion: reduce) {
		.step--now .mark::before,
		.mark svg {
			animation: none;
		}
	}
</style>
