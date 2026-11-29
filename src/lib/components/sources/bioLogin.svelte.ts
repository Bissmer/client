/*
 * Вход через «О себе» (re:connect) как часть окна: ход проверки и то, что о нём показать. Своего окна у входа нет:
 * его встраивают окно подключения синхронизации и окно входа в источник. Проверку делает `bio-auth.ts`.
 */
import {
	BIO_VERIFY_MAX_ATTEMPTS,
	BIO_VERIFY_RETRY_DELAY_MS,
	BioNetworkError,
	cleanupHangingBio,
	runBioVerification,
	type BioStage
} from '$lib/api/sources/bio-auth';
import { SYNC_SOURCE_ID, type SourceState } from '$lib/api/sources/types';
import type { SceneFace } from '$lib/components/settings/StatusScene.svelte';
import { errorMessage } from '$lib/errorMessage';
import { sourceStorage } from '$lib/storage/sources.svelte';

/** Сколько виден удачный итог, прежде чем окно пойдёт дальше само */
export const BIO_CONTINUE_DELAY_MS = 1800;

export type BioPhase = 'running' | 'cancelling' | 'success' | 'error' | 'cancelled';

/** `left` — шаг не доделан и требует внимания: код всё ещё в профиле */
export type BioStepState = 'todo' | 'now' | 'done' | 'fail' | 'left';

export interface BioStepRow {
	state: BioStepState;
	label: string;
	detail?: string;
	/** Какая идёт попытка проверки из скольких */
	attempts?: { current: number; total: number };
}

export interface BioNote {
	/** `warn` — с кодом в профиле что-то нужно знать или сделать */
	tone: 'plain' | 'warn';
	text: string;
	/** Код, который стоит удалить из «О себе» вручную, если reDTF не сможет */
	code?: string;
}

export interface BioAction {
	label: string;
	variant: 'flat' | 'suggested';
	disabled?: boolean;
	run: () => void;
}

/** Код, запись о котором осталась после проверки: он может всё ещё быть в «О себе» */
interface Leftover {
	code: string;
	/** Синхронизация пишет только `[код]`, источники — код с пояснением под ним */
	short: boolean;
	/** Кода не видно в профиле: остался ли он там, неизвестно */
	unseen: boolean;
}

function leftover(): Leftover | undefined {
	const record = sourceStorage.pendingBioCleanup;
	return record ? { code: record.code, short: record.sourceId === SYNC_SOURCE_ID, unseen: !!record.unseen } : undefined;
}

const UNSEEN = 'Проверьте «О себе»: reDTF не увидел там код и не может подтвердить, что он убран.';

const LABELS = {
	add: { todo: 'Добавим код в «О себе»', now: 'Добавляем код в «О себе»', done: 'Код добавлен в «О себе»', fail: 'Код добавить не удалось', left: 'Код в «О себе»' },
	check: { todo: 'проверит профиль', now: 'проверяет профиль', done: 'подтвердил профиль', fail: 'не подтвердил профиль', left: 'не подтвердил профиль' },
	remove: { todo: 'Уберём код', now: 'Убираем код', done: 'Код убран', fail: 'Код убрать не удалось', left: 'Код пока остался' }
} as const;

/** Три настоящих этапа. `sync` решает, кто проверяет: наш сервер или сторонний источник */
export function bioSteps(sync: boolean, states: readonly [BioStepState, BioStepState, BioStepState] = ['todo', 'todo', 'todo']): BioStepRow[] {
	const [add, check, remove] = states;
	return [
		{ state: add, label: LABELS.add[add] },
		{ state: check, label: `${sync ? 'Сервер' : 'Источник'} ${LABELS.check[check]}` },
		{ state: remove, label: LABELS.remove[remove] }
	];
}

/** Что увидят другие и что никуда не уходит: пока идёт вход и до его начала */
export function bioPromise(sync: boolean): string {
	const what = sync ? 'Пока короткий код лежит в профиле, его видят все.' : 'Пока код с пометкой reDTF лежит в профиле, его видят все.';
	return `${what} Пароль и вход DTF ${sync ? 'на сервер' : 'источнику'} не передаются.`;
}

const byHand = ({ short }: Leftover) => (short ? 'Можно удалить и вручную эту строку:' : 'Можно удалить и вручную: эту строку и две под ней.');
const asLine = ({ code }: Leftover) => `[${code}]`;

export class BioLogin {
	phase = $state<BioPhase>('running');
	private stage = $state<BioStage>('adding');
	private attempt = $state(0);
	private error = $state('');
	private left = $state.raw<Leftover | undefined>(undefined);
	/** Сервер подтвердил вход раньше, чем сработала отмена */
	private late = $state(false);
	private removing = $state(false);
	private removeFailed = $state(false);

	private abort = new AbortController();
	private running: Promise<void> = Promise.resolve();
	private succeeded = false;
	private cancelled = false;
	private disposed = false;
	private closed = false;
	private timer: ReturnType<typeof setTimeout> | undefined;

	constructor(
		/** Берётся заново на каждой попытке: адрес источника мог смениться, и это проверяет `bio-auth` */
		private readonly source: () => SourceState,
		private readonly callbacks: {
			/** Вход выполнен, и пользователь увидел итог */
			onDone: () => void;
			/** Вход отменён или окно итога закрыто */
			onCancel: () => void;
			/** Подпись кнопки после удачного входа */
			doneLabel: string;
			/** Сервер не ответил вовсе, и у окна есть что предложить вместо повтора (запасной адрес) */
			onUnreachable?: () => void;
		}
	) {}

	private get sync() {
		return this.source().manifest.id === SYNC_SOURCE_ID;
	}

	/** Запустить проверку. Продолжить начатую или начать заново, решает `runBioVerification` */
	run(): Promise<void> {
		return (this.running = this.verify());
	}

	private async verify(): Promise<void> {
		this.phase = 'running';
		// Начатую проверку, скорее всего, продолжим: тогда код уже в профиле. Если начнём заново, придёт этап `adding`
		this.stage = sourceStorage.pendingBioCleanup?.sourceId === this.source().manifest.id ? 'checking' : 'adding';
		this.attempt = 0;
		this.error = '';
		this.left = undefined;
		this.removeFailed = false;
		try {
			await runBioVerification(this.source(), {
				signal: this.abort.signal,
				onStage: (stage) => {
					if (!this.cancelled) this.stage = stage;
				},
				onProgress: (attempt) => {
					if (!this.cancelled) this.attempt = attempt;
					return this.cancelled;
				}
			});
		} catch (e) {
			if (this.cancelled) return;
			if (this.callbacks.onUnreachable && e instanceof BioNetworkError) return this.callbacks.onUnreachable();
			this.error = errorMessage(e, 'Что-то пошло не так.');
			this.left = leftover();
			this.phase = 'error';
			return;
		}
		this.succeeded = true;
		if (this.cancelled) return;
		this.left = leftover();
		this.phase = 'success';
		// Если код остался, окно ждёт: это надо прочитать
		if (!this.left) this.timer = setTimeout(() => this.finish(), BIO_CONTINUE_DELAY_MS);
	}

	/** Прервать вход и убрать код. Окно закрывается сразу, если убирать нечего, и остаётся, если убрать не вышло */
	async cancel(): Promise<void> {
		if (this.cancelled || this.phase === 'success') return;
		this.cancelled = true;
		this.abort.abort();
		if (!sourceStorage.pendingBioCleanup) return this.close();
		this.phase = 'cancelling';
		await cleanupHangingBio(true).catch(console.error);
		// Идущий запрос проверки не обрывается: он мог успеть вернуть токен
		await this.running;
		if (this.disposed || this.closed) return;
		this.left = leftover();
		this.late = this.succeeded;
		if (this.late) this.phase = 'success';
		else if (this.left) this.phase = 'cancelled';
		else this.close();
	}

	/** Закрыть окно входа без перехода дальше. Начатая уборка кода при этом продолжается */
	close(): void {
		if (this.closed || this.disposed) return;
		this.closed = true;
		clearTimeout(this.timer);
		this.callbacks.onCancel();
	}

	/** Идти дальше после удачного входа */
	finish(): void {
		if (this.closed || this.disposed) return;
		this.closed = true;
		clearTimeout(this.timer);
		this.callbacks.onDone();
	}

	async retry(): Promise<void> {
		if (this.phase !== 'error') return;
		// Код мог не записаться: проверять его бесполезно, поэтому сначала убрать и взять новый
		if (sourceStorage.pendingBioCleanup && this.stage === 'adding') {
			this.phase = 'running';
			await cleanupHangingBio(true).catch(console.error);
			if (this.cancelled || this.disposed) return;
			this.left = leftover();
			if (this.left && !this.left.unseen) {
				this.error = 'Убрать прошлый код не получилось. Проверьте интернет или удалите его из «О себе» вручную.';
				this.phase = 'error';
				return;
			}
		}
		return this.run();
	}

	async removeNow(): Promise<void> {
		if (this.removing) return;
		this.removing = true;
		this.removeFailed = false;
		await cleanupHangingBio(true).catch(console.error);
		this.removing = false;
		if (this.disposed) return;
		this.left = leftover();
		this.removeFailed = !!this.left;
	}

	/** Окно закрылось любым способом: прервать проверку и убрать код, если вход не состоялся */
	dispose(): void {
		if (this.disposed) return;
		this.disposed = true;
		this.cancelled = true;
		this.abort.abort();
		clearTimeout(this.timer);
		if (this.phase !== 'success' && sourceStorage.pendingBioCleanup) {
			cleanupHangingBio(true).catch(console.error);
		}
	}

	get face(): SceneFace {
		const unseen = !!this.left?.unseen;
		const codeStayed = unseen ? UNSEEN : 'Но убрать код из «О себе» не получилось.';
		const stayedTitle = (what: string) => (unseen ? `${what}, проверьте «О себе»` : `${what}, но код остался`);
		switch (this.phase) {
			case 'running':
				return { tone: 'busy', icon: 'user', title: 'Проверяем, что это вы', text: 'Иногда это занимает около минуты. Не закрывайте окно.' };
			case 'cancelling':
				return { tone: 'busy', icon: 'user', title: 'Отменяем вход', text: 'Убираем код из «О себе».' };
			case 'success': {
				const done = this.late ? 'Отменить уже не успели.' : '';
				if (this.left) return { tone: 'warn', icon: 'warn', title: stayedTitle('Вход выполнен'), text: [done, codeStayed].filter(Boolean).join(' ') };
				return { tone: 'ok', icon: 'check', title: 'Вход выполнен', text: [done, 'Кода в «О себе» больше нет.'].filter(Boolean).join(' ') };
			}
			case 'cancelled':
				return this.left
					? { tone: 'warn', icon: 'warn', title: stayedTitle('Вход отменён'), text: codeStayed }
					: { tone: 'idle', icon: 'user', title: 'Вход отменён', text: 'Кода в «О себе» больше нет.' };
			case 'error':
				return { tone: 'error', icon: 'cross', title: 'Войти не получилось', text: this.error };
		}
	}

	get steps(): BioStepRow[] {
		const rows = this.stepRows();
		if (this.left?.unseen && rows[2].state === 'left') rows[2].label = 'Убран ли код, неизвестно';
		return rows;
	}

	private stepRows(): BioStepRow[] {
		const sync = this.sync;
		// Всё, что после записи кода, значит, что в профиле он побывал
		const added: BioStepState = this.stage === 'adding' ? 'todo' : 'done';
		switch (this.phase) {
			case 'success':
				return bioSteps(sync, ['done', 'done', this.left ? 'left' : 'done']);
			case 'cancelled':
				return bioSteps(sync, [added, 'todo', this.left ? 'left' : 'done']);
			case 'cancelling':
				return bioSteps(sync, [added, 'todo', 'now']);
			case 'error':
				if (this.stage === 'adding') return bioSteps(sync, ['fail', 'todo', this.left ? 'left' : 'todo']);
				return bioSteps(sync, ['done', 'fail', this.left ? 'left' : 'done']);
			case 'running': {
				if (this.stage === 'adding') return bioSteps(sync, ['now', 'todo', 'todo']);
				if (this.stage === 'removing') return bioSteps(sync, ['done', 'done', 'now']);
				const rows = bioSteps(sync, ['done', 'now', 'todo']);
				const waiting = this.stage === 'waiting';
				if (waiting) rows[1].detail = `Пока без подтверждения. Спросим снова через ${BIO_VERIFY_RETRY_DELAY_MS / 1000} секунд.`;
				else if (this.attempt > 1) rows[1].detail = 'Спрашиваем ещё раз: DTF не всегда отдаёт изменения сразу.';
				if (waiting || this.attempt > 1) rows[1].attempts = { current: this.attempt, total: BIO_VERIFY_MAX_ATTEMPTS };
				return rows;
			}
		}
	}

	get note(): BioNote | undefined {
		const left = this.left;
		if (this.phase === 'running') return { tone: 'plain', text: bioPromise(this.sync) };
		if (this.phase === 'cancelling') return { tone: 'plain', text: 'Окно можно закрыть: уборка продолжится.' };
		if (left) {
			const lead = this.removeFailed ? (left.unseen ? 'Кода всё ещё не видно. ' : 'Пока не получается. ') : '';
			if (this.phase === 'error') {
				const next = left.unseen
					? 'reDTF не увидел код в «О себе» и не может подтвердить, что его там нет. «Повторить» начнёт заново с новым кодом.'
					: this.stage === 'adding'
						? 'Код может быть в «О себе». И при повторе, и при отмене reDTF сначала попробует его убрать.'
						: 'Код пока в «О себе»: «Повторить» проверит его ещё раз, а после отмены reDTF сразу попробует его убрать.';
				return { tone: 'warn', text: `${next} ${byHand(left)}`, code: asLine(left) };
			}
			return {
				tone: 'warn',
				text: `${lead}reDTF попробует убрать код при следующем запуске или перед следующим входом через «О себе». ${byHand(left)}`,
				code: asLine(left)
			};
		}
		if (this.phase === 'error') return { tone: 'plain', text: this.stage === 'adding' ? 'Новый код в «О себе» не добавлен.' : 'Кода в «О себе» больше нет.' };
		return undefined;
	}

	/** Первой — второстепенная кнопка, последней — главная */
	get actions(): BioAction[] {
		const remove: BioAction = {
			label: this.removing ? 'Убираем…' : 'Убрать сейчас',
			variant: 'flat',
			disabled: this.removing,
			run: () => void this.removeNow()
		};
		const close = (label: string, variant: BioAction['variant'] = 'flat'): BioAction => ({ label, variant, run: () => this.close() });
		switch (this.phase) {
			case 'running':
				// Пока убирается код, вход уже состоялся: отменять нечего, но кнопка остаётся, чтобы подвал не прыгал
				return [{ label: 'Отмена', variant: 'flat', disabled: this.stage === 'removing', run: () => void this.cancel() }];
			case 'cancelling':
				return [close('Закрыть')];
			case 'cancelled':
				return this.left ? [remove, close('Закрыть', 'suggested')] : [close('Закрыть', 'suggested')];
			case 'error':
				return [
					{ label: 'Отмена', variant: 'flat', run: () => void this.cancel() },
					{ label: 'Повторить', variant: 'suggested', run: () => void this.retry() }
				];
			case 'success': {
				// Отменяли — дальше сами не идём
				const next: BioAction = this.late
					? close('Закрыть', 'suggested')
					: { label: this.callbacks.doneLabel, variant: 'suggested', run: () => this.finish() };
				return this.left ? [remove, next] : [next];
			}
		}
	}
}
