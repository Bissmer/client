import type { ThemeComponents } from '$lib/themes/contract';

export type CalloutSide = 'left' | 'right' | 'top' | 'bottom';

interface BlueprintConfig {
	title: string;
	/** Компонент темы, который рисует образец; без него у темы этого элемента нет */
	component: keyof ThemeComponents;
	callouts: { key: string; side: CalloutSide }[];
}

/*
 * Элементы, которые можно настраивать визуально, и настройки вокруг них. Карточки стоят колонками по бокам образца
 * (сверху вниз) или рядами над и под ним (слева направо, для широких образцов вроде шапки); порядок повторяет положение
 * частей на образце, чтобы выноски не перекрещивались. Настройки, которых нет у темы или на этом устройстве, пропускаются
 * сами: их нет среди полей страницы. Элемент без единой карточки в редакторе не показывается.
 * Настройка может стоять у нескольких элементов (оценки есть и у поста, и у комментариев): «На образце» ведёт к первому.
 * Лежит отдельно от холста: экран настроек проверяет по списку, у каких полей есть часть на образце, не загружая редактор
 */
export const BLUEPRINTS = {
	header: {
		title: 'Шапка',
		component: 'HeaderPreview',
		callouts: [
			{ key: 'mobileTopBar', side: 'top' },
			{ key: 'searchBarMode', side: 'top' },
			{ key: 'createButtonPos', side: 'top' },
			{ key: 'headerBlur', side: 'bottom' },
			{ key: 'avatarOpensMenu', side: 'bottom' }
		]
	},
	post: {
		title: 'Пост',
		component: 'PostPagePreview',
		callouts: [
			{ key: 'contentWidth', side: 'left' },
			{ key: 'postMediaWidth', side: 'left' },
			{ key: 'repostsView', side: 'left' },
			{ key: 'votes', side: 'right' },
			{ key: 'arrowsSide', side: 'right' },
			{ key: 'arrowsOrder', side: 'right' }
		]
	},
	comments: {
		title: 'Комментарии',
		component: 'CommentPreview',
		callouts: [
			{ key: 'clientBadges', side: 'left' },
			{ key: 'animatedAvatars', side: 'left' },
			{ key: 'plusBadges', side: 'left' },
			{ key: 'mobileBadgesPosition', side: 'left' },
			{ key: 'votes', side: 'right' },
			{ key: 'arrowsSide', side: 'right' },
			{ key: 'arrowsOrder', side: 'right' },
			{ key: 'remarkView', side: 'right' }
		]
	},
	mobileBar: {
		title: 'Нижняя панель',
		component: 'MobileBarPreview',
		callouts: [
			{ key: 'mobileBarFloating', side: 'left' },
			{ key: 'mobileBarBlur', side: 'right' }
		]
	}
} satisfies Record<string, BlueprintConfig>;

export type BlueprintId = keyof typeof BLUEPRINTS;

export const BLUEPRINT_IDS = Object.keys(BLUEPRINTS) as BlueprintId[];

/** Название варианта без пометок «(по умолчанию)» и «(рекомендуется)»: в карточках и сводке значений они лишние */
export const shortTitle = (title: string) => title.replace(/\s*\((по умолчанию|рекомендуется)\)\s*$/, '');

export const hasCallout = (id: BlueprintId, key: string) => BLUEPRINTS[id].callouts.some((callout) => callout.key === key);

/** Элемент, на образце которого есть часть этой настройки (настройка может лежать на любой странице); `available` — какие элементы есть у темы */
export const blueprintOf = (key: string, available: (id: BlueprintId) => boolean = () => true) =>
	BLUEPRINT_IDS.find((id) => available(id) && hasCallout(id, key));
