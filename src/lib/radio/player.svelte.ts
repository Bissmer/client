import { untrack } from 'svelte';
import { persistedState } from '$lib/storage/persisted.svelte';
import { PRESET_STATIONS, validateCustomStationUrl, type RadioStation } from './catalog';
import { fetchNowPlaying, formatNowPlaying, type NowPlaying } from './nowPlaying';

export type RadioStatus = 'idle' | 'loading' | 'playing' | 'paused' | 'error';

export const RADIO_KEY = 'redtf:data:radio';

export interface RadioStorage {
	volume: number;
	muted: boolean;
	lastStation: RadioStation | null;
	favorites: RadioStation[];
	custom: RadioStation[];
}

const stored = persistedState<RadioStorage>(RADIO_KEY, {
	volume: 0.8,
	muted: false,
	lastStation: null,
	favorites: [],
	custom: []
});

let status = $state<RadioStatus>('idle');
let error = $state<string | null>(null);
let modalOpen = $state(false);
let activeStation = $state.raw<RadioStation>(stored.value.lastStation ?? PRESET_STATIONS[0]);
let nowPlaying = $state.raw<NowPlaying | null>(null);

let audio: HTMLAudioElement | null = null;
let playSeq = 0;
let metaTimer: ReturnType<typeof setInterval> | null = null;
let metaAbort: AbortController | null = null;
/** Станции без CORS-метаданных не опрашиваем повторно в этой сессии */
const unsupportedMeta = new Set<string>();
const META_POLL_MS = 25_000;

function clampVolume(v: number): number {
	return Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0.8));
}

function syncAudioVolume() {
	if (!audio) return;
	const { volume, muted } = untrack(() => stored.value);
	audio.volume = clampVolume(volume);
	audio.muted = muted;
}

function updateMediaSession(st: RadioStation, state: RadioStatus, np: NowPlaying | null = nowPlaying) {
	if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
	try {
		const artworkSrc = np?.cover || st.favicon;
		navigator.mediaSession.metadata = new MediaMetadata({
			title: np?.title || st.name,
			artist: np?.artist || (np ? st.name : st.tags || 'Интернет-радио'),
			album: np ? st.name : 'reDTF Радио',
			artwork: artworkSrc ? [{ src: artworkSrc }] : []
		});
		navigator.mediaSession.playbackState = state === 'playing' ? 'playing' : state === 'paused' ? 'paused' : 'none';
	} catch {}
}

function stopMetaPolling() {
	if (metaTimer) {
		clearInterval(metaTimer);
		metaTimer = null;
	}
	metaAbort?.abort();
	metaAbort = null;
}

async function pollNowPlaying(st: RadioStation, seq: number, isInitial: boolean) {
	if (unsupportedMeta.has(st.id)) return;
	if (!isInitial && typeof document !== 'undefined' && document.hidden) return;
	metaAbort?.abort();
	const controller = new AbortController();
	metaAbort = controller;

	const np = await fetchNowPlaying(st, { signal: controller.signal });
	if (controller.signal.aborted || seq !== playSeq || activeStation.id !== st.id) return;

	if (!np && isInitial) {
		// Станция не отдаёт CORS-метаданные: прекращаем фоновый опрос
		unsupportedMeta.add(st.id);
		stopMetaPolling();
		return;
	}
	if (np) {
		nowPlaying = np;
		updateMediaSession(st, status, np);
	}
}

function startMetaPolling(st: RadioStation, seq: number) {
	stopMetaPolling();
	if (unsupportedMeta.has(st.id)) return;
	void pollNowPlaying(st, seq, true);
	metaTimer = setInterval(() => {
		if (status !== 'playing' || seq !== playSeq) {
			stopMetaPolling();
			return;
		}
		void pollNowPlaying(st, seq, false);
	}, META_POLL_MS);
}

function ensureAudio(): HTMLAudioElement | null {
	if (typeof Audio === 'undefined') return null;
	if (audio) return audio;

	const el = new Audio();
	el.preload = 'none';

	el.addEventListener('playing', () => {
		status = 'playing';
		error = null;
		updateMediaSession(activeStation, 'playing');
		if (!metaTimer && !unsupportedMeta.has(activeStation.id)) {
			startMetaPolling(activeStation, playSeq);
		}
	});
	el.addEventListener('waiting', () => {
		if (status === 'playing' || status === 'loading') status = 'loading';
	});
	el.addEventListener('pause', () => {
		// Разрыв потока по stop/pause мы сами переводим в paused; системная пауза (наушники) тоже должна отражаться в UI
		if (status === 'playing' || status === 'loading') {
			status = 'paused';
			stopMetaPolling();
			updateMediaSession(activeStation, 'paused');
		}
	});
	el.addEventListener('error', () => {
		// Пустой src после ручной остановки не считаем ошибкой
		if (!el.getAttribute('src')) return;
		status = 'error';
		stopMetaPolling();
		error = 'Не удалось подключиться к потоку — попробуйте другую станцию';
		updateMediaSession(activeStation, 'error');
	});

	if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
		try {
			navigator.mediaSession.setActionHandler('play', () => void radio.play());
			navigator.mediaSession.setActionHandler('pause', () => radio.pause());
			navigator.mediaSession.setActionHandler('stop', () => radio.pause());
			navigator.mediaSession.setActionHandler('previoustrack', () => void radio.prev());
			navigator.mediaSession.setActionHandler('nexttrack', () => void radio.next());
		} catch {}
	}

	audio = el;
	syncAudioVolume();
	return el;
}

/** Список для переключения вперёд/назад: избранное (если ≥2), иначе подборка + свои */
function cycleList(): RadioStation[] {
	const { favorites, custom } = untrack(() => stored.value);
	if (favorites.length >= 2) return favorites;
	return [...custom, ...PRESET_STATIONS];
}

function stepStation(delta: 1 | -1): Promise<void> {
	const list = cycleList();
	if (!list.length) return Promise.resolve();
	const idx = list.findIndex((s) => s.id === activeStation.id);
	const nextIdx = idx < 0 ? 0 : (idx + delta + list.length) % list.length;
	return radio.play(list[nextIdx]);
}

/** Глобальный проигрыватель интернет-радио: живёт на уровне приложения и не прерывается при переходах */
export const radio = {
	get station() {
		return activeStation;
	},
	get status() {
		return status;
	},
	get error() {
		return error;
	},
	get isPlaying() {
		return status === 'playing';
	},
	get isLoading() {
		return status === 'loading';
	},
	get isActive() {
		return status === 'playing' || status === 'loading';
	},
	get nowPlaying() {
		return nowPlaying;
	},
	get nowPlayingText() {
		return formatNowPlaying(nowPlaying);
	},
	get volume() {
		return clampVolume(stored.value.volume);
	},
	get muted() {
		return stored.value.muted;
	},
	get favorites() {
		return stored.value.favorites;
	},
	get custom() {
		return stored.value.custom;
	},
	get modalOpen() {
		return modalOpen;
	},

	openModal() {
		modalOpen = true;
	},
	closeModal() {
		modalOpen = false;
	},

	async play(station?: RadioStation): Promise<void> {
		const target = station ?? activeStation;
		const changed = target.id !== activeStation.id;
		activeStation = target;
		if (changed) nowPlaying = null;
		error = null;
		stored.patch({ lastStation: target });

		const el = ensureAudio();
		if (!el) return;

		const seq = ++playSeq;
		stopMetaPolling();
		status = 'loading';
		syncAudioVolume();

		// Переподключаем живой поток к актуальному краю, а не к старому буферу
		el.pause();
		el.src = target.url;
		el.load();

		try {
			await el.play();
			if (seq !== playSeq) return;
			status = 'playing';
			updateMediaSession(target, 'playing');
			startMetaPolling(target, seq);
		} catch (err) {
			if (seq !== playSeq) return;
			// AbortError возникает при быстром переключении станций — не показываем как ошибку
			if (err instanceof DOMException && err.name === 'AbortError') return;
			status = 'error';
			error = 'Не удалось запустить поток — попробуйте другую станцию';
			updateMediaSession(target, 'error');
		}
	},

	pause() {
		playSeq++;
		stopMetaPolling();
		status = 'paused';
		error = null;
		if (audio) {
			audio.pause();
			// Снимаем src, чтобы браузер не продолжал качать живой эфир в фоне
			audio.removeAttribute('src');
			audio.load();
		}
		updateMediaSession(activeStation, 'paused');
	},

	toggle(station?: RadioStation) {
		if (station && station.id !== activeStation.id) {
			return this.play(station);
		}
		if (status === 'playing' || status === 'loading') {
			this.pause();
			return;
		}
		return this.play(station);
	},

	next() {
		return stepStation(1);
	},

	prev() {
		return stepStation(-1);
	},

	setVolume(value: number) {
		const volume = clampVolume(value);
		stored.patch({ volume, muted: volume === 0 });
		syncAudioVolume();
	},

	toggleMute() {
		const nextMuted = !untrack(() => stored.value.muted);
		const curVol = clampVolume(untrack(() => stored.value.volume));
		stored.patch({
			muted: nextMuted,
			volume: !nextMuted && curVol === 0 ? 0.5 : curVol
		});
		syncAudioVolume();
	},

	isFavorite(id: string): boolean {
		return stored.value.favorites.some((s) => s.id === id);
	},

	toggleFavorite(station: RadioStation) {
		const list = untrack(() => stored.value.favorites);
		const exists = list.some((s) => s.id === station.id);
		const favorites = exists ? list.filter((s) => s.id !== station.id) : [station, ...list];
		stored.patch({ favorites });
	},

	addCustom(name: string, rawUrl: string): RadioStation {
		const url = validateCustomStationUrl(rawUrl);
		if (!url) throw new Error('Нужна прямая HTTPS-ссылка на аудиопоток');
		const cleanName = name.trim() || new URL(url).hostname;
		const existing = untrack(() => stored.value.custom).find((s) => s.url === url);
		if (existing) return existing;

		const station: RadioStation = {
			id: `custom:${Date.now().toString(36)}`,
			name: cleanName,
			url,
			tags: 'свой поток',
			source: 'custom'
		};
		stored.patch({ custom: [station, ...untrack(() => stored.value.custom)] });
		return station;
	},

	removeCustom(id: string) {
		const cur = untrack(() => stored.value);
		stored.patch({
			custom: cur.custom.filter((s) => s.id !== id),
			favorites: cur.favorites.filter((s) => s.id !== id)
		});
	}
};
