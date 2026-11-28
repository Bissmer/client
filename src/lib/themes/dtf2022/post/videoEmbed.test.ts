import { describe, expect, it } from 'vitest';
import { videoEmbedSrc } from './videoEmbed';

describe('videoEmbedSrc', () => {
	it('собирает адрес для youtube и coub', () => {
		expect(videoEmbedSrc({ name: 'youtube', id: 'abc_1-Z' })).toBe('https://www.youtube-nocookie.com/embed/abc_1-Z?autoplay=1');
		expect(videoEmbedSrc({ name: 'coub', id: '45bzpr' })).toBe('https://coub.com/embed/45bzpr?autostart=true&muted=false');
	});

	it('передаёт youtube секунду начала, но не ноль и не мусор', () => {
		expect(videoEmbedSrc({ name: 'youtube', id: 'abc' }, 31)).toBe('https://www.youtube-nocookie.com/embed/abc?autoplay=1&start=31');
		for (const start of [0, -5, 1.5, '3&x' as unknown as number]) {
			expect(videoEmbedSrc({ name: 'youtube', id: 'abc' }, start)).toBe('https://www.youtube-nocookie.com/embed/abc?autoplay=1');
		}
	});

	it('отбрасывает чужие сервисы и мусорный id', () => {
		expect(videoEmbedSrc({ name: 'vimeo', id: '1' })).toBeNull();
		expect(videoEmbedSrc({ name: 'coub', id: '../x?y' })).toBeNull();
		expect(videoEmbedSrc(undefined)).toBeNull();
	});
});
