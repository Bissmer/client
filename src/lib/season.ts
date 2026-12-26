/*
 * Сезоны праздничного оформления: какой идёт сейчас. Чем именно украшать, решает тема.
 * Модуль попадает в ранний скрипт запуска (themes/bootstrap.ts): без зависимостей и состояния.
 * Подробнее: docs/architecture/seasons.md
 */

/** Первый подошедший побеждает. Даты — «месяц * 100 + день», включительно; конец меньше начала — сезон идёт через Новый год */
const SEASONS = [
	{ id: 'newyear', from: 1220, to: 114 },
	{ id: 'winter', from: 1201, to: 229 }
] as const;

export type SeasonId = (typeof SEASONS)[number]['id'];

/** Сезон на дату по местному времени */
export function currentSeason(now = new Date()): SeasonId | undefined {
	const day = (now.getMonth() + 1) * 100 + now.getDate();
	return SEASONS.find(({ from, to }) => (from <= to ? day >= from && day <= to : day >= from || day <= to))?.id;
}

/** Сколько мс до ближайшей новогодней полуночи по местному времени */
export const untilNewYear = (now = new Date()) => new Date(now.getFullYear() + 1, 0, 1).getTime() - now.getTime();
