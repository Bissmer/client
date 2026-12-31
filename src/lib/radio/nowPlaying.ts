import type { RadioStation } from './catalog';

export interface NowPlaying {
	title: string;
	artist?: string;
	cover?: string;
}

export function formatNowPlaying(np: NowPlaying | null): string | null {
	if (!np) return null;
	const title = np.title.trim();
	const artist = np.artist?.trim();
	if (!title) return null;
	return artist ? `${artist} — ${title}` : title;
}

function splitArtistTitle(raw: string): NowPlaying | null {
	const text = raw.trim().replace(/\s+/g, ' ');
	if (!text) return null;
	const sep = text.indexOf(' - ');
	if (sep > 0 && sep < text.length - 3) {
		return {
			artist: text.slice(0, sep).trim(),
			title: text.slice(sep + 3).trim()
		};
	}
	return { title: text };
}

async function fetchJson(url: string, fetchFn: typeof fetch, signal?: AbortSignal): Promise<any | null> {
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), 5000);
	try {
		const combined =
			signal && typeof AbortSignal.any === 'function'
				? AbortSignal.any([signal, controller.signal])
				: controller.signal;
		const res = await fetchFn(url, { headers: { Accept: 'application/json' }, signal: combined });
		clearTimeout(timer);
		if (!res.ok) return null;
		return await res.json();
	} catch {
		clearTimeout(timer);
		return null;
	}
}

async function fetchSomaFm(pathname: string, fetchFn: typeof fetch, signal?: AbortSignal): Promise<NowPlaying | null> {
	const match = pathname.match(/^\/([a-z0-9]+)(?:-|\.)/i);
	if (!match) return null;
	const data = await fetchJson(`https://somafm.com/songs/${match[1].toLowerCase()}.json`, fetchFn, signal);
	const song = data?.songs?.[0];
	if (!song?.title) return null;
	return {
		title: String(song.title).trim(),
		artist: song.artist ? String(song.artist).trim() : undefined
	};
}

async function fetchRadioParadise(pathname: string, fetchFn: typeof fetch, signal?: AbortSignal): Promise<NowPlaying | null> {
	const lower = pathname.toLowerCase();
	const chan = lower.includes('mellow') ? 1 : lower.includes('rock') ? 2 : lower.includes('global') ? 3 : 0;
	const data = await fetchJson(`https://api.radioparadise.com/api/now_playing?chan=${chan}`, fetchFn, signal);
	if (!data?.title) return null;
	const cover = typeof data.cover === 'string' && data.cover.startsWith('https://') ? data.cover : undefined;
	return {
		title: String(data.title).trim(),
		artist: data.artist ? String(data.artist).trim() : undefined,
		cover
	};
}

async function fetchNts(pathname: string, fetchFn: typeof fetch, signal?: AbortSignal): Promise<NowPlaying | null> {
	const channel = pathname.includes('stream2') ? '2' : '1';
	const data = await fetchJson('https://www.nts.live/api/v2/live', fetchFn, signal);
	const entry = Array.isArray(data?.results)
		? data.results.find((r: any) => String(r?.channel_name) === channel)
		: null;
	const title = entry?.now?.broadcast_title?.trim();
	return title ? { title } : null;
}

async function fetchNightride(pathname: string, fetchFn: typeof fetch, signal?: AbortSignal): Promise<NowPlaying | null> {
	const slug = pathname.replace(/^\//, '').replace(/\.[a-z0-9]+$/i, '').toLowerCase();
	if (!slug) return null;

	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), 5000);
	try {
		const combined =
			signal && typeof AbortSignal.any === 'function'
				? AbortSignal.any([signal, controller.signal])
				: controller.signal;
		const res = await fetchFn('https://nightride.fm/meta', { signal: combined });
		if (!res.ok) return null;

		let text = '';
		if (res.body?.getReader) {
			const reader = res.body.getReader();
			const decoder = new TextDecoder();
			while (text.length < 32768) {
				const { done, value } = await reader.read();
				if (done) break;
				text += decoder.decode(value, { stream: true });
				if (text.includes('\n\n') || text.includes('\r\n\r\n')) break;
			}
			controller.abort();
		} else {
			text = await res.text();
		}

		const line = text.split(/\r?\n/).find((l) => l.startsWith('data:'));
		if (!line) return null;
		const payload = JSON.parse(line.slice(5).trim());
		const list = Array.isArray(payload) ? payload : [payload];
		const match = list.find((item: any) => String(item?.station || '').toLowerCase() === slug);
		if (!match?.title) return null;
		return {
			title: String(match.title).trim(),
			artist: match.artist ? String(match.artist).trim() : undefined
		};
	} catch {
		return null;
	} finally {
		clearTimeout(timer);
	}
}

async function fetchIcecastStatus(parsed: URL, fetchFn: typeof fetch, signal?: AbortSignal): Promise<NowPlaying | null> {
	const statusUrl = new URL('/status-json.xsl', parsed.origin).toString();
	const data = await fetchJson(statusUrl, fetchFn, signal);
	const rawSources = data?.icestats?.source;
	if (!rawSources) return null;
	const sources = Array.isArray(rawSources) ? rawSources : [rawSources];
	const mount = parsed.pathname.toLowerCase();

	const match =
		sources.find((s: any) => typeof s?.listenurl === 'string' && s.listenurl.toLowerCase().endsWith(mount)) ||
		(sources.length === 1 ? sources[0] : null);
	if (!match) return null;

	const rawTitle = match.title || match.yp_currently_playing;
	if (typeof rawTitle !== 'string' || !rawTitle.trim()) return null;
	if (typeof match.artist === 'string' && match.artist.trim()) {
		return { artist: match.artist.trim(), title: rawTitle.trim() };
	}
	return splitArtistTitle(rawTitle);
}

/** Запрашивает текущий трек у станции, если её API поддерживает CORS-метаданные; при недоступности тихо возвращает null */
export async function fetchNowPlaying(
	station: RadioStation,
	options: { signal?: AbortSignal; fetchFn?: typeof fetch } = {}
): Promise<NowPlaying | null> {
	const { signal, fetchFn = fetch } = options;
	let parsed: URL;
	try {
		parsed = new URL(station.url);
	} catch {
		return null;
	}
	const host = parsed.hostname.toLowerCase();

	if (host.endsWith('somafm.com')) {
		return fetchSomaFm(parsed.pathname, fetchFn, signal);
	}
	if (host.endsWith('radioparadise.com')) {
		return fetchRadioParadise(parsed.pathname, fetchFn, signal);
	}
	if (host.endsWith('ntslive.net')) {
		return fetchNts(parsed.pathname, fetchFn, signal);
	}
	if (host.endsWith('nightride.fm')) {
		return fetchNightride(parsed.pathname, fetchFn, signal);
	}

	return fetchIcecastStatus(parsed, fetchFn, signal);
}
