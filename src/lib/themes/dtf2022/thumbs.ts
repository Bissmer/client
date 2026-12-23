import type { Attachment } from 'svelte/attachments';

/** Картинки по uuid: из них разворачивается просмотр. Не состояние: разметка от них не зависит */
export function thumbRefs() {
	const els = new Map<string, HTMLImageElement>();
	return {
		track:
			(uuid: string): Attachment<HTMLImageElement> =>
			(el) => {
				els.set(uuid, el);
				return () => {
					if (els.get(uuid) === el) els.delete(uuid);
				};
			},
		of: (uuid: string) => els.get(uuid) ?? null
	};
}
