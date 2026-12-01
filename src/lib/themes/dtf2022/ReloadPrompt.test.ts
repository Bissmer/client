import { describe, it, expect, beforeEach } from 'vitest';
import { render } from 'svelte/server';
import { version } from '$app/env';
import ReloadPrompt from './ReloadPrompt.svelte';
import { pwa } from '$lib/pwa.svelte';

describe('ReloadPrompt', () => {
	beforeEach(() => {
		pwa.needRefresh = false;
		pwa.newVersion = null;
		pwa.currentVersion = version;
	});

	it('не отображает плашку обновления, если нет обновлений', () => {
		const { body } = render(ReloadPrompt);
		expect(body).not.toContain('data-pwa-prompt');
	});

	it('отображает плашку и ссылки на список изменений, Telegram и Compare on GitHub при наличии релиза', () => {
		pwa.needRefresh = true;
		pwa.currentVersion = '1.0.0-beta.5';
		pwa.newVersion = '1.0.0-beta.6';

		const { body } = render(ReloadPrompt);

		expect(body).toContain('data-pwa-prompt');
		expect(body).toContain('https://changelog.redtf.org/v/1.0.0-beta.6/');
		expect(body).toContain('Список изменений');
		expect(body).toContain('https://t.me/re_dtf');
		expect(body).toContain('Читайте список изменений в Telegram');
		expect(body).toContain('Compare on GitHub');
		expect(body).toContain('https://github.com/re-dtf/client/compare/');
	});

	it('не добавляет ссылку на changelog.redtf.org/v/ для dev-сборки по коммиту', () => {
		pwa.needRefresh = true;
		pwa.currentVersion = '1.0.0-beta.5';
		pwa.newVersion = '0.0.1-abc1234';

		const { body } = render(ReloadPrompt);

		expect(body).toContain('data-pwa-prompt');
		expect(body).not.toContain('https://changelog.redtf.org/v/');
		expect(body).toContain('https://t.me/re_dtf');
		expect(body).toContain('Compare on GitHub');
	});
});
