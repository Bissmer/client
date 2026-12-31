import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const manifestMock = {
	assets: [{ path: 'favicon.ico' }],
	immutable: [{ path: '_app/immutable/entry/app.js' }],
	prerendered: [{ path: 'settings' }, { path: 'api/version.json' }]
};

vi.mock('$app/manifest', () => manifestMock);
vi.mock('$app/env', () => ({ version: '1.0.0-test' }));
vi.mock('$app/paths', () => ({
	resolve: (p: string) => (p.startsWith('/') ? p : `/${p}`)
}));

type Listener = (event: unknown) => void;

function createMockCaches() {
	const stores = new Map<string, Map<string, Response>>();
	const getStore = (name: string) => {
		let store = stores.get(name);
		if (!store) {
			store = new Map();
			stores.set(name, store);
		}
		return store;
	};
	const toKey = (req: RequestInfo | URL) => {
		const raw = typeof req === 'string' ? req : req instanceof URL ? req.href : req.url;
		return new URL(raw, 'https://redtf.org').pathname;
	};

	return {
		stores,
		api: {
			async open(name: string) {
				const store = getStore(name);
				return {
					async match(req: RequestInfo | URL) {
						return store.get(toKey(req))?.clone();
					},
					async put(req: RequestInfo | URL, res: Response) {
						store.set(toKey(req), res.clone());
					},
					async add(req: RequestInfo | URL) {
						const res = await fetch(new URL(toKey(req), 'https://redtf.org').href);
						if (!res.ok) throw new Error(`HTTP ${res.status}`);
						store.set(toKey(req), res);
					},
					async keys() {
						return [...store.keys()].map((k) => new Request(`https://redtf.org${k}`));
					},
					async delete(req: RequestInfo | URL) {
						return store.delete(toKey(req));
					}
				};
			},
			async keys() {
				return [...stores.keys()];
			},
			async delete(name: string) {
				return stores.delete(name);
			}
		}
	};
}

async function setupWorker(fetchImpl: typeof fetch) {
	vi.resetModules();
	const listeners = new Map<string, Listener[]>();
	const mockCaches = createMockCaches();

	vi.stubGlobal('self', {
		location: { origin: 'https://redtf.org' },
		addEventListener(type: string, fn: Listener) {
			const list = listeners.get(type) ?? [];
			list.push(fn);
			listeners.set(type, list);
		},
		clients: { claim: vi.fn(async () => {}), matchAll: vi.fn(async () => []), openWindow: vi.fn() },
		skipWaiting: vi.fn()
	});
	vi.stubGlobal('caches', mockCaches.api);
	vi.stubGlobal('fetch', vi.fn(fetchImpl));

	await import('./index');

	return {
		mockCaches,
		async dispatchInstall() {
			let pending: Promise<unknown> | undefined;
			listeners.get('install')?.[0]({
				waitUntil(p: Promise<unknown>) {
					pending = p;
				}
			});
			await pending;
		},
		async dispatchNavigate(pathname: string) {
			let pending: Promise<Response> | undefined;
			const req = new Request(`https://redtf.org${pathname}`);
			Object.defineProperty(req, 'mode', { value: 'navigate' });
			listeners.get('fetch')?.[0]({
				request: req,
				preloadResponse: Promise.resolve(undefined),
				respondWith(p: Promise<Response>) {
					pending = p;
				}
			});
			return pending!;
		}
	};
}

describe('service-worker', () => {
	beforeEach(() => {
		vi.spyOn(console, 'warn').mockImplementation(() => {});
	});

	afterEach(() => {
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
	});

	it('проваливает install, если не удалось закэшировать корневую оболочку', async () => {
		const sw = await setupWorker(async (input) => {
			const url = typeof input === 'string' ? input : input instanceof Request ? input.url : input.href;
			if (url.endsWith('/') || url.endsWith('/index.html')) {
				return new Response('err', { status: 500 });
			}
			return new Response('ok', { status: 200 });
		});

		await expect(sw.dispatchInstall()).rejects.toThrow('Failed to precache root shell');
	});

	it('успешно ставится с частичным precache при наличии корня и восстанавливает кэш на SPA-роутах', async () => {
		const fetchSpy = vi.fn(async (input: RequestInfo | URL) => {
			const url = typeof input === 'string' ? input : input instanceof Request ? input.url : input.href;
			const pathname = new URL(url, 'https://redtf.org').pathname;
			if (pathname === '/' || pathname === '/index.html') {
				return new Response('<html>shell</html>', { status: 200, headers: { 'Content-Type': 'text/html' } });
			}
			// Имитируем GitHub Pages: SPA-роуты возвращают 404
			return new Response('<html>404</html>', { status: 404, headers: { 'Content-Type': 'text/html' } });
		});

		const sw = await setupWorker(fetchSpy);
		await sw.dispatchInstall();

		// Имитируем вытеснение кэша браузером (остался только пустой shell-кэш)
		sw.mockCaches.stores.get('redtf-shell-1.0.0-test')?.clear();
		fetchSpy.mockClear();

		const res1 = await sw.dispatchNavigate('/u/210');
		expect(res1.status).toBe(200);
		expect(await res1.text()).toBe('<html>shell</html>');
		expect(fetchSpy).toHaveBeenCalledTimes(1);
		expect(new URL(String(fetchSpy.mock.calls[0][0]), 'https://redtf.org').pathname).toBe('/index.html');

		// Повторный прямой заход на другой SPA-роут берёт восстановленную оболочку из кэша без сети
		fetchSpy.mockClear();
		const res2 = await sw.dispatchNavigate('/post/5451299');
		expect(res2.status).toBe(200);
		expect(fetchSpy).not.toHaveBeenCalled();
	});

	it('отдаёт 503 Offline, когда нет ни кэша, ни сети', async () => {
		const sw = await setupWorker(async () => {
			throw new TypeError('Failed to fetch');
		});

		const res = await sw.dispatchNavigate('/u/210');
		expect(res.status).toBe(503);
		expect(await res.text()).toBe('Offline: page unavailable');
	});

	it('на install кэширует только корневую оболочку, не загружая заранее все чанки', async () => {
		const fetchSpy = vi.fn(async (input: RequestInfo | URL) => {
			const url = typeof input === 'string' ? input : input instanceof Request ? input.url : input.href;
			const pathname = new URL(url, 'https://redtf.org').pathname;
			if (pathname === '/' || pathname === '/index.html') {
				return new Response('<html>shell</html>', { status: 200, headers: { 'Content-Type': 'text/html' } });
			}
			return new Response('ok', { status: 200 });
		});

		const sw = await setupWorker(fetchSpy);
		await sw.dispatchInstall();

		const requested = fetchSpy.mock.calls.map(([u]) => new URL(String(u), 'https://redtf.org').pathname);
		expect(requested).toEqual(['/']);
	});
});
