import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { SETTINGS_VERSION, THEME_SETTINGS_VERSION } from '$lib/storage/defaults';

// Проверяем исполняемый скрипт из HTML, а не наличие строк в исходнике.
const template = readFileSync('.svelte-kit/app-template.html', 'utf8');
const script = template.match(/<script>([\s\S]*?)<\/script>/)![1];

/** Скрипт запускается в новогоднюю ночь */
class NewYearsEve extends Date {
	constructor() {
		super(2026, 11, 31);
	}
}

function boot(
	theme: string,
	themeData: Record<string, unknown>,
	dark: boolean,
	version = SETTINGS_VERSION,
	themeVersion = THEME_SETTINGS_VERSION
) {
	const data: Record<string, string> = {
		'redtf:settings': JSON.stringify({ v: version, d: { theme } }),
		[`redtf:theme:${theme}`]: JSON.stringify({ v: themeVersion, d: themeData })
	};
	const dataset: Record<string, string> = {};
	const styles: Record<string, string> = {};
	const colors: string[] = [];
	const scheme = { setAttribute: (_: string, value: string) => colors.push(value) };
	runInNewContext(script, {
		Date: NewYearsEve,
		localStorage: { getItem: (key: string) => data[key] ?? null },
		window: { matchMedia: () => ({ matches: dark }) },
		document: {
			documentElement: { dataset, style: { setProperty: (key: string, value: string) => styles[key] = value } },
			querySelector: (selector: string) => selector.includes('color-scheme') ? scheme : null,
			querySelectorAll: (selector: string) => selector.includes('theme-color') ? [scheme] : [],
			createElement: () => ({}),
			head: { appendChild: () => {} }
		}
	});
	return { dataset, styles, colors };
}

describe('синхронное оформление до загрузки приложения', () => {
	it.each([
		['redtf', { paletteMode: 'auto' }, true, 'dark', '#141414'],
		['redtf', { paletteMode: 'auto', darkPalette: 'amoled' }, false, 'light', '#f2f2f2'],
		['redtf', { paletteMode: 'auto', darkPalette: 'amoled' }, true, 'dark', '#000000'],
		['redtf', { paletteMode: 'dark', darkPalette: 'dark' }, false, 'dark', '#141414'],
		['redtf', { paletteMode: 'dark', darkPalette: 'amoled' }, false, 'dark', '#000000'],
		['redtf', { paletteMode: 'light', darkPalette: 'amoled' }, true, 'light', '#f2f2f2'],
		['dtf2022', { paletteMode: 'auto' }, true, 'light', '#f2f2f2'],
		['redtf', { paletteMode: 'auto', darkPalette: 'removed' }, true, 'dark', '#141414'],
		['missing', { paletteMode: 'dark' }, false, 'light', '#f2f2f2']
	])('%s / %o при dark=%s', (theme, themeData, dark, mode, background) => {
		const result = boot(theme as string, themeData, dark as boolean);
		expect(result.dataset.themeMode).toBe(mode);
		expect(result.styles['--app-background']).toBe(background);
		expect(result.colors[0]).toBe(mode);
	});

	it('мигрирует сохранённый выбор палитры v1 до загрузки приложения', () => {
		const amoled = boot('redtf', { palette: 'amoled' }, false, SETTINGS_VERSION, 1);
		expect(amoled.dataset.themeMode).toBe('dark');
		expect(amoled.dataset.palette).toBe('amoled');
		expect(amoled.styles['--app-background']).toBe('#000000');

		const auto = boot('redtf', { palette: 'auto' }, true, SETTINGS_VERSION, 1);
		expect(auto.dataset.themeMode).toBe('dark');
		expect(auto.dataset.palette).toBe('dark');
	});

	it('ставит сезон для заставки только теме, которая украшается', () => {
		expect(boot('redtf', {}, true).dataset.season).toBe('newyear');
		expect(boot('redtf', { season: false }, true).dataset.season).toBeUndefined();
		expect(boot('dtf2022', { season: true }, true).dataset.season).toBeUndefined();
	});

	it('отбрасывает старую версию общих настроек', () => {
		expect(boot('dtf2022', { paletteMode: 'light' }, true, SETTINGS_VERSION - 1).dataset.themeMode).toBe('dark');
	});
});
