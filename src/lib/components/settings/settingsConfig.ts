import { activeTheme, themes } from '$lib/themes/index.svelte';
import { activeThemeSettings } from '$lib/themes/settings.svelte';
import { modePaletteSelection, paletteModeSelection, palettesForMode } from '$lib/themes/palette';
import { EXPERIMENTAL, getCurrentPlatform, isFieldVisible, pickVisibility } from '$lib/themes/types';
import type { ChoiceField, SettingField, SettingValue, SettingVisibility, ToggleField, VisibilityContext } from '$lib/themes/types';
import {
	DEFAULT_THEME,
	DEFAULT_SHARE_SERVICE_URL,
	settings,
	type AnimatedAvatarsMode,
	type AnimatedReactionsMode,
	type DataSaverMode,
	type FeedImageWidth,
	type MediaAutoplay,
	type RemarkView,
	type ClientBadgesMode,
	type CommentVirtualization,
	type FeedMediaClick,
	type MobileBadgesPosition,
	type NestingMode,
	type PlusBadgesMode,
	type RecommendationsMode
} from '$lib/storage/settings.svelte';
import { backupPageTitle, type DeclarativeFieldGroup, type SettingsNavPageMeta } from './settingsSearch';

export interface RootNavItem extends SettingVisibility {
	id: string;
	type: 'page' | 'folder';
	title: string;
	icon: string;
}

export interface RootNavSection {
	title: string;
	items: RootNavItem[];
}

export interface SubNavItem extends SettingVisibility {
	id: string;
	title: string;
	icon: string;
}

export interface SubNavGroup {
	title: string;
	items: SubNavItem[];
}

export interface SoloBackTarget {
	pageId: string;
	folderId: string | null;
	title: string;
}

export interface DeclarativeFieldEntry {
	field: SettingField;
	getValue: () => SettingValue;
	setValue: (value: SettingValue) => void;
}

export interface DeclarativeSoloLink {
	title: string;
	subtitle?: string;
	targetPageId: string;
	backTarget: SoloBackTarget;
}

export interface DeclarativeSection {
	id: string;
	title?: string;
	description?: string;
	entries: DeclarativeFieldEntry[];
	link?: DeclarativeSoloLink;
}

export interface DeclarativePageConfig {
	pageId: string;
	folderId?: string;
	icon: string;
	searchPath: string;
	emptyHint?: string;
	sections: DeclarativeSection[];
}

// --- Навигация и алиасы ---

const BASE_ROOT_NAVIGATION: RootNavSection[] = [
	{
		title: 'Аккаунт',
		items: [
			{ id: 'account', type: 'page', title: 'Мой профиль', icon: 'profile' },
			{ id: 'notifications', type: 'page', title: 'Уведомления', icon: 'notifications' }
		]
	},
	{
		title: 'Контент',
		items: [
			{ id: 'feed', type: 'page', title: 'Моя лента', icon: 'feed' },
			{ id: 'filters', type: 'page', title: 'Фильтрация', icon: 'filters' },
			{ id: 'ignored', type: 'page', title: 'Чёрный список', icon: 'ignored' },
			{ id: 'sources', type: 'page', title: 'Источники данных', icon: 'sources' },
			{ id: 'intelligence', type: 'page', title: 'Generative Intelligence', icon: 'intelligence' }
		]
	},
	{
		title: 'Персонализация',
		items: [
			{ id: 'theme-select', type: 'page', title: 'Выбор темы', icon: 'theme-select' },
			{ id: 'interface', type: 'folder', title: 'Интерфейс', icon: 'interface' },
			{ id: 'pinned', type: 'page', title: 'Закреплённые', icon: 'pinned' },
			{ id: 'reactions', type: 'page', title: 'Реестр реакций', icon: 'reactions' },
			{ id: 'persona', type: 'page', title: 'Персона', icon: 'persona' },
			{ id: 'app', type: 'page', title: 'Приложение', icon: 'app' }
		]
	},
	{
		title: 'Данные',
		items: [
			{ id: 'traffic', type: 'page', title: 'Трафик и загрузка', icon: 'traffic' },
			{ id: 'network', type: 'page', title: 'Сеть и прокси', icon: 'network', native: false },
			{ id: 'stats', type: 'page', title: 'Моя статистика', icon: 'stats' },
			{ id: 'backup', type: 'page', title: backupPageTitle(), icon: 'backup' }
		]
	},
	{
		title: 'О проекте',
		items: [
			{ id: 'help', type: 'page', title: 'Хочу помочь', icon: 'help' },
			{ id: 'supporters', type: 'page', title: 'Поддержавшие проект', icon: 'supporters' },
			{ id: 'about', type: 'page', title: 'О приложении', icon: 'about' }
		]
	}
];

export const INTERFACE_SUBNAV: SubNavGroup[] = [
	{
		title: 'Интерфейс',
		items: [
			{ id: 'interface-top-bar', title: 'Верхняя панель', icon: 'top-bar' },
			{ id: 'interface-right-bar', title: 'Правая панель', icon: 'right-bar', device: 'desktop' },
			{ id: 'interface-mobile-bar', title: 'Мобильная панель', icon: 'mobile-bar', device: 'mobile' },
			{ id: 'interface-content', title: 'Лента и контент', icon: 'content' },
			{ id: 'interface-users', title: 'Пользователи', icon: 'profile' },
			{ id: 'interface-votes', title: 'Оценки', icon: 'votes' },
			{ id: 'interface-comments', title: 'Комментарии', icon: 'comments' },
			{ id: 'interface-messages', title: 'Сообщения', icon: 'messages' },
			{ id: 'interface-editor', title: 'Редактор', icon: 'editor' },
			{ id: 'animations', title: 'Анимации', icon: 'animations' }
		]
	}
];

const PAGE_KEYWORDS: Record<string, string> = {
	filters: 'теги ключевые слова стоп-слова пресеты скрытие мягкий жёсткий фильтр посты новости комментарии чёрная галочка pro компании',
	ignored: 'чс бан мут игнор скрытые пользователи авторы подсайты темы',
	persona: 'стиль манера письма персона предлагаемый ответ тон нейросеть ии ai',
	intelligence: 'нейросеть ии ai llm кратко пересказ сокращение ключ gemini openai mistral openrouter ollama модели',
	notifications: 'оповещения ответы комментарии лайки почта push',
	pinned: 'подсайты показывать боковое меню панель сообщества блоги избранные',
	'theme-select': 'оформление внешний вид скин режим тема палитра цветовая схема светлая тёмная авто системная amoled',
	supporters: 'спонсоры донатеры благодарности',
	network: 'прокси proxy cors failover вход',
	traffic: 'трафик экономия загрузка видео гиф gif автозапуск аватарки реакции анимации рекомендации данные ширина картинки качество',
	stats: 'статистика время посты графики',
	backup: 'резервная копия бэкап экспорт импорт файл перенос настроек сохранить восстановить пароль кодовая фраза шифрование синхронизация устройства',
	animations: 'анимация движение переход слайд material скорость темп',
	'interface-right-bar': 'правая колонка панель сайдбар райтбар топ блогов популярные комментарии live лайв',
	'interface-messages': 'личка лс мессенджер чат диалоги переписка пузыри',
	app: 'вибрация отклик тактильный жест назад предиктивный иконка значок водяной знак невидимая метка подпись redtf',
	debug: 'отладка дебаг safe area hud'
};

const PAGE_ALIASES: Record<string, { folderId: string | null; pageId: string; section?: string }> = {
	themes: { folderId: null, pageId: 'theme-select' },
	'theme-select': { folderId: null, pageId: 'theme-select' },
	theme: { folderId: null, pageId: 'theme-select' },
	'interface-top-bar': { folderId: 'interface', pageId: 'interface-top-bar' },
	'top-bar': { folderId: 'interface', pageId: 'interface-top-bar' },
	'interface-right-bar': { folderId: 'interface', pageId: 'interface-right-bar' },
	'right-bar': { folderId: 'interface', pageId: 'interface-right-bar' },
	rightbar: { folderId: 'interface', pageId: 'interface-right-bar' },
	'interface-mobile-bar': { folderId: 'interface', pageId: 'interface-mobile-bar' },
	'mobile-bar': { folderId: 'interface', pageId: 'interface-mobile-bar' },
	'interface-content': { folderId: 'interface', pageId: 'interface-content' },
	content: { folderId: 'interface', pageId: 'interface-content' },
	'interface-users': { folderId: 'interface', pageId: 'interface-users' },
	users: { folderId: 'interface', pageId: 'interface-users' },
	'appearance-general': { folderId: 'interface', pageId: 'interface-content' },
	'interface-votes': { folderId: 'interface', pageId: 'interface-votes' },
	votes: { folderId: 'interface', pageId: 'interface-votes' },
	'appearance-votes': { folderId: 'interface', pageId: 'interface-votes' },
	'interface-comments': { folderId: 'interface', pageId: 'interface-comments' },
	comments: { folderId: 'interface', pageId: 'interface-comments' },
	'behavior-comments': { folderId: 'interface', pageId: 'interface-comments' },
	'interface-messages': { folderId: 'interface', pageId: 'interface-messages' },
	messages: { folderId: 'interface', pageId: 'interface-messages' },
	'interface-editor': { folderId: 'interface', pageId: 'interface-editor' },
	editor: { folderId: 'interface', pageId: 'interface-editor' },
	'appearance-editor': { folderId: 'interface', pageId: 'interface-editor' },
	reactions: { folderId: null, pageId: 'reactions' },
	'behavior-reactions': { folderId: null, pageId: 'reactions' },
	app: { folderId: null, pageId: 'app' },
	animations: { folderId: 'interface', pageId: 'animations' },
	motion: { folderId: 'interface', pageId: 'animations' },
	'app-icon': { folderId: null, pageId: 'app-icon' },
	icons: { folderId: null, pageId: 'app-icon' },
	'appearance-icons': { folderId: null, pageId: 'app-icon' },
	feed: { folderId: null, pageId: 'feed' },
	'my-feed': { folderId: null, pageId: 'feed' },
	'behavior-feed': { folderId: null, pageId: 'feed' },
	filter: { folderId: null, pageId: 'filters' },
	filtering: { folderId: null, pageId: 'filters' },
	blacklist: { folderId: null, pageId: 'ignored' },
	'generative-intelligence': { folderId: null, pageId: 'intelligence' },
	llm: { folderId: null, pageId: 'intelligence' },
	persona: { folderId: null, pageId: 'persona' },
	byok: { folderId: null, pageId: 'intelligence' },
	dtf: { folderId: null, pageId: 'notifications' },
	legal: { folderId: null, pageId: 'about', section: 'documents' },
	documents: { folderId: null, pageId: 'about', section: 'documents' },
	proxy: { folderId: null, pageId: 'network' },
	traffic: { folderId: null, pageId: 'traffic' },
	'data-saver': { folderId: null, pageId: 'traffic' },
	saver: { folderId: null, pageId: 'traffic' },
	autoplay: { folderId: null, pageId: 'traffic' },
	supporters: { folderId: null, pageId: 'supporters' },
	donations: { folderId: null, pageId: 'supporters' },
	backers: { folderId: null, pageId: 'supporters' }
};

const INTERFACE_SECTION_ALIASES = new Set(['interface', 'appearance', 'behavior']);

export function getRootNavigation(isDevVisible: boolean): RootNavSection[] {
	if (!isDevVisible) return BASE_ROOT_NAVIGATION;
	return [
		...BASE_ROOT_NAVIGATION,
		{
			title: 'Разработка',
			items: [{ id: 'debug', type: 'page', title: 'Дебаг', icon: 'debug' }]
		}
	];
}

/** Преобразует старые/прямые id страниц и секций в начальное состояние навигации */
export function resolveInitialNav(
	page: string | undefined,
	section: string | undefined,
	isDevVisible: boolean
): { folderId: string | null; pageId: string | null; section: string | undefined } {
	if (page) {
		if (page === 'debug' && !isDevVisible) {
			return { folderId: null, pageId: null, section };
		}
		const alias = PAGE_ALIASES[page];
		if (alias) {
			return {
				folderId: alias.folderId,
				pageId: alias.pageId,
				section: alias.section ?? section
			};
		}
		return { folderId: null, pageId: page, section };
	}

	if (section && INTERFACE_SECTION_ALIASES.has(section)) {
		return { folderId: 'interface', pageId: null, section };
	}

	return { folderId: null, pageId: null, section };
}

export function getPageTitle(
	selectedPageId: string | null,
	folderTitle: string,
	rootNavigation: RootNavSection[]
): string {
	if (!selectedPageId) return folderTitle;
	for (const group of rootNavigation) {
		const found = group.items.find((item) => item.id === selectedPageId);
		if (found) return found.title;
	}
	for (const group of INTERFACE_SUBNAV) {
		const found = group.items.find((item) => item.id === selectedPageId);
		if (found) return found.title;
	}
	if (selectedPageId === 'app-icon') return 'Иконка приложения';
	return 'Настройки';
}

export function buildNavSearchPages(rootNavigation: RootNavSection[]): SettingsNavPageMeta[] {
	return [
		...rootNavigation.flatMap((group) =>
			group.items
				.filter((item) => item.type === 'page')
				.map((item) => ({
					pageId: item.id,
					icon: item.icon,
					path: group.title,
					title: item.title,
					keywords: PAGE_KEYWORDS[item.id],
					...pickVisibility(item),
					devOnly: item.id === 'debug'
				}))
		),
		...INTERFACE_SUBNAV.flatMap((group) =>
			group.items.map((item) => ({
				pageId: item.id,
				folderId: 'interface',
				icon: item.icon,
				path: `Персонализация › ${group.title}`,
				title: item.title,
				keywords: PAGE_KEYWORDS[item.id],
				...pickVisibility(item)
			}))
		)
	];
}

// --- Описания общих полей настроек ---

const themeField: ChoiceField = {
	key: 'theme',
	type: 'radio',
	title: 'Выбор темы',
	default: DEFAULT_THEME,
	options: themes
		.filter((theme) => !theme.hidden)
		.map((theme) => ({ value: theme.id, title: theme.name, description: theme.description }))
};

const hapticsField: ToggleField = {
	key: 'haptics',
	type: 'toggle',
	title: 'Тактильный отклик',
	description: 'Таптик или вибрация при различных действиях',
	platform: ['android', 'ios'],
	default: true
};

const predictiveBackField: ToggleField = {
	key: 'predictiveBack',
	type: 'toggle',
	title: 'Поддержка Predictive Gesture',
	description: 'Показывает предыдущий экран во время жеста',
	note: EXPERIMENTAL,
	platform: 'android',
	native: true,
	default: false
};

const useSharePreviewField: ToggleField = {
	key: 'useSharePreview',
	type: 'toggle',
	title: 'Ссылки с превью',
	description: 'По умолчанию добавлять карточку поста с обложкой при отправке ссылки',
	hidden: !DEFAULT_SHARE_SERVICE_URL,
	default: true
};

const openOnDtfField: ToggleField = {
	key: 'openOnDtf',
	type: 'toggle',
	title: 'Кнопки «Открыть на DTF»',
	description: 'В меню постов, комментариев и профилей',
	default: true
};

const announcementsField: ToggleField = {
	key: 'announcements',
	type: 'toggle',
	title: 'Анонсы reDTF в ленте',
	description: 'Новости проекта первым постом в «Популярном». Важные объявления показываются всегда',
	default: true
};

const watermarkField: ToggleField = {
	key: 'watermark',
	type: 'toggle',
	title: 'Невидимая подпись reDTF',
	description: 'Добавлять скрытую метку клиента к вашим комментариям. Её распознают другие пользователи reDTF.',
	default: true
};

function defaultTransparency(): boolean {
	if (typeof window === 'undefined') return true;
	return !window.matchMedia?.('(prefers-reduced-transparency: reduce)').matches;
}

const defaultTransparencyField: ToggleField = {
	key: 'transparencyEffects',
	type: 'toggle',
	title: 'Продвинутые визуальные эффекты',
	description: 'Отключите при проблемах с производительностью',
	default: defaultTransparency()
};

const recommendationsField: ChoiceField = {
	key: 'recommendations',
	type: 'radio',
	title: 'Рекомендации под постом',
	default: 'auto',
	options: [
		{ value: 'auto', title: 'Сразу', description: 'Подгружаются, когда долистали до конца комментариев' },
		{ value: 'button', title: 'По кнопке', description: 'Под комментариями кнопка «Показать рекомендации»' }
	]
};

const autoUpvoteCommentsField: ToggleField = {
	key: 'autoUpvoteComments',
	type: 'toggle',
	title: 'Голос за себя при публикации',
	description: 'Ставить плюс своему комментарию при отправке',
	default: false
};

const nestingField: ChoiceField = {
	key: 'commentNesting',
	type: 'radio',
	title: 'Вложенные комментарии',
	default: 'flatten',
	options: [
		{ value: 'flatten', title: 'Сглаживание (рекомендуется)', description: 'Глубокие ветки сглаживаются с навигацией к родителю' },
		{ value: 'autopan', title: 'Авто-панорама', note: EXPERIMENTAL, description: 'Без лимита вложенности, камера следит за глубиной' }
	]
};

const virtualizationField: ChoiceField = {
	key: 'commentVirtualization',
	type: 'radio',
	title: 'Виртуализация комментариев',
	description: 'Длинные ветки прокручиваются быстрее. Поиск по странице и экранный чтец видят только комментарии рядом с экраном.',
	default: 'auto',
	options: [
		{ value: 'auto', title: 'Авто (рекомендуется)' },
		{ value: 'enabled', title: 'Всегда включено' },
		{ value: 'disabled', title: 'Отключено', description: 'Все комментарии доступны поиску по странице и экранному чтецу' }
	]
};

const clientBadgesField: ChoiceField = {
	key: 'clientBadges',
	type: 'radio',
	title: 'Бейджи клиентов',
	default: 'redtf_only',
	options: [
		{ value: 'redtf_only', title: 'Только re: (по умолчанию)', description: 'Показывать только метку reDTF' },
		{ value: 'all', title: 'Все бейджи', description: 'Показывать re: и метки официальных приложений (Android / iOS)' },
		{ value: 'none', title: 'Отключено', description: 'Скрыть все бейджи клиентов' }
	]
};

const mobileBadgesPositionField: ChoiceField = {
	key: 'mobileBadgesPosition',
	type: 'radio',
	title: 'Расположение бейджей ОС',
	description: 'Положение значков Android и iOS. Метка re: остаётся у имени.',
	default: 'date',
	options: [
		{ value: 'date', title: 'Возле времени отправления (по умолчанию)', description: 'Компактная мини-иконка рядом со временем комментария' },
		{ value: 'author', title: 'Возле ника', description: 'В строке автора рядом с именем' }
	]
};

const plusBadgesField: ChoiceField = {
	key: 'plusBadges',
	type: 'radio',
	title: 'Бейджи Плюса',
	default: 'classic',
	options: [
		{ value: 'classic', title: 'Классическая иконка (по умолчанию)', description: 'Алмаз у всех подписчиков Плюса' },
		{ value: 'custom', title: 'Разрешить кастомные бейджи', description: 'Тот значок, который автор выбрал в настройках профиля' }
	]
};

const dataSaverField: ChoiceField = {
	key: 'dataSaver',
	type: 'radio',
	title: 'Экономия трафика',
	default: 'auto',
	options: [
		{ value: 'auto', title: 'Авто (как в системе)', description: 'Учитывает режим экономии трафика браузера или устройства' },
		{ value: 'on', title: 'Включена', description: 'Экономить трафик в reDTF независимо от настроек системы' },
		{ value: 'off', title: 'Выключена', description: 'Игнорировать системный режим экономии трафика' }
	]
};

const animatedAvatarsField: ChoiceField = {
	key: 'animatedAvatars',
	type: 'radio',
	title: 'Анимированные аватарки',
	description: 'Для аватарок подписчиков Плюса. Обложки профилей анимируются всегда.',
	default: 'all',
	options: [
		{ value: 'all', title: 'Везде (по умолчанию)', description: 'В ленте, постах и комментариях (при экономии трафика — статика)' },
		{ value: 'hover', title: 'Только профиль и при наведении', description: 'В шапке профиля и при наведении курсора в ленте и комментариях' },
		{ value: 'off', title: 'Выключено', description: 'Всегда показывать статичный кадр' }
	]
};

const feedMediaClickField: ChoiceField = {
	key: 'feedMediaClick',
	type: 'radio',
	title: 'Нажатие на картинку в ленте',
	description: 'Для картинок, GIF и галерей. В открытом посте медиа всегда открываются отдельно.',
	default: 'post',
	options: [
		{ value: 'post', title: 'Открывать пост (по умолчанию)' },
		{ value: 'image', title: 'Открывать картинку', description: 'Просмотр на весь экран, не уходя из ленты' },
		{ value: 'none', title: 'Ничего не делать', description: 'Пост открывается нажатием на остальную часть карточки' }
	]
};

const autoplayOptions = [
	{ value: 'auto', title: 'Авто' },
	{ value: 'always', title: 'Всегда' },
	{ value: 'off', title: 'По нажатию' }
];

const videoAutoplayField: ChoiceField = {
	key: 'videoAutoplay',
	type: 'select',
	title: 'Автозапуск видео',
	description: 'В постах и комментариях',
	default: 'auto',
	options: autoplayOptions
};

const gifAutoplayField: ChoiceField = {
	key: 'gifAutoplay',
	type: 'select',
	title: 'Автозапуск GIF',
	description: 'Включая ролики без звука',
	default: 'auto',
	options: autoplayOptions
};

const animatedReactionsField: ChoiceField = {
	key: 'animatedReactions',
	type: 'select',
	title: 'Анимированные реакции',
	description: 'Реакции из каталога DTF. В пикере в режиме «Авто» включаются при наведении.',
	default: 'auto',
	options: [
		{ value: 'auto', title: 'Авто (без экономии)' },
		{ value: 'always', title: 'Всегда' },
		{ value: 'hover', title: 'При наведении' },
		{ value: 'off', title: 'Выключено' }
	]
};

const feedImageWidthField: ChoiceField = {
	key: 'feedImageWidth',
	type: 'select',
	title: 'Ширина картинок в ленте',
	description: 'Открытый пост и просмотр остаются в полном качестве',
	default: 'auto',
	options: [
		{ value: 'auto', title: 'Авто (680 px при экономии)' },
		{ value: '1024', title: 'Высокое (1024 px)' },
		{ value: '680', title: 'Среднее (680 px)' },
		{ value: '480', title: 'Экономное (480 px)' }
	]
};

const remarkViewField: ChoiceField = {
	key: 'remarkView',
	type: 'radio',
	title: 'Заметки о пользователях',
	description: 'Личные пометки из меню пользователя. Их видите только вы.',
	default: 'text',
	options: [
		{ value: 'text', title: 'Точка и текст (по умолчанию)', description: 'Короткая заметка рядом с именем' },
		{ value: 'plain', title: 'Только текст', description: 'Короткая заметка без точки, цвет остаётся в оттенке плашки' },
		{ value: 'dot', title: 'Только точка', description: 'Текст плавно выезжает при наведении, на телефоне — по нажатию. Изменить заметку: нажатие мышью или долгое нажатие' },
		{ value: 'off', title: 'Не показывать', description: 'Заметки хранятся, но нигде не видны' }
	]
};

const smartTypographyField: ToggleField = {
	key: 'smartTypography',
	type: 'toggle',
	title: 'Типографика при вводе',
	description: 'Заменять два дефиса на длинное тире, а прямые кавычки на «ёлочки»',
	default: true
};

// --- Группировка полей активной темы ---

const THEME_GROUP_KEYS = {
	topBar: new Set(['headerBlur', 'avatarOpensMenu', 'createButtonPos', 'searchBarMode', 'messengerPos']),
	mobileTopBar: new Set(['mobileTopBar', 'postTitleInBar', 'hideTopBarOnScroll']),
	rightBar: new Set(['rightBar']),
	widgets: new Set(['rightBarTopBlogs', 'rightBarPopularComments']),
	live: new Set(['liveEnabled', 'liveContent', 'liveCollapsed']),
	mobileBar: new Set(['mobileBarBlur', 'mobileBarFloating']),
	content: new Set(['centeredLayout', 'floatingContent', 'floatingActions', 'contentWidth', 'postMediaWidth', 'repostsView']),
	votes: new Set(['votes', 'arrowsSide', 'arrowsOrder', 'reactionOverflow']),
	messages: new Set(['messengerStyle']),
	editor: new Set(['editorFullscreen']),
	comment: new Set(['pinnedBackground', 'swipeColumn']),
	app: new Set(['transparencyEffects', 'season']),
	motion: new Set(['mobileTransition', 'transitionSpeed'])
} as const;

const KNOWN_THEME_KEYS = new Set(
	Object.values(THEME_GROUP_KEYS).flatMap((keys) => [...keys])
);

function themeEntries(
	fields: SettingField[],
	themeValues: ReturnType<typeof activeThemeSettings>
): DeclarativeFieldEntry[] {
	return fields.map((field) => ({
		field,
		getValue: () => themeValues.value[field.key] ?? field.default,
		setValue: (value) => themeValues.patch({ [field.key]: value })
	}));
}

/** Собирает декларативные страницы настроек — общий источник для рендера и поиска */
export function buildDeclarativePages(
	themeFields: SettingField[],
	themeValues: ReturnType<typeof activeThemeSettings>,
	clientBadges: ClientBadgesMode,
	visibility: VisibilityContext = {}
): DeclarativePageConfig[] {
	const group = (keys: Set<string>) => themeFields.filter((f) => keys.has(f.key));
	const otherFields = themeFields.filter((f) => !KNOWN_THEME_KEYS.has(f.key));
	const themeFieldSet = new Set(themeFields);
	const transparencyField = themeFields.find((f) => f.key === 'transparencyEffects') ?? defaultTransparencyField;

	const palettes = activeTheme.palettes;
	const lightPalettes = palettesForMode(palettes, 'light');
	const darkPalettes = palettesForMode(palettes, 'dark');
	const hasBothModes = lightPalettes.length > 0 && darkPalettes.length > 0;

	const paletteModeField: ChoiceField = {
		key: 'paletteMode',
		type: 'radio',
		title: 'Оформление',
		default: 'auto',
		options: [
			{ value: 'auto', title: 'Системная', description: 'Следовать настройкам системы' },
			{ value: 'light', title: 'Светлая' },
			{ value: 'dark', title: 'Тёмная' }
		]
	};

	const lightPaletteField: ChoiceField = {
		key: 'lightPalette',
		type: 'radio',
		title: 'Светлая палитра',
		default: palettes.system.light,
		options: lightPalettes.map((palette) => ({ value: palette.id, title: palette.title }))
	};

	const darkPaletteField: ChoiceField = {
		key: 'darkPalette',
		type: 'radio',
		title: 'Тёмная палитра',
		default: palettes.system.dark,
		options: darkPalettes.map((palette) => ({ value: palette.id, title: palette.title }))
	};

	const pages: DeclarativePageConfig[] = [
		{
			pageId: 'theme-select',
			icon: 'theme-select',
			searchPath: 'Персонализация › Выбор темы',
			sections: [
				{
					id: 'theme',
					entries: [{
						field: themeField,
						getValue: () => activeTheme.id,
						setValue: (value) => activeTheme.set(String(value))
					}]
				},
				...(hasBothModes ? [{
					id: 'palette-mode',
					entries: [{
						field: paletteModeField,
						getValue: () => paletteModeSelection(themeValues.value.paletteMode),
						setValue: (value: SettingValue) => themeValues.patch({ paletteMode: String(value) })
					}]
				}] : []),
				...(lightPalettes.length > 1 ? [{
					id: 'light-palette',
					entries: [{
						field: lightPaletteField,
						getValue: () => modePaletteSelection(palettes, 'light', themeValues.value.lightPalette),
						setValue: (value: SettingValue) => themeValues.patch({ lightPalette: String(value) })
					}]
				}] : []),
				...(darkPalettes.length > 1 ? [{
					id: 'dark-palette',
					entries: [{
						field: darkPaletteField,
						getValue: () => modePaletteSelection(palettes, 'dark', themeValues.value.darkPalette),
						setValue: (value: SettingValue) => themeValues.patch({ darkPalette: String(value) })
					}]
				}] : [])
			]
		},
		{
			pageId: 'app',
			icon: 'app',
			searchPath: 'Персонализация › Приложение',
			sections: [
				{
					id: 'appearance',
					title: 'Внешний вид',
					entries: [{
						field: transparencyField,
						getValue: () => themeValues.value.transparencyEffects ?? transparencyField.default,
						setValue: (value) => themeValues.patch({ transparencyEffects: Boolean(value) })
					}, ...themeEntries(themeFields.filter((f) => f.key === 'season'), themeValues)],
					link: {
						title: 'Иконка приложения',
						targetPageId: 'app-icon',
						backTarget: { folderId: null, pageId: 'app', title: 'Приложение' }
					}
				},
				{
					id: 'redtf',
					entries: [
						{
							field: openOnDtfField,
							getValue: () => settings.value.openOnDtf,
							setValue: (value) => settings.patch({ openOnDtf: Boolean(value) })
						},
						{
							field: watermarkField,
							getValue: () => settings.value.watermark,
							setValue: (value) => settings.patch({ watermark: Boolean(value) })
						}
					]
				},
				{
					id: 'android',
					title: (visibility.platform ?? getCurrentPlatform()) === 'ios' ? 'Управление' : 'Управление на Android',
					entries: [
						{
							field: hapticsField,
							getValue: () => settings.value.haptics,
							setValue: (value) => settings.patch({ haptics: Boolean(value) })
						},
						{
							field: predictiveBackField,
							getValue: () => settings.value.predictiveBack ?? false,
							setValue: (value) => settings.patch({ predictiveBack: Boolean(value) })
						}
					]
				}
			]
		},
		{
			pageId: 'animations',
			folderId: 'interface',
			icon: 'animations',
			searchPath: 'Интерфейс › Анимации',
			sections: [{ id: 'motion', entries: themeEntries(group(THEME_GROUP_KEYS.motion), themeValues) }]
		},
		{
			pageId: 'interface-top-bar',
			folderId: 'interface',
			icon: 'top-bar',
			searchPath: 'Интерфейс › Верхняя панель',
			emptyHint: 'У выбранной темы нет отдельных настроек верхней панели.',
			sections: [
				{ id: 'top-bar', entries: themeEntries(group(THEME_GROUP_KEYS.topBar), themeValues) },
				{ id: 'mobile-top-bar', entries: themeEntries(group(THEME_GROUP_KEYS.mobileTopBar), themeValues) }
			]
		},
		{
			pageId: 'interface-right-bar',
			folderId: 'interface',
			icon: 'right-bar',
			searchPath: 'Интерфейс › Правая панель',
			emptyHint: 'У выбранной темы нет настроек правой панели.',
			sections: [
				{ id: 'right-bar', entries: themeEntries(group(THEME_GROUP_KEYS.rightBar), themeValues) },
				{ id: 'widgets', title: 'Виджеты', entries: themeEntries(group(THEME_GROUP_KEYS.widgets), themeValues) },
				{ id: 'live', title: 'Прямой эфир', entries: themeEntries(group(THEME_GROUP_KEYS.live), themeValues) }
			]
		},
		{
			pageId: 'interface-mobile-bar',
			folderId: 'interface',
			icon: 'mobile-bar',
			searchPath: 'Интерфейс › Мобильная панель',
			sections: [{ id: 'mobile-bar', entries: themeEntries(group(THEME_GROUP_KEYS.mobileBar), themeValues) }]
		},
		{
			pageId: 'interface-content',
			folderId: 'interface',
			icon: 'content',
			searchPath: 'Интерфейс › Лента и контент',
			sections: [
				{ id: 'content', entries: themeEntries(group(THEME_GROUP_KEYS.content), themeValues) },
				{
					id: 'media-click',
					entries: [{
						field: feedMediaClickField,
						getValue: () => settings.value.feedMediaClick,
						setValue: (value) => settings.patch({ feedMediaClick: value as FeedMediaClick })
					}]
				},
				{ id: 'other-theme-fields', entries: themeEntries(otherFields, themeValues) },
				{
					id: 'announcements',
					entries: [{
						field: announcementsField,
						getValue: () => settings.value.announcements,
						setValue: (value) => settings.patch({ announcements: Boolean(value) })
					}]
				},
				{
					id: 'sharing',
					entries: [{
						field: useSharePreviewField,
						getValue: () => settings.value.useSharePreview,
						setValue: (value) => settings.patch({ useSharePreview: Boolean(value) })
					}]
				},
				{
					id: 'traffic',
					entries: [],
					link: {
						title: 'Трафик и загрузка',
						subtitle: 'Экономия трафика, автозапуск медиа и рекомендации',
						targetPageId: 'traffic',
						backTarget: { folderId: 'interface', pageId: 'interface-content', title: 'Лента и контент' }
					}
				},
				{
					id: 'filters',
					entries: [],
					link: {
						title: 'Фильтрация и стоп-слова',
						subtitle: 'Скрывать посты и комментарии по тегам и словам',
						targetPageId: 'filters',
						backTarget: { folderId: 'interface', pageId: 'interface-content', title: 'Лента и контент' }
					}
				}
			]
		},
		{
			pageId: 'traffic',
			icon: 'traffic',
			searchPath: 'Данные › Трафик и загрузка',
			sections: [
				{
					id: 'data-saver',
					entries: [{
						field: dataSaverField,
						getValue: () => settings.value.dataSaver,
						setValue: (value) => settings.patch({ dataSaver: value as DataSaverMode })
					}]
				},
				{
					id: 'autoplay',
					title: 'Автозапуск и анимации',
					description: 'В режиме «Авто» учитывает экономию трафика.',
					entries: [
						{
							field: videoAutoplayField,
							getValue: () => settings.value.videoAutoplay,
							setValue: (value) => settings.patch({ videoAutoplay: value as MediaAutoplay })
						},
						{
							field: gifAutoplayField,
							getValue: () => settings.value.gifAutoplay,
							setValue: (value) => settings.patch({ gifAutoplay: value as MediaAutoplay })
						},
						{
							field: animatedReactionsField,
							getValue: () => settings.value.animatedReactions,
							setValue: (value) => settings.patch({ animatedReactions: value as AnimatedReactionsMode })
						}
					]
				},
				{
					id: 'animated-avatars',
					entries: [{
						field: animatedAvatarsField,
						getValue: () => settings.value.animatedAvatars,
						setValue: (value) => settings.patch({ animatedAvatars: value as AnimatedAvatarsMode })
					}]
				},
				{
					id: 'loading',
					title: 'Загрузка контента',
					entries: [{
						field: feedImageWidthField,
						getValue: () => settings.value.feedImageWidth,
						setValue: (value) => settings.patch({ feedImageWidth: value as FeedImageWidth })
					}]
				},
				{
					id: 'recommendations',
					entries: [{
						field: recommendationsField,
						getValue: () => settings.value.recommendations,
						setValue: (value) => settings.patch({ recommendations: value as RecommendationsMode })
					}]
				}
			]
		},
		{
			pageId: 'interface-users',
			folderId: 'interface',
			icon: 'profile',
			searchPath: 'Интерфейс › Пользователи',
			sections: [{
				id: 'users',
				entries: [
					{
						field: plusBadgesField,
						getValue: () => settings.value.plusBadges,
						setValue: (value) => settings.patch({ plusBadges: value as PlusBadgesMode })
					},
					{
						field: remarkViewField,
						getValue: () => settings.value.remarkView,
						setValue: (value) => settings.patch({ remarkView: value as RemarkView })
					}
				]
			}]
		},
		{
			pageId: 'interface-votes',
			folderId: 'interface',
			icon: 'votes',
			searchPath: 'Интерфейс › Оценки',
			emptyHint: 'У выбранной темы нет дополнительных настроек оценок.',
			sections: [
				{ id: 'votes', entries: themeEntries(group(THEME_GROUP_KEYS.votes), themeValues) },
				{
					id: 'reactions',
					entries: [],
					link: {
						title: 'Реестр реакций',
						subtitle: 'Вес реакций и подсчёт рейтинга',
						targetPageId: 'reactions',
						backTarget: { folderId: 'interface', pageId: 'interface-votes', title: 'Оценки' }
					}
				}
			]
		},
		{
			pageId: 'interface-comments',
			folderId: 'interface',
			icon: 'comments',
			searchPath: 'Интерфейс › Комментарии',
			sections: [
				{
					id: 'publication',
					title: 'Публикация',
					entries: [
						{
							field: autoUpvoteCommentsField,
							getValue: () => settings.value.autoUpvoteComments,
							setValue: (value) => settings.patch({ autoUpvoteComments: Boolean(value) })
						}
					]
				},
				{
					id: 'watermark',
					entries: [],
					link: {
						title: 'Невидимая подпись reDTF',
						subtitle: 'Скрытая метка клиента в ваших комментариях',
						targetPageId: 'app',
						backTarget: { folderId: 'interface', pageId: 'interface-comments', title: 'Комментарии' }
					}
				},
				{
					id: 'threads',
					entries: [
						// В темах без авто-панорамы ветки всегда сглаживаются.
						...(activeTheme.commentPanorama ? [{
							field: nestingField,
							getValue: () => settings.value.commentNesting,
							setValue: (value: SettingValue) => settings.patch({ commentNesting: value as NestingMode })
						}] : []),
						{
							field: virtualizationField,
							getValue: () => settings.value.commentVirtualization,
							setValue: (value) => settings.patch({ commentVirtualization: value as CommentVirtualization })
						}
					]
				},
				{ id: 'theme-comments', entries: themeEntries(group(THEME_GROUP_KEYS.comment), themeValues) },
				{
					id: 'badges',
					entries: [
						{
							field: clientBadgesField,
							getValue: () => settings.value.clientBadges,
							setValue: (value) => settings.patch({ clientBadges: value as ClientBadgesMode })
						},
						...(clientBadges === 'all' ? [{
							field: mobileBadgesPositionField,
							getValue: () => settings.value.mobileBadgesPosition,
							setValue: (value: SettingValue) => settings.patch({ mobileBadgesPosition: value as MobileBadgesPosition })
						}] : [])
					]
				}
			]
		},
		{
			pageId: 'interface-messages',
			folderId: 'interface',
			icon: 'messages',
			searchPath: 'Интерфейс › Сообщения',
			sections: [{ id: 'messages', entries: themeEntries(group(THEME_GROUP_KEYS.messages), themeValues) }]
		},
		{
			pageId: 'interface-editor',
			folderId: 'interface',
			icon: 'editor',
			searchPath: 'Интерфейс › Редактор',
			sections: [{
				id: 'editor',
				entries: [
					{
						field: smartTypographyField,
						getValue: () => settings.value.smartTypography,
						setValue: (value) => settings.patch({ smartTypography: Boolean(value) })
					},
					...themeEntries(group(THEME_GROUP_KEYS.editor), themeValues)
				]
			}]
		}
	];

	return pages.map((page) => ({
		...page,
		sections: page.sections.map((section) => ({
			...section,
			entries: section.entries.filter((entry) =>
				themeFieldSet.has(entry.field) || entry.field === transparencyField
					? isFieldVisible(entry.field, themeValues.value, themeFields, visibility)
					: isFieldVisible(entry.field, settings.value, undefined, visibility)
			)
		})).filter((section) => section.entries.length > 0 || section.link)
	}));
}

export function toSearchFieldGroups(pages: DeclarativePageConfig[]): DeclarativeFieldGroup[] {
	return pages.map((page) => ({
		pageId: page.pageId,
		folderId: page.folderId,
		icon: page.icon,
		path: page.searchPath,
		fields: page.sections.flatMap((section) => section.entries.map((entry) => entry.field))
	}));
}
