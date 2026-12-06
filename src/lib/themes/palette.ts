import type { ThemePalettes, ThemePalette } from './types';

export type PaletteMode = 'auto' | 'light' | 'dark';

export interface PaletteSettings {
	paletteMode?: unknown;
	lightPalette?: unknown;
	darkPalette?: unknown;
}

export const DEFAULT_PALETTES: ThemePalettes = {
	default: 'light',
	system: { light: 'light', dark: 'light' },
	options: [{ id: 'light', title: 'Светлая', mode: 'light', background: '#f2f2f2', themeColor: '#D9F5FF' }]
};

export function palettesForMode(palettes: ThemePalettes, mode: 'light' | 'dark'): ThemePalette[] {
	return palettes.options.filter(p => p.mode === mode);
}

export function paletteModeSelection(selected: unknown): PaletteMode {
	return selected === 'light' || selected === 'dark' ? selected : 'auto';
}

/** Неизвестный выбор отображается как палитра режима по умолчанию, без перезаписи хранилища. */
export function modePaletteSelection(palettes: ThemePalettes, mode: 'light' | 'dark', selected: unknown): string {
	const forMode = palettesForMode(palettes, mode);
	if (typeof selected === 'string' && forMode.some(p => p.id === selected)) return selected;
	const sysId = palettes.system[mode];
	return (
		forMode.find(p => p.id === sysId)?.id ??
		forMode[0]?.id ??
		palettes.options.find(p => p.id === sysId)?.id ??
		palettes.options.find(p => p.id === palettes.default)?.id ??
		palettes.options[0].id
	);
}

export function resolvePalette(palettes: ThemePalettes, selected: PaletteSettings, systemDark: boolean): ThemePalette {
	const modeChoice = paletteModeSelection(selected.paletteMode);
	const mode: 'light' | 'dark' = modeChoice === 'auto' ? (systemDark ? 'dark' : 'light') : modeChoice;
	const id = modePaletteSelection(palettes, mode, mode === 'light' ? selected.lightPalette : selected.darkPalette);
	return palettes.options.find(p => p.id === id) ?? palettes.options.find(p => p.id === palettes.default) ?? palettes.options[0];
}

/** Переносит v1 (`palette`) в раздельный выбор режима и светлой/тёмной палитры без подстановки умолчаний. */
export function migrateThemeSettings(
	saved: unknown,
	oldVersion: number,
	palettes?: ThemePalettes
): Record<string, unknown> {
	if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return {};
	const record = saved as Record<string, unknown>;
	if (oldVersion >= 2) return record;

	const { palette, ...rest } = record;
	if (typeof palette !== 'string' || palette === 'auto') {
		return { ...rest, paletteMode: 'auto' };
	}

	const found = palettes?.options.find(p => p.id === palette);
	if (found) {
		return found.mode === 'light'
			? { ...rest, paletteMode: 'light', lightPalette: found.id }
			: { ...rest, paletteMode: 'dark', darkPalette: found.id };
	}

	// Чужая тема при синхронизации: стандартные имена переносим по их смыслу, остальное переводим в системный режим
	if (!palettes) {
		if (palette === 'light') return { ...rest, paletteMode: 'light', lightPalette: 'light' };
		if (palette === 'dark' || palette === 'amoled') return { ...rest, paletteMode: 'dark', darkPalette: palette };
	}
	return { ...rest, paletteMode: 'auto' };
}

/** Одинаковое применение при раннем запуске и при переключении в приложении. */
export function applyPalette(palette: ThemePalette): void {
	const root = document.documentElement;
	root.dataset.palette = palette.id;
	root.dataset.themeMode = palette.mode;
	root.style.colorScheme = palette.mode;
	root.style.setProperty('--app-background', palette.background);
	document.querySelector('meta[name="color-scheme"]')?.setAttribute('content', palette.mode);
	document.querySelectorAll('meta[name="theme-color"]').forEach(meta => meta.setAttribute('content', palette.themeColor));
	const lock = document.querySelector('meta[name="darkreader-lock"]');
	if (palette.mode === 'dark') {
		if (!lock) {
			const meta = document.createElement('meta');
			meta.name = 'darkreader-lock';
			document.head.appendChild(meta);
		}
		document.querySelectorAll('.darkreader').forEach(el => el.remove());
	} else lock?.remove();
}
