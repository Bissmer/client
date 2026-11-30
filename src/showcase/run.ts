import { goto } from '$app/navigation';
import { resolve } from '$app/paths';
import { blueprintConsent } from '$lib/components/settings/blueprintConsent.svelte';
import { assetsReady } from '$lib/ready';
import { preview } from '$lib/storage/persisted.svelte';
import { remarks as remarkStore } from '$lib/storage/remarks.svelte';
import { settings } from '$lib/storage/settings.svelte';
import { getThemeSettings } from '$lib/themes/settings.svelte';
import { remarks } from './data';
import { scenes } from './scenes';
import type { Scene } from './types';

/*
 * Запуск сцены: /showcase/<имя>?variant=<n>. Настройки, тема и заметки ставятся предпросмотром — в localStorage
 * ничего не пишется, настройки того, кто открыл витрину в своём браузере, не портятся. Потом клиент открывает путь
 * сцены, и когда страница загрузилась и затихла, на <html> появляется data-showcase-ready: его ждёт скрипт съёмки
 */

const CHANNEL = 'showcase';

/**
 * Ставит настройки сцены. Вызывается из load маршрута, до первой отрисовки. Приветствие первого входа сцена не убирает:
 * флаг не переводится в предпросмотр, его ставит скрипт съёмки в своём чистом браузере
 */
export function apply(id: string, variant: number): Scene | undefined {
	const scene = scenes[id];
	if (!scene) return undefined;
	const theme = scene.theme ?? settings.value.theme;
	preview(CHANNEL, () => {
		settings.patch({ theme, ...scene.settings, ...scene.stack?.[variant]?.settings });
		getThemeSettings(theme).patch({ ...scene.themeSettings, ...scene.stack?.[variant]?.themeSettings });
		remarkStore.patch(remarks);
		blueprintConsent.accept();
	});
	return scene;
}

/** Открывает путь сцены и ждёт, пока страница загрузится и перестанет меняться */
export async function show(scene: Scene) {
	(window as unknown as { showcase: unknown }).showcase = { scene, mark: () => mark(scene) };
	await goto(resolve(scene.path as '/'), { replace: true });
	await until(() => !!find(scene.ready));
	await assetsReady(document.body);
	await quiet();
	mark(scene);
	document.documentElement.dataset.showcaseReady = '';
}

/** Помечает якоря. Скрипт вызывает ещё раз после шагов: меню и окна появляются уже после загрузки */
function mark(scene: Scene) {
	for (const [name, selector] of Object.entries(scene.anchors ?? {})) {
		find(selector)?.setAttribute('data-showcase-anchor', name);
	}
}

/** `селектор >> текст`: первый элемент по селектору, в тексте которого есть строка. Так же понимает скрипт съёмки */
function find(selector: string): Element | undefined {
	const [css, text] = selector.split(' >> ');
	return [...document.querySelectorAll(css)].find((el) => !text || el.textContent?.includes(text));
}

function until(check: () => boolean, timeout = 10_000) {
	return new Promise<void>((done, fail) => {
		const started = performance.now();
		const poll = () => {
			if (check()) done();
			else if (performance.now() - started > timeout) fail(new Error('Сцена не загрузилась'));
			else setTimeout(poll, 50);
		};
		poll();
	});
}

/**
 * Ждёт, пока DOM не меняется `ms` подряд: догрузки, появления и перестановки закончились. Не дольше `limit`:
 * то, что меняет DOM постоянно (анимация через style), не должно вешать сцену
 */
function quiet(ms = 400, limit = 5000) {
	return new Promise<void>((done) => {
		let timer = setTimeout(finish, ms);
		const cap = setTimeout(finish, limit);
		const observer = new MutationObserver(() => {
			clearTimeout(timer);
			timer = setTimeout(finish, ms);
		});
		observer.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
		function finish() {
			clearTimeout(timer);
			clearTimeout(cap);
			observer.disconnect();
			done();
		}
	});
}
