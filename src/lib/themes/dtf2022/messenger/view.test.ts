import { describe, expect, it } from 'vitest';
import type { MessengerMessage } from '$lib/api/types';
import { channelTime, dateLabel, dayLabel, groupByDay, plainChannelTime, plainPreviewText, sameGroup } from './view';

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

	it('раскладывает переписку по дням', () => {
		const items = [msg('11', at(24, 23, 50)), msg('1', at(25, 0, 5)), msg('11', at(25, 9))];
		expect(groupByDay(items).map((group) => group.messages.length)).toEqual([1, 2]);
	});

	it('в каноническом виде подписывает время и автора, как DTF', () => {
		expect(dateLabel(at(25, 1), now)).toBe('25 декабря');
		expect(plainChannelTime(at(24, 21), now)).toBe('21:00');
		expect(plainChannelTime(at(23, 9), now)).toBe('Ср');
		expect(plainChannelTime(at(12, 13), now)).toBe('12.12.26');
		const channel = { id: '11', idOriginal: 'h', type: 1, title: '', dtCreated: 0, dtUpdated: 0, unreadCount: 0, lastMessage: { ...msg('11', at(25, 9)), media: [{ type: 'image' }] } };
		expect(plainPreviewText(channel, true)).toBe('Изображение');
		expect(plainPreviewText({ ...channel, type: 2 }, true)).toBe('Вы: Изображение');
		expect(plainPreviewText({ ...channel, type: 2 }, false)).toBe('11: Изображение');
	});
});
