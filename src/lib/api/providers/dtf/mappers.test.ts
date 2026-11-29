import { describe, it, expect } from 'vitest';
import { REDTF_WATERMARK } from '$lib/watermark';
import { mapAvatarUrl, mapBadges, mapUser, mapComment, mapCurrentUser, mapDonationAccount, mapEntryToPost, mapIgnoredSubsite, mapLikes, mapLiveComment, mapMentionUser, mapNotification, mapProfile, mapQuizResult, mapSearchSnippet, parseNotificationHtml } from './mappers';

describe('mapQuizResult', () => {
	it('неизвестный hash приходит пустым массивом — это пустой опрос', () => {
		expect(mapQuizResult({ items: [], userVoted: null })).toEqual({ items: {}, userVoted: null });
	});

	it('оставляет результаты и выбор пользователя', () => {
		const items = { o1: { count: 3, total: 4, percentage: 75, isWinner: true } };
		expect(mapQuizResult({ items, userVoted: 'o1' })).toEqual({ items, userVoted: 'o1' });
	});
});

describe('mapLikes', () => {
	it('нет данных — нет лайков', () => {
		expect(mapLikes(undefined)).toBeUndefined();
	});

	it('в постах голос приходит числом, в комментариях boolean', () => {
		expect(mapLikes({ counterLikes: 5, isLiked: -1 })?.myVote).toBe(-1);
		expect(mapLikes({ counterLikes: 5, isLiked: true })?.myVote).toBe(1);
		expect(mapLikes({ counterLikes: 5, isLiked: false })?.myVote).toBe(0);
		expect(mapLikes({ counterLikes: 5 })?.myVote).toBe(0);
	});
});

describe('mapAvatarUrl', () => {
	it('берёт готовый url или собирает адрес по uuid', () => {
		expect(mapAvatarUrl({ avatar: { url: 'https://x/a.png' } })).toBe('https://x/a.png');
		expect(mapAvatarUrl({ avatar: { data: { uuid: 'abc' } } }, '80x80')).toContain('/abc/-/scale_crop/80x80/');
		expect(mapAvatarUrl({ avatar: { type: 'image', data: { uuid: 'anim', type: 'gif', duration: 2 } } })).toBe(
			'https://leonardo.osnova.io/anim/-/scale_crop/64x64/-/format/webp/#video'
		);
		expect(mapAvatarUrl({})).toBeUndefined();
	});
});

describe('mapProfile', () => {
	it('помечает анимированную аватарку и обложку и добавляет video в avatarMedia', () => {
		const profile = mapProfile({
			id: 1,
			name: 'User',
			avatar: { type: 'image', data: { uuid: 'av-1', width: 200, height: 200, type: 'gif', isVideo: true } },
			cover: { type: 'image', data: { uuid: 'cov-1', type: 'gif', duration: 5 } }
		});
		expect(profile.avatarUrl).toBe('https://leonardo.osnova.io/av-1/-/scale_crop/200x200/-/format/webp/#video');
		expect(profile.avatarMedia).toEqual({ uuid: 'av-1', width: 200, height: 200, video: true, type: 'gif' });
		expect(profile.coverUrl).toBe('https://leonardo.osnova.io/cov-1/-/preview/1920/-/format/webp/#video');
	});

	it('определяет, является ли профиль темой (сообществом)', () => {
		expect(mapProfile({ id: 1, type: 1 }).isCommunity).toBe(false);
		expect(mapProfile({ id: 2, type: 2 }).isCommunity).toBe(true);
	});
});

describe('бейджи Плюса', () => {
	it('галочка: показанный значок из badge важнее флагов, без badge берётся флаг', () => {
		expect(mapUser({ id: 1, badge: 'verified', isPlus: true }).checkmark).toBe('verified');
		expect(mapUser({ id: 1, badge: null, isVerified: true }).checkmark).toBe('verified');
		expect(mapUser({ id: 1, badge: 'plus', isVerified: true }).checkmark).toBeUndefined();
		expect(mapUser({ id: 1 }).checkmark).toBeUndefined();
		expect(mapProfile({ id: 1, badge: 'verified' }).checkmark).toBe('verified');
		expect(mapUser({ id: 1, badge: 'pro' }).checkmark).toBe('pro');
		expect(mapUser({ id: 1, isPro: true }).checkmark).toBe('pro');
	});

	it('автор: badgeId приходит строкой или null', () => {
		expect(mapUser({ id: 1, isPlus: true, badgeId: 'b1' })).toMatchObject({ isPlus: true, badgeId: 'b1' });
		expect(mapUser({ id: 1, badgeId: null }).badgeId).toBeUndefined();
	});

	it('каталог: берёт статичную картинку и пропускает записи без неё', () => {
		const badges = mapBadges([
			{ id: 'a', type: 'plus', staticUuid: 'u1', animatedUuid: null },
			{ id: 'b', type: 'plus', staticUuid: null },
			{ id: 'c', type: 'unknown', staticUuid: 'u3' }
		]);

		expect(badges).toHaveLength(1);
		expect(badges[0]).toMatchObject({ id: 'a', type: 'plus' });
		expect(badges[0].url).toContain('/u1/');
		expect(mapBadges(undefined)).toEqual([]);
	});
});

describe('mapEntryToPost', () => {
	it('подставляет значения по умолчанию для пустой записи', () => {
		const post = mapEntryToPost({ id: 7 });

		expect(post).toMatchObject({ id: 7, sourceId: 'dtf', title: '', commentsCount: 0, blocks: [] });
		expect(post.author.name).toBe('Аноним');
		expect(post.unreadCommentsCount).toBeUndefined();
	});

	it('оставляет заголовок пустым, если он не указан', () => {
		expect(mapEntryToPost({ id: 1, title: '' }).title).toBe('');
		expect(mapEntryToPost({ id: 2, title: '   ' }).title).toBe('');
		expect(mapEntryToPost({ id: 3, title: undefined }).title).toBe('');
		expect(mapEntryToPost({ id: 4, title: 'Нормальный заголовок' }).title).toBe('Нормальный заголовок');
	});

	it('считает непрочитанные комментарии', () => {
		const post = mapEntryToPost({ id: 1, counters: { comments: 10 }, commentsSeenCount: { count: 4 } });

		expect(post.commentsCount).toBe(10);
		expect(post.unreadCommentsCount).toBe(6);
	});

	it('мапит заблокированный редактор комментариев (форма из blocked_comments_editor.har)', () => {
		const commentEditor = { enabled: false, who: null, text: 'Комментирование доступно только подписчикам блога автора', until: null, reason: null, type: 'only_subscribers' };

		expect(mapEntryToPost({ id: 1, commentEditor }).commentEditor).toEqual({ enabled: false, text: commentEditor.text });
	});

	it('разрешённый или отсутствующий редактор — комментировать можно', () => {
		expect(mapEntryToPost({ id: 1, commentEditor: { enabled: true } }).commentEditor).toBeUndefined();
		expect(mapEntryToPost({ id: 1 }).commentEditor).toBeUndefined();
	});

	it('отключённые на уровне записи комментарии: commentsDisabled только при isCommentsEnabled === false', () => {
		expect(mapEntryToPost({ id: 57431, isCommentsEnabled: false }).commentsDisabled).toBe(true);
		expect(mapEntryToPost({ id: 1, isCommentsEnabled: true }).commentsDisabled).toBeUndefined();
		expect(mapEntryToPost({ id: 1 }).commentsDisabled).toBeUndefined();
	});

	it('материал редакции: isEditorial только когда true', () => {
		expect(mapEntryToPost({ id: 1, isEditorial: true }).isEditorial).toBe(true);
		expect(mapEntryToPost({ id: 1, isEditorial: false }).isEditorial).toBeUndefined();
	});

	it('запись 18+: isBlur только когда true', () => {
		expect(mapEntryToPost({ id: 1, isBlur: true }).isBlur).toBe(true);
		expect(mapEntryToPost({ id: 1, isBlur: false }).isBlur).toBeUndefined();
		const repost = (isBlur: boolean) => mapEntryToPost({ id: 1, repostId: 2, repostData: { data: { original_id: 2, isBlur } } });
		expect(repost(true).repost?.original?.isBlur).toBe(true);
		expect(repost(false).repost?.original?.isBlur).toBeUndefined();
	});

	it('материал дополняется: isStillUpdating только когда true', () => {
		expect(mapEntryToPost({ id: 1, isStillUpdating: true }).isStillUpdating).toBe(true);
		expect(mapEntryToPost({ id: 1, isStillUpdating: false }).isStillUpdating).toBeUndefined();
	});

	it('плашка редакции: заголовок по умолчанию, пустой текст — нет плашки', () => {
		expect(mapEntryToPost({ id: 1, warningFromEditor: 'Текст', warningFromEditorTitle: 'Обновление' }).warning).toEqual({ title: 'Обновление', text: 'Текст' });
		expect(mapEntryToPost({ id: 1, warningFromEditor: 'Текст', warningFromEditorTitle: null }).warning).toEqual({ title: 'От редакции', text: 'Текст' });
		expect(mapEntryToPost({ id: 1, warningFromEditor: null, warningFromEditorTitle: 'Обновление' }).warning).toBeUndefined();
	});

	it('репост: исходная запись из repostData, недоступная — только id', () => {
		const embed = { original_id: 55, title: 'Оригинал', author: { id: 3, name: 'Автор' }, blocks: [{ type: 'text' }] };
		const repost = mapEntryToPost({ id: 1, repostId: 55, repostData: { type: 'osnovaEmbed', data: embed }, counters: { reposts: 2 } });

		expect(repost.repost?.id).toBe(55);
		expect(repost.repost?.original).toMatchObject({ id: 55, title: 'Оригинал', author: { name: 'Автор' } });
		expect(repost.repostsCount).toBe(2);

		const hidden = mapEntryToPost({ id: 2, repostId: 55, repostData: { data: { original_id: 55, isNotAvailable: true } } });
		expect(hidden.repost).toEqual({ id: 55, original: undefined });
		expect(mapEntryToPost({ id: 3, repostId: null, repostData: null }).repost).toBeUndefined();
	});

	it('черновик: только неопубликованная запись, не удалённая по просьбе автора', () => {
		expect(mapEntryToPost({ id: 1, isPublished: false }).isDraft).toBe(true);
		expect(mapEntryToPost({ id: 2, isPublished: false, isRemovedByUserRequest: true }).isDraft).toBeUndefined();
		expect(mapEntryToPost({ id: 3, isPublished: true }).isDraft).toBeUndefined();
	});
});

describe('mapComment', () => {
	it('превращает ответ в Comment и оставляет postId', () => {
		const comment = mapComment({ id: 3, text: 'привет', date: 1700000000, author: { id: 2, name: 'Ник' } }, 99);

		expect(comment).toMatchObject({ id: 3, sourceId: 'dtf', postId: 99, content: 'привет' });
		expect(comment.createdAt).toBe(new Date(1700000000 * 1000).toISOString());
		expect(comment.media).toBeUndefined();
	});

	it('отдаёт link и video как есть, чтобы правка комментария не стёрла вложение', () => {
		const media = [
			{ type: 'link', data: { url: 'https://habr.com/', title: 'Хабр', image: null, v: 1 } },
			{ type: 'video', data: { width: 800, height: 450, time: 31, external_service: { name: 'youtube', id: 'abc' } } }
		];

		expect(mapComment({ id: 3, media }, 99).media).toEqual(media);
	});

	it('берёт закладку и заголовок поста из списка комментариев профиля', () => {
		const comment = mapComment({ id: 3, isFavorited: true, entry: { id: 8, title: 'Пост' } }, 8);

		expect(comment).toMatchObject({ isFavorited: true, postTitle: 'Пост' });
	});

	it('распознаёт невидимый водяной знак reDTF и очищает текст', () => {
		const rawText = 'Привет из reDTF' + REDTF_WATERMARK;
		const comment = mapComment({ id: 10, text: rawText }, 1);

		expect(comment.isRedtf).toBe(true);
		expect(comment.content).toBe('Привет из reDTF');
	});

	it('сохраняет deviceSource из ответа API (например, android-app, ios-app)', () => {
		const comment = mapComment({ id: 11, text: 'тест', source: 'android-app' }, 1);
		expect(comment.deviceSource).toBe('android-app');
	});

	it('мапит валидный lastModificationDate и игнорирует некорректные значения', () => {
		expect(mapComment({ id: 12, text: 'a', lastModificationDate: 1700000123 }, 1).lastModificationDate).toBe(1700000123);
		expect(mapComment({ id: 13, text: 'b', lastModificationDate: null }, 1).lastModificationDate).toBeUndefined();
		expect(mapComment({ id: 14, text: 'c', lastModificationDate: Number.NaN }, 1).lastModificationDate).toBeUndefined();
	});

	it('сохраняет media с isVideo, has_audio и duration для гифок и видео в комментариях', () => {
		const comment = mapComment({
			id: 12,
			media: [{ type: 'image', data: { uuid: 'u-1', type: 'gif', isVideo: true, has_audio: true, duration: 7.6 } }]
		}, 1);

		expect(comment.media?.[0]).toMatchObject({
			type: 'image',
			data: { uuid: 'u-1', type: 'gif', isVideo: true, has_audio: true, duration: 7.6 }
		});
	});

	it('замороженный автор и бан помечают заглушку; заморозка не считается модерацией', () => {
		const frozen = mapComment({ id: 1, text: 'Комментарий недоступен', author: { id: 20, isFrozen: true } }, 1);
		expect(frozen.author.isFrozen).toBe(true);
		expect(frozen.removedByModerator).toBeUndefined();

		const banned = mapComment({ id: 2, text: '', isHiddenByBan: true }, 1);
		expect(banned.isHiddenByBan).toBe(true);
		expect(banned.removedByModerator).toBe(true);

		const live = mapComment({ id: 3, text: 'Комментарий недоступен', author: { id: 10, isFrozen: false } }, 1);
		expect(live.author.isFrozen).toBeUndefined();
		expect(live.isHiddenByBan).toBeUndefined();
	});
});

describe('mapNotification', () => {
	it('прочитано только со статусом 2 (0 — новое, 1 — увидено), аватар берётся у первого пользователя', () => {
		const unread = mapNotification({ id: 1, status: 0, text: 'Ответили', date: 1700000000, users: [{ avatar_url: 'https://x/a.png' }] });

		expect(unread).toMatchObject({ id: 1, isRead: false, text: 'Ответили', avatarUrl: 'https://x/a.png' });
		expect(mapNotification({ id: 2, status: 1 }).isRead).toBe(false);
		expect(mapNotification({ id: 3, status: 2 }).isRead).toBe(true);
	});

	it('обрезает аватар первого пользователя через scale_crop при наличии uuid', () => {
		const notification = mapNotification({
			id: 3,
			text: 'Ответили',
			users: [{ avatar: { data: { uuid: 'notif-avatar-uuid' } } }]
		});

		expect(notification.avatarUrl).toContain('/notif-avatar-uuid/-/scale_crop/64x64/');
	});
});

describe('mapCurrentUser', () => {
	it('оставляет био как есть', () => {
		expect(mapCurrentUser({ id: 1, name: 'Ник', description: 'о себе' })).toMatchObject({ id: 1, name: 'Ник', description: 'о себе' });
		expect(mapCurrentUser({ id: 1 }).name).toBe('Аноним');
	});

	it('берёт обложку и счётчики из того же объекта, что и профиль', () => {
		const me = mapCurrentUser({ id: 1, rating: 42, counters: { subscribers: 3, subscriptions: 5 }, coverY: 30, cover: { data: { uuid: 'cov' } } });
		expect(me).toMatchObject({ rating: 42, subscribersCount: 3, subscriptionsCount: 5, coverY: 30 });
		expect(me.coverUrl).toContain('/cov/');
	});
});

describe('mapDonationAccount', () => {
	it('берёт баланс без телефона, пустой массив значит «донаты не подключены»', () => {
		expect(mapDonationAccount({ phoneNumber: '+70000000000', isConfirmed: true, isFrozen: false, balance: 150 })).toEqual({ balance: 150, isConfirmed: true });
		expect(mapDonationAccount([])).toBeNull();
	});
});

describe('parseNotificationHtml', () => {
	it('оставляет текст, выделение и ссылки только https', () => {
		const parts = parseNotificationHtml('<a href="https://dtf.ru/id1"><b>Ник &amp; Ко</b></a> ответил на <a href="javascript:x">пост</a>');

		expect(parts).toEqual([
			{ text: 'Ник & Ко', bold: true, href: 'https://dtf.ru/id1' },
			{ text: ' ответил на ', bold: undefined, href: undefined },
			{ text: 'пост', bold: undefined, href: undefined }
		]);
	});

	it('без html берётся простой текст', () => {
		expect(mapNotification({ id: 1, text: 'Ответили' }).parts).toEqual([{ text: 'Ответили' }]);
	});
});

describe('mapIgnoredSubsite', () => {
	it('отличает тему от пользователя по type', () => {
		expect(mapIgnoredSubsite({ id: 1, name: 'Кино', type: 2, avatar: { data: { uuid: 'abc' } } })).toMatchObject({ id: 1, isCommunity: true });
		expect(mapIgnoredSubsite({ id: 2, type: 1 })).toMatchObject({ name: 'Аноним', isCommunity: false });
	});
});

describe('mapSearchSnippet', () => {
	it('убирает из начала фрагмента заголовок записи вместе с его выделением', () => {
		expect(mapSearchSnippet('<mark>Xbox</mark> представила контроллер Nano<mark>Xbox</mark> анонсировала геймпад', 'Xbox представила контроллер Nano')).toBe(
			'<mark>Xbox</mark> анонсировала геймпад'
		);
		expect(mapSearchSnippet('Ник &amp; Ко: итогиТекст про <mark>итоги</mark>', 'Ник & Ко: итоги')).toBe('Текст про <mark>итоги</mark>');
	});

	it('фрагмент без заголовка в начале и запись без заголовка остаются как есть', () => {
		expect(mapSearchSnippet('Совсем другой <mark>текст</mark>', 'Заголовок')).toBe('Совсем другой <mark>текст</mark>');
		expect(mapSearchSnippet('Текст <mark>без</mark> заголовка', '')).toBe('Текст <mark>без</mark> заголовка');
	});

	it('если кроме заголовка ничего нет, фрагмента нет', () => {
		expect(mapSearchSnippet('<mark>Заголовок</mark>', 'Заголовок')).toBeUndefined();
		expect(mapSearchSnippet(undefined, 'Заголовок')).toBeUndefined();
	});
});

describe('mapNotification', () => {
	it('запоминает, кто вызвал уведомление', () => {
		expect(mapNotification({ id: 1, users: [{ id: 10 }, { id: 11 }] }).userIds).toEqual([10, 11]);
		expect(mapNotification({ id: 2 }).userIds).toBeUndefined();
	});
});

describe('mapMentionUser', () => {
	it('маппит пользователя из /users/mentions включая nullable nickname', () => {
		expect(
			mapMentionUser({
				id: 3182655,
				name: 'Евгеник',
				nickname: 'vinki',
				avatar: { type: 'image', data: { uuid: 'u1' } }
			})
		).toEqual({
			id: 3182655,
			name: 'Евгеник',
			nickname: 'vinki',
			avatarUrl: 'https://leonardo.osnova.io/u1/-/scale_crop/64x64/-/format/webp/'
		});
		expect(mapMentionUser({ id: 201006, name: 'Вадим', nickname: null })).toEqual({
			id: 201006,
			name: 'Вадим',
			nickname: undefined,
			avatarUrl: undefined
		});
	});
});

describe('mapLiveComment', () => {
	it('преобразует плоский комментарий из /live в LiveComment с автором из user.id, миниатюрой и очисткой водяного знака', () => {
		const item = mapLiveComment({
			comment_id: 70256619,
			subsite_id: 68055,
			user_id: 106507,
			hash: 'h-1',
			date: 1795644670,
			text: 'Привет' + REDTF_WATERMARK,
			media: [{ type: 'movie', data: { uuid: 'm-1' } }],
			donation: 500,
			user: { id: 106670, name: 'Автор', avatar: 'av-1', isVerified: true },
			content: { id: 5436215, title: 'Заголовок' }
		});
		expect(item).toMatchObject({
			hash: 'h-1',
			date: 1795644670_000,
			commentId: 70256619,
			postId: 5436215,
			postTitle: 'Заголовок',
			subsiteId: 68055,
			text: 'Привет',
			donate: 500,
			user: { id: 106670, name: 'Автор', isVerified: true }
		});
		expect(item?.user.avatarUrl).toContain('/av-1/-/scale_crop/64x64/');
		expect(item?.media?.[0]).toEqual({
			type: 'movie',
			value: 'https://leonardo.osnova.io/m-1/-/scale_crop/68x68/-/format/jpg/'
		});
		expect(mapLiveComment({ comment_id: 0, content: { id: 1 } })).toBeNull();
	});
});
