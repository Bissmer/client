import type { CommentTreeItem, CurrentUser, Post } from '$lib/api/types';
import { getLeonardoUrl } from '$lib/api/utils';
import type { Remark } from '$lib/storage/remarks.svelte';

/** Автор ответа в образце и его заметка: у DTF id не бывает отрицательным, с настоящими заметками не пересечётся */
export const SAMPLE_REMARK_USER = -2;
export const SAMPLE_REMARK: Remark = { text: 'знает толк в патчах', color: 'green', name: '', updatedAt: '' };

/*
 * Образец ветки для визуального редактора комментариев: комментарий из reDTF и ответ из приложения DTF,
 * чтобы были видны оба вида бейджей клиента, закреп, Плюс с видео-аватаркой, заметка и линия ветки. Отрицательные id с настоящими не пересекутся.
 * `own` — первый комментарий пишет вошедший пользователь; `longNames` — длинные ники, чтобы проверить, где они обрежутся
 */
export interface SampleOptions {
	own: boolean;
	longNames: boolean;
}

export function sampleComments(me: CurrentUser | null | undefined, plusBadgeId: string | undefined, { own, longNames }: SampleOptions): CommentTreeItem[] {
	const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
	const reply: CommentTreeItem = {
		id: -2,
		sourceId: 'dtf',
		postId: -1,
		replyTo: -1,
		author: {
			id: SAMPLE_REMARK_USER,
			name: longNames ? 'Внимательный читатель DTF из Новосибирска' : 'Читатель DTF',
			// Видео-аватарка подписчика Плюса: на ней видно настройку анимированных аватарок
			avatarUrl: getLeonardoUrl('2c0f22a9-aad0-5a5d-92f0-d743a9931e14', { scale_crop: '64x64', animated: true }),
			isPlus: true,
			badgeId: plusBadgeId
		},
		content: 'Подожду патча первого дня, а там посмотрим.',
		createdAt: ago(25),
		deviceSource: 'android-app',
		reactions: { counters: [{ id: 4, count: 3 }], reactionId: 0 },
		children: []
	};
	return [
		{
			id: -1,
			sourceId: 'dtf',
			postId: -1,
			author:
				own && me
					? { id: me.id, name: me.name, avatarUrl: me.avatarUrl }
					: { id: -3, name: longNames ? 'Обозреватель с очень длинным ником' : 'Обозреватель' },
			content: 'Посмотрел трейлер: похоже, игру наконец доделали к релизу. Жду обзоров.',
			createdAt: ago(130),
			isRedtf: true,
			isPinned: true,
			reactions: {
				counters: [
					{ id: 1, count: 12 },
					{ id: 2, count: 5 },
					{ id: 5, count: 2 }
				],
				reactionId: 0
			},
			children: [reply]
		}
	];
}

/**
 * Образец поста для шапки, ленты, поста и нижней панели: короткая запись с лидом, широкой картинкой и оценками.
 * Под шапкой и над нижней панелью он лежит фоном, на нём видно прозрачность панелей
 */
export function samplePost(plusBadgeId: string | undefined, { longNames }: Pick<SampleOptions, 'longNames'>): Post {
	return {
		id: -1,
		sourceId: 'dtf',
		title: 'Трейлер к релизу: игру показали в последний раз перед выходом',
		blocks: [
			{ type: 'text', cover: true, data: { text: '<p>Разработчики выпустили финальный ролик и подтвердили дату. Предзаказы откроются на этой неделе.</p>' } },
			{
				type: 'media',
				cover: true,
				data: { items: [{ title: '', image: { type: 'image', data: { uuid: '1161d1cf-d4de-5d1b-9aef-84adbd77d04b', width: 1280, height: 720, type: 'jpg', color: '141216' } } }] }
			},
			{ type: 'text', data: { text: '<p>В ролике показали новые локации и одного из противников. Обзоры выйдут за день до релиза.</p>' } }
		],
		// Автор с заметкой и Плюсом: в шапке поста видно настройки заметок и значков Плюса
		author: { id: SAMPLE_REMARK_USER, name: longNames ? 'Обозреватель с очень длинным ником' : 'Обозреватель', isPlus: true, badgeId: plusBadgeId },
		subsite: { id: -4, name: 'Игры', avatarUrl: getLeonardoUrl('e5348320-b11a-9419-fb85-f7b63e2de194', { scale_crop: '64x64' }) },
		createdAt: new Date(Date.now() - 130 * 60_000).toISOString(),
		commentsCount: 24,
		repostsCount: 3,
		favoritesCount: 5,
		viewsCount: 3200,
		reactions: {
			counters: [
				{ id: 1, count: 41 },
				{ id: 2, count: 9 },
				{ id: 4, count: 3 }
			],
			reactionId: 0
		}
	};
}
