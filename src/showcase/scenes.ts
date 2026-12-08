import type { Scene, Step } from './types';

/*
 * Сцены витрины. Имя — имя снимка на сайте с историей версий (поле `media` функции). Селекторы — CSS; `селектор >> текст`
 * выбирает элемент, в тексте которого есть эта строка. Сцены привязаны к разметке темы: поменялась разметка — поправьте селектор
 */

const comment = (id: number) => `[id="comment-dtf_${id}"]`;
const author = (id: number) => `${comment(id)} .comment-item__author`;
// Пункт меню: в выпадающем меню у мыши и в нижнем листе у пальца классы разные
const ADD_REMARK = '.context-menu__item, .context-menu-sheet__action >> Добавить заметку';

/** Пост с комментариями, прокрученный к ним */
const toComments: Step = { do: 'scroll', target: '#comments' };
const comments: Scene = { path: '/post/-1', ready: comment(-11), setup: [toComments] };

/** Редактор настроек на образце комментариев */
const editor: Scene = {
	path: '/settings',
	ready: '.nav__item',
	setup: [
		{ do: 'click', target: '.nav__item >> Интерфейс' },
		// Вход один — в подменю «Интерфейс»; открывается на первом элементе, дальше вкладка (на телефоне — свой ряд)
		{ do: 'click', target: '[data-blueprint-entry]' },
		{ do: 'click', target: '.bp-tab, .bp-chips__tab >> Комментарии' }
	],
	anchors: { 'editor-card': '.bp-card', 'editor-line': '.bp-wire', 'editor-before': '[aria-label^="Как было"]' }
};

const feed: Scene = { path: '/', ready: '.feed-item' };
/** Шапка и текст комментария — без кнопок под ним */
const commentBody = (id: number) => `${comment(id)} .comment-item__avatar, ${comment(id)} .comment-item__text`;
// Оценки первого поста: строка реакций (если она есть) и подвал
const VOTES = '.feed-item .post-block:has(> .post-reactions), .feed-item .post-footer';

export const scenes: Record<string, Scene> = {
	// Заметки о пользователях
	'remarks-page': comments,
	'remarks-menu': {
		...comments,
		setup: [toComments, { do: 'longpress', target: author(-14) }],
		anchors: { 'remark-item': ADD_REMARK, 'remark-whom': '.context-menu-sheet__title' }
	},
	'remarks-add': {
		...comments,
		video: [
			{ do: 'longpress', target: author(-14) },
			{ do: 'wait', ms: 500 },
			{ do: 'click', target: ADD_REMARK },
			{ do: 'wait', ms: 400 },
			{ do: 'type', text: 'знает толк в железе' },
			{ do: 'click', target: '.remark-editor__color[data-color="blue"]' },
			{ do: 'wait', ms: 300 },
			{ do: 'click', target: 'button >> Сохранить' },
			{ do: 'wait', ms: 1500 }
		]
	},
	'remarks-off': { ...comments, settings: { remarkView: 'off' } },
	// Виды заметки: один и тот же комментарий с тремя настройками «Заметки о пользователях»
	'remarks-views': {
		...comments,
		clip: commentBody(-11),
		stack: [
			{ anchor: 'view-text', settings: { remarkView: 'text' } },
			{ anchor: 'view-plain', settings: { remarkView: 'plain' } },
			{ anchor: 'view-dot', settings: { remarkView: 'dot' } }
		]
	},
	'remarks-on': comments,

	// Визуальный редактор настроек
	'editor-canvas': editor,
	'editor-sheet': editor,
	'editor-hover': {
		...editor,
		video: [
			{ do: 'hover', target: '.bp-row >> Стрелки · осень 2022' },
			{ do: 'wait', ms: 1300 },
			{ do: 'hover', target: '.bp-row >> Реакции · как сейчас' },
			{ do: 'wait', ms: 1300 },
			{ do: 'hover', target: '.bp-stage' },
			{ do: 'wait', ms: 600 }
		]
	},

	// Иллюстрации к пунктам версий (content/releases на сайте)
	// Меню поста: «Копировать ссылку» и «Открыть на DTF», затем действия с автором, ниже «Пожаловаться»
	'post-menu-groups': { path: '/post/-1', ready: '.post-header__etc-button', setup: [{ do: 'click', target: '.post-header__etc-button' }], clip: '.popover', pad: -1 },
	// Меню пользователя по правой кнопке на имени
	// Меню у курсора закрывается от любой прокрутки, поэтому комментарий заранее стоит в начале экрана и клик ничего не двигает
	'user-menu': {
		...comments,
		setup: [
			toComments,
			{ do: 'scroll', target: comment(-14) },
			{ do: 'rightclick', target: author(-14) }
		],
		clip: '.context-menu',
		pad: -1
	},
	// Значок приложения рядом со временем комментария
	'comment-os-badge': { ...comments, settings: { clientBadges: 'all' }, clip: `${comment(-11)} .comment-item__content`, pad: 6 },

	// Темы и оценки
	'themes-feed': feed,
	'themes-votes': {
		...feed,
		clip: VOTES,
		stack: [
			{ anchor: 'votes-arrows', themeSettings: { votes: 'rating' } },
			{ anchor: 'votes-likes', themeSettings: { votes: 'likes' } },
			{ anchor: 'votes-reactions', themeSettings: { votes: 'reactions' } }
		]
	},

	// Склейка фото в комментариях
	'comment-collage': {
		...comments,
		setup: [
			toComments,
			{ do: 'click', target: '.comments-reply-area .comment-editor-box__input' },
			{ do: 'type', text: 'Собрал пару кадров из локации — цвета вживую ещё лучше.' },
			{ do: 'attach', target: '.comments-reply-area input[type="file"]', files: ['assets/cave.webp', 'assets/lake.webp', 'assets/desk.webp'] },
			{ do: 'wait', ms: 300 },
			{ do: 'click', target: '.collage__cell' }
		],
		anchors: {
			'collage-editor': '.comments-reply-area .comment-editor-box',
			'collage-split': '.collage__split',
			'collage-grip': '.collage__cell--selected .collage__tool--grip',
			'collage-menu': '.comment-editor-box__attach-btn--collage'
		}
	}
};
