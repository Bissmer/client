import { describe, expect, it } from 'vitest';
import type { Comment } from '../types';
import { diffWords } from '$lib/textDiff';
import { applyLatestVersions, buildCommentVersions, isCommentModified } from './comment-history';
import { applyResponseMapping } from './response-mapping';
import { isValidEndpointMapping, type EndpointMapping } from './types';

const comment = (patch: Partial<Comment> = {}): Comment => ({
	id: 7,
	sourceId: 'dtf',
	postId: 1,
	author: { id: 1, name: 'Автор' },
	content: 'три',
	createdAt: '2026-11-11T10:00:00.000Z',
	lastModificationDate: Date.parse('2026-11-11T10:05:00.000Z') / 1000,
	...patch
});
const at = (minute: number) => `2026-11-11T10:0${minute}:00.000Z`;
const uuid = '8d516466-ea43-5a2f-9ec8-e979b191af41';

describe('buildCommentVersions', () => {
	it('сортирует правки и помечает совпавшую с DTF последнюю как текущую, не дублируя её', () => {
		const versions = buildCommentVersions(comment(), { content: 'раз' }, [
			{ date: at(5), content: 'три\r\n' },
			{ date: at(2), content: 'два' }
		]);
		expect(versions.map((v) => v.content)).toEqual(['раз', 'два', 'три\r\n']);
		expect(versions[0]).toMatchObject({ original: true, date: at(0) });
		expect(versions.map((v) => !!v.current)).toEqual([false, false, true]);
	});

	it('добавляет текущую версию, если архив отстал', () => {
		const versions = buildCommentVersions(comment(), { content: 'раз' }, []);
		expect(versions).toHaveLength(2);
		expect(versions[1]).toMatchObject({ content: 'три', current: true, date: at(5) });
	});

	it('не берёт текст заглушки удалённого комментария', () => {
		const versions = buildCommentVersions(comment({ content: '', isRemoved: true }), { content: 'раз' }, [{ date: at(2), content: 'два' }]);
		expect(versions.map((v) => v.content)).toEqual(['раз', 'два']);
		expect(versions.some((v) => v.current)).toBe(false);
	});

	it('без записей архива истории нет, чужие и битые записи отбрасываются', () => {
		expect(buildCommentVersions(comment(), undefined, [])).toEqual([]);
		expect(buildCommentVersions(comment(), {}, [{ id: 8, content: 'чужая' }])).toEqual([]);
	});

	it('различает версии по вложениям и чистит чужие ссылки', () => {
		const media = [{ type: 'image', data: { uuid } }, { type: 'image', data: { uuid: 'https://evil.example/x.png' } }];
		const versions = buildCommentVersions(comment(), { content: 'три' }, [{ date: at(2), content: 'три', media: media as Comment['media'] }]);
		expect(versions.map((v) => v.media.length)).toEqual([0, 1, 0]);
	});

	it('считает изменённым только комментарий с поздней датой изменения', () => {
		expect(isCommentModified(comment())).toBe(true);
		expect(isCommentModified(comment({ lastModificationDate: Date.parse(at(0)) / 1000 }))).toBe(false);
		expect(isCommentModified(comment({ lastModificationDate: undefined }))).toBe(false);
	});
});

describe('последние версии для восстановления', () => {
	const mapping: EndpointMapping = {
		items: 'data',
		keyedBy: 'commentId',
		last: 'edits',
		fields: { id: { from: 'commentId', as: 'number' }, content: { from: 'data.text' } }
	};

	it('берёт последнюю правку каждого комментария из объекта по id', () => {
		const response = {
			data: {
				'7': { edits: [{ data: { text: 'два' } }, { data: { text: 'три' } }] },
				'8': { edits: [] },
				чужой: { edits: [{ data: { text: 'без id' } }] }
			}
		};
		expect(applyResponseMapping(response, mapping)).toEqual({ items: [{ id: 7, content: 'три' }] });
		expect(applyResponseMapping({ data: {} }, mapping)).toEqual({ items: [] });
	});

	it('не пускает опасные имена полей', () => {
		expect(isValidEndpointMapping(mapping)).toBe(true);
		expect(isValidEndpointMapping({ ...mapping, keyedBy: '__proto__' })).toBe(false);
		expect(isValidEndpointMapping({ ...mapping, keyedBy: 'data.id' })).toBe(false);
		expect(isValidEndpointMapping({ ...mapping, last: 'edits.constructor' })).toBe(false);
	});

	it('меняет текст и вложения, оставляя автора; пустую и лишнюю правку пропускает', () => {
		const patches = [
			{ id: 7, sourceId: 'a', authorId: 1, content: 'раз', media: [] },
			{ id: 8, sourceId: 'a', content: 'было' }
		];
		const result = applyLatestVersions(patches, [
			{ id: 7, sourceId: 'a', content: 'три' },
			{ id: 8, sourceId: 'a', content: '' },
			{ id: 9, sourceId: 'a', content: 'лишняя' }
		]);
		expect(result).toHaveLength(2);
		expect(result[0]).toMatchObject({ authorId: 1, content: 'три' });
		expect(result[1].content).toBe('было');
	});
});

describe('diffWords', () => {
	const sides = (before: string, after: string) => {
		const parts = diffWords(before, after);
		return {
			before: parts.filter((p) => p.type !== 'add').map((p) => p.text).join(''),
			after: parts.filter((p) => p.type !== 'del').map((p) => p.text).join(''),
			parts
		};
	};

	it('сохраняет оба текста и выделяет заменённые фразы целиком', () => {
		const result = sides('Игра очень крутая, берите', 'Игра просто отличная, берите смело');
		expect(result.before).toBe('Игра очень крутая, берите');
		expect(result.after).toBe('Игра просто отличная, берите смело');
		expect(result.parts).toContainEqual({ type: 'del', text: 'очень крутая' });
		expect(result.parts).toContainEqual({ type: 'add', text: 'просто отличная' });
	});

	it('полную переписку показывает заменой целиком', () => {
		expect(diffWords('Спасибо', 'Игра супер, не думайте')).toEqual([
			{ type: 'del', text: 'Спасибо' },
			{ type: 'same', text: '\n' },
			{ type: 'add', text: 'Игра супер, не думайте' }
		]);
		expect(diffWords('', 'новое')).toEqual([{ type: 'add', text: 'новое' }]);
	});
});
