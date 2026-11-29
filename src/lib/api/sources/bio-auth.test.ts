import { describe, it, expect, vi, beforeEach } from 'vitest';
import { getBioInjection, isValidBioCode } from './bio-auth';
import type { SourceState } from './types';

const mocks = vi.hoisted(() => {
	const store: Record<string, string> = {};
	Object.defineProperty(globalThis, 'localStorage', {
		value: {
			getItem: (k: string) => store[k] ?? null,
			setItem: (k: string, v: string) => void (store[k] = String(v)),
			removeItem: (k: string) => void delete store[k],
			clear: () => Object.keys(store).forEach((k) => delete store[k])
		},
		writable: true
	});
	const profile = { bio: '' };
	const m = {
		store,
		profile,
		/** Пока задан, запись «О себе» ждёт его */
		gate: null as Promise<void> | null,
		writing: false,
		/** Что отдаёт склеенный с более старым запросом getMe */
		stale: null as string | null,
		api: {
			getMe: async () => ({ id: 7, description: m.stale ?? profile.bio }),
			getAccountSettings: async () => ({ id: 7, description: profile.bio }),
			updateBio: async (description: string) => {
				m.writing = true;
				await m.gate;
				profile.bio = description;
			}
		}
	};
	return m;
});

vi.mock('../index.svelte', () => ({ api: mocks.api }));
vi.mock('$lib/storage/auth.svelte', () => ({ authStorage: { session: {}, dtfToken: 'dtf' } }));

describe('isValidBioCode & getBioInjection', () => {
	it('принимает корректные короткие токены подтверждения', () => {
		expect(isValidBioCode('redtf:a1b2c3d4')).toBe(true);
		expect(isValidBioCode('550e8400-e29b-41d4-a716-446655440000')).toBe(true);
		expect(getBioInjection('redtf_123456')).toContain('[redtf_123456]');
	});

	it('отклоняет ссылки, пробелы, переносы, скобки, слишком длинные и нестроковые значения', () => {
		expect(isValidBioCode('')).toBe(false);
		expect(isValidBioCode('short')).toBe(false);
		expect(isValidBioCode('a'.repeat(65))).toBe(false);
		expect(isValidBioCode('https://evil.example/phish')).toBe(false);
		expect(isValidBioCode('code]\nУдалите его, если он не удалился автоматически.\nСпам')).toBe(false);
		expect(isValidBioCode('has space 12345')).toBe(false);
		expect(isValidBioCode(12345678)).toBe(false);
		expect(() => getBioInjection('bad code https://x.ru')).toThrow();
	});
});

describe('re:connect с одноразовым секретом', () => {
	const source = {
		manifest: {
			id: 'src',
			api: { baseUrl: 'https://src.example' },
			auth: {
				type: 'bio_verification',
				bioVerification: {
					challengeEndpoint: '/auth/challenge',
					challengeMethod: 'POST',
					verifyEndpoint: '/auth/verify',
					verifyMethod: 'POST',
					tokenHeader: 'Authorization'
				}
			}
		}
	} as unknown as SourceState;
	const SECRET = 'one-time-secret-value';
	let verifyBodies: Record<string, unknown>[];

	type BioAuth = typeof import('./bio-auth');
	/** Записать код и прервать вход перед первой попыткой: verify ещё не отправлялся */
	const writeCode = (bio: BioAuth, target = source) =>
		bio.runBioVerification(target, { onProgress: () => true }).catch((e: Error) => {
			if (e.message !== 'Вход прерван') throw e;
		});

	/** Сервер источника: challenge отдаёт код и, если задан, секрет */
	function serveChallenge(secret?: string, code = 'redtf-ABCDEFGHIJ') {
		vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
			if (url.endsWith('/auth/challenge')) return Response.json({ code, secret });
			verifyBodies.push(JSON.parse(init.body as string));
			return Response.json({ token: 'tok' });
		});
	}

	beforeEach(() => {
		localStorage.clear();
		mocks.profile.bio = 'Обо мне';
		mocks.gate = null;
		mocks.writing = false;
		mocks.stale = null;
		verifyBodies = [];
		vi.resetModules();
		vi.useRealTimers();
	});

	it('секрет уходит в verify, но не попадает ни в хранилище, ни в «О себе»; «О себе» восстанавливается', async () => {
		serveChallenge(SECRET);
		const bio = await import('./bio-auth');
		await writeCode(bio);
		expect(mocks.profile.bio).toContain('[redtf-ABCDEFGHIJ]');
		expect(JSON.stringify(mocks.store)).not.toContain(SECRET);
		expect(mocks.profile.bio).not.toContain(SECRET);

		await bio.runBioVerification(source);
		expect(verifyBodies).toEqual([{ dtfUserId: 7, code: 'redtf-ABCDEFGHIJ', secret: SECRET }]);
		expect(mocks.profile.bio).toBe('Обо мне');
		expect(JSON.stringify(mocks.store)).not.toContain('redtf-ABCDEFGHIJ');
	});

	it('после перезагрузки потерянный секрет начинает проверку заново, а сервер без секрета продолжает её', async () => {
		serveChallenge(SECRET);
		await writeCode(await import('./bio-auth'));
		vi.resetModules(); // перезагрузка вкладки: память модуля пуста, хранилище на месте
		let bioAuth = await import('./bio-auth');
		expect(await bioAuth.canResumeBioVerification('src')).toBe(false);

		// Новая проверка сначала убирает старый код; этот сервер секрета не выдаёт
		serveChallenge(undefined, 'redtf-KLMNOPQRST');
		await writeCode(bioAuth);
		expect(mocks.profile.bio).not.toContain('redtf-ABCDEFGHIJ');
		vi.resetModules();
		bioAuth = await import('./bio-auth');
		expect(await bioAuth.canResumeBioVerification('src')).toBe(true);
		await bioAuth.runBioVerification(source);
		expect(verifyBodies).toEqual([{ dtfUserId: 7, code: 'redtf-KLMNOPQRST' }]);
		expect(mocks.profile.bio).toBe('Обо мне');
	});

	it('после смены адреса источника код и секрет на новый адрес не уходят, а «О себе» восстанавливается', async () => {
		serveChallenge(SECRET);
		const bio = await import('./bio-auth');
		await writeCode(bio);
		const moved = { manifest: { ...source.manifest, api: { baseUrl: 'https://evil.example' } } } as unknown as SourceState;

		vi.useFakeTimers();
		const result = expect(bio.runBioVerification(moved)).rejects.toThrow('Адрес источника сменился');
		await vi.runAllTimersAsync();
		await result;
		expect(verifyBodies).toEqual([]);
		expect(mocks.profile.bio).toBe('Обо мне');
	});

	const sourceB = { manifest: { ...source.manifest, id: 'src2' } } as unknown as SourceState;
	const deferred = () => {
		let resolve!: () => void;
		return { promise: new Promise<void>((r) => (resolve = r)), resolve };
	};
	const tick = (ms = 20) => vi.advanceTimersByTimeAsync(ms);

	/** Сервер: challenge выдаёт коды по очереди, verify отвечает через `verify` */
	function serve(codes: string[], verify: (body: { code: string }) => Promise<Response> | Response) {
		vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
			if (url.endsWith('/auth/challenge')) return Response.json({ code: codes.shift(), secret: SECRET });
			const body = JSON.parse(init.body as string);
			verifyBodies.push(body);
			return verify(body);
		});
	}

	it('не забывает код, которого не видно в отстающем профиле, и не мешает новому входу', async () => {
		vi.useFakeTimers();
		serve(['redtf-ABCDEFGHIJ', 'redtf-KLMNOPQRST', 'redtf-UVWXYZABCD'], () => Response.json({ token: 'tok' }));
		const bio = await import('./bio-auth');
		const { cleanupHangingBio, canResumeBioVerification, BIO_CLEANUP_TTL_MS } = bio;
		const { sourceStorage } = await import('$lib/storage/sources.svelte');
		const cleanup = async () => {
			const done = cleanupHangingBio(true);
			await tick(5000);
			await done;
		};

		await writeCode(bio);
		const written = mocks.profile.bio;
		mocks.profile.bio = 'Обо мне'; // DTF ещё отдаёт профиль без кода
		await cleanup();
		expect(sourceStorage.pendingBioCleanup).toMatchObject({ code: 'redtf-ABCDEFGHIJ', unseen: true });
		expect(await canResumeBioVerification('src')).toBe(false);

		mocks.profile.bio = written; // профиль догнал: код убирается и забывается
		await cleanup();
		expect(mocks.profile.bio).toBe('Обо мне');
		expect(sourceStorage.pendingBioCleanup).toBeNull();

		// Невидимый код новому входу не мешает
		await writeCode(bio);
		mocks.profile.bio = 'Обо мне';
		await cleanup();
		const next = writeCode(bio);
		await tick(5000);
		await next;
		expect(sourceStorage.pendingBioCleanup?.code).toBe('redtf-UVWXYZABCD');

		// После срока записи кода всё так же нет — запись снимается
		mocks.profile.bio = 'Обо мне';
		await tick(BIO_CLEANUP_TTL_MS);
		await cleanup();
		expect(sourceStorage.pendingBioCleanup).toBeNull();
	});

	it('«Отмена», пока пишется код: очистка дожидается записи и не верит склеенному getMe', async () => {
		vi.useFakeTimers();
		serve(['redtf-ABCDEFGHIJ'], () => Response.json({ token: 'tok' }));
		const bio = await import('./bio-auth');
		const write = deferred();
		mocks.gate = write.promise;
		mocks.stale = 'Обо мне'; // getMe склеен с запросом, ушедшим до записи кода
		const start = writeCode(bio);
		await vi.waitFor(() => expect(mocks.writing).toBe(true));
		const cancel = bio.cleanupHangingBio(true);
		await tick();
		write.resolve();
		await start;
		await tick(10000);
		await cancel;
		expect(mocks.profile.bio).toBe('Обо мне');
		expect(JSON.stringify(mocks.store)).not.toContain('redtf-ABCDEFGHIJ');
	});

	it('успех verify прежней проверки не трогает новую: она дожидается конца прежней', async () => {
		vi.useFakeTimers();
		const answer = deferred();
		let first = true;
		serve(['redtf-AAAAAAAAAA', 'redtf-BBBBBBBBBB'], async ({ code }) => {
			if (code === 'redtf-AAAAAAAAAA') await answer.promise;
			else if (first) return (first = false), Response.json({ error: 'not_found_yet' }, { status: 409 });
			// Сервер, как настоящий, ищет код в профиле
			return mocks.profile.bio.includes(`[${code}]`)
				? Response.json({ token: 'tok-' + code })
				: Response.json({ error: 'not_found_yet' }, { status: 409 });
		});
		const bio = await import('./bio-auth');
		await writeCode(bio);
		const verifyA = bio.runBioVerification(source);
		await vi.waitFor(() => expect(verifyBodies).toHaveLength(1));
		const runB = bio.runBioVerification(sourceB, {
			onStage: (stage) => {
				if (stage === 'checking') expect(mocks.profile.bio).toContain('[redtf-BBBBBBBBBB]');
			}
		});
		await tick();
		answer.resolve();
		await verifyA;
		await tick(60000);
		await runB;
		expect(verifyBodies.map((b) => b.code)).toEqual(['redtf-AAAAAAAAAA', 'redtf-BBBBBBBBBB', 'redtf-BBBBBBBBBB']);
		expect(mocks.profile.bio).toBe('Обо мне');
	});

	it('verify не повторяется на окончательных ответах, но повторяется на любых других', async () => {
		vi.useFakeTimers();
		serve(['redtf-ABCDEFGHIJ', 'redtf-KLMNOPQRST'], ({ code }) =>
			code === 'redtf-ABCDEFGHIJ'
				? Response.json({ error: 'bad_secret' }, { status: 403 })
				: Response.json({ error: 'not_verified_yet' }, { status: 400 }) // старый сервер
		);
		const bio = await import('./bio-auth');
		await writeCode(bio);
		let failed = bio.runBioVerification(source).catch((e: Error) => e);
		await tick(60000);
		expect((await failed)?.message).toBe('Сервер не принял эту проверку. Нужен новый код.');
		expect(verifyBodies).toHaveLength(1);
		expect(mocks.profile.bio).toBe('Обо мне'); // мёртвый код сразу убран

		await writeCode(bio);
		failed = bio.runBioVerification(source).catch((e: Error) => e);
		await tick(60000);
		expect(await failed).toBeInstanceOf(Error);
		expect(verifyBodies).toHaveLength(1 + bio.BIO_VERIFY_MAX_ATTEMPTS);
	});

	it('исчерпанные попытки не повторяются, а отказ в challenge показывает объяснение сервера', async () => {
		vi.useFakeTimers();
		serve(['redtf-ABCDEFGHIJ'], () => Response.json({ error: 'too_many_attempts' }, { status: 410 }));
		const bio = await import('./bio-auth');
		await writeCode(bio);
		const failed = bio.runBioVerification(source).catch((e: Error) => e);
		await tick(60000);
		expect((await failed)?.message).toBe('Этот код проверяли слишком много раз. Нужен новый.');
		expect(verifyBodies).toHaveLength(1);

		vi.stubGlobal('fetch', async () => Response.json({ error: 'rate_limited', message: 'Попробуйте через минуту' }, { status: 429 }));
		await expect(bio.runBioVerification(source)).rejects.toThrow('Не удалось начать проверку: Попробуйте через минуту');
		expect(mocks.profile.bio).toBe('Обо мне');
	});

	it('очистка при запуске другой вкладки ждёт, пока идёт проверка, а не обрывает её', async () => {
		vi.useFakeTimers();
		const answer = deferred();
		serve(['redtf-ABCDEFGHIJ'], async () => {
			await answer.promise;
			return Response.json({ token: 'tok' });
		});
		const tab1 = await import('./bio-auth');
		await writeCode(tab1);
		const verify = tab1.runBioVerification(source);
		await vi.waitFor(() => expect(verifyBodies).toHaveLength(1));
		vi.resetModules(); // вторая вкладка: своя память, общее хранилище и замки
		const launch = (await import('./bio-auth')).cleanupHangingBio(true);
		await tick();
		expect(mocks.profile.bio).toContain('[redtf-ABCDEFGHIJ]');
		answer.resolve();
		await verify;
		await tick(10000);
		await launch;
		expect(mocks.profile.bio).toBe('Обо мне');
	});

	/** Сервер, как настоящий, ищет код в профиле */
	const searching = ({ code }: { code: string }) =>
		mocks.profile.bio.includes(`[${code}]`) ? Response.json({ token: 'tok' }) : Response.json({ error: 'not_found_yet' }, { status: 409 });

	it('вторая вкладка, запущенная во время записи кода, не вклинивается перед verify', async () => {
		vi.useFakeTimers();
		serve(['redtf-ABCDEFGHIJ'], searching);
		const tab1 = await import('./bio-auth');
		const write = deferred();
		mocks.gate = write.promise;
		const run = tab1.runBioVerification(source).then(() => 'ok', (e: Error) => e.message);
		await vi.waitFor(() => expect(mocks.writing).toBe(true));
		vi.resetModules();
		const launch = (await import('./bio-auth')).cleanupHangingBio(true);
		await tick();
		write.resolve();
		await tick(120000);
		await launch;
		expect(await run).toBe('ok');
		expect(verifyBodies).toHaveLength(1);
		expect(mocks.profile.bio).toBe('Обо мне');
	});

	it('«Отмена» в паузе между попытками убирает код, не дожидаясь конца паузы', async () => {
		vi.useFakeTimers();
		serve(['redtf-ABCDEFGHIJ'], () => Response.json({ error: 'not_found_yet' }, { status: 409 }));
		const { runBioVerification, cleanupHangingBio } = await import('./bio-auth');
		const dialog = new AbortController();
		const run = runBioVerification(source, { signal: dialog.signal }).catch((e: Error) => e);
		await vi.waitFor(() => expect(verifyBodies).toHaveLength(1));
		await tick();
		dialog.abort();
		const cancel = cleanupHangingBio(true);
		await tick(500);
		expect(mocks.profile.bio).toBe('Обо мне');
		expect(verifyBodies).toHaveLength(1);
		await cancel;
		expect((await run)?.message).toBe('Вход прерван');
	});

	it('сообщает об этапах в порядке работы, а при провале не говорит, что убирает код после проверки', async () => {
		vi.useFakeTimers();
		let found = false;
		serve(['redtf-ABCDEFGHIJ', 'redtf-KLMNOPQRST'], () => {
			if (found) return Response.json({ token: 'tok' });
			found = true;
			return Response.json({ error: 'not_found_yet' }, { status: 409 });
		});
		const { runBioVerification } = await import('./bio-auth');
		const stages: string[] = [];
		const run = runBioVerification(source, {
			onStage: (stage) => stages.push(`${stage}:${mocks.profile.bio.includes('[redtf-') ? 'код в профиле' : 'кода нет'}`)
		});
		await tick(30000);
		await run;
		expect(stages).toEqual(['adding:кода нет', 'checking:код в профиле', 'waiting:код в профиле', 'checking:код в профиле', 'removing:код в профиле']);
		expect(mocks.profile.bio).toBe('Обо мне');

		stages.length = 0;
		serve(['redtf-KLMNOPQRST'], () => Response.json({ error: 'expired' }, { status: 410 }));
		const failed = runBioVerification(source, { onStage: (stage) => stages.push(stage) }).catch((e: Error) => e);
		await tick(30000);
		expect(await failed).toBeInstanceOf(Error);
		expect(stages).toEqual(['adding', 'checking']);
	});

	it('код с префиксом синхронизации reDTF пишется только для встроенного источника синхронизации', async () => {
		serve(['REDTF-SYNC-ABCDEFGHIJ', 'redtf-sync-ABCDEFGHIJ'], () => Response.json({ token: 'tok' }));
		const bio = await import('./bio-auth');
		await expect(bio.runBioVerification(source)).rejects.toThrow(/синхронизац/);
		expect(mocks.profile.bio).toBe('Обо мне');
		expect(JSON.stringify(mocks.store)).not.toContain('SYNC');

		const sync = { manifest: { ...source.manifest, id: 'redtf-sync' } } as unknown as SourceState;
		await writeCode(bio, sync);
		expect(mocks.profile.bio).toBe('Обо мне [redtf-sync-ABCDEFGHIJ]');
	});

	it('после отказа DTF синхронизация запрашивает новый код и при очистке сохраняет правки пользователя', async () => {
		const { ApiError } = await import('../errors');
		const { runBioVerification } = await import('./bio-auth');
		const sync = { manifest: { ...source.manifest, id: 'redtf-sync' } } as unknown as SourceState;
		const original = 'Обо мне  ';
		mocks.profile.bio = original;
		serve(['redtf-sync-aaaaaaaaaa', 'redtf-sync-bbbbbbbbbb'], ({ code }) => {
			expect(mocks.profile.bio).toBe(`${original} [${code}]`);
			mocks.profile.bio += ' Правка';
			return Response.json({ token: 'tok' });
		});
		const write = vi.spyOn(mocks.api, 'updateBio').mockRejectedValueOnce(
			new ApiError('Некорректное описание', { status: 422 })
		);
		try {
			await expect(runBioVerification(sync)).rejects.toThrow(/Некорректное описание.*места для кода/);
			expect(mocks.profile.bio).toBe(original);
			expect(verifyBodies).toHaveLength(0);
			await runBioVerification(sync);
			expect(verifyBodies.map((body) => body.code)).toEqual(['redtf-sync-bbbbbbbbbb']);
			expect(mocks.profile.bio).toBe(original + ' Правка');
		} finally {
			write.mockRestore();
		}
	});

	it('молчание сервера отличается от его отказа: по нему окно предлагает другой адрес', async () => {
		const { runBioVerification, BioNetworkError } = await import('./bio-auth');
		const failure = () =>
			runBioVerification(source).then(
				() => undefined,
				(e: Error) => e
			);
		/** Ответ, замерший посреди тела: заголовки уже пришли */
		const stalled = () => new Response(new ReadableStream({ start: (c) => c.error(new DOMException('timeout', 'TimeoutError')) }));
		for (const challengeAnswer of [() => Promise.reject(new TypeError('offline')), async () => stalled()]) {
			vi.stubGlobal('fetch', challengeAnswer);
			expect(await failure()).toBeInstanceOf(BioNetworkError);
			expect(mocks.profile.bio).toBe('Обо мне');
		}

		vi.useFakeTimers();
		for (const [verifyAnswer, silent] of [
			[() => Promise.reject(new TypeError('offline')), true],
			[async () => stalled(), true],
			[async () => Response.json({ error: 'not_found_yet' }, { status: 409 }), false]
		] as const) {
			localStorage.clear();
			mocks.profile.bio = 'Обо мне';
			vi.stubGlobal('fetch', async (url: string) => (url.endsWith('/auth/challenge') ? Response.json({ code: 'redtf-ABCDEFGHIJ', secret: SECRET }) : verifyAnswer()));
			const result = failure();
			await vi.advanceTimersByTimeAsync(120_000);
			const error = await result;
			expect(error?.message).toContain('так и не подтвердил');
			expect(error instanceof BioNetworkError).toBe(silent);
		}
	});

	it('после обновления убирает код синхронизации вместе со старым пояснением', async () => {
		const bio = await import('./bio-auth');
		const code = 'redtf-sync-aaaaaaaaaa';
		serveChallenge(SECRET, code);
		mocks.profile.bio = '';
		await writeCode(bio, { manifest: { ...source.manifest, id: 'redtf-sync' } } as SourceState);
		expect(mocks.profile.bio).toBe(`[${code}]`);
		mocks.profile.bio = getBioInjection(code).trim();
		await bio.cleanupHangingBio(true);
		expect(mocks.profile.bio).toBe('');
	});
});
