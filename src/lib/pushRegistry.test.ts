import { afterEach, describe, expect, it, vi } from 'vitest';
import { deleteDevice, RegistryError, registerDevice } from './pushRegistry';

const json = (status: number, body: unknown = {}) => new Response(JSON.stringify(body), { status });

function stubRegistry(...responses: (Response | Error)[]) {
	vi.stubEnv('VITE_PUSH_REGISTRY_URL', 'https://cf.example/');
	vi.stubEnv('VITE_PUSH_REGISTRY_FALLBACK_URL', 'https://ya.example');
	const fetchMock = vi.fn();
	for (const r of responses) r instanceof Error ? fetchMock.mockRejectedValueOnce(r) : fetchMock.mockResolvedValueOnce(r);
	vi.stubGlobal('fetch', fetchMock);
	return fetchMock;
}

const urls = (fetchMock: ReturnType<typeof vi.fn>) => fetchMock.mock.calls.map(([url]) => url);
const bodies = (fetchMock: ReturnType<typeof vi.fn>) => fetchMock.mock.calls.map(([, init]) => JSON.parse(init.body));

afterEach(() => {
	vi.unstubAllEnvs();
	vi.unstubAllGlobals();
});

describe('pushRegistry', () => {
	it('уходит на запасной адрес только при сетевой ошибке', async () => {
		const fetchMock = stubRegistry(new TypeError('Failed to fetch'), json(200, { id: 'a', secret: 's' }));
		await expect(registerDevice({ userHash: 'h', token: 't' })).resolves.toEqual({ id: 'a', secret: 's' });
		expect(urls(fetchMock)).toEqual(['https://cf.example/v1/devices', 'https://ya.example/v1/devices']);

		const busy = stubRegistry(json(429));
		await expect(registerDevice({ userHash: 'h', token: 't' })).rejects.toBeInstanceOf(RegistryError);
		expect(busy).toHaveBeenCalledTimes(1);
	});

	it('на 403 забывает запись и регистрируется заново', async () => {
		const fetchMock = stubRegistry(json(403), json(200, { id: 'new', secret: 's2' }));
		await expect(registerDevice({ userHash: 'h', token: 't', id: 'old', secret: 's1' })).resolves.toEqual({ id: 'new', secret: 's2' });
		expect(bodies(fetchMock)).toEqual([
			{ userHash: 'h', token: 't', platform: 'android', id: 'old', secret: 's1' },
			{ userHash: 'h', token: 't', platform: 'android' }
		]);
	});

	it('удаление считает 404 успехом', async () => {
		stubRegistry(json(404));
		await expect(deleteDevice({ id: 'a', secret: 's' })).resolves.toBeUndefined();
		stubRegistry(json(500));
		await expect(deleteDevice({ id: 'a', secret: 's' })).rejects.toBeInstanceOf(RegistryError);
	});

	it('без адресов реестра не делает запросов', async () => {
		vi.stubEnv('VITE_PUSH_REGISTRY_URL', '');
		vi.stubEnv('VITE_PUSH_REGISTRY_FALLBACK_URL', '');
		const fetchMock = vi.fn();
		vi.stubGlobal('fetch', fetchMock);
		await expect(registerDevice({ userHash: 'h', token: 't' })).rejects.toThrow('не настроены');
		expect(fetchMock).not.toHaveBeenCalled();
	});
});
