import { describe, expect, it } from 'vitest';
import { migrateThemeSettings, modePaletteSelection, paletteModeSelection, resolvePalette } from './palette';
import { getTheme } from './registry';
import type { ThemePalettes } from './types';

const palettes: ThemePalettes = {
	default: 'paper',
	system: { light: 'paper', dark: 'night' },
	options: [
		{ id: 'paper', title: 'Бумага', mode: 'light', background: '#eee', themeColor: '#ddd' },
		{ id: 'cream', title: 'Крем', mode: 'light', background: '#f5efe6', themeColor: '#f5efe6' },
		{ id: 'night', title: 'Ночь', mode: 'dark', background: '#111', themeColor: '#222' },
		{ id: 'black', title: 'Чёрная', mode: 'dark', background: '#000', themeColor: '#000' }
	]
};

describe('выбор палитры темы', () => {
	it.each([
		[{ paletteMode: 'auto' }, false, 'paper'],
		[{ paletteMode: 'auto' }, true, 'night'],
		[{ paletteMode: 'auto', lightPalette: 'cream', darkPalette: 'black' }, false, 'cream'],
		[{ paletteMode: 'auto', lightPalette: 'cream', darkPalette: 'black' }, true, 'black'],
		[{ paletteMode: 'dark', lightPalette: 'cream', darkPalette: 'black' }, false, 'black'],
		[{ paletteMode: 'light', lightPalette: 'cream', darkPalette: 'black' }, true, 'cream'],
		[{ paletteMode: 'light', lightPalette: 'black' }, false, 'paper'],
		[{ paletteMode: 'dark', darkPalette: 'removed' }, true, 'night'],
		[{ paletteMode: 'unknown', lightPalette: null, darkPalette: null }, true, 'night']
	])('выбор %o при системном dark=%s даёт %s', (selected, dark, id) => {
		expect(resolvePalette(palettes, selected, dark).id).toBe(id);
	});

	it('неизвестный режим и палитра нормализуются без записи в настройки', () => {
		expect(paletteModeSelection('weird')).toBe('auto');
		expect(modePaletteSelection(palettes, 'light', 'removed')).toBe('paper');
		expect(modePaletteSelection(palettes, 'dark', 'paper')).toBe('night');
	});

	it('тема с одной палитрой остаётся светлой при тёмной системе и при выборе dark', () => {
		const dtf = getTheme('dtf2022')!.palettes!;
		expect(resolvePalette(dtf, { paletteMode: 'auto' }, true).mode).toBe('light');
		expect(resolvePalette(dtf, { paletteMode: 'dark' }, false).mode).toBe('light');
	});

	it('мигрирует v1 выбор палитры в раздельные поля режима и палитры', () => {
		expect(migrateThemeSettings({ palette: 'auto', votes: 'likes' }, 1, palettes)).toEqual({
			votes: 'likes',
			paletteMode: 'auto'
		});
		expect(migrateThemeSettings({ palette: 'cream', votes: 'likes' }, 1, palettes)).toEqual({
			votes: 'likes',
			paletteMode: 'light',
			lightPalette: 'cream'
		});
		expect(migrateThemeSettings({ palette: 'black', headerBlur: true }, 1, palettes)).toEqual({
			headerBlur: true,
			paletteMode: 'dark',
			darkPalette: 'black'
		});
		expect(migrateThemeSettings({ palette: 'amoled' }, 1)).toEqual({
			paletteMode: 'dark',
			darkPalette: 'amoled'
		});
	});
});
