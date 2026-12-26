import { describe, expect, it } from 'vitest';
import { currentSeason, untilNewYear } from './season';

describe('сезон праздничного оформления', () => {
	it.each([
		[2026, 11, 30, undefined],
		[2026, 12, 1, 'winter'],
		[2026, 12, 19, 'winter'],
		[2026, 12, 20, 'newyear'],
		[2027, 1, 14, 'newyear'],
		[2027, 1, 15, 'winter'],
		[2028, 2, 29, 'winter'],
		[2027, 3, 1, undefined]
	])('%i-%i-%i → %s', (year, month, day, season) => {
		expect(currentSeason(new Date(year, month - 1, day, 23, 59))).toBe(season);
	});

	it('до полуночи 31 декабря — минута, сразу после неё — почти год', () => {
		expect(untilNewYear(new Date(2026, 11, 31, 23, 59))).toBe(60_000);
		expect(untilNewYear(new Date(2027, 0, 1))).toBe(365 * 86_400_000);
	});
});
