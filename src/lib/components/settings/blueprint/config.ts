import type { ThemeComponents } from '$lib/themes/contract';

export type CalloutSide = 'left' | 'right' | 'top' | 'bottom';

interface BlueprintConfig {
	title: string;
	/** Вид того же элемента в другом месте («В ленте», «В посте»): элементы с общим `title` и разными `variant` — одна вкладка с переключателем */
	variant?: string;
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
 * Варианты одного элемента стоят подряд: свайп и клавиши [ и ] проходят их по порядку.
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
			{ key: 'postTitleInBar', side: 'bottom' },
			{ key: 'hideTopBarOnScroll', side: 'bottom' },
			{ key: 'avatarOpensMenu', side: 'bottom' }
		]
	},
	feedPost: {
		title: 'Пост',
		variant: 'В ленте',
		component: 'PostCardPreview',
		callouts: [
			{ key: 'contentWidth', side: 'left' },
			{ key: 'remarkView', side: 'left' },
			{ key: 'feedMediaClick', side: 'left' },
			{ key: 'repostsView', side: 'left' },
			{ key: 'votes', side: 'right' },
			{ key: 'arrowsSide', side: 'right' },
			{ key: 'arrowsOrder', side: 'right' }
		]
	},
	post: {
		title: 'Пост',
		variant: 'В посте',
		component: 'PostPagePreview',
		callouts: [
			{ key: 'contentWidth', side: 'left' },
			{ key: 'floatingContent', side: 'left' },
			{ key: 'postMediaWidth', side: 'left' },
			{ key: 'repostsView', side: 'left' },
			{ key: 'votes', side: 'right' },
			{ key: 'arrowsSide', side: 'right' },
			{ key: 'arrowsOrder', side: 'right' },
			{ key: 'floatingActions', side: 'right' }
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
			{ key: 'autoUpvoteComments', side: 'right' },
			{ key: 'swipeColumn', side: 'right' },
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

/** Вкладки редактора: элементы с общим названием (варианты) идут одной вкладкой, в порядке `ids` */
export function blueprintGroups(ids: BlueprintId[]): { title: string; ids: BlueprintId[] }[] {
	const groups: { title: string; ids: BlueprintId[] }[] = [];
	for (const id of ids) {
		const title = BLUEPRINTS[id].title;
		const group = groups.find((each) => each.title === title);
		if (group) group.ids.push(id);
		else groups.push({ title, ids: [id] });
	}
	return groups;
}

/** Название варианта без пометок «(по умолчанию)» и «(рекомендуется)»: в карточках и сводке значений они лишние */
export const shortTitle = (title: string) => title.replace(/\s*\((по умолчанию|рекомендуется)\)\s*$/, '');

export const variantOf = (id: BlueprintId): string | undefined => (BLUEPRINTS[id] as BlueprintConfig).variant;

export const hasCallout =(id: BlueprintId, key: string) => BLUEPRINTS[id].callouts.some((callout) => callout.key === key);

/** Элемент, на образце которого есть часть этой настройки (настройка может лежать на любой странице); `available` — какие элементы есть у темы */
export const blueprintOf = (key: string, available: (id: BlueprintId) => boolean = () => true) =>
	BLUEPRINT_IDS.find((id) => available(id) && hasCallout(id, key));
