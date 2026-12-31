import { describe, expect, it, vi, beforeEach } from 'vitest';
import { PRESET_STATIONS, searchRadioBrowser, validateCustomStationUrl } from './catalog';
import { radio } from './player.svelte';

describe('radio catalog & player', () => {
	beforeEach(() => {
		vi.restoreAllMocks();
		radio.pause();
		for (const fav of [...radio.favorites]) radio.toggleFavorite(fav);
		for (const custom of [...radio.custom]) radio.removeCustom(custom.id);
	});

	it('validateCustomStationUrl принимает только валидные HTTPS-ссылки', () => {
		expect(validateCustomStationUrl('https://stream.example.com/live.mp3')).toBe('https://stream.example.com/live.mp3');
		expect(validateCustomStationUrl('  https://stream.example.com/radio  ')).toBe('https://stream.example.com/radio');
		expect(validateCustomStationUrl('http://insecure.example.com/live.mp3')).toBeNull();
		expect(validateCustomStationUrl('javascript:alert(1)')).toBeNull();
		expect(validateCustomStationUrl('not-a-url')).toBeNull();
	});

	it('searchRadioBrowser фильтрует HTTP/HLS/битые потоки, дедуплицирует и делает failover по зеркалам', async () => {
		const fetchMock = vi
			.fn()
			.mockResolvedValueOnce(new Response('Down', { status: 503 }))
			.mockResolvedValueOnce(
				new Response(
					JSON.stringify([
						{
							stationuuid: '1',
							name: '  Good   Synth ',
							url_resolved: 'https://good.example.com/synth.mp3',
							tags: 'synthwave',
							countrycode: 'DE',
							bitrate: 192,
							lastcheckok: 1,
							hls: 0
						},
						{
							stationuuid: '2',
							name: 'Duplicate URL',
							url_resolved: 'https://good.example.com/synth.mp3',
							lastcheckok: 1,
							hls: 0
						},
						{
							stationuuid: '3',
							name: 'Plain HTTP',
							url_resolved: 'http://plain.example.com/live.mp3',
							lastcheckok: 1,
							hls: 0
						},
						{
							stationuuid: '4',
							name: 'Broken Station',
							url_resolved: 'https://broken.example.com/live.mp3',
							lastcheckok: 0,
							hls: 0
						},
						{
							stationuuid: '5',
							name: 'HLS Playlist',
							url_resolved: 'https://hls.example.com/stream.m3u8',
							lastcheckok: 1,
							hls: 0
						}
					]),
					{ status: 200, headers: { 'Content-Type': 'application/json' } }
				)
			);

		const list = await searchRadioBrowser({ query: 'synth', fetchFn: fetchMock });

		expect(fetchMock).toHaveBeenCalledTimes(2);
		expect(list).toHaveLength(1);
		expect(list[0]).toMatchObject({
			id: 'rb:1',
			name: 'Good Synth',
			url: 'https://good.example.com/synth.mp3',
			country: 'DE',
			bitrate: 192,
			source: 'radiobrowser'
		});
	});

	it('избранное, свои потоки и громкость работают и ограничиваются корректно', () => {
		const st = PRESET_STATIONS[0];
		expect(radio.isFavorite(st.id)).toBe(false);
		radio.toggleFavorite(st);
		expect(radio.isFavorite(st.id)).toBe(true);
		radio.toggleFavorite(st);
		expect(radio.isFavorite(st.id)).toBe(false);

		const custom = radio.addCustom('Моё радио', 'https://my.example.com/stream.mp3');
		expect(radio.custom).toHaveLength(1);
		expect(custom.name).toBe('Моё радио');
		expect(() => radio.addCustom('HTTP', 'http://bad.example.com/a.mp3')).toThrow();

		radio.removeCustom(custom.id);
		expect(radio.custom).toHaveLength(0);

		radio.setVolume(2);
		expect(radio.volume).toBe(1);
		radio.setVolume(0);
		expect(radio.muted).toBe(true);
		radio.toggleMute();
		expect(radio.muted).toBe(false);
		expect(radio.volume).toBe(0.5);
	});
});
