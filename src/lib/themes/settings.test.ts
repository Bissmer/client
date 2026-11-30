import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.hoisted(() => {
	const data: Record<string, string> = {};
	Object.defineProperty(globalThis, 'localStorage', {
		value: {
			getItem: (k: string) => data[k] ?? null,
			setItem: (k: string, v: string) => (data[k] = String(v)),
			removeItem: (k: string) => delete data[k],
			clear: () => Object.keys(data).forEach((k) => delete data[k])
		},
		writable: true
	});
});

import { getThemeSettings, activeThemeSettings } from './settings.svelte';
import { activeTheme } from './index.svelte';
import { themeSettings as redtfThemeSettings } from './redtf/themeSettings.svelte';
import { themeSettings as dtf2022ThemeSettings } from './dtf2022/themeSettings.svelte';

describe('настройки темы', () => {
	beforeEach(() => localStorage.clear());

	it('значения по умолчанию берутся из схемы темы', () => {
		expect(getThemeSettings('dtf2022').value).toEqual({ votes: 'likes', reactionOverflow: 'scroll', arrowsSide: 'right', arrowsOrder: 'down-up', repostsView: 'page', liveEnabled: false, liveContent: 'comments', liveCollapsed: false, palette: 'auto' });
	});

	it('у каждой темы свой ключ, настройки не смешиваются', () => {
		getThemeSettings('dtf2022').patch({ votes: 'rating', reactionOverflow: 'more' });

		expect(JSON.parse(localStorage.getItem('redtf:theme:dtf2022')!).d).toEqual({ votes: 'rating', reactionOverflow: 'more', arrowsSide: 'right', arrowsOrder: 'down-up', repostsView: 'page', liveEnabled: false, liveContent: 'comments', liveCollapsed: false, palette: 'auto' });
		expect(getThemeSettings('redtf').value.reactionOverflow).toBe('scroll');
	});

	it('выбор палитры сохраняется отдельно для каждой темы', () => {
		getThemeSettings('redtf').patch({ palette: 'dark' });
		getThemeSettings('dtf2022').patch({ palette: 'light' });
		activeTheme.set('redtf');
		expect(activeThemeSettings().value.palette).toBe('dark');
		activeTheme.set('dtf2022');
		expect(activeThemeSettings().value.palette).toBe('light');
		expect(JSON.parse(localStorage.getItem('redtf:theme:redtf')!).d.palette).toBe('dark');
	});

	it('один и тот же стор отдаётся для одной темы', () => {
		expect(getThemeSettings('dtf2022')).toBe(getThemeSettings('dtf2022'));
	});

	it('activeThemeSettings следует за выбранной темой', () => {
		activeTheme.set('dtf2022');
		expect(activeThemeSettings()).toBe(getThemeSettings('dtf2022'));
	});

	it('настройка headerBlur, mobileBarBlur, mobileBarFloating, avatarOpensMenu, createButtonPos, searchBarMode и postMediaWidth есть только у темы redtf', () => {
		const redtfSettings = getThemeSettings('redtf').value;
		expect(redtfSettings.headerBlur).toBe(false);
		expect(redtfSettings.mobileBarBlur).toBe(false);
		expect(redtfSettings.mobileBarFloating).toBe(false);
		expect(redtfSettings.avatarOpensMenu).toBe(true);
		expect(redtfSettings.createButtonPos).toBe('top');
		expect(redtfSettings.searchBarMode).toBe('always');
		expect(redtfSettings.postMediaWidth).toBe('full');

		const dtfSettings = getThemeSettings('dtf2022').value;
		expect(dtfSettings.headerBlur).toBeUndefined();
		expect(dtfSettings.mobileBarBlur).toBeUndefined();
		expect(dtfSettings.mobileBarFloating).toBeUndefined();
		expect(dtfSettings.avatarOpensMenu).toBeUndefined();
		expect(dtfSettings.createButtonPos).toBeUndefined();
		expect(dtfSettings.searchBarMode).toBeUndefined();
		expect(dtfSettings.postMediaWidth).toBeUndefined();
	});

	it('геттеры themeSettings корректно отражают mobileBarBlur, mobileBarFloating и postMediaWidth', () => {
		activeTheme.set('redtf');
		expect(redtfThemeSettings.mobileBarBlur).toBe(false);
		expect(redtfThemeSettings.mobileBarFloating).toBe(false);
		expect(redtfThemeSettings.createButtonPos).toBe('top');
		expect(redtfThemeSettings.searchBarMode).toBe('always');
		expect(redtfThemeSettings.postMediaWidth).toBe('full');

		getThemeSettings('redtf').patch({
			mobileBarBlur: true,
			mobileBarFloating: true,
			createButtonPos: 'sidebar',
			searchBarMode: 'button',
			postMediaWidth: 'content'
		});
		expect(redtfThemeSettings.mobileBarBlur).toBe(true);
		expect(redtfThemeSettings.mobileBarFloating).toBe(true);
		expect(redtfThemeSettings.createButtonPos).toBe('sidebar');
		expect(redtfThemeSettings.searchBarMode).toBe('button');
		expect(redtfThemeSettings.postMediaWidth).toBe('content');
	});

	it('подложка закрепа: в dtf2022 по эпохе оценок, у темы со своей настройкой — по ней', () => {
		activeTheme.set('dtf2022');
		getThemeSettings('dtf2022').patch({ votes: 'rating' });
		expect(dtf2022ThemeSettings.pinnedBackground).toBe(true);
		getThemeSettings('dtf2022').patch({ votes: 'likes' });
		expect(dtf2022ThemeSettings.pinnedBackground).toBe(false);

		activeTheme.set('redtf');
		getThemeSettings('redtf').patch({ votes: 'rating', pinnedBackground: false });
		expect(dtf2022ThemeSettings.pinnedBackground).toBe(false);
		getThemeSettings('redtf').patch({ pinnedBackground: true });
		expect(dtf2022ThemeSettings.pinnedBackground).toBe(true);
	});
});
