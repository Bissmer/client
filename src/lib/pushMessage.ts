import { dtfTargetToPath, parseDtfUrl } from './dtfLinks';

/** Что показать по веб-пушу DTF и куда вести по нажатию (путь reDTF без `base`) */
export interface PushMessage {
	title: string;
	body?: string;
	path: string;
}

/**
 * Тело пуша DTF: `{ title, body, icon, badge, tag, url }`, где `title` обычно пустой, текст в `body`,
 * а `url` — абсолютная ссылка на dtf.ru. Чего нет в приложении (и битое тело), ведёт в уведомления.
 * `icon` — логотип DTF: его не берём, у уведомления своя иконка.
 * Модуль без импортов Svelte: его подключает service worker
 */
export function parsePushMessage(text: string): PushMessage {
	let data: Record<string, unknown> = {};
	try {
		const parsed = JSON.parse(text);
		if (parsed && typeof parsed === 'object') data = parsed;
	} catch {}
	const str = (value: unknown) => (typeof value === 'string' && value.trim() ? value : undefined);

	const target = str(data.url) ? parseDtfUrl(data.url as string) : undefined;
	const path = target ? dtfTargetToPath(target) : '/notifications';
	// Как dtf.ru: заголовок — title, а если он пустой — сам текст, тогда второй раз текст не повторяем
	const title = str(data.title) ?? str(data.body);
	return {
		title: title ?? 'DTF',
		body: str(data.title) ? str(data.body) : undefined,
		path
	};
}
