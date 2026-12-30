import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render } from 'svelte/server';
import { version } from '$app/env';

const nativeMock = vi.hoisted(() => vi.fn(() => false));
vi.mock('$lib/capacitor', () => ({
	isNative: nativeMock,
	openExternalUrl: vi.fn()
}));

import ReloadPrompt from './ReloadPrompt.svelte';
import { pwa } from '$lib/pwa.svelte';
import { otaUpdater, shellUpdater } from '$lib/capacitor/updater.svelte';

describe('ReloadPrompt', () => {
	beforeEach(() => {
		nativeMock.mockReturnValue(false);
		pwa.needRefresh = false;
		pwa.newVersion = null;
		pwa.currentVersion = version;
		pwa.updating = false;
		otaUpdater.status = 'idle';
		otaUpdater.downloadProgress = 0;
		otaUpdater.errorMessage = null;
		shellUpdater.status = 'idle';
		shellUpdater.availableApk = null;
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

	it('в нативном режиме показывает прогресс загрузки и ошибку OTA-обновления', () => {
		nativeMock.mockReturnValue(true);
		pwa.needRefresh = true;
		pwa.newVersion = '1.0.0-beta.6';

		otaUpdater.status = 'downloading';
		otaUpdater.downloadProgress = 42;
		const downloading = render(ReloadPrompt).body;
		expect(downloading).toContain('Загрузка обновления');
		expect(downloading).toContain('Загружено 42%');
		expect(downloading).toContain('Загрузка 42%');
		expect(downloading).toContain('<progress');

		otaUpdater.status = 'error';
		otaUpdater.errorMessage = 'Нет соединения';
		const errored = render(ReloadPrompt).body;
		expect(errored).toContain('Ошибка обновления');
		expect(errored).toContain('Нет соединения');
		expect(errored).toContain('Повторить');
	});
});
