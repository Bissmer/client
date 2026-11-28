const ID = /^[\w-]+$/;

/** Адрес плеера внешнего видео (`external_service` блока video). Неизвестный сервис или мусорный id — null, чтобы в iframe не попал произвольный адрес. `start` — с какой секунды играть YouTube */
export function videoEmbedSrc(service?: { name?: string; id?: string }, start?: number): string | null {
	const id = service?.id;
	if (!id || !ID.test(id)) return null;
	if (service.name === 'youtube') {
		const from = Number.isInteger(start) && start! > 0 ? `&start=${start}` : '';
		return `https://www.youtube-nocookie.com/embed/${id}?autoplay=1${from}`;
	}
	if (service.name === 'coub') return `https://coub.com/embed/${id}?autostart=true&muted=false`;
	return null;
}
