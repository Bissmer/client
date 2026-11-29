import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BioStage } from '$lib/api/sources/bio-auth';
import type { SourceState } from '$lib/api/sources/types';

const mocks = vi.hoisted(() => {
	interface Options {
		signal: AbortSignal;
		onStage: (stage: BioStage) => void;
		onProgress: (attempt: number, max: number) => boolean;
	}
	const m = {
		record: null as { code: string; sourceId: string; unseen?: boolean } | null,
		/** Идущая проверка: тест сам решает, чем она кончится */
		run: undefined as undefined | (Options & { resolve: () => void; reject: (e: Error) => void }),
		runs: 0,
		/** Получается ли убрать код из «О себе» */
		removable: true,
		cleanup: vi.fn(async () => {
			if (m.removable) m.record = null;
		})
	};
	return m;
});

vi.mock('$lib/api/sources/bio-auth', () => ({
	BioNetworkError: class extends Error {},
	BIO_VERIFY_MAX_ATTEMPTS: 5,
	BIO_VERIFY_RETRY_DELAY_MS: 10000,
	cleanupHangingBio: mocks.cleanup,
	runBioVerification: (_source: unknown, options: never) =>
		new Promise<void>((resolve, reject) => {
			mocks.runs++;
			mocks.run = Object.assign({}, options as object, { resolve, reject }) as never;
		})
}));
vi.mock('$lib/storage/sources.svelte', () => ({
	sourceStorage: {
		get pendingBioCleanup() {
			return mocks.record;
		}
	}
}));

import { BIO_CONTINUE_DELAY_MS, BioLogin } from './bioLogin.svelte';

const CODE = 'redtf-sync-aaaaaaaaaa';
const flush = () => vi.advanceTimersByTimeAsync(0);

function start(id = 'redtf-sync') {
	const done = vi.fn();
	const cancelled = vi.fn();
	const login = new BioLogin(() => ({ manifest: { id } }) as SourceState, { onDone: done, onCancel: cancelled, doneLabel: 'Продолжить' });
	void login.run();
	return { login, done, cancelled };
}

/** Код записан в «О себе», ушла первая проверка */
function reachCheck() {
	mocks.run!.onStage('adding');
	mocks.record = { code: CODE, sourceId: 'redtf-sync' };
	mocks.run!.onProgress(1, 5);
	mocks.run!.onStage('checking');
}

const states = (login: BioLogin) => login.steps.map((s) => s.state);
const labels = (login: BioLogin) => login.actions.map((a) => a.label);
const press = (login: BioLogin, label: string) => login.actions.find((a) => a.label === label)!.run();
const allText = (login: BioLogin) => [login.face.title, login.face.text, login.note?.text, ...login.steps.map((s) => s.label)].join(' ');

describe('вход через «О себе» в окне', () => {
	beforeEach(() => {
		vi.useFakeTimers();
		mocks.record = null;
		mocks.run = undefined;
		mocks.runs = 0;
		mocks.removable = true;
		mocks.cleanup.mockClear();
	});

	it('показывает настоящие этапы и после чистого входа идёт дальше сам', async () => {
		const { login, done } = start();
		mocks.run!.onStage('adding');
		expect(states(login)).toEqual(['now', 'todo', 'todo']);
		reachCheck();
		expect(states(login)).toEqual(['done', 'now', 'todo']);
		expect(login.steps[1].attempts).toBeUndefined();
		mocks.run!.onStage('waiting');
		expect(login.steps[1].detail).toContain('10 секунд');
		expect(login.steps[1].attempts).toEqual({ current: 1, total: 5 });
		expect(login.actions[0].disabled).toBe(false);
		mocks.run!.onStage('removing');
		expect(states(login)).toEqual(['done', 'done', 'now']);
		// Вход уже состоялся: отменять нечего
		expect(login.actions[0]).toMatchObject({ label: 'Отмена', disabled: true });

		mocks.record = null;
		mocks.run!.resolve();
		await flush();
		expect(login.face.tone).toBe('ok');
		expect(states(login)).toEqual(['done', 'done', 'done']);
		expect(done).not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(BIO_CONTINUE_DELAY_MS);
		expect(done).toHaveBeenCalledOnce();
	});

	it('не говорит, что кода нет, если он остался: ждёт пользователя и даёт убрать', async () => {
		const { login, done } = start();
		reachCheck();
		mocks.run!.resolve();
		await flush();
		await vi.advanceTimersByTimeAsync(60_000);
		expect(done).not.toHaveBeenCalled();
		expect(login.face.tone).toBe('warn');
		expect(states(login)).toEqual(['done', 'done', 'left']);
		expect(allText(login)).not.toMatch(/Код убран|больше нет/);
		expect(login.note).toMatchObject({ tone: 'warn', code: `[${CODE}]` });
		expect(labels(login)).toEqual(['Убрать сейчас', 'Продолжить']);

		mocks.removable = false;
		press(login, 'Убрать сейчас');
		await flush();
		expect(login.note?.text).toMatch(/^Пока не получается/);

		// Вход состоялся: закрытие окна новой уборки не запускает
		mocks.cleanup.mockClear();
		login.dispose();
		expect(mocks.cleanup).not.toHaveBeenCalled();
	});

	it('когда кода не видно в профиле, не утверждает ни что он убран, ни что остался', async () => {
		const { login, done } = start();
		reachCheck();
		mocks.record = { code: CODE, sourceId: 'redtf-sync', unseen: true };
		mocks.run!.resolve();
		await flush();
		await vi.advanceTimersByTimeAsync(60_000);
		expect(done).not.toHaveBeenCalled();
		expect(login.face).toMatchObject({ tone: 'warn', title: 'Вход выполнен, проверьте «О себе»' });
		expect(allText(login)).not.toMatch(/Код убран|больше нет|код остался|Код пока остался/);
		expect(login.steps[2].label).toBe('Убран ли код, неизвестно');
		expect(login.note?.code).toBe(`[${CODE}]`);
	});

	it('после ошибки честно говорит о коде, а «Повторить» убирает его только если он мог не записаться', async () => {
		const checked = start().login;
		reachCheck();
		mocks.run!.reject(new Error('Сервер так и не подтвердил код. Попробуйте ещё раз.'));
		await flush();
		expect(checked.face).toMatchObject({ tone: 'error', text: 'Сервер так и не подтвердил код. Попробуйте ещё раз.' });
		expect(states(checked)).toEqual(['done', 'fail', 'left']);
		expect(checked.note?.text).toContain('Код пока в «О себе»');
		expect(labels(checked)).toEqual(['Отмена', 'Повторить']);
		press(checked, 'Повторить');
		await flush();
		expect(mocks.runs).toBe(2);
		expect(mocks.cleanup).not.toHaveBeenCalled();

		// Запись «О себе» оборвалась: сначала уборка, а если она не вышла — новой проверки нет
		mocks.record = null;
		const added = start().login;
		mocks.run!.onStage('adding');
		mocks.record = { code: CODE, sourceId: 'redtf-sync' };
		mocks.run!.reject(new Error('Не удалось добавить код в «О себе»: Сеть'));
		await flush();
		expect(states(added)).toEqual(['fail', 'todo', 'left']);
		expect(added.note?.text).toContain('Код может быть в «О себе»');
		mocks.removable = false;
		const runs = mocks.runs;
		await added.retry();
		expect(mocks.cleanup).toHaveBeenCalledWith(true);
		expect(mocks.runs).toBe(runs);
		expect(added.face.text).toContain('Убрать прошлый код не получилось');
		mocks.removable = true;
		void added.retry();
		await flush();
		expect(mocks.runs).toBe(runs + 1);
	});

	it('молчание сервера отдаёт окну, если ему есть что предложить, иначе это обычная ошибка', async () => {
		const { BioNetworkError } = await import('$lib/api/sources/bio-auth');
		const unreachable = vi.fn();
		const source = () => ({ manifest: { id: 'redtf-sync' } }) as SourceState;
		const offering = new BioLogin(source, { onDone: vi.fn(), onCancel: vi.fn(), doneLabel: 'Дальше', onUnreachable: unreachable });
		void offering.run();
		mocks.run!.reject(new BioNetworkError('сервер не отвечает'));
		await flush();
		expect(unreachable).toHaveBeenCalledOnce();
		expect(offering.phase).toBe('running');

		const refused = new BioLogin(source, { onDone: vi.fn(), onCancel: vi.fn(), doneLabel: 'Дальше', onUnreachable: unreachable });
		void refused.run();
		mocks.run!.reject(new Error('Вы не вошли в DTF'));
		await flush();
		expect(refused.phase).toBe('error');

		const plain = start().login;
		mocks.run!.reject(new BioNetworkError('сервер не отвечает'));
		await flush();
		expect(plain.face).toMatchObject({ tone: 'error', text: 'сервер не отвечает' });
		expect(unreachable).toHaveBeenCalledOnce();
	});

	it('без записи о коде различает «не добавлен» и «больше нет»', async () => {
		const early = start().login;
		mocks.run!.onStage('adding');
		mocks.run!.reject(new Error('Вы не вошли в DTF. Войдите и попробуйте снова.'));
		await flush();
		expect(early.note).toEqual({ tone: 'plain', text: 'Новый код в «О себе» не добавлен.' });
		expect(states(early)).toEqual(['fail', 'todo', 'todo']);

		const late = start().login;
		reachCheck();
		mocks.record = null;
		mocks.run!.reject(new Error('Код устарел. Нужен новый.'));
		await flush();
		expect(late.note).toEqual({ tone: 'plain', text: 'Кода в «О себе» больше нет.' });
		expect(states(late)).toEqual(['done', 'fail', 'done']);
	});

	it('«Отмена» прерывает проверку и закрывается сразу, когда убирать нечего, или после уборки', async () => {
		const empty = start();
		mocks.run!.onStage('adding');
		press(empty.login, 'Отмена');
		expect(mocks.run!.signal.aborted).toBe(true);
		expect(mocks.run!.onProgress(2, 5)).toBe(true);
		expect(empty.cancelled).toHaveBeenCalledOnce();
		expect(mocks.cleanup).not.toHaveBeenCalled();

		const written = start();
		reachCheck();
		press(written.login, 'Отмена');
		expect(written.login.face.title).toBe('Отменяем вход');
		expect(mocks.cleanup).toHaveBeenCalledWith(true);
		mocks.run!.reject(new Error('Вход прерван'));
		await flush();
		expect(written.cancelled).toHaveBeenCalledOnce();
		expect(written.done).not.toHaveBeenCalled();
	});

	it('если после «Отмены» код убрать не вышло, окно остаётся и говорит об этом', async () => {
		const { login, cancelled } = start();
		reachCheck();
		mocks.removable = false;
		press(login, 'Отмена');
		mocks.run!.reject(new Error('Вход прерван'));
		await flush();
		expect(cancelled).not.toHaveBeenCalled();
		expect(login.face.title).toBe('Вход отменён, но код остался');
		expect(login.note?.code).toBe(`[${CODE}]`);
		expect(labels(login)).toEqual(['Убрать сейчас', 'Закрыть']);
		mocks.removable = true;
		press(login, 'Убрать сейчас');
		await flush();
		expect(login.face.text).toBe('Кода в «О себе» больше нет.');
		press(login, 'Закрыть');
		expect(cancelled).toHaveBeenCalledOnce();
	});

	it('если сервер успел подтвердить вход раньше отмены, говорит об этом и дальше сам не идёт', async () => {
		const { login, done, cancelled } = start();
		reachCheck();
		const cancel = login.cancel();
		mocks.run!.resolve();
		await cancel;
		await vi.advanceTimersByTimeAsync(60_000);
		expect(login.face.text).toContain('Отменить уже не успели');
		expect(done).not.toHaveBeenCalled();
		press(login, 'Закрыть');
		expect(cancelled).toHaveBeenCalledOnce();
	});

	it('закрытие окна посреди проверки прерывает её и убирает код', async () => {
		const { login, done, cancelled } = start('src');
		reachCheck();
		login.dispose();
		expect(mocks.run!.signal.aborted).toBe(true);
		expect(mocks.cleanup).toHaveBeenCalledExactlyOnceWith(true);
		mocks.run!.resolve();
		await vi.advanceTimersByTimeAsync(60_000);
		expect(done).not.toHaveBeenCalled();
		expect(cancelled).not.toHaveBeenCalled();
	});
});
