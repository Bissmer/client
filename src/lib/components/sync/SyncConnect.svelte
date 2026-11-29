<script lang="ts">
	import { untrack } from 'svelte';
	import { currentUser } from '$lib/api/currentUser.svelte';
	import { formatDate } from '$lib/components/Comments/commentUtils';
	import SettingsButton from '$lib/components/settings/SettingsButton.svelte';
	import SettingsGroup from '$lib/components/settings/SettingsGroup.svelte';
	import SettingsIcon from '$lib/components/settings/SettingsIcon.svelte';
	import SettingsRow from '$lib/components/settings/SettingsRow.svelte';
	import SettingsSelect from '$lib/components/settings/SettingsSelect.svelte';
	import SettingsSwitch from '$lib/components/settings/SettingsSwitch.svelte';
	import BioActions from '$lib/components/sources/BioActions.svelte';
	import { BioLogin, bioPromise, bioSteps } from '$lib/components/sources/bioLogin.svelte';
	import BioSteps from '$lib/components/sources/BioSteps.svelte';
	import { errorMessage } from '$lib/errorMessage';
	import { backupReview } from '$lib/sync/backup';
	import { hasMirror, reachable, syncSource, syncToken, SyncError, type Route } from '$lib/sync/client';
	import { levelOf, OPEN, type GroupAction } from '$lib/sync/cycle';
	import { GROUP_IDS, groupTitle, type GroupId } from '$lib/sync/groups';
	import { collect } from '$lib/sync/snapshot';
	import { ServerFilled, sync, type Preview } from '$lib/sync/sync.svelte';
	import AddressReview from './AddressReview.svelte';
	import ConsentText from './ConsentText.svelte';
	import { actionsOf, planChoices, type Choice, type ChoiceRow } from './connectChoices';
	import { contentsOf, GROUP_VIEW, localTiles } from './describe';
	import GroupTiles from './GroupTiles.svelte';
	import Notice from '$lib/components/settings/Notice.svelte';
	import PhraseFields, { PHRASE_MISMATCH } from './PhraseFields.svelte';
	import ProtectionChoice from './ProtectionChoice.svelte';
	import RememberRow from './RememberRow.svelte';
	import Sheet from '$lib/components/settings/Sheet.svelte';
	import StatusScene, { type SceneFace } from '$lib/components/settings/StatusScene.svelte';

	/*
	 * Окно подключения: вход, фраза (если на сервере шифрование), выбор по группам, синхронизация. Второе
	 * устройство не синхронизируется само: сначала пользователь видит, что лежит здесь и на сервере.
	 * Всё идёт в одной оболочке: сцена состояния остаётся на месте, под ней сменяется содержимое шага.
	 */
	let { onclose }: { onclose: () => void } = $props();

	type Step = 'start' | 'mirror' | 'login' | 'loading' | 'phrase' | 'choose' | 'running' | 'done';
	const STEPS = ['Вход', 'Фраза', 'Выбор', 'Готово'] as const;
	const STEP_OF: Record<Step, number> = { start: 0, mirror: 0, login: 0, loading: 0, phrase: 1, choose: 2, running: 3, done: 3 };

	let step = $state<Step>('start');
	let route = $state<Route>('main');
	/** Почему не вышло: показывает сцена. Новые фразы, не совпавшие друг с другом, — подсказка у полей */
	let error = $state('');
	let mismatch = $state(false);
	/** Почему окно вернулось к выбору: пока выбирали, пустой сервер заполнили */
	let refilled = $state('');
	let busy = $state(false);
	let found = $state.raw<Preview | null>(null);
	/** Нажали «Отмена» или закрыли окно: опоздавшие ответы не двигают шаги */
	let closed = false;
	/** Идущий вход через «О себе». Есть только на шаге `login` */
	let login = $state.raw<BioLogin | null>(null);
	/** Идущее подключение ждёт ответа о запасном адресе: прогон не обрывается, пока окно спрашивает */
	let asking = $state.raw<((agreed: boolean) => void) | null>(null);
	$effect(() => () => {
		closed = true;
		login?.dispose();
		asking?.(false);
	});

	const messageOf = (e: unknown) => errorMessage(e, 'Что-то пошло не так.');

	/*
	 * Проверка связи маленькая и проходит там, где вход или передача данных замирают. Поэтому согласие на запасной
	 * адрес предлагается и тогда, когда основной перестал отвечать на любом следующем шаге
	 */
	const canMirror = () => route === 'main' && hasMirror();

	function askMirror(): Promise<boolean> {
		if (closed) return Promise.resolve(false);
		step = 'mirror';
		return new Promise((resolve) => (asking = resolve));
	}

	function agree() {
		if (!asking) return enter('ru');
		route = 'ru';
		step = 'running';
		asking(true);
		asking = null;
	}

	async function start() {
		error = '';
		busy = true;
		const main = await reachable('main');
		busy = false;
		if (closed) return;
		if (main) return enter('main');
		if (hasMirror()) step = 'mirror';
		else error = 'Сервер синхронизации не отвечает. Проверьте интернет и попробуйте позже.';
	}

	/** Токен нынешнего аккаунта от прошлого входа. Токен другого аккаунта не считается */
	const myToken = () => syncToken(currentUser.value?.id);

	/** Токен от прошлого входа ещё годится — вход не повторяется */
	function enter(through: Route) {
		route = through;
		if (myToken()) void load();
		else signIn();
	}

	function signIn() {
		const next = new BioLogin(() => syncSource(route), {
			doneLabel: 'Продолжить',
			onDone: () => {
				leaveLogin();
				void load();
			},
			onCancel: () => {
				leaveLogin();
				step = 'start';
			},
			onUnreachable: canMirror()
				? () => {
						leaveLogin();
						step = 'mirror';
					}
				: undefined
		});
		login = next;
		step = 'login';
		void next.run();
	}

	/** Уход с входа любым путём: недоделанная проверка прерывается, и код убирается */
	function leaveLogin() {
		login?.dispose();
		login = null;
	}

	async function load() {
		step = 'loading';
		error = '';
		try {
			const next = await sync.preview(route);
			if (!closed) await show(next);
		} catch (e) {
			if (closed) return;
			if (canMirror() && e instanceof SyncError && e.code === 'network') {
				step = 'mirror';
				return;
			}
			error = messageOf(e);
			step = 'start';
		}
	}

	async function show(next: Preview) {
		found = next;
		if (next.locked) {
			step = 'phrase';
			return;
		}
		// Тот же аккаунт и прежняя база: выбирать заново нечего, и удалённое не должно вернуться
		if (sync.canResume(next)) {
			step = 'running';
			// Уже согласились на запасной в этом окне: прогон не должен спрашивать то же ещё раз
			if (route === 'ru') sync.consentMirror();
			const done = await sync.now();
			if (closed) return;
			if (done) step = 'done';
			else onclose();
			return;
		}
		prepare(next);
	}

	// --- Фраза ---

	let phrase = $state('');
	let remember = $state(true);

	async function unlock() {
		if (!found || !phrase || busy) return;
		busy = true;
		error = '';
		try {
			const next = await sync.unlockPreview(found, phrase, remember);
			phrase = '';
			if (!closed) await show(next);
		} catch (e) {
			error = messageOf(e);
		} finally {
			busy = false;
		}
	}

	// --- Выбор ---

	let rows = $state.raw<ChoiceRow[]>([]);
	/** Группы, о которых спрашивать нечего: они названы одной строкой */
	let quiet = $state.raw<GroupId[]>([]);
	let choices = $state<Partial<Record<GroupId, Choice>>>({});
	const tiles = untrack(() => localTiles());
	let marks = $state<Partial<Record<GroupId, boolean>>>(Object.fromEntries(GROUP_IDS.map((id) => [id, true])));
	let encrypt = $state(false);
	let secrets = $state(false);
	let newPhrase = $state('');
	let repeat = $state('');
	let takeSecrets = $state(false);

	let remote = $derived(found?.remote);
	let emptyServer = $derived(!!remote && !remote.meta);
	/** Раньше здесь был другой аккаунт: его данные не должны сами уехать в этот */
	let otherAccount = $derived(!!found && !!sync.config.userId && sync.config.userId !== found.userId);
	let erased = $derived(emptyServer && !!remote && remote.rev > 0);

	function prepare(next: Preview) {
		({ rows, quiet, choices } = planChoices(contentsOf(collect(GROUP_IDS)), contentsOf(next.remote!.snapshot), otherAccount));
		step = 'choose';
	}

	let actions = $derived.by((): Partial<Record<GroupId, GroupAction>> => {
		if (emptyServer) return Object.fromEntries(GROUP_IDS.filter((id) => marks[id]).map((id) => [id, 'merge' as const]));
		return actionsOf(choices);
	});
	let incoming = $derived((Object.keys(actions) as GroupId[]).filter((id) => actions[id] !== 'local'));
	let review = $derived(remote?.meta ? backupReview({ snapshot: remote.snapshot }, incoming) : null);
	let needsPhrase = $derived(emptyServer && (encrypt || secrets));

	async function submit() {
		if (!found) return;
		error = '';
		mismatch = needsPhrase && newPhrase !== repeat;
		if (mismatch) return;
		step = 'running';
		try {
			await sync.connect(
				{
					userId: found.userId,
					route,
					actions,
					...(emptyServer && { create: { encrypted: encrypt, secrets, phrase: newPhrase, remember } }),
					takeSecrets
				},
				askMirror
			);
			step = 'done';
		} catch (e) {
			if (closed) return;
			// Показанное окном устарело: сервер читается заново, а дальше — обычный путь (фраза, выбор по группам)
			if (e instanceof ServerFilled) {
				refilled = e.message;
				return load();
			}
			error = messageOf(e);
			// Сервер отверг токен: выбор повторять нечем, сначала новый вход
			step = syncToken(found.userId) ? 'choose' : 'start';
		}
	}

	let changed = $derived(step === 'done' ? sync.updated : []);

	// --- Что показывает сцена ---

	/** Вход на этом устройстве уже есть: код в «О себе» не понадобится, и обещать его незачем */
	let signedIn = $derived(!!myToken());

	let face = $derived.by((): SceneFace => {
		if (login) return login.face;
		const failed = (title: string): SceneFace => ({ tone: 'error', icon: 'cross', title, text: error });
		switch (step) {
			case 'mirror':
				return { tone: 'warn', icon: 'shield', title: 'Основной сервер не отвечает', text: 'Нужно ваше согласие.' };
			case 'loading':
				return { tone: 'busy', icon: 'cloud', title: 'Смотрим, что есть на сервере', text: 'На этом устройстве пока ничего не меняется.' };
			case 'phrase':
				if (busy) return { tone: 'busy', icon: 'lock', title: 'Открываем данные', text: 'Проверяем фразу.' };
				if (error) return failed('Не получилось открыть');
				return { tone: 'idle', icon: 'lock', title: 'Введите кодовую фразу', text: 'Данные на сервере зашифрованы.' };
			case 'choose':
				if (error) return failed('Не получилось синхронизировать');
				return { tone: 'idle', icon: 'list', title: 'Что синхронизировать', text: 'Пока вы не нажали «Синхронизировать», ничего не меняется.' };
			case 'running':
				return { tone: 'busy', icon: 'sync', title: 'Синхронизируем', text: 'Скачиваем, объединяем и отправляем. Не закрывайте окно.' };
			case 'done':
				return {
					tone: 'ok',
					icon: 'check',
					title: 'Синхронизация включена',
					text: changed.length
						? `Обновлено на этом устройстве: ${changed.join(', ')}.`
						: emptyServer
							? 'Данные этого устройства теперь на сервере. Остальные устройства подключите так же.'
							: 'На этом устройстве ничего не изменилось.'
				};
			default:
				if (error) return failed('Не получилось подключиться');
				if (busy) return { tone: 'busy', icon: 'cloud', title: 'Проверяем связь', text: 'Смотрим, отвечает ли сервер.' };
				if (signedIn) return { tone: 'idle', icon: 'cloud', title: 'Вход уже выполнен', text: 'Можно сразу посмотреть, что есть на сервере.' };
				return { tone: 'idle', icon: 'user', title: 'Подтвердите, что это вы', text: 'reDTF на минуту добавит код в «О себе», а сервер убедится, что профиль ваш.' };
		}
	});

	/** Посреди подключения уровень защиты уже выбран, до этого он неизвестен */
	let consentLevel = $derived(!asking ? ('unknown' as const) : emptyServer ? { encrypted: encrypt, secrets } : levelOf(remote?.meta ?? OPEN));

	/** Начало и вход — одно содержимое: список этапов не пересоздаётся, а оживает */
	let view = $derived(step === 'login' ? 'start' : step);
	let compact = $derived(step === 'mirror' || step === 'phrase' || step === 'choose');
</script>

<Sheet
	title="Подключение синхронизации"
	flat
	steps={STEPS}
	step={asking ? STEP_OF.running : STEP_OF[step]}
	onClose={step === 'running' || step === 'login' ? undefined : onclose}
>
	<StatusScene {...face} {compact} />

	{#key view}
		<div class="content">
			{#if refilled && (view === 'phrase' || view === 'choose')}
				<Notice>{refilled}</Notice>
			{/if}
			{#if view === 'start'}
				{#if login}
					<BioSteps steps={login.steps} note={login.note} />
				{:else if !error && !signedIn}
					<BioSteps steps={bioSteps(true)} note={{ tone: 'plain', text: bioPromise(true) }} />
				{/if}
			{:else if step === 'mirror'}
				<ConsentText level={consentLevel} />
			{:else if step === 'phrase'}
				<form
					onsubmit={(e) => {
						e.preventDefault();
						void unlock();
					}}
				>
					<PhraseFields mode="enter" note="Нужна фраза, придуманная при включении шифрования на другом устройстве." bind:value={phrase} />
				</form>
				<RememberRow bind:checked={remember} />
			{:else if step === 'choose'}
				{#if erased}
					<Notice>Данные на сервере удаляли. Отсюда они уйдут туда снова, только если вы это подтвердите.</Notice>
				{/if}
				{#if otherAccount}
					<Notice>
						Раньше на этом устройстве синхронизировался <b>другой аккаунт</b>. Чтобы его заметки и списки не уехали в этот,
						там, где можно, выбрано «Взять с сервера».
					</Notice>
				{/if}
				{#if emptyServer}
					<GroupTiles items={tiles} selected={marks} onchange={(id, on) => (marks = { ...marks, [id]: on })} />
					<ProtectionChoice bind:encrypt bind:secrets bind:phrase={newPhrase} bind:repeat />
					{#if needsPhrase}
						<RememberRow bind:checked={remember} />
					{/if}
				{:else if remote}
					<p class="from">
						Последнее изменение на сервере: <b>{remote.device ?? 'неизвестное устройство'}</b>{#if remote.updatedAt},
							{formatDate(new Date(remote.updatedAt).toISOString())}{/if}
					</p>
					<ul class="rows">
						{#each rows as row (row.id)}
							<li class={{ off: choices[row.id] === 'off' }}>
								<span class="rows__icon" aria-hidden="true"><SettingsIcon name={GROUP_VIEW[row.id].icon} /></span>
								<span class="rows__text">
									<span class="rows__title">{groupTitle(row.id)}</span>
									<span class="rows__detail">{row.detail}</span>
								</span>
								<SettingsSelect
									label={groupTitle(row.id)}
									options={row.options}
									value={choices[row.id] ?? 'off'}
									onchange={(value) => (choices = { ...choices, [row.id]: value })}
								/>
							</li>
						{/each}
					</ul>
					{#if quiet.length}
						<p class="from">Тоже будут синхронизироваться, пока пустые: {quiet.map(groupTitle).join(', ')}.</p>
					{/if}
					{#if remote.meta?.secrets}
						<SettingsGroup>
							<SettingsRow tag="label" title="Взять токены и ключи" subtitle="Заменят сохранённые здесь для тех же сервисов. Без этого останутся только на сервере">
								<SettingsSwitch checked={takeSecrets} onchange={(v) => (takeSecrets = v)} />
							</SettingsRow>
						</SettingsGroup>
					{/if}
					{#if review}
						<AddressReview {review} />
					{/if}
				{/if}
				{#if mismatch}
					<Notice tone="error">{PHRASE_MISMATCH}</Notice>
				{/if}
			{/if}
		</div>
	{/key}

	{#snippet footer()}
		{#if login}
			<BioActions {login} />
		{:else if step === 'done'}
			<SettingsButton variant="suggested" onclick={onclose}>Готово</SettingsButton>
		{:else if step === 'running'}
			<!-- Подвал не пустеет и не пропадает: высота окна не прыгает -->
			<SettingsButton variant="suggested" disabled>Синхронизируем…</SettingsButton>
		{:else}
			<SettingsButton onclick={onclose}>Отмена</SettingsButton>
			{#if step === 'start'}
				<SettingsButton variant="suggested" disabled={busy} onclick={start}>{error && !busy ? 'Повторить' : 'Продолжить'}</SettingsButton>
			{:else if step === 'mirror'}
				<SettingsButton variant="suggested" onclick={agree}>Разрешить</SettingsButton>
			{:else if step === 'phrase'}
				<SettingsButton variant="suggested" disabled={busy || !phrase} onclick={unlock}>Открыть</SettingsButton>
			{:else if step === 'choose'}
				<SettingsButton variant="suggested" disabled={!Object.keys(actions).length || (needsPhrase && !newPhrase)} onclick={submit}>Синхронизировать</SettingsButton>
			{/if}
		{/if}
	{/snippet}
</Sheet>

<style>
	/* Содержимое шага: тот же столбец, что и тело окна. Появляется мягко, пустое не занимает места */
	.content {
		position: relative;
		display: flex;
		flex-direction: column;
		gap: 16px;
		animation: enter 320ms cubic-bezier(0.2, 0.8, 0.2, 1) backwards;
	}

	.content:not(:has(*)) {
		display: none;
	}

	.content > :global(.group) {
		margin: 0;
	}

	/* backwards: после появления анимация ничего не держит, и своего слоя наложения у шага нет */
	@keyframes enter {
		from {
			opacity: 0;
			translate: 0 10px;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.content {
			animation: none;
		}
	}

	.from {
		color: var(--st-muted);
		font-size: 13px;
	}

	.from b {
		color: var(--st-text);
		font-weight: 500;
	}

	.rows {
		margin: 0;
		padding: 0;
		border-radius: 14px;
		background: var(--st-card);
		box-shadow: var(--st-card-shadow);
		list-style: none;
	}

	.rows li {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px 12px;
		padding: 10px 14px 10px 16px;
	}

	.rows li + li {
		border-top: 1px solid var(--st-separator);
	}

	.rows__icon {
		display: flex;
		color: var(--st-accent);
	}

	.off .rows__icon {
		color: var(--st-muted);
	}

	.off .rows__title {
		color: var(--st-muted);
	}

	.rows__text {
		display: flex;
		flex: 1 1 180px;
		flex-direction: column;
		min-width: 0;
	}

	.rows__title {
		font-size: 14px;
		font-weight: 500;
		line-height: 20px;
	}

	.rows__detail {
		color: var(--st-muted);
		font-size: 12px;
		line-height: 17px;
	}

	.rows li :global(.select-wrap) {
		margin-left: auto;
	}
</style>
