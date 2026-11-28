import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import CommentEmbed from './CommentEmbed.svelte';
import { attachmentImageUrl, attachmentThumbUrl } from './attachments';
import type { CommentMedia } from '$lib/api/types';

const ICON = 'https://leonardo.osnova.io/ico/store.steampowered.com';
const media = (type: string, data: object) => ({ type, data }) as CommentMedia;
const html = (item: CommentMedia) => render(CommentEmbed, { props: { media: item, postId: 1, commentId: 2 } }).body;

describe('CommentEmbed', () => {
	it('рисует карточку ссылки и берёт домен из адреса, если DTF его не прислал', () => {
		const body = html(media('link', { url: 'https://habr.com/ru/', title: 'Хабр', description: 'Статьи', image: null }));

		expect(body).toContain('href="https://habr.com/ru/"');
		expect(body).toContain('Хабр');
		expect(body).toContain('Статьи');
		expect(body).toContain('habr.com');
		expect(body).not.toContain('<img');
	});

	it('не делает ссылку из небезопасного адреса', () => {
		const body = html(media('link', { url: 'javascript:alert(1)', title: 'x' }));

		expect(body).not.toContain('javascript:');
		expect(body).toContain('Неизвестный блок');
	});

	it('показывает превью и кнопку видео, плеер до нажатия не грузит', () => {
		const body = html(
			media('video', {
				thumbnail: { data: { uuid: '185bb864-8d17-5483-9f05-fbdf6828be0d', color: '3f322c' } },
				width: 800,
				height: 450,
				external_service: { name: 'youtube', id: 'Fs_2l-0OJdc' }
			})
		);

		expect(body).toContain('185bb864-8d17-5483-9f05-fbdf6828be0d');
		expect(body).toContain('#ui_youtube');
		expect(body).not.toContain('<iframe');
	});

	it('видео неизвестного сервиса остаётся заглушкой', () => {
		expect(html(media('video', { external_service: { name: 'vimeo', id: '1' } }))).toContain('Неизвестный блок');
	});

	it('значок сайта берёт только с Leonardo', () => {
		expect(attachmentImageUrl(ICON, 128)).toBe(ICON);
		expect(attachmentImageUrl('https://evil.example/a.png', 128)).toBeUndefined();
		expect(attachmentThumbUrl(media('link', { image: { data: { uuid: ICON } } }), 160)).toBe(ICON);
	});
});
