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

import {
	addIgnoredKeyword,
	addIgnoredKeywords,
	addIgnoredTag,
	filterNewsItems,
	filterSettings,
	hideUser,
	isKeywordPresetActive,
	isNotificationHidden,
	KEYWORD_PRESETS,
	matchCommentFilter,
	matchNewsFilter,
	matchPostFilter,
	normalizeTag,
	removeIgnoredKeyword,
	removeIgnoredKeywords,
	removeIgnoredTag,
	unhideUser
} from './filter.svelte';
import { authStorage } from './auth.svelte';
import { currentUser } from '$lib/api/currentUser.svelte';
import type { Comment, Post } from '$lib/api/types';

describe('filter storage', () => {
	beforeEach(() => {
		localStorage.clear();
		authStorage.logout();
		filterSettings.patch({
			tags: [],
			keywords: [],
			users: [],
			mode: 'soft',
			filterPosts: true,
			filterNews: true,
			filterComments: true,
			filterPostRating: false,
			postRatingMinVotes: 5,
			postRatingMode: 'soft',
			filterCommentRating: false,
			commentRatingMinVotes: 5,
			commentRatingMode: 'soft'
		});
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('нормализует теги', () => {
		expect(normalizeTag('#игры')).toBe('игры');
		expect(normalizeTag('###Аниме  ')).toBe('аниме');
		expect(normalizeTag('кино')).toBe('кино');
	});

	it('добавляет и удаляет теги', () => {
		expect(addIgnoredTag('#игры')).toBe(true);
		expect(filterSettings.value.tags).toEqual(['игры']);

		// повторное добавление дубликата
		expect(addIgnoredTag('Игры')).toBe(false);
		expect(filterSettings.value.tags).toEqual(['игры']);

		removeIgnoredTag('игры');
		expect(filterSettings.value.tags).toEqual([]);
	});

	it('добавляет и удаляет ключевые слова', () => {
		expect(addIgnoredKeyword('Спойлер')).toBe(true);
		expect(filterSettings.value.keywords).toEqual(['спойлер']);

		expect(addIgnoredKeyword('спойлер')).toBe(false);

		removeIgnoredKeyword('СПОЙЛЕР');
		expect(filterSettings.value.keywords).toEqual([]);
	});

	it('поддерживает пресеты ключевых слов (GTA 6)', () => {
		const gtaPreset = KEYWORD_PRESETS.find((p) => p.id === 'gta6');
		expect(gtaPreset).toBeDefined();
		expect(gtaPreset?.keywords).toEqual(['gta 6', 'gta vi', 'гта 6', 'gta6', 'gtavi', 'гта6', 'жта6', 'жта 6', 'grand theft auto vi', 'grand theft auto 6']);

		expect(isKeywordPresetActive(gtaPreset!)).toBe(false);

		// Добавляем пресет
		const added = addIgnoredKeywords(gtaPreset!.keywords);
		expect(added).toBe(10);
		expect(filterSettings.value.keywords).toEqual(['gta 6', 'gta vi', 'гта 6', 'gta6', 'gtavi', 'гта6', 'жта6', 'жта 6', 'grand theft auto vi', 'grand theft auto 6']);
		expect(isKeywordPresetActive(gtaPreset!)).toBe(true);

		// Повторное добавление не дублирует слова
		expect(addIgnoredKeywords(gtaPreset!.keywords)).toBe(0);

		// Если удалить хотя бы одно слово, пресет перестаёт быть активным
		removeIgnoredKeyword('гта 6');
		expect(isKeywordPresetActive(gtaPreset!)).toBe(false);

		// Удаление всех слов пресета
		removeIgnoredKeywords(gtaPreset!.keywords);
		expect(filterSettings.value.keywords).toEqual([]);
		expect(isKeywordPresetActive(gtaPreset!)).toBe(false);
	});

	it('фильтрует посты по тегам и подсайтам', () => {
		addIgnoredTag('щитпост');

		const postWithSubsite: Post = {
			id: 1,
			sourceId: 'dtf',
			title: 'Интересный пост',
			blocks: [],
			author: { id: 10, name: 'User' },
			commentsCount: 0,
			createdAt: '',
			subsite: { id: 5, name: 'Щитпост' }
		};

		const match = matchPostFilter(postWithSubsite);
		expect(match).toEqual({ matched: true, kind: 'tag', rule: '#щитпост' });

		const postWithTagInText: Post = {
			id: 2,
			sourceId: 'dtf',
			title: 'Мой пост #щитпост!',
			blocks: [],
			author: { id: 10, name: 'User' },
			commentsCount: 0,
			createdAt: ''
		};

		const match2 = matchPostFilter(postWithTagInText);
		expect(match2).toEqual({ matched: true, kind: 'tag', rule: '#щитпост' });

		const postDifferentTag: Post = {
			id: 3,
			sourceId: 'dtf',
			title: 'Пост про #щитпостинг',
			blocks: [],
			author: { id: 10, name: 'User' },
			commentsCount: 0,
			createdAt: ''
		};
		// Не должно матчить часть другого слова
		expect(matchPostFilter(postDifferentTag)).toBeNull();
	});

	it('фильтрует посты по ключевым словам', () => {
		addIgnoredKeyword('спойлер к фильму');

		const post: Post = {
			id: 1,
			sourceId: 'dtf',
			title: 'Осторожно, СПОЙЛЕР К ФИЛЬМУ внутри',
			blocks: [],
			author: { id: 10, name: 'User' },
			commentsCount: 0,
			createdAt: ''
		};

		const match = matchPostFilter(post);
		expect(match).toEqual({ matched: true, kind: 'keyword', rule: 'спойлер к фильму' });
	});

	it('учитывает флаг filterPosts', () => {
		addIgnoredKeyword('спойлер');
		filterSettings.patch({ filterPosts: false });

		const post: Post = {
			id: 1,
			sourceId: 'dtf',
			title: 'Тут есть спойлер',
			blocks: [],
			author: { id: 10, name: 'User' },
			commentsCount: 0,
			createdAt: ''
		};

		expect(matchPostFilter(post)).toBeNull();
	});

	it('фильтрует комментарии по ключевым словам и тегам', () => {
		addIgnoredKeyword('реклама');
		addIgnoredTag('спам');

		const comment1: Comment = {
			id: 100,
			sourceId: 'dtf',
			postId: 1,
			author: { id: 5, name: 'Bot' },
			content: 'Лучшая Реклама только у нас',
			createdAt: ''
		};

		expect(matchCommentFilter(comment1)).toEqual({ matched: true, kind: 'keyword', rule: 'реклама' });

		const comment2: Comment = {
			id: 101,
			sourceId: 'dtf',
			postId: 1,
			author: { id: 6, name: 'Spammer' },
			content: 'Осторожно #спам!',
			createdAt: ''
		};

		expect(matchCommentFilter(comment2)).toEqual({ matched: true, kind: 'tag', rule: '#спам' });

		// Если выключить фильтр комментариев
		filterSettings.patch({ filterComments: false });
		expect(matchCommentFilter(comment1)).toBeNull();
		expect(matchCommentFilter(comment2)).toBeNull();
	});

	it('пропускает свои комментарии DTF при любых совпадениях с фильтрами', () => {
		const author = { id: 10, name: 'Автор' };
		const comment: Comment = {
			id: 2,
			sourceId: 'dtf',
			postId: 1,
			author,
			content: 'Спойлер #спам',
			createdAt: '',
			likes: { count: 1, dislikes: 5, myVote: 0 }
		};
		vi.spyOn(currentUser, 'value', 'get').mockReturnValue(author);
		filterSettings.patch({ tags: ['спам'], keywords: ['спойлер'], users: [author], filterCommentRating: true });
		expect(matchCommentFilter(comment)?.kind).toBe('user');
		expect(matchCommentFilter(comment, { alwaysFilterHiddenAuthors: false })?.kind).toBe('user');

		authStorage.session = { type: 'Bearer', accessToken: 'test', refreshToken: '', accessExpTimestamp: 0, refreshExpTimestamp: 0 };
		expect(matchCommentFilter(comment)).toBeNull();

		filterSettings.patch({ mode: 'hard', commentRatingMode: 'hard' });
		expect(matchCommentFilter(comment)).toBeNull();
		expect(matchCommentFilter({ ...comment, author: { ...author, id: 11 } })?.kind).toBe('tag');
		expect(matchCommentFilter({ ...comment, sourceId: 'archive' })?.kind).toBe('tag');

		filterSettings.patch({ filterComments: false });
		expect(matchCommentFilter(comment, { alwaysFilterHiddenAuthors: true })).toBeNull();
		authStorage.logout();
		expect(matchCommentFilter(comment)?.kind).toBe('rating');
		expect(matchCommentFilter(comment, { alwaysFilterHiddenAuthors: true })?.kind).toBe('user');
	});

	it('скрытый пользователь прячет свои посты, комментарии и уведомления', () => {
		expect(hideUser(10, 'User')).toBe(true);
		expect(hideUser(10, 'User')).toBe(false);

		const post = { id: 1, sourceId: 'dtf', title: '', blocks: [], author: { id: 10, name: 'User' }, commentsCount: 0, createdAt: '' } as Post;
		const comment = { id: 2, sourceId: 'dtf', postId: 1, author: { id: 10, name: 'User' }, content: 'привет', createdAt: '' } as Comment;
		expect(matchPostFilter(post)).toEqual({ matched: true, kind: 'user', rule: 'User' });
		expect(matchCommentFilter(comment)).toEqual({ matched: true, kind: 'user', rule: 'User' });
		expect(matchPostFilter({ ...post, author: { id: 11, name: 'Other' } })).toBeNull();

		// уведомление пропадает, только если скрыты все, кто его вызвал
		expect(isNotificationHidden({ userIds: [10] })).toBe(true);
		expect(isNotificationHidden({ userIds: [10, 11] })).toBe(false);
		expect(isNotificationHidden({})).toBe(false);

		unhideUser(10);
		expect(matchPostFilter(post)).toBeNull();
	});

	it('прячет посты авторов с чёрной галочкой только по своему переключателю и в общем режиме', () => {
		const post = { id: 1, sourceId: 'dtf', title: '', blocks: [], author: { id: 10, name: 'Shop', checkmark: 'pro' }, commentsCount: 0, createdAt: '' } as Post;
		expect(matchPostFilter(post)).toBeNull();

		filterSettings.patch({ filterProAuthors: true, filterPosts: false });
		expect(matchPostFilter(post)).toEqual({ matched: true, kind: 'pro', rule: 'чёрная галочка' });
		expect(matchPostFilter({ ...post, author: { id: 11, name: 'Staff', checkmark: 'verified' } })).toBeNull();
		expect(matchNewsFilter(post)).toBeNull();
		filterSettings.patch({ filterProAuthors: false });
	});

	it('не читает блоки поста, если активен только фильтр по пользователям', () => {
		hideUser(10, 'User');
		const getBlocks = vi.fn(() => []);
		const post = {
			id: 1,
			sourceId: 'dtf',
			title: 'Обычный пост',
			author: { id: 11, name: 'Other' },
			commentsCount: 0,
			createdAt: ''
		} as unknown as Post;
		Object.defineProperty(post, 'blocks', { get: getBlocks });

		expect(matchPostFilter(post)).toBeNull();
		expect(getBlocks).not.toHaveBeenCalled();
	});

	it('фильтрует редакторские новости по флагу filterNews, режиму скрытия и раскрытым строкам', () => {
		addIgnoredKeyword('спойлер');
		hideUser(10, 'Editor');

		const news1: Post = {
			id: 1,
			sourceId: 'dtf',
			title: 'Новость со спойлером',
			blocks: [],
			author: { id: 11, name: 'Other' },
			commentsCount: 0,
			createdAt: '',
			isEditorial: true
		};
		const news2: Post = {
			id: 2,
			sourceId: 'dtf',
			title: 'Новость скрытого редактора',
			blocks: [],
			author: { id: 10, name: 'Editor' },
			commentsCount: 0,
			createdAt: '',
			isEditorial: true
		};
		const news3: Post = {
			id: 3,
			sourceId: 'dtf',
			title: 'Обычная новость',
			blocks: [],
			author: { id: 11, name: 'Other' },
			commentsCount: 0,
			createdAt: '',
			isEditorial: true
		};

		// filterPosts не влияет на filterNews
		filterSettings.patch({ filterPosts: false, filterNews: true });
		expect(matchNewsFilter(news1)).toEqual({ matched: true, kind: 'keyword', rule: 'спойлер' });
		expect(matchNewsFilter(news2)).toEqual({ matched: true, kind: 'user', rule: 'Editor' });
		expect(matchNewsFilter(news3)).toBeNull();

		// В мягком режиме возвращает плашку до раскрытия и скрывает вручную убранный пост
		const revealed = new Set(['dtf_1']);
		expect(filterNewsItems([news1, news2, news3], { revealed, isHidden: (p) => p.id === 3 })).toEqual([
			{ item: news1, key: 'dtf_1', match: null },
			{ item: news2, key: 'dtf_2', match: { matched: true, kind: 'user', rule: 'Editor' } }
		]);

		// В жёстком режиме вырезает совпавшие новости целиком
		filterSettings.patch({ mode: 'hard' });
		expect(filterNewsItems([news1, news2, news3])).toEqual([
			{ item: news3, key: 'dtf_3', match: null }
		]);

		// Выключенная опция filterNews пропускает все новости
		filterSettings.patch({ filterNews: false });
		expect(matchNewsFilter(news1)).toBeNull();
		expect(filterNewsItems([news1, news2, news3]).map((r) => r.item.id)).toEqual([1, 2, 3]);
	});

	it('фильтрует посты и комментарии по негативному рейтингу, порогам 5/15/50 и приоритету жёсткого режима', () => {
		const makePost = (counters: { id: number; count: number }[], title = 'Пост'): Post => ({
			id: 1,
			sourceId: 'dtf',
			title,
			blocks: [],
			author: { id: 10, name: 'User' },
			commentsCount: 0,
			createdAt: '',
			reactions: { counters, reactionId: 0 }
		});
		const makeComment = (count: number, dislikes: number, content = 'Текст'): Comment => ({
			id: 2,
			sourceId: 'dtf',
			postId: 1,
			author: { id: 10, name: 'User' },
			content,
			createdAt: '',
			likes: { count, dislikes, myVote: 0 }
		});

		// По умолчанию фильтр по рейтингу выключен
		const bad5 = makePost([{ id: 1, count: 2 }, { id: 23, count: 3 }, { id: 4, count: 100 }]);
		const comment15 = makeComment(5, 10);
		expect(matchPostFilter(bad5)).toBeNull();
		expect(matchCommentFilter(comment15)).toBeNull();

		// Включаем для постов (порог 5): нейтральная реакция (id 4) не учитывается в сумме голосов
		filterSettings.patch({ filterPostRating: true, postRatingMinVotes: 5, postRatingMode: 'soft' });
		expect(matchPostFilter(makePost([{ id: 1, count: 1 }, { id: 23, count: 3 }, { id: 4, count: 100 }]))).toBeNull();
		expect(matchPostFilter(makePost([{ id: 1, count: 3 }, { id: 23, count: 3 }]))).toBeNull();
		expect(matchPostFilter(bad5)).toEqual({ matched: true, kind: 'rating', rule: 'негативный рейтинг', mode: 'soft' });
		// Настройки постов не влияют на комментарии
		expect(matchCommentFilter(comment15)).toBeNull();

		// Проверяем пороги 15 и 50 на комментариях независимо от постов
		filterSettings.patch({ filterPostRating: false, filterCommentRating: true, commentRatingMinVotes: 15, commentRatingMode: 'hard' });
		expect(matchPostFilter(bad5)).toBeNull();
		expect(matchCommentFilter(makeComment(5, 9))).toBeNull();
		expect(matchCommentFilter(comment15)).toEqual({ matched: true, kind: 'rating', rule: 'негативный рейтинг', mode: 'hard' });

		filterSettings.patch({ commentRatingMinVotes: 50 });
		expect(matchCommentFilter(makeComment(20, 29))).toBeNull();
		expect(matchCommentFilter(makeComment(20, 30))).toEqual({ matched: true, kind: 'rating', rule: 'негативный рейтинг', mode: 'hard' });

		// При совпадении двух фильтров приоритет у жёсткого режима
		addIgnoredKeyword('спойлер');
		const bothPost = makePost([{ id: 1, count: 2 }, { id: 23, count: 3 }], 'Тут спойлер');
		filterSettings.patch({ filterPosts: true, mode: 'soft', filterPostRating: true, postRatingMinVotes: 5, postRatingMode: 'hard' });
		expect(matchPostFilter(bothPost)).toEqual({ matched: true, kind: 'rating', rule: 'негативный рейтинг', mode: 'hard' });

		filterSettings.patch({ mode: 'hard', postRatingMode: 'soft' });
		expect(matchPostFilter(bothPost)).toEqual({ matched: true, kind: 'keyword', rule: 'спойлер' });
	});
});
