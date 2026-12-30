import { expect, it, vi } from 'vitest';
import { render } from 'svelte/server';

const { page, shown } = vi.hoisted(() => ({
	page: { url: new URL('https://redtf.test/search?q=первый'), shallow: null as { url: URL } | null, state: {} as App.PageState },
	shown: vi.fn()
}));
vi.mock('$app/state', () => ({ page }));
vi.mock('$lib/components/SearchContent.svelte', () => ({ default: (_: unknown, props: { query: string }) => shown(props.query) }));

import Page from './+page.svelte';

const query = () => {
	shown.mockClear();
	void render(Page).body; // рендер ленивый
	return shown.mock.lastCall?.[0];
};

it('берёт запрос из адреса, в том числе сменившегося без навигации', () => {
	expect(query()).toBe('первый');
	page.shallow = { url: new URL('https://redtf.test/search?q=второй') };
	expect(query()).toBe('второй');
});
