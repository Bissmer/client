import { afterEach, describe, expect, it, vi } from 'vitest';
import { dtfApiProvider } from './index';
import { authStorage } from '$lib/storage/auth.svelte';

afterEach(() => {
	vi.unstubAllGlobals();
	authStorage.logout();
});

describe('веб-пуши DTF', () => {
	it('отписка уходит с токеном уходящей сессии, даже если выход сразу за ней', async () => {
		const fetchMock = vi.fn(async () => Response.json({ message: '', result: [] }));
		vi.stubGlobal('fetch', fetchMock);
		authStorage.session = { type: 'Bearer', accessToken: 'old', refreshToken: 'r', accessExpTimestamp: 0, refreshExpTimestamp: 0 };

		const done = dtfApiProvider.unsubscribeWebPush('https://push.example/1');
		authStorage.logout();
		await done;

		const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
		const headers = new Headers(init.headers);
		expect(url).toBe('https://api.dtf.ru/v2.1/user/notifications/push/unsubscribe');
		expect(headers.get('JWTAuthorization')).toBe('Bearer old');
		expect(headers.get('pwa')).toBe('1');
		expect((init.body as FormData).get('endpoint')).toBe('https://push.example/1');
	});
});
