import { beforeEach, expect, it, vi } from 'vitest';
import { render } from 'svelte/server';

const { page, shown } = vi.hoisted(() => ({
	page: { url: new URL('https://redtf.test/messages'), shallow: null as { url: URL } | null, state: {} as App.PageState },
	shown: vi.fn()
}));
vi.mock('$app/state', () => ({ page }));
vi.mock('$lib/components/MessagesContent.svelte', () => ({ default: (_: unknown, props: { channelId?: string; active?: boolean }) => shown(props.channelId, props.active) }));

import Page from './+page.svelte';

const chat = () => {
	shown.mockClear();
	void render(Page).body; // рендер ленивый
	return shown.mock.lastCall?.[0];
};

beforeEach(() => {
	page.shallow = null;
	page.state = {};
});

it('берёт диалог из адреса, в том числе сменившегося без навигации', () => {
	expect(chat()).toBeUndefined();
	page.shallow = { url: new URL('https://redtf.test/messages?chat=2') };
	expect(chat()).toBe('2');
});

it('под открытой поверх страницей чат неактивен: иначе он отмечал бы сообщения прочитанными', () => {
	chat();
	expect(shown.mock.lastCall?.[1]).toBe(true);
	page.state = { overlays: [{ type: 'profile', data: { profileId: 1 }, id: 'p', presentation: 'page' }] };
	chat();
	expect(shown.mock.lastCall?.[1]).toBe(false);
});
