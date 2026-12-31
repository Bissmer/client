export interface RadioStation {
	id: string;
	name: string;
	url: string;
	tags?: string;
	country?: string;
	favicon?: string;
	source: 'preset' | 'radiobrowser' | 'custom';
	homepage?: string;
	bitrate?: number;
}

/** Проверенные HTTPS-станции без рекламы, работающие напрямую в браузере */
export const PRESET_STATIONS: RadioStation[] = [
	{
		id: 'preset:somafm-groovesalad',
		name: 'SomaFM — Groove Salad',
		url: 'https://ice4.somafm.com/groovesalad-128-mp3',
		tags: 'ambient, downtempo, chill',
		country: 'US',
		homepage: 'https://somafm.com/groovesalad/',
		bitrate: 128,
		source: 'preset'
	},
	{
		id: 'preset:somafm-spacestation',
		name: 'SomaFM — Space Station',
		url: 'https://ice4.somafm.com/spacestation-128-mp3',
		tags: 'space, ambient, electronic',
		country: 'US',
		homepage: 'https://somafm.com/spacestation/',
		bitrate: 128,
		source: 'preset'
	},
	{
		id: 'preset:somafm-defcon',
		name: 'SomaFM — DEF CON Radio',
		url: 'https://ice4.somafm.com/defcon-128-mp3',
		tags: 'electronic, hacker, techno',
		country: 'US',
		homepage: 'https://somafm.com/defcon/',
		bitrate: 128,
		source: 'preset'
	},
	{
		id: 'preset:somafm-vaporwaves',
		name: 'SomaFM — Vaporwaves',
		url: 'https://ice4.somafm.com/vaporwaves-128-mp3',
		tags: 'vaporwave, synth, retro',
		country: 'US',
		homepage: 'https://somafm.com/vaporwaves/',
		bitrate: 128,
		source: 'preset'
	},
	{
		id: 'preset:nightride',
		name: 'Nightride FM',
		url: 'https://stream.nightride.fm/nightride.mp3',
		tags: 'synthwave, retrowave',
		country: 'EU',
		homepage: 'https://nightride.fm/',
		bitrate: 320,
		source: 'preset'
	},
	{
		id: 'preset:chillsynth',
		name: 'Nightride — Chillsynth',
		url: 'https://stream.nightride.fm/chillsynth.mp3',
		tags: 'chillsynth, ambient, lofi',
		country: 'EU',
		homepage: 'https://nightride.fm/',
		bitrate: 320,
		source: 'preset'
	},
	{
		id: 'preset:darksynth',
		name: 'Nightride — Darksynth',
		url: 'https://stream.nightride.fm/darksynth.mp3',
		tags: 'darksynth, cyberpunk',
		country: 'EU',
		homepage: 'https://nightride.fm/',
		bitrate: 320,
		source: 'preset'
	},
	{
		id: 'preset:radioparadise-main',
		name: 'Radio Paradise — Main Mix',
		url: 'https://stream.radioparadise.com/aac-128',
		tags: 'eclectic, indie, rock',
		country: 'US',
		homepage: 'https://radioparadise.com/',
		bitrate: 128,
		source: 'preset'
	},
	{
		id: 'preset:radioparadise-mellow',
		name: 'Radio Paradise — Mellow',
		url: 'https://stream.radioparadise.com/mellow-128',
		tags: 'mellow, acoustic, chill',
		country: 'US',
		homepage: 'https://radioparadise.com/',
		bitrate: 128,
		source: 'preset'
	},
	{
		id: 'preset:nts-1',
		name: 'NTS Radio 1',
		url: 'https://stream-relay-geo.ntslive.net/stream',
		tags: 'underground, electronic, eclectic',
		country: 'UK',
		homepage: 'https://www.nts.live/',
		bitrate: 128,
		source: 'preset'
	},
	{
		id: 'preset:listen-moe-jpop',
		name: 'LISTEN.moe — J-Pop',
		url: 'https://listen.moe/fallback',
		tags: 'jpop, anime',
		country: 'JP',
		homepage: 'https://listen.moe/',
		bitrate: 128,
		source: 'preset'
	}
];

export const RADIO_TAGS = [
	'lofi',
	'synthwave',
	'electronic',
	'ambient',
	'rock',
	'jazz',
	'russian',
	'classical',
	'gaming'
] as const;

const RADIO_BROWSER_MIRRORS = [
	'https://de1.api.radio-browser.info',
	'https://fi1.api.radio-browser.info',
	'https://all.api.radio-browser.info'
];

const PLAYLIST_EXT_RE = /\.(m3u8?|pls|xspf|asx)(\?|$)/i;

/** Проверяет и нормализует пользовательский адрес потока (только HTTPS) */
export function validateCustomStationUrl(raw: string): string | null {
	const trimmed = raw.trim();
	if (!trimmed) return null;
	try {
		const parsed = new URL(trimmed);
		if (parsed.protocol !== 'https:') return null;
		return parsed.toString();
	} catch {
		return null;
	}
}

interface RadioBrowserEntry {
	stationuuid?: string;
	name?: string;
	url?: string;
	url_resolved?: string;
	tags?: string;
	countrycode?: string;
	favicon?: string;
	homepage?: string;
	bitrate?: number;
	lastcheckok?: number;
	hls?: number;
}

export interface RadioSearchOptions {
	query?: string;
	tag?: string;
	limit?: number;
	signal?: AbortSignal;
	fetchFn?: typeof fetch;
}

function mapRadioBrowserList(items: RadioBrowserEntry[]): RadioStation[] {
	const seen = new Set<string>();
	const out: RadioStation[] = [];
	for (const item of items) {
		if (item.lastcheckok === 0 || item.hls === 1) continue;
		const streamUrl = (item.url_resolved || item.url || '').trim();
		if (!streamUrl.startsWith('https://') || PLAYLIST_EXT_RE.test(streamUrl)) continue;
		const name = (item.name || '').trim().replace(/\s+/g, ' ');
		if (!name || seen.has(streamUrl)) continue;
		seen.add(streamUrl);
		const favicon = item.favicon?.trim();
		out.push({
			id: `rb:${item.stationuuid || streamUrl}`,
			name,
			url: streamUrl,
			tags: item.tags?.trim() || undefined,
			country: item.countrycode?.trim() || undefined,
			favicon: favicon?.startsWith('https://') ? favicon : undefined,
			homepage: item.homepage?.trim().startsWith('https://') ? item.homepage.trim() : undefined,
			bitrate: item.bitrate && item.bitrate > 0 ? item.bitrate : undefined,
			source: 'radiobrowser'
		});
	}
	return out;
}

/** Поиск и топ станций в открытом каталоге Radio Browser с перебором зеркал */
export async function searchRadioBrowser(options: RadioSearchOptions = {}): Promise<RadioStation[]> {
	const { query = '', tag = '', limit = 30, signal, fetchFn = fetch } = options;
	const params = new URLSearchParams({
		hidebroken: 'true',
		order: 'clickcount',
		reverse: 'true',
		limit: String(Math.min(Math.max(limit * 2, 20), 100))
	});
	const q = query.trim();
	const t = tag.trim();
	if (q) params.set('name', q);
	if (t) params.set('tag', t);

	const path = `/json/stations/search?${params.toString()}`;
	let lastError: unknown;

	for (const mirror of RADIO_BROWSER_MIRRORS) {
		if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
		const controller = new AbortController();
		const timeout = setTimeout(() => controller.abort(), 8000);
		try {
			const combinedSignal =
				signal && typeof AbortSignal.any === 'function'
					? AbortSignal.any([signal, controller.signal])
					: controller.signal;
			const res = await fetchFn(`${mirror}${path}`, {
				headers: { Accept: 'application/json' },
				signal: combinedSignal
			});
			clearTimeout(timeout);
			if (!res.ok) {
				lastError = new Error(`HTTP ${res.status}`);
				continue;
			}
			const json = (await res.json()) as RadioBrowserEntry[];
			if (!Array.isArray(json)) continue;
			return mapRadioBrowserList(json).slice(0, limit);
		} catch (err) {
			clearTimeout(timeout);
			if (signal?.aborted) throw err;
			lastError = err;
		}
	}

	throw new Error(
		lastError instanceof Error
			? `Каталог Radio Browser не ответил (${lastError.message})`
			: 'Каталог Radio Browser временно недоступен'
	);
}
