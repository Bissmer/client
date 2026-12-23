import { describe, expect, it } from 'vitest';
import type { MessengerMessage } from '$lib/api/types';
import { channelTime, dayLabel, sameGroup } from './view';

const at = (day: number, hours: number, minutes = 0, year = 2026) => new Date(year, 11, day, hours, minutes).getTime() / 1000;
const msg = (author: string, dtCreated: number): MessengerMessage => ({
	id: `${author}-${dtCreated}`,
	channelId: '11',
	type: 0,
	status: 2,
	dtCreated,
	author: { id: author, name: author },
	text: ''
});
const now = at(25, 12) * 1000;

describe('Личка: группы сообщений и подписи времени', () => {
	it('собирает в группу сообщения одного автора в пределах часа и одного дня', () => {
		const first = msg('11', at(24, 18));
		expect(sameGroup(first, msg('11', at(24, 18, 59)))).toBe(true);
		expect(sameGroup(first, msg('1', at(24, 18, 1)))).toBe(false);
		expect(sameGroup(first, msg('11', at(24, 19)))).toBe(false);
		expect(sameGroup(msg('11', at(24, 23, 50)), msg('11', at(25, 0, 5)))).toBe(false);
		expect(sameGroup(undefined, first)).toBe(false);
	});

	it('подписывает день и время последнего сообщения', () => {
		expect(dayLabel(at(25, 1), now)).toBe('Сегодня');
		expect(dayLabel(at(24, 23), now)).toBe('Вчера');
		expect(dayLabel(at(12, 13), now)).toBe('12 декабря');
		expect(dayLabel(at(12, 13, 0, 2025), now)).toBe('12 декабря 2025');
		expect(channelTime(at(25, 9, 5), now)).toBe('09:05');
		expect(channelTime(at(24, 21), now)).toBe('Вчера');
		expect(channelTime(at(23, 21), now)).toBe('23 дек');
	});
});
