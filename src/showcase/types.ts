import type { AppSettings } from '$lib/storage/settings.svelte';
import type { SettingValue } from '$lib/themes/types';

/**
 * Шаг, который выполняет скрипт съёмки, а не сама сцена. Цель — CSS-селектор
 * - `click`, `rightclick`, `hover`, `longpress`: по элементу (`longpress` — пальцем, для телефона)
 * - `type`: набрать текст в элемент с фокусом; `press`: клавиша
 * - `scroll`: прокрутить окно на `px` (или элемент `target` в начало экрана)
 * - `wait`: пауза (в ролике кадры идут дальше)
 */
export type Step =
	| { do: 'click' | 'rightclick' | 'hover' | 'longpress'; target: string }
	| { do: 'attach'; target: string; files: string[] }
	| { do: 'type'; text: string }
	| { do: 'press'; key: string }
	| { do: 'scroll'; px?: number; target?: string }
	| { do: 'wait'; ms: number };

/** Сцена витрины: что открыть в клиенте и как подготовить кадр. Имя сцены — имя снимка на сайте (`remarks-page`) */
export interface Scene {
	/** Путь в клиенте: лента `/`, пост `/post/-1` */
	path: string;
	/** Тема; по умолчанию основная */
	theme?: string;
	settings?: Partial<AppSettings>;
	themeSettings?: Record<string, SettingValue>;
	/** Элемент, появление которого значит, что страница загрузилась */
	ready: string;
	/** Имя якоря → селектор. Скрипт помечает элементы `data-showcase-anchor` и снимает их координаты */
	anchors?: Record<string, string>;
	/** Что сделать перед кадром: открыть меню, редактор */
	setup?: Step[];
	/** Ролик: шаги после `setup`. Нет — снимается кадр */
	video?: Step[];
	/** Снимать не окно, а эту область на прозрачном фоне: объединение первых совпадений частей списка селекторов */
	clip?: string;
	/** Поля вокруг `clip` в CSS-пикселях; отрицательные срезают край (у меню со скруглением) */
	pad?: number;
	/** Снять несколько раз с разными настройками и сложить по вертикали; `anchor` — имя части в склейке */
	stack?: { anchor: string; settings?: Partial<AppSettings>; themeSettings?: Record<string, SettingValue> }[];
}
