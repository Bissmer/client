import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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

const addComment = vi.hoisted(() => vi.fn());
vi.mock('$lib/api/index.svelte', () => ({ api: { addComment, editComment: vi.fn(), createDonation: vi.fn() } }));

import { loadCommentDraft, commentDraftKey } from '$lib/storage/commentDrafts.svelte';
import type { Comment } from '$lib/api/types';
import { CommentEditorState } from './commentEditorState.svelte';

const logic = {
	sourceId: 'dtf',
	postId: 0,
	allCommentsMap: new Map(),
	addComment: vi.fn(),
	updateComment: vi.fn()
};

function make(onSent = vi.fn()) {
	return new CommentEditorState({
		logic: logic as never,
		blocked: () => false,
		ensureLogin: () => true,
		keyOf: (c: Comment) => `dtf_${c.id}`,
		onSent
	});
}

describe('CommentEditorState', () => {
	beforeEach(() => {
		vi.useFakeTimers();
		// Черновики держатся в памяти модуля: у каждого теста свой пост
		logic.postId++;
		addComment.mockReset();
	});
	afterEach(() => vi.useRealTimers());

	it('у каждого места ввода свой черновик, и он переживает перемещение редактора', () => {
		const composer = make();
		composer.draft = 'под постом';
		composer.moveTo('dtf_1');
		expect(composer.draft).toBe('');
		composer.draft = 'ответ';
		composer.moveTo(null);

		expect(composer.draft).toBe('под постом');
		expect(loadCommentDraft(commentDraftKey('dtf', logic.postId, 'dtf_1'))).toBe('ответ');
	});

	it('правка черновика не сохраняет, а выход из неё очищает редактор', () => {
		const composer = make();
		composer.edit('dtf_2', 'старый текст');
		composer.draft = 'новый текст';
		composer.moveTo(null);

		expect(loadCommentDraft(commentDraftKey('dtf', logic.postId, 'dtf_2'))).toBe('');
		expect(composer.draft).toBe('');
		expect(composer.editMode).toBe(false);
	});

	it('цитата встаёт после набранного: из комментария — в ответ на него, из поста — под пост', () => {
		const composer = make();
		composer.quote(null, 'Первый абзац\n\n  Второй ');
		expect(composer.draft).toBe('> Первый абзац\n> Второй\n');

		composer.quote('dtf_1', 'раз');
		composer.draft += 'ответ';
		composer.quote('dtf_1', 'два');
		expect(composer.replyTo).toBe('dtf_1');
		expect(composer.draft).toBe('> раз\nответ\n\n> два\n');
	});

	it('цитата не бросает начатую правку', () => {
		const composer = make();
		composer.edit('dtf_2', 'мой текст');
		composer.quote('dtf_1', 'чужой');
		expect(composer.editMode).toBe(true);
		expect(composer.replyTo).toBe('dtf_2');
		expect(composer.draft).toBe('мой текст\n\n> чужой\n');
	});

	it('отмена удаляет сохранённый черновик', () => {
		const composer = make();
		composer.draft = 'набрано';
		composer.cancel();

		expect(composer.draft).toBe('');
		expect(loadCommentDraft(commentDraftKey('dtf', logic.postId))).toBe('');
	});

	it('отправка сбрасывает редактор и сообщает ключ нового комментария', async () => {
		const onSent = vi.fn();
		const composer = make(onSent);
		addComment.mockResolvedValue({ id: 42 });
		composer.draft = 'привет';
		await composer.submit();

		expect(addComment).toHaveBeenCalledWith(logic.postId, 'привет', undefined, []);
		expect(onSent).toHaveBeenCalledWith('dtf_42');
		expect(composer.draft).toBe('');
		expect(loadCommentDraft(commentDraftKey('dtf', logic.postId))).toBe('');
	});

	it('ошибка отправки оставляет текст и показывает причину', async () => {
		const composer = make();
		addComment.mockRejectedValue(new Error('Нельзя'));
		composer.draft = 'привет';
		await composer.submit();

		expect(composer.sendError).toBe('Нельзя');
		expect(composer.draft).toBe('привет');
		expect(composer.sending).toBe(false);
	});
});
