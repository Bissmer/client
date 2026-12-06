import { THEME_SETTINGS_VERSION } from '$lib/storage/defaults';
import { persistedState } from '$lib/storage/persisted.svelte';
import { activeTheme } from './index.svelte';
import { migrateThemeSettings } from './palette';
import { themePalettes, themeSettingsSchema, themes } from './registry';
import type { SettingValue } from './types';

type Values = Record<string, SettingValue>;

// У каждой темы свои настройки (redtf:theme:<id>): при смене темы они не теряются и не смешиваются
const stores = new Map<string, ReturnType<typeof persistedState<Values>>>();

export function getThemeSettings(themeId: string) {
	let store = stores.get(themeId);
	if (!store) {
		const palettes = themePalettes(themeId);
		const defaults: Values = {
			...Object.fromEntries(themeSettingsSchema(themeId).map((field) => [field.key, field.default])),
			paletteMode: 'auto',
			lightPalette: palettes.system.light,
			darkPalette: palettes.system.dark
		};
		store = persistedState<Values>(
			`redtf:theme:${themeId}`,
			defaults,
			THEME_SETTINGS_VERSION,
			(saved, oldVersion) => migrateThemeSettings(saved, oldVersion, palettes) as Values
		);
		stores.set(themeId, store);
	}
	return store;
}

/** Настройки выбранной сейчас темы. Значения форка лежат под его id, а не под id основы. */
export function activeThemeSettings() {
	return getThemeSettings(activeTheme.id);
}

// Хранилища создаются заранее, вне эффектов: состояние, созданное внутри эффекта, этим эффектом не отслеживается
for (const theme of themes) getThemeSettings(theme.id);
