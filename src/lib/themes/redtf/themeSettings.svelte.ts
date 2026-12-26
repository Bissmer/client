import { currentSeason, type SeasonId } from '$lib/season';
import { activeThemeSettings } from '../settings.svelte';

/**
 * Вид оценок у постов и комментариев:
 * likes — лайк/дизлайк (DTF начала 2023), rating — стрелки ±, reactions — реакции, как сейчас на сайте.
 * Варианты и подписи описаны в theme.ts, значение хранится в настройках выбранной темы (в том числе форка).
 */
export type VotesStyle = 'likes' | 'rating' | 'reactions';
export type MessengerPos = 'header' | 'sidebar' | 'menu';

export const themeSettings = {
	get votes(): VotesStyle {
		return activeThemeSettings().value.votes as VotesStyle;
	},
	/** Сторона стрелок оценки: в футере поста и в строке действий комментария */
	get arrowsSide(): 'left' | 'right' {
		return activeThemeSettings().value.arrowsSide as 'left' | 'right';
	},
	/** Порядок стрелок оценки: 'down-up' (вниз / вверх) или 'up-down' (вверх / вниз) */
	get arrowsOrder(): 'down-up' | 'up-down' {
		return (activeThemeSettings().value.arrowsOrder as 'down-up' | 'up-down') ?? 'down-up';
	},
	/** Выбор действия свайпа по комментарию: 'list' (выделение по кнопкам) или 'drum' (выбранное в центре, как в Telegram X) */
	get swipeColumn(): 'list' | 'drum' {
		return activeThemeSettings().value.swipeColumn === 'drum' ? 'drum' : 'list';
	},
	/** Использовать продвинутые эффекты прозрачности и размытия */
	get transparencyEffects(): boolean {
		const val = activeThemeSettings().value.transparencyEffects;
		if (typeof val === 'boolean') return val;
		if (typeof window === 'undefined') return true;
		return !window.matchMedia?.('(prefers-reduced-transparency: reduce)').matches;
	},
	/**
	 * Идущий сейчас сезон праздничного оформления, если оно не выключено.
	 * ponytail: дата не реактивна, открытое приложение сменит сезон после перезапуска; понадобится точнее — таймер до границы сезона
	 */
	get season(): SeasonId | undefined {
		return activeThemeSettings().value.season === false ? undefined : currentSeason();
	},
	/** Блюр верхней панели */
	get headerBlur(): boolean {
		return activeThemeSettings().value.headerBlur === true;
	},
	/** Заголовок поста в верхней панели смартфона */
	get postTitleInBar(): boolean {
		return activeThemeSettings().value.postTitleInBar === true;
	},
	/** Верхняя панель смартфона уезжает при прокрутке вниз */
	get hideTopBarOnScroll(): boolean {
		return activeThemeSettings().value.hideTopBarOnScroll === true;
	},
	/** Блюр мобильного бара */
	get mobileBarBlur(): boolean {
		return activeThemeSettings().value.mobileBarBlur === true;
	},
	/** Плавающий мобильный бар */
	get mobileBarFloating(): boolean {
		return activeThemeSettings().value.mobileBarFloating === true;
	},
	/** Клик на аватар в шапке открывает меню вместо перехода в профиль */
	get avatarOpensMenu(): boolean {
		return activeThemeSettings().value.avatarOpensMenu !== false;
	},
	/** Расположение кнопки «Создать»: 'top' (сверху в шапке) или 'sidebar' (на левом сайдбаре) */
	get createButtonPos(): 'top' | 'sidebar' {
		return (activeThemeSettings().value.createButtonPos as 'top' | 'sidebar') ?? 'top';
	},
	/** Блоки правой колонки, или ничего: Live показывается одна, топ и популярные комментарии — вместе или по отдельности */
	get rightBar(): { topBlogs: boolean; popularComments: boolean; live: boolean } | undefined {
		const values = activeThemeSettings().value;
		if (values.rightBar === 'live') return { topBlogs: false, popularComments: false, live: true };
		if (values.rightBar !== 'widgets') return undefined;
		const topBlogs = values.rightBarTopBlogs !== false;
		const popularComments = values.rightBarPopularComments !== false;
		return topBlogs || popularComments ? { topBlogs, popularComments, live: false } : undefined;
	},
	/** Режим строки поиска: 'always' (всегда) или 'button' (скрывать за кнопкой) */
	get searchBarMode(): 'always' | 'button' {
		return (activeThemeSettings().value.searchBarMode as 'always' | 'button') ?? 'always';
	},
	/** Ширина медиа: 'full' (до краёв), 'content' (по тексту на странице поста) или 'everywhere' (по тексту и в ленте) */
	get postMediaWidth(): 'full' | 'content' | 'everywhere' {
		const value = activeThemeSettings().value.postMediaWidth;
		return value === 'content' || value === 'everywhere' ? value : 'full';
	},
	/** Отладка: поднять панель редактора над клавиатурой на поправку (костыль для Chrome на Android, см. EditorToolbar) */
	get keyboardBarGap(): boolean {
		return activeThemeSettings().value.keyboardBarGap === true;
	},
	/** Расположение кнопки «Сообщения» на десктопе: 'header' (мини-окно), 'sidebar' или 'menu' (страница) */
	get messengerPos(): MessengerPos {
		const value = activeThemeSettings().value.messengerPos;
		return value === 'sidebar' || value === 'menu' ? value : 'header';
	}
};
