import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
	const data: Record<string, string> = {};
	Object.defineProperty(globalThis, 'localStorage', {
		value: {
			getItem: (key: string) => data[key] ?? null,
			setItem: (key: string, value: string) => {
				data[key] = String(value);
			},
			removeItem: (key: string) => {
				delete data[key];
			},
			clear: () => {
				for (const key in data) delete data[key];
			}
		},
		writable: true
	});
});

import {
	COMMENT_DRAFTS_LIMIT,
	COMMENT_DRAFT_TTL_MS,
	commentDraftKey,
	createDraftWriter,
	loadCommentDraft,
	saveCommentDraft
} from './commentDrafts.svelte';

const post = commentDraftKey('dtf', 42);
const reply = commentDraftKey('dtf', 42, 'dtf_10');

describe('commentDrafts', () => {
	beforeEach(() => {
		localStorage.clear();
		vi.useFakeTimers();
		vi.setSystemTime(1_000_000_000);
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it('хранит отдельный черновик для комментария к посту и для каждого ответа', () => {
		saveCommentDraft(post, 'К посту', 1000);
		saveCommentDraft(reply, 'Ответ', 1000);

		expect(loadCommentDraft(post, 1000)).toBe('К посту');
		expect(loadCommentDraft(reply, 1000)).toBe('Ответ');
		expect(loadCommentDraft(commentDraftKey('dtf', 43), 1000)).toBe('');

		saveCommentDraft(reply, '   \n', 1000);
		expect(loadCommentDraft(reply, 1000)).toBe('');
		expect(loadCommentDraft(post, 1000)).toBe('К посту');
	});

	it('забывает черновик ровно через 24 часа после правки', () => {
		saveCommentDraft(post, 'Черновик', 10_000);

		expect(loadCommentDraft(post, 10_000 + COMMENT_DRAFT_TTL_MS - 1)).toBe('Черновик');
		expect(loadCommentDraft(post, 10_000 + COMMENT_DRAFT_TTL_MS)).toBe('');
	});

	it('при записи убирает протухшее и вытесняет самые старые сверх лимита', () => {
		saveCommentDraft('old', 'Старый', 0);
		for (let i = 0; i < COMMENT_DRAFTS_LIMIT + 5; i++) saveCommentDraft(`k${i}`, `Текст ${i}`, COMMENT_DRAFT_TTL_MS + i);

		const now = COMMENT_DRAFT_TTL_MS + COMMENT_DRAFTS_LIMIT + 5;
		expect(loadCommentDraft('old', now)).toBe('');
		expect(loadCommentDraft('k4', now)).toBe('');
		expect(loadCommentDraft('k5', now)).toBe('Текст 5');
	});

	it('писатель сохраняет последний текст после паузы, по flush и стирает по drop', () => {
		const writer = createDraftWriter(300);

		writer.write(post, 'При');
		writer.write(post, 'Привет');
		expect(loadCommentDraft(post)).toBe('');
		vi.advanceTimersByTime(300);
		expect(loadCommentDraft(post)).toBe('Привет');

		writer.write(reply, 'Не успел таймер');
		writer.flush();
		expect(loadCommentDraft(reply)).toBe('Не успел таймер');

		writer.write(reply, 'Отправляется');
		writer.drop(reply);
		vi.advanceTimersByTime(300);
		expect(loadCommentDraft(reply)).toBe('');
		expect(loadCommentDraft(post)).toBe('Привет');
	});
});
