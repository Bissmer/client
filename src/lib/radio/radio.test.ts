import { describe, expect, it, vi, beforeEach } from 'vitest';
import { PRESET_STATIONS, searchRadioBrowser, validateCustomStationUrl } from './catalog';
import { fetchNowPlaying, formatNowPlaying } from './nowPlaying';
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

	it('fetchNowPlaying разбирает трек из SomaFM, Radio Paradise, NTS, Nightride и Icecast', async () => {
		const soma = await fetchNowPlaying(PRESET_STATIONS[0], {
			fetchFn: vi.fn().mockResolvedValue(
				new Response(JSON.stringify({ songs: [{ artist: 'Boards of Canada', title: 'Roygbiv' }] }), { status: 200 })
			)
		});
		expect(formatNowPlaying(soma)).toBe('Boards of Canada — Roygbiv');

		const rp = await fetchNowPlaying(
			{ id: 'rp', name: 'RP', url: 'https://stream.radioparadise.com/mellow-128', source: 'preset' },
			{
				fetchFn: vi.fn().mockResolvedValue(
					new Response(
						JSON.stringify({ artist: 'Radiohead', title: 'Nude', cover: 'https://img.radioparadise.com/c.jpg' }),
						{ status: 200 }
					)
				)
			}
		);
		expect(rp).toEqual({ artist: 'Radiohead', title: 'Nude', cover: 'https://img.radioparadise.com/c.jpg' });

		const nts = await fetchNowPlaying(
			{ id: 'nts', name: 'NTS', url: 'https://stream-relay-geo.ntslive.net/stream', source: 'preset' },
			{
				fetchFn: vi.fn().mockResolvedValue(
					new Response(JSON.stringify({ results: [{ channel_name: '1', now: { broadcast_title: 'Flo Dill' } }] }), { status: 200 })
				)
			}
		);
		expect(formatNowPlaying(nts)).toBe('Flo Dill');

		const nightride = await fetchNowPlaying(
			{ id: 'nr', name: 'Nightride', url: 'https://stream.nightride.fm/chillsynth.mp3', source: 'preset' },
			{
				fetchFn: vi.fn().mockResolvedValue(
					new Response('data: [{"station":"chillsynth","artist":"HOME","title":"Resonance"}]\n\n', { status: 200 })
				)
			}
		);
		expect(formatNowPlaying(nightride)).toBe('HOME — Resonance');

		const icecast = await fetchNowPlaying(
			{ id: 'ic', name: 'Ice', url: 'https://radio.example.com/live', source: 'radiobrowser' },
			{
				fetchFn: vi.fn().mockResolvedValue(
					new Response(
						JSON.stringify({
							icestats: {
								source: [{ listenurl: 'https://radio.example.com/live', title: 'Daft Punk - Voyager' }]
							}
						}),
						{ status: 200 }
					)
				)
			}
		);
		expect(icecast).toEqual({ artist: 'Daft Punk', title: 'Voyager' });

		const unavailable = await fetchNowPlaying(
			{ id: 'none', name: 'None', url: 'https://no-cors.example.com/stream', source: 'custom' },
			{ fetchFn: vi.fn().mockRejectedValue(new TypeError('Failed to fetch')) }
		);
		expect(unavailable).toBeNull();
	});
});
