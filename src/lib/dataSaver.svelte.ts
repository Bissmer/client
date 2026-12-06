import { settings, type DataSaverMode, type FeedImageWidth, type MediaAutoplay } from '$lib/storage/settings.svelte';

interface Connection extends EventTarget {
	saveData?: boolean;
}

// Network Information API есть не везде (Chrome, Android WebView); где его нет, экономии трафика «нет»
const connection = (typeof navigator === 'undefined' ? undefined : (navigator as { connection?: Connection }).connection);

let saveData = $state(!!connection?.saveData);
connection?.addEventListener('change', () => (saveData = !!connection.saveData));

/** Активна ли экономия трафика с учётом пользовательской и системной настройки */
export function isDataSaverActive(mode: DataSaverMode = settings.value.dataSaver, systemSaver = saveData): boolean {
	return mode === 'on' || (mode === 'auto' && systemSaver);
}

/** Можно ли грузить ролик сразу при выбранном режиме (`saver` — активна ли экономия трафика) */
export function autoplayAllowed(mode: MediaAutoplay, saver = isDataSaverActive()): boolean {
	return mode === 'always' || (mode === 'auto' && !saver);
}

/** Грузить ли сразу ролик этого вида по текущим настройкам */
export function shouldAutoplay(kind: 'gif' | 'video'): boolean {
	return autoplayAllowed(kind === 'gif' ? settings.value.gifAutoplay : settings.value.videoAutoplay);
}

/** Ширина картинки в карточках ленты: в режиме «Авто» при экономии трафика снижается до 680 px */
export function feedImageWidth(max = 1024, mode: FeedImageWidth = settings.value.feedImageWidth, saver = isDataSaverActive()): number {
	const limit = mode === 'auto' ? (saver ? 680 : 1024) : Number(mode) || 1024;
	return Math.min(max, limit);
}
