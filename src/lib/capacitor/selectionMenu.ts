import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

/*
 * Свой пункт в системном меню выделения (Android), рядом с «Копировать». Меню рисует система в момент выделения и страницу
 * не спрашивает, поэтому пункт включается заранее, как только выделение подходит. В браузере такого доступа нет ни у кого,
 * а OTA обновляет только JS: в старых оболочках плагина нет, и там остаётся кнопка страницы.
 */
interface SelectionMenuPlugin {
	/** Без `title` пункт убирается */
	setItem: (options: { title?: string }) => Promise<void>;
	addListener(event: 'itemClicked', listener: () => void): Promise<PluginListenerHandle>;
}

const SelectionMenu = registerPlugin<SelectionMenuPlugin>('SelectionMenu');

export const hasSelectionMenu = () => Capacitor.isPluginAvailable('SelectionMenu');

/** `null` — неизвестно: оболочка помнит пункт и после перезагрузки страницы */
let current: string | undefined | null = null;

/** Показать пункт в меню выделения или убрать его (`undefined`) */
export function setSelectionItem(title?: string) {
	if (title === current || !hasSelectionMenu()) return;
	current = title;
	SelectionMenu.setItem({ title }).catch(() => (current = null));
}

/** Нажатие на пункт. Меню при этом остаётся открытым и закроется, когда страница снимет выделение */
export function onSelectionItem(listener: () => void): () => void {
	if (!hasSelectionMenu()) return () => {};
	const handle = SelectionMenu.addListener('itemClicked', listener);
	return () => void handle.then((h) => h.remove());
}
