import { browser, dev, version } from '$app/env';
import { resolve } from '$app/paths';
import { isNative } from '$lib/capacitor';

const CHANGELOG_BASE_URL = 'https://changelog.redtf.org';

function extractVersionRef(v: string): string {
	if (!v) return '';
	const trimmed = v.trim();
	if (trimmed === 'dev' || trimmed.endsWith('-dev')) return 'dev';

	// SemVer prereleases (e.g. 0.1.0-alpha.6) contain hyphens, but represent Git tags (v0.1.0-alpha.6), not commit hashes
	const commitMatch = trimmed.match(/^(?:.*-)?([0-9a-f]{7,40})$/i);
	if (commitMatch && !/alpha|beta|rc|nightly|preview/i.test(trimmed)) {
		return commitMatch[1];
	}

	return trimmed.startsWith('v') ? trimmed : `v${trimmed}`;
}

class PwaManager {
	needRefresh = $state(false);
	offlineReady = $state(false);
	newVersion = $state<string | null>(null);
	currentVersion = $state<string>(version);

	get changelogUrl(): string | null {
		if (!this.newVersion) return null;
		const ref = extractVersionRef(this.newVersion);
		if (!/^v\d+\.\d+/i.test(ref)) return null;
		return `${CHANGELOG_BASE_URL}/v/${encodeURIComponent(ref.slice(1))}/`;
	}

	get changesUrl(): string {
		const repo = 'https://github.com/re-dtf/client';
		if (!this.newVersion) return `${repo}/commits/dev`;

		const fromRef = extractVersionRef(this.currentVersion);
		const toRef = extractVersionRef(this.newVersion);

		if (fromRef && toRef && fromRef !== toRef) {
			return `${repo}/compare/${fromRef}...${toRef}`;
		}

		if (toRef) {
			if (toRef === 'dev') return `${repo}/commits/dev`;
			if (toRef.startsWith('v')) return `${repo}/releases/tag/${toRef}`;
			return `${repo}/commit/${toRef}`;
		}

		return `${repo}/commits/dev`;
	}

	/** Обновление применяется: кнопки показывают это сразу, чтобы тап не казался потерянным */
	updating = $state(false);
	/** Ручная проверка обновлений в вебе/PWA */
	checking = $state(false);
	/** Статус последней ручной проверки («Установлена последняя версия» и т.п.) */
	checkNote = $state<string | null>(null);

	private registration: ServiceWorkerRegistration | null = null;
	private waitingWorker: ServiceWorker | null = null;
	private refreshing = false;
	private initialized = false;
	private fetchingVersion = false;
	private dismissed = false;
	private dismissedVersion: string | null = null;

	init() {
		if (!browser || this.initialized) return;
		if (!('serviceWorker' in navigator)) return;
		if (isNative()) return;

		// In development mode, service workers interfere with HMR and module loading.
		// Clean up any registered service workers on localhost to avoid stale cache or reload loops.
		if (dev) {
			navigator.serviceWorker.getRegistrations().then((registrations) => {
				for (const registration of registrations) {
					registration.unregister();
				}
			}).catch(() => {});
			return;
		}

		this.initialized = true;

		// Only reload on controllerchange if the page was already controlled.
		// On the first visit (when controller is initially null), clients.claim() takes control,
		// and we MUST NOT reload the page while the user is using it (e.g. welcome screen).
		let hasController = Boolean(navigator.serviceWorker.controller);

		navigator.serviceWorker.addEventListener('controllerchange', () => {
			if (!hasController) {
				hasController = true;
				return;
			}
			if (this.refreshing) return;
			this.refreshing = true;
			window.location.reload();
		});

		navigator.serviceWorker.ready
			.then((registration) => {
				this.registration = registration;
				// If a worker is already waiting when the page loads
				if (registration.waiting) {
					this.handleWaiting(registration.waiting);
				} else if (registration.installing) {
					const installing = registration.installing;
					installing.addEventListener('statechange', () => {
						if (installing.state === 'installed') {
							if (navigator.serviceWorker.controller) {
								this.handleWaiting(installing);
							} else {
								this.offlineReady = true;
							}
						}
					});
				}

				// Detect when an update is found and installed
				registration.addEventListener('updatefound', () => {
					const installing = registration.installing;
					if (!installing) return;

					installing.addEventListener('statechange', () => {
						if (installing.state === 'installed') {
							if (navigator.serviceWorker.controller) {
								// Existing controller -> new version available!
								this.handleWaiting(installing);
							} else {
								// No previous controller -> cached and offline ready
								this.offlineReady = true;
							}
						}
					});
				});

				// Периодически проверяем обновления при возврате во вкладку/PWA (на iOS Safari focus часто не приходит, поэтому слушаем и visibilitychange / pageshow)
				let lastCheck = 0;
				const checkThrottled = () => {
					const now = Date.now();
					if (now - lastCheck > 60_000) {
						lastCheck = now;
						registration.update().catch(() => {});
					}
				};
				window.addEventListener('focus', checkThrottled);
				document.addEventListener('visibilitychange', () => {
					if (document.visibilityState === 'visible') checkThrottled();
				});
				window.addEventListener('pageshow', (e) => {
					if (e.persisted) checkThrottled();
				});

				// Also trigger an update check on startup
				registration.update().catch(() => {});
			})
			.catch((err) => {
				console.warn('[PWA] Service worker registration check failed:', err);
			});
	}

	private async fetchRemoteVersion(): Promise<string | null> {
		try {
			const res = await fetch(resolve(`/api/version.json?t=${Date.now()}`), {
				cache: 'no-store'
			});
			if (res.ok) {
				const data = await res.json();
				if (data?.version) return String(data.version);
			}
		} catch {}
		return null;
	}

	private async handleWaiting(worker: ServiceWorker) {
		this.waitingWorker = worker;

		if (this.fetchingVersion) return;
		this.fetchingVersion = true;

		try {
			const remoteVersion = await this.fetchRemoteVersion();
			if (remoteVersion) this.newVersion = remoteVersion;
		} finally {
			this.fetchingVersion = false;
		}

		// Don't re-show the prompt if user already dismissed this specific version in this session
		if (this.dismissed && this.dismissedVersion === this.newVersion) {
			return;
		}

		this.dismissed = false;
		this.checkNote = null;
		this.needRefresh = true;
	}

	/** Ручная проверка обновлений для веб-версии и iOS Safari/PWA */
	async checkForUpdate(): Promise<void> {
		if (!browser || isNative() || this.checking) return;
		this.checking = true;
		this.checkNote = null;

		try {
			const reg = this.registration ?? (await navigator.serviceWorker?.getRegistration?.());
			if (reg) {
				this.registration = reg;
				await reg.update().catch(() => {});

				// Если новый воркер прямо сейчас ставится — ждём коротко его перехода в waiting
				if (reg.installing) {
					const installing = reg.installing;
					await new Promise<void>((done) => {
						const timer = setTimeout(done, 5000);
						installing.addEventListener('statechange', () => {
							if (installing.state === 'installed' || installing.state === 'redundant') {
								clearTimeout(timer);
								done();
							}
						});
					});
				}

				if (reg.waiting) {
					this.dismissed = false;
					await this.handleWaiting(reg.waiting);
					return;
				}
			}

			// Страховка для iOS Safari: сверяем /api/version.json напрямую, даже если браузер закэшировал service-worker.js
			const remoteVersion = await this.fetchRemoteVersion();
			if (remoteVersion && remoteVersion !== this.currentVersion) {
				this.newVersion = remoteVersion;
				this.dismissed = false;
				this.needRefresh = true;
				return;
			}

			this.checkNote = 'Установлена последняя версия';
		} catch {
			this.checkNote = 'Не удалось проверить обновления';
		} finally {
			this.checking = false;
		}
	}

	onUpdateAction?: (immediate: boolean) => Promise<void> | void;

	async update() {
		// Повторный тап, пока обновление идёт, ничего не делает
		if (this.updating) return;
		this.updating = true;

		if (this.onUpdateAction) {
			try {
				await this.onUpdateAction(true);
			} finally {
				this.updating = false;
			}
			return;
		}

		// Сохранённый воркер мог устареть (его заменила более новая сборка): берём тот, что ждёт сейчас
		const waiting = this.registration?.waiting ?? this.waitingWorker;
		if (!waiting || waiting.state === 'redundant') {
			// Если новый билд найден по version.json, но SW застрял в кэше Safari — сбрасываем shell-кэш и перезагружаем
			try {
				if ('caches' in window) {
					const keys = await caches.keys();
					await Promise.all(keys.filter((k) => k.startsWith('redtf-shell-')).map((k) => caches.delete(k)));
				}
				const regs = await navigator.serviceWorker?.getRegistrations?.();
				if (regs) await Promise.all(regs.map((r) => r.unregister()));
			} catch {}
			window.location.reload();
			return;
		}
		waiting.postMessage({ type: 'SKIP_WAITING' });
		// Активация воркера может не дойти до controllerchange (сообщение потерялось, воркер усыплён): не зависаем
		setTimeout(() => {
			if (!this.refreshing) window.location.reload();
		}, 4000);
	}

	async dismiss() {
		if (this.onUpdateAction) {
			await this.onUpdateAction(false);
		}
		this.needRefresh = false;
		this.dismissed = true;
		this.dismissedVersion = this.newVersion;
	}
}

export const pwa = new PwaManager();
