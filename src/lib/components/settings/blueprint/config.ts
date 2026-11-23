import type { ThemeComponents } from '$lib/themes/contract';

/*
 * Какие элементы можно настраивать визуально и какие настройки стоят вокруг них. Колонки идут сверху вниз,
 * порядок повторяет положение частей на образце, чтобы выноски не перекрещивались. Настройки, которых нет у темы
 * или на этом устройстве, пропускаются сами: их нет среди полей страницы.
 * Лежит отдельно от холста: экран настроек проверяет по списку, у каких полей есть часть на образце, не загружая редактор
 */
export const BLUEPRINTS = {
	comments: {
		title: 'Комментарии',
		// Компонент темы, который рисует образец; без него у темы этого редактора нет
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
	}
} satisfies Record<string, { title: string; component: keyof ThemeComponents; callouts: { key: string; side: 'left' | 'right' }[] }>;

export type BlueprintId = keyof typeof BLUEPRINTS;

/** Название варианта без пометок «(по умолчанию)» и «(рекомендуется)»: в карточках и сводке значений они лишние */
export const shortTitle = (title: string) => title.replace(/\s*\((по умолчанию|рекомендуется)\)\s*$/, '');

export const hasCallout = (id: BlueprintId, key: string) => BLUEPRINTS[id].callouts.some((callout) => callout.key === key);

/** Редактор, в котором у настройки есть часть на образце (настройка может лежать на любой странице) */
export const blueprintOf = (key: string) => (Object.keys(BLUEPRINTS) as BlueprintId[]).find((id) => hasCallout(id, key));
