import type { Comment, Post, Subsite, User } from '$lib/api/types';
import { getLeonardoUrl } from '$lib/api/utils';
import { STANDARD_SUBSITES } from '$lib/storage/pinnedSubsites.svelte';
import cave from './assets/cave.webp?inline';
import desk from './assets/desk.webp?inline';
import lake from './assets/lake.webp?inline';

/*
 * Вымышленные данные витрины: люди, посты и комментарии. Имена придуманы, картинки постов нарисованы для витрины.
 * У людей — стандартные аватарки DTF (такие ставятся новым аккаунтам), у тем — настоящие темы DTF с их иконками.
 * Время — от `Date.now()`: съёмка замораживает часы, поэтому «2 часа назад» одинаково во всех кадрах
 */

/** Стандартные аватарки DTF */
const AVATARS = [
	'13558db6-4c45-4923-85c3-559210cebd59',
	'2b1829fb-5f49-494f-b193-7a4257bde6f0',
	'2319b740-b96c-449b-a98a-1676cda2e507',
	'6c183f9c-aa40-5d4e-9c8e-f76dd52c5f12'
];

/**
 * Картинка поста. Клиент строит адрес по uuid, а готовый оставляет как есть. Картинки встроены в код сцен (`?inline`),
 * а не лежат файлами: файл сборка выложила бы и в обычный бандл, даже без единой ссылки на него
 */
const image = (url: string, color: string) => ({ type: 'image', data: { uuid: url, width: 1280, height: 720, type: 'webp', color } });

// Аватарка у каждого своя и одна во всех кадрах; соседи по ветке комментариев не совпадают
const person = (id: number, name: string, avatar: number, extra: Partial<User> = {}): User => ({
	id,
	name,
	avatarUrl: getLeonardoUrl(AVATARS[avatar], { scale_crop: '64x64' }),
	...extra
});

// id отрицательные: с настоящими пользователями DTF не пересекутся, даже если витрину откроют с живыми заметками
export const people = {
	olga: person(-101, 'Ольга Северова', 0),
	timur: person(-102, 'Тимур Лисицын', 1, { isPlus: true }),
	kirill: person(-103, 'Кирилл Заречный', 2),
	rita: person(-104, 'Маргарита Ветрова', 0),
	archivist: person(-105, 'Пиксельный архивариус', 3),
	dania: person(-106, 'Даня Громов', 1)
};

const subsite = (name: string): Subsite => STANDARD_SUBSITES.find((each) => each.name === name)!;
const subsites = { games: subsite('Игры'), gamedev: subsite('Gamedev'), life: subsite('Жизнь') };

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const text = (html: string, cover = false) => ({ type: 'text', cover, data: { text: html } });
const reactions = (...counts: number[]) => ({ counters: counts.map((count, i) => ({ id: i + 1, count })).filter((c) => c.count), reactionId: 0 });

export function posts(): Post[] {
	return [
		{
			id: -1,
			sourceId: 'dtf',
			title: 'Небольшая студия показала двадцать минут своей метроидвании',
			blocks: [
				text('<p>Команда из четырёх человек работает над игрой третий год. В ролике — первая локация, два босса и система двойного прыжка.</p>', true),
				{ type: 'media', cover: true, data: { items: [{ title: '', image: image(cave, '2b1d4f') }] } },
				text('<p>Релиз запланирован на весну. Демоверсию обещают выложить в начале следующего месяца.</p>'),
				text('<p>Авторы говорят, что вдохновлялись старыми платформерами и хотели, чтобы карту было интересно исследовать без подсказок.</p>')
			],
			author: people.olga,
			subsite: subsites.gamedev,
			createdAt: ago(130),
			commentsCount: 7,
			repostsCount: 2,
			favoritesCount: 31,
			viewsCount: 5400,
			reactions: reactions(64, 3, 0, 9),
			likes: { count: 61, dislikes: 3, myVote: 0 }
		},
		{
			id: -2,
			sourceId: 'dtf',
			title: 'Собрал тихий компьютер для работы и игр',
			blocks: [
				text('<p>Хотелось, чтобы его не было слышно даже ночью. Рассказываю, какие детали выбрал и что получилось.</p>', true),
				{ type: 'media', cover: true, data: { items: [{ title: '', image: image(desk, 'b9875a') }] } }
			],
			author: people.kirill,
			subsite: subsites.life,
			createdAt: ago(320),
			commentsCount: 18,
			favoritesCount: 44,
			viewsCount: 8100,
			reactions: reactions(38, 2, 0, 5),
			likes: { count: 36, dislikes: 2, myVote: 0 }
		},
		{
			id: -3,
			sourceId: 'dtf',
			title: 'Во что играете на этих выходных?',
			blocks: [text('<p>Я наконец добрался до долгой ролевой игры, которую откладывал с прошлой зимы. А вы?</p>', true)],
			author: people.rita,
			subsite: subsites.games,
			createdAt: ago(410),
			commentsCount: 96,
			viewsCount: 12600,
			reactions: reactions(22, 0, 0, 14),
			likes: { count: 22, dislikes: 0, myVote: 0 }
		},
		{
			id: -4,
			sourceId: 'dtf',
			title: 'В кооперативный выживач добавили рыбалку и лодки',
			blocks: [
				text('<p>Крупное обновление вышло вчера вечером. Теперь по озеру можно плавать вдвоём, а улов — готовить у костра.</p>', true),
				{ type: 'media', cover: true, data: { items: [{ title: '', image: image(lake, 'ff7e6b') }] } }
			],
			author: people.dania,
			subsite: subsites.games,
			createdAt: ago(600),
			commentsCount: 12,
			viewsCount: 4300,
			reactions: reactions(27, 1, 0, 3),
			likes: { count: 26, dislikes: 1, myVote: 0 }
		}
	];
}

const comment = (id: number, author: User, content: string, minutes: number, extra: Partial<Comment> = {}): Comment => ({
	id,
	sourceId: 'dtf',
	postId: -1,
	author,
	content,
	createdAt: ago(minutes),
	reactions: reactions(extra.replyTo ? 2 : 9, 0, 0, 1),
	likes: { count: extra.replyTo ? 2 : 9, dislikes: 0, myVote: 0 },
	...extra
});

/** Комментарии к первому посту: ветка с ответами и пара отдельных */
export function comments(): Comment[] {
	return [
		comment(-11, people.timur, 'Двойной прыжок выглядит очень приятно. Надеюсь, карту не придётся держать в голове.', 118, { deviceSource: 'android-app' }),
		comment(-12, people.olga, 'Авторы обещают метки на карте, их можно ставить самому.', 110, { replyTo: -11, level: 1 }),
		comment(-13, people.archivist, 'Похоже на то, во что я играл в детстве, только красивее. Жду демоверсию.', 96, { replyTo: -11, level: 1 }),
		comment(-14, people.kirill, 'Четыре человека и три года — уважение. Добавил в список желаемого.', 75, { deviceSource: 'ios-app' }),
		comment(-15, people.rita, 'А на консолях будет? В ролике видел только клавиатуру.', 52),
		comment(-16, people.dania, 'Писали, что сначала на компьютерах, а консоли потом.', 40, { replyTo: -15, level: 1 }),
		comment(-17, people.archivist, 'Музыка в последнем бою — отдельный повод дождаться.', 18)
	];
}

/** Заметки о людях из комментариев: часть авторов помечена, у части метки нет */
export const remarks = {
	[people.timur.id]: { text: 'советует инди', color: 'green', name: people.timur.name, updatedAt: '' },
	[people.archivist.id]: { text: 'собирает ретро', color: 'purple', name: people.archivist.name, updatedAt: '' },
	[people.rita.id]: { text: 'играет на консоли', color: 'orange', name: people.rita.name, updatedAt: '' }
} as const;
