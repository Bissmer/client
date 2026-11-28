<script lang="ts">
	import { api } from '$lib/api/index.svelte';
	import type { Comment, CommentMedia, CommentVersion } from '$lib/api/types';
	import { getLeonardoUrl, isAnimatedMedia } from '$lib/api/utils';
	import { diffWords, type DiffPart } from '$lib/textDiff';
	import { formatDuration, formatFullDate, formatTime } from '../format';
	import Popup from '../ui/Popup.svelte';
	import Preloader from '../ui/Preloader.svelte';
	import { parseCommentText } from './commentText';

	/*
	 * История версий комментария: лента от первой копии к последней. Окно на широком экране, шторка на узком (Popup).
	 * Тема включает её полем `commentHistory` манифеста.
	 */
	let { comment, onclose }: { comment: Comment; onclose: () => void } = $props();

	/** Служебную разметку упоминаний заменяем именами: версии сравниваются как видимый текст */
	const readable = (content: string) =>
		parseCommentText(content)
			.map((paragraph) =>
				paragraph.lines
					.map((line) => (paragraph.quote ? '> ' : '') + line.map((part) => (part.type === 'mention' ? part.name : part.type === 'link' ? part.url : part.text)).join(''))
					.join('\n')
			)
			.join('\n\n');

	interface Entry {
		version: CommentVersion;
		title: string;
		gap: string;
		text: DiffPart[];
		plain: string;
		media: { item: CommentMedia; change?: 'add' | 'del' }[];
	}

	function gapBetween(from?: string, to?: string): string {
		const seconds = Math.round((Date.parse(to ?? '') - Date.parse(from ?? '')) / 1000);
		return seconds > 0 ? `через ${formatDuration(seconds)}` : '';
	}

	function toEntries(versions: CommentVersion[], removed: boolean): Entry[] {
		return versions.map((version, i) => {
			const previous = versions[i - 1];
			const plain = readable(version.content);
			const had = new Set(previous?.media.map((item) => item.data.uuid));
			const has = new Set(version.media.map((item) => item.data.uuid));
			return {
				version,
				title: version.current
					? 'Сейчас'
					: version.original
						? 'Оригинал'
						: removed && i === versions.length - 1
							? 'Последняя сохранённая'
							: 'Правка',
				gap: gapBetween(previous?.date, version.date),
				plain,
				text: previous ? diffWords(readable(previous.content), plain) : [{ type: 'same', text: plain }],
				media: [
					...version.media.map((item) => ({ item, change: previous && !had.has(item.data.uuid) ? ('add' as const) : undefined })),
					...(previous?.media.filter((item) => !has.has(item.data.uuid)).map((item) => ({ item, change: 'del' as const })) ?? [])
				]
			};
		});
	}

	// Версии сравниваются один раз, а не при каждом переключении «Показывать изменения»
	const load = () =>
		api.getCommentVersions(comment).then(({ versions, sourceName }) => ({ entries: toEntries(versions, !versions.at(-1)?.current), sourceName }));
	let request = $state.raw(load());
	let showDiff = $state(true);
</script>

<Popup title="История версий" width={520} {onclose}>
	<div class="history">
		{#await request}
			<div class="history__status"><Preloader /></div>
		{:then { entries, sourceName }}
			{#if entries.length < 2}
				<p class="history__status">В архиве нет прошлых версий этого комментария. Он мог не успеть их сохранить.</p>
			{:else}
				<label class="history__toggle">
					<input type="checkbox" bind:checked={showDiff} />
					Показывать изменения
				</label>

				<ol class="history__list">
					{#each entries as entry}
						<li class={['history__entry', { 'history__entry--current': entry.version.current }]}>
							<div class="history__meta">
								<span class="history__title">{entry.title}</span>
								{#if entry.version.date}
									<time datetime={entry.version.date} title={formatFullDate(entry.version.date)}>{formatTime(entry.version.date, true)}</time>
								{/if}
								{#if entry.gap}<span>{entry.gap}</span>{/if}
							</div>

							{#if showDiff}
								{#if entry.text.length}
									<p class="history__text">
										{#each entry.text as part}
											{#if part.type === 'add'}<ins>{part.text}</ins>{:else if part.type === 'del'}<del>{part.text}</del>{:else}{part.text}{/if}
										{/each}
									</p>
								{/if}
							{:else if entry.plain}
								<p class="history__text">{entry.plain}</p>
							{/if}

							{#if entry.media.some((m) => showDiff || m.change !== 'del')}
								<div class="history__media">
									{#each entry.media as { item, change }}
										{#if showDiff || change !== 'del'}
											<figure class={['history__thumb', showDiff && change && `history__thumb--${change}`]}>
												{#if isAnimatedMedia(item)}
													<video src={getLeonardoUrl(item.data.uuid, { format: 'mp4' })} muted loop autoplay playsinline></video>
												{:else}
													<img src={getLeonardoUrl(item.data.uuid, { width: 400 })} alt="Вложение" loading="lazy" />
												{/if}
												{#if showDiff && change}
													<figcaption>{change === 'add' ? 'добавлено' : 'убрано'}</figcaption>
												{/if}
											</figure>
										{/if}
									{/each}
								</div>
							{/if}
						</li>
					{/each}
				</ol>

				<p class="history__note">Источник: {sourceName}. Архив мог пропустить часть правок.</p>
			{/if}
		{:catch error}
			<div class="history__status">
				<p>{error.message}</p>
				<button type="button" class="history__retry" onclick={() => (request = load())}>Повторить</button>
			</div>
		{/await}
	</div>
</Popup>

<style>
	.history {
		min-height: 120px;
		font-size: 16px;
		line-height: 24px;
	}

	/* Шторка растёт снизу, и верх высокого содержимого ушёл бы за экран без прокрутки: прокручивается список, шапка на месте */
	@media (max-width: 859px) {
		.history {
			max-height: calc(100dvh - 156px - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px));
			overflow-y: auto;
			overscroll-behavior: contain;
		}
	}

	.history__status {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 12px;
		min-height: 120px;
		margin: 0;
		color: var(--text-muted);
		text-align: center;
	}

	.history__status p {
		margin: 0;
	}

	.history__retry {
		min-height: 36px;
		padding: 0 16px;
		color: var(--color-blue);
		font: inherit;
		font-weight: 500;
		cursor: pointer;
	}

	.history__toggle {
		display: flex;
		align-items: center;
		gap: 8px;
		min-height: 32px;
		margin-bottom: 12px;
		color: var(--text-muted);
		font-size: 14px;
		cursor: pointer;
		user-select: none;
	}

	.history__toggle input {
		width: 16px;
		height: 16px;
		margin: 0;
		/* общий сброс в app.css прячет нативный флажок */
		appearance: auto;
		accent-color: var(--color-blue);
	}

	.history__list {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	/* Лента: точка у каждой версии и линия к следующей */
	.history__entry {
		position: relative;
		padding: 0 0 20px 22px;
	}

	.history__entry::before {
		content: '';
		position: absolute;
		top: 5px;
		left: 0;
		width: 10px;
		height: 10px;
		box-sizing: border-box;
		border: 2px solid var(--text-muted);
		border-radius: 50%;
	}

	.history__entry:not(:last-child)::after {
		content: '';
		position: absolute;
		top: 19px;
		bottom: 1px;
		left: 4.5px;
		border-left: 1px solid var(--border-color);
	}

	.history__entry--current::before {
		border-color: var(--color-blue);
		background: var(--color-blue);
	}

	.history__meta {
		display: flex;
		flex-wrap: wrap;
		column-gap: 8px;
		color: var(--text-muted);
		font-size: 13px;
		line-height: 20px;
	}

	.history__title {
		color: var(--text-primary);
		font-weight: 600;
	}

	.history__text {
		margin: 4px 0 0;
		overflow-wrap: anywhere;
		white-space: pre-wrap;
		user-select: text;
	}

	/* Добавленное и убранное различаются не только цветом: подчёркивание и зачёркивание */
	.history__text ins {
		border-radius: 3px;
		background: color-mix(in srgb, var(--color-positive, #2ea043) 18%, transparent);
		text-decoration: underline;
		text-decoration-color: color-mix(in srgb, var(--color-positive, #2ea043) 70%, transparent);
		text-underline-offset: 3px;
	}

	.history__text del {
		border-radius: 3px;
		background: color-mix(in srgb, var(--color-negative, #cd192e) 14%, transparent);
		color: var(--text-muted);
	}

	.history__media {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		margin-top: 8px;
	}

	.history__thumb {
		margin: 0;
		max-width: 100%;
	}

	.history__thumb img,
	.history__thumb video {
		display: block;
		max-width: 100%;
		max-height: 160px;
		border-radius: 8px;
	}

	.history__thumb--add img,
	.history__thumb--add video {
		outline: 2px solid var(--color-positive, #2ea043);
		outline-offset: -2px;
	}

	.history__thumb--del img,
	.history__thumb--del video {
		opacity: 0.45;
	}

	.history__thumb figcaption {
		color: var(--text-muted);
		font-size: 12px;
		line-height: 18px;
	}

	.history__note {
		margin: 0;
		color: var(--text-muted);
		font-size: 13px;
		line-height: 18px;
	}
</style>
