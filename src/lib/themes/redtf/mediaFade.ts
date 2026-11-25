/**
 * Картинки и видео постов догружаются позже текста. Событие load не всплывает, поэтому слушаем в фазе перехвата:
 * загрузившееся медиа помечается классом, и CSS запускает плавное проявление (обратное растворение).
 * Вешается на область с постами: основную колонку и образцы визуального редактора
 */
export function mediaFade(main: HTMLElement) {
	const fade = (e: Event) => {
		const el = e.target;
		if (!(el instanceof HTMLImageElement || el instanceof HTMLVideoElement)) return;
		const placeholder = el.closest('.media-placeholder');
		if (!placeholder) return;
		placeholder.classList.add('media-placeholder--loaded');
	};
	// Отмечаем уже готовые картинки (например, из кэша памяти)
	for (const img of main.querySelectorAll<HTMLImageElement>('.media-placeholder img')) {
		if (img.complete && img.naturalWidth > 0) img.closest('.media-placeholder')?.classList.add('media-placeholder--loaded');
	}
	main.addEventListener('load', fade, true);
	main.addEventListener('playing', fade, true);
	return () => {
		main.removeEventListener('load', fade, true);
		main.removeEventListener('playing', fade, true);
	};
}
