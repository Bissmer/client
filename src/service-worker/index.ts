/// <reference no-default-lib="true"/>
/// <reference lib="esnext" />
/// <reference lib="webworker" />

import { assets, immutable, prerendered } from '$app/manifest';
import { version } from '$app/env';
import { resolve } from '$app/paths';
import { parsePushMessage } from '$lib/pushMessage';

declare const self: ServiceWorkerGlobalScope;

const CACHE_SHELL = `redtf-shell-${version}`;
const CACHE_MEDIA = 'redtf-media-v1';
const MAX_MEDIA_ENTRIES = 120;

/** Safari/WebKit отвергает ответ с флагом redirected на навигации из SW — разворачиваем в чистый Response */
async function cleanResponse(response: Response): Promise<Response> {
	if (!response.redirected) return response;
	const body = await response.arrayBuffer();
	return new Response(body, {
		status: response.status,
		statusText: response.statusText,
		headers: new Headers(response.headers)
	});
}

async function putRootShell(cache: Cache, response: Response) {
	const clean = await cleanResponse(response);
	await Promise.all([
		cache.put(resolve('/index.html'), clean.clone()),
		cache.put(resolve('/'), clean.clone())
	]);
}

// На install кэшируем только корневую оболочку (1-2 запроса вместо сотен чанков, чтобы iOS Safari не обрывал установку).
// Остальные immutable-чанки и ассеты попадают в CACHE_SHELL по мере загрузки в обработчике fetch.
const shellAssets = new Set([
	resolve('/'),
	resolve('/index.html'),
	...immutable.map((f) => resolve(f.path)),
	...assets
		.filter((f) => !f.path.includes('reactions/') && !f.path.endsWith('_headers'))
		.map((f) => resolve(f.path)),
	...prerendered
		.filter((f) => !f.path.includes('api/') && !f.path.includes('version.json') && !f.path.endsWith('index.html'))
		.map((f) => resolve(f.path))
]);

self.addEventListener('install', (event) => {
	event.waitUntil(
		(async () => {
			const cache = await caches.open(CACHE_SHELL);
			for (const url of [resolve('/'), resolve('/index.html')]) {
				try {
					await cache.add(url);
					break;
				} catch (err) {
					console.warn(`[reDTF SW] Failed to precache ${url}:`, err);
				}
			}

			// Без '/' и '/index.html' активный воркер ломает прямые переходы на SPA-роуты: прерываем установку, сохраняя старый кэш
			const rootResponse = (await cache.match(resolve('/'))) || (await cache.match(resolve('/index.html')));
			if (!rootResponse) {
				throw new Error('[reDTF SW] Failed to precache root shell');
			}
			await putRootShell(cache, rootResponse).catch(() => {});
		})()
	);
});

self.addEventListener('activate', (event) => {
	event.waitUntil(
		(async () => {
			const keys = await caches.keys();
			await Promise.all(
				keys.map((key) => {
					if (key.startsWith('redtf-shell-') && key !== CACHE_SHELL) {
						return caches.delete(key);
					}
				})
			);
			await self.clients.claim();
		})()
	);
});

self.addEventListener('message', (event) => {
	if (event.data && event.data.type === 'SKIP_WAITING') {
		self.skipWaiting();
	}
});

// Веб-пуши DTF (docs/architecture/push.md). Показываем всегда: подписка с userVisibleOnly, без своего уведомления браузер покажет общее
self.addEventListener('push', (event) => {
	const message = parsePushMessage(event.data?.text() ?? '');
	event.waitUntil(
		self.registration.showNotification(message.title, {
			body: message.body,
			icon: resolve('/icons/app-default-192.png'),
			data: { path: message.path }
		})
	);
});

// Нажатие: открытая вкладка переходит сама (оверлеи открываются только через навигацию приложения), иначе — новое окно
self.addEventListener('notificationclick', (event) => {
	event.notification.close();
	const path: string = event.notification.data?.path ?? '/notifications';
	event.waitUntil(
		(async () => {
			const [client] = await self.clients.matchAll({ type: 'window' });
			if (client) {
				await client.focus();
				client.postMessage({ type: 'push-open', path });
				return;
			}
			await self.clients.openWindow(resolve(path as '/'));
		})()
	);
});

self.addEventListener('fetch', (event) => {
	const request = event.request;
	if (request.method !== 'GET') return;

	const url = new URL(request.url);

	// Ignore chrome extensions or non-http(s) schemes
	if (!url.protocol.startsWith('http')) return;

	// Do not intercept Range requests (audio/video streaming) as Cache API cannot store 206 Partial Content
	if (request.headers.has('range')) return;

	// Bypass API routes completely — they must always hit network directly
	if (url.pathname.includes('/api/')) return;

	// 1. Navigation requests (loading SPA pages)
	// Cache-first: always serve the trusted/pinned cached shell so unapproved updates never execute automatically
	if (request.mode === 'navigate') {
		event.respondWith(
			(async () => {
				const cache = await caches.open(CACHE_SHELL);
				const rootPath = resolve('/');
				const indexPath = resolve('/index.html');

				// Fallback to exact path match, or /index.html fallback from cache first
				const cached =
					(await cache.match(url.pathname)) ||
					(await cache.match(indexPath)) ||
					(await cache.match(rootPath));
				if (cached) return cached;

				// Кэш пуст или вытеснен браузером: догружаем из сети и восстанавливаем оболочку
				try {
					const preload = await event.preloadResponse;
					if (preload && preload.status === 200) return preload;

					const isPrecached = shellAssets.has(url.pathname);
					const networkResponse = await (isPrecached ? fetch(request) : fetch(indexPath));
					if (networkResponse && networkResponse.status === 200) {
						const clean = await cleanResponse(networkResponse);
						if (url.pathname === rootPath || url.pathname === indexPath || !isPrecached) {
							await putRootShell(cache, clean).catch(() => {});
						} else {
							await cache.put(url.pathname, clean.clone()).catch(() => {});
						}
						return clean;
					}

					if (isPrecached && url.pathname !== indexPath) {
						const shellResponse = await fetch(indexPath);
						if (shellResponse && shellResponse.status === 200) {
							const clean = await cleanResponse(shellResponse);
							await putRootShell(cache, clean).catch(() => {});
							return clean;
						}
					}
				} catch {
					// Network failed or offline
				}

				return new Response('Offline: page unavailable', {
					status: 503,
					statusText: 'Service Unavailable',
					headers: { 'Content-Type': 'text/plain; charset=utf-8' }
				});
			})()
		);
		return;
	}

	// 2. Precached static shell & immutable assets
	const isShellAsset =
		url.origin === self.location.origin &&
		(url.pathname.includes('/_app/immutable/') || shellAssets.has(url.pathname));

	if (isShellAsset) {
		event.respondWith(
			(async () => {
				const cache = await caches.open(CACHE_SHELL);
				const cached = await cache.match(request);
				if (cached) return cached;

				const response = await fetch(request);
				if (response && response.status === 200 && request.cache !== 'no-store') {
					cache.put(request, response.clone()).catch(() => {});
				}
				return response;
			})()
		);
		return;
	}

	// 3. Media CDN caching (DTF / Osnova images and avatars)
	const isMediaCDN =
		url.hostname.includes('osnova.io') ||
		url.pathname.match(/\.(png|jpg|jpeg|webp|gif|svg|ico)$/i);

	if (isMediaCDN) {
		event.respondWith(
			(async () => {
				const mediaCache = await caches.open(CACHE_MEDIA);
				const cached = await mediaCache.match(request);
				if (cached) return cached;

				try {
					const response = await fetch(request);
					if (response && response.ok) {
						mediaCache.put(request, response.clone());
						trimCache(CACHE_MEDIA, MAX_MEDIA_ENTRIES);
					}
					return response;
				} catch (err) {
					if (cached) return cached;
					throw err;
				}
			})()
		);
		return;
	}
});

async function trimCache(cacheName: string, maxEntries: number) {
	try {
		const cache = await caches.open(cacheName);
		const keys = await cache.keys();
		if (keys.length > maxEntries) {
			const toDelete = keys.slice(0, keys.length - maxEntries);
			for (const key of toDelete) {
				await cache.delete(key);
			}
		}
	} catch {}
}
