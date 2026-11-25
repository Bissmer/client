import { describe, expect, it } from 'vitest';
import { parsePushMessage } from './pushMessage';

describe('parsePushMessage', () => {
	it('ответ на комментарий: текст в заголовке, переход к комментарию', () => {
		const text = JSON.stringify({
			title: '',
			body: 'DonnerTech ответил на комментарий к посту',
			icon: 'https://leonardo.osnova.io/43a3c177/',
			badge: null,
			tag: null,
			url: 'https://dtf.ru/id626676/5174801-novoe-prilozhenie?comment=70242806'
		});
		expect(parsePushMessage(text)).toEqual({
			title: 'DonnerTech ответил на комментарий к посту',
			body: undefined,
			icon: 'https://leonardo.osnova.io/43a3c177/',
			path: '/post/5174801?comment=70242806'
		});
	});

	it('пост без комментария и непустой title', () => {
		expect(parsePushMessage(JSON.stringify({ title: 'DTF', body: 'Новый пост', url: 'https://dtf.ru/games/5220898-atomic' }))).toEqual({
			title: 'DTF',
			body: 'Новый пост',
			icon: undefined,
			path: '/post/5220898'
		});
	});

	it('неизвестный адрес, пустое и битое тело ведут в уведомления', () => {
		expect(parsePushMessage(JSON.stringify({ body: 'Сообщение', url: 'https://dtf.ru/settings/notifications' })).path).toBe('/notifications');
		expect(parsePushMessage(JSON.stringify({ body: 'Где-то', url: 'https://example.com/1-x' })).path).toBe('/notifications');
		expect(parsePushMessage('')).toEqual({ title: 'DTF', body: undefined, icon: undefined, path: '/notifications' });
		expect(parsePushMessage('{не json')).toEqual({ title: 'DTF', body: undefined, icon: undefined, path: '/notifications' });
		expect(parsePushMessage('null').path).toBe('/notifications');
	});
});
