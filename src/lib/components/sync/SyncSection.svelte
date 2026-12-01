<script lang="ts">
	import { untrack } from 'svelte';
	import { slide } from 'svelte/transition';
	import { currentUser } from '$lib/api/currentUser.svelte';
	import { formatDate } from '$lib/components/Comments/commentUtils';
	import type { ConfirmRequest } from '$lib/components/settings/ConfirmDialog.svelte';
	import ConfirmSlot from '$lib/components/settings/ConfirmSlot.svelte';
	import SettingsButton from '$lib/components/settings/SettingsButton.svelte';
	import SettingsGroup from '$lib/components/settings/SettingsGroup.svelte';
	import SettingsRow from '$lib/components/settings/SettingsRow.svelte';
	import SettingsSwitch from '$lib/components/settings/SettingsSwitch.svelte';
	import { errorMessage } from '$lib/errorMessage';
	import { reducedMotion } from '$lib/motion';
	import { openOverlay } from '$lib/navigation';
	import { authStorage } from '$lib/storage/auth.svelte';
	import { syncHost } from '$lib/sync/client';
	import { levelOf } from '$lib/sync/cycle';
	import { AUTO_GROUPS, groupTitle } from '$lib/sync/groups';
	import { sync, type SyncStatus } from '$lib/sync/sync.svelte';
	import ConsentText from './ConsentText.svelte';
	import { localTiles } from './describe';
	import GroupTiles from './GroupTiles.svelte';
	import Notice from '$lib/components/settings/Notice.svelte';
	import PhraseDialog from './PhraseDialog.svelte';
	import { SECRETS_ROW } from './ProtectionChoice.svelte';
	import Sheet from '$lib/components/settings/Sheet.svelte';
	import SyncCard, { type SyncTone } from './SyncCard.svelte';
	import SyncConnect from './SyncConnect.svelte';

	/*
	 * Синхронизация на странице настроек: карточка состояния с выбором групп, защита и отключение. Всё решающее
	 * делает `sync`, здесь — какими словами это показать и о чём переспросить.
	 */
	let { version = 0 }: { version?: number } = $props();

	let status = $derived(sync.status);
	let config = $derived(sync.config);

	let refreshed = $state(0);
	// Записи считаются заново при смене состояния прогона и после загрузки копии
	let tiles = $derived.by(() => {
		void version;
		void refreshed;
		void status;
		return untrack(localTiles);
	});

	type Dialog = 'connect' | 'unlock' | 'consent' | 'encrypt' | 'secrets' | 'phrase' | 'everywhere' | null;
	let dialog = $state<Dialog>(null);
	/** Переключатель, от которого отказались, должен вернуться: перерисовывается заново */
	let bump = $state(0);
	let notice = $state('');
	let dangerOpen = $state(false);
	let ask = $state.raw<ConfirmRequest | null>(null);
	/** Защита, которую сейчас выключают: пока спрашиваем и выполняем, переключатель остаётся там, куда его передвинули */
	let turningOff = $state<'encrypted' | 'secrets' | null>(null);

	async function act(job: () => Promise<unknown>) {
		notice = '';
		try {
			await job();
		} catch (e) {
			notice = errorMessage(e);
		}
		refreshed++;
		bump++;
	}

	/** Бросает причину неудачи, чтобы окно с фразой осталось открытым и показало её */
	async function must(job: Promise<boolean>) {
		const done = await job;
		refreshed++;
		if (!done) throw new Error(sync.problem?.message ?? 'Не получилось');
	}

	function toggle(field: 'encrypted' | 'secrets', on: boolean) {
		// Защита появляется впервые — нужна фраза
		if (on && !config.protection.keyId) {
			dialog = field === 'encrypted' ? 'encrypt' : 'secrets';
			bump++;
			return;
		}
		const apply = () => act(() => must(sync.protect({ [field]: on }, '', true)));
		if (on) {
			void apply();
			return;
		}
		turningOff = field;
		ask = {
			...(field === 'encrypted'
				? { title: 'Выключить шифрование?', text: 'Данные на сервере станут открытыми: сервер сможет их прочитать.' }
				: { title: 'Не переносить токены и ключи?', text: 'С сервера они удалятся. На ваших устройствах останутся.' }),
			action: 'Выключить',
			run: () => void apply().finally(() => (turningOff = null)),
			// `checked` меняется обратно, и переключатель возвращается на место, не пересоздаваясь: фокус вернётся на него
			cancel: () => (turningOff = null)
		};
	}

	interface Face {
		tone: SyncTone;
		title: string;
		text: string;
	}

	function faceOf(current: SyncStatus): Face {
		const message = sync.problem?.message ?? '';
		switch (current) {
			case 'off':
				return {
					tone: 'off',
					title: 'Синхронизация между устройствами',
					text: authStorage.isAuthenticated
						? `Настройки, заметки и прочитанное — на всех ваших устройствах. Данные хранятся на ${syncHost()}, при желании под кодовой фразой.`
						: 'Настройки, заметки и прочитанное — на всех ваших устройствах. Нужен вход в DTF: по нему сервер узнаёт, что это вы.'
				};
			case 'syncing':
				return { tone: 'busy', title: 'Синхронизируем…', text: 'Скачиваем, объединяем и отправляем.' };
			case 'idle': {
				const last = config.lastSync;
				const automatic = AUTO_GROUPS.filter((id) => config.groups[id]).map((id) => groupTitle(id).toLowerCase());
				const schedule = automatic.length
					? `По расписанию: ${automatic.join(', ')}. По кнопке — сразу всё выбранное.`
					: 'Выбранные группы синхронизируются по кнопке.';
				return {
					tone: 'ok',
					title: last ? `Вручную синхронизировано ${formatDate(new Date(last.at).toISOString())}` : 'Синхронизация включена',
					text: schedule + (last?.route === 'ru' ? ' Ручная синхронизация прошла через запасной адрес.' : '')
				};
			}
			case 'paused': {
				const otherAccount = authStorage.isAuthenticated && currentUser.value && currentUser.value.id !== config.userId;
				return {
					tone: 'off',
					title: 'Синхронизация на паузе',
					text: otherAccount ? 'Она настроена для другого аккаунта DTF.' : 'Войдите в тот же аккаунт DTF, и она продолжится.'
				};
			}
			case 'needs-reconnect':
				return { tone: 'warn', title: 'Нужно подключиться заново', text: message || 'Пройдите подключение ещё раз: пока вы этого не сделали, ничего не отправляется.' };
			case 'password':
				return { tone: 'warn', title: 'Нужна кодовая фраза', text: 'Та, что придумана для синхронизации. Это не пароль от DTF.' };
			case 'consent':
				return { tone: 'warn', title: 'Нужно ваше согласие', text: message };
			case 'weaker':
				return { tone: 'warn', title: 'Защиту ослабили', text: message };
			case 'mass-delete': {
				const lost = (sync.problem?.removals ?? [])
					.map((r) => `«${groupTitle(r.group)}» — ${r.count} из ${r.total}`)
					.join(', ');
				return { tone: 'warn', title: 'Удалить большую часть записей?', text: `${message}: ${lost}. Если это не вы, выключите эти группы ниже.` };
			}
			case 'deleted':
				return { tone: 'warn', title: 'Данные на сервере удалены', text: message };
			case 'rollback':
				return { tone: 'error', title: 'Серверу нельзя доверять', text: message };
			default:
				return { tone: 'error', title: 'Не получилось', text: message };
		}
	}

	let face = $derived(faceOf(status));
	let ready = $derived(status === 'idle' || status === 'syncing' || status === 'error' || status === 'conflict');
	let anyGroup = $derived(Object.values(config.groups).some(Boolean));

	function disconnect() {
		ask = {
			title: 'Отключить синхронизацию?',
			text: 'Это устройство перестанет синхронизироваться. Данные на нём и на сервере останутся.',
			action: 'Отключить',
			run: () => void act(() => sync.disconnect())
		};
	}

	function everywhere() {
		// С шифрованием переспрашивает окно с фразой
		if (config.protection.keyId) dialog = 'everywhere';
		else {
			ask = {
				title: 'Выйти на всех устройствах?',
				text: 'Все устройства, включая это, придётся подключить заново. Данные останутся.',
				action: 'Выйти везде',
				run: () => void act(() => sync.signOutEverywhere('', true))
			};
		}
	}

	function erase() {
		ask = {
			title: 'Удалить данные с сервера?',
			text: 'Синхронизация отключится на всех устройствах. Данные на самих устройствах не пропадут.',
			action: 'Удалить',
			run: () => void act(() => sync.deleteServerData())
		};
	}
</script>

<div data-setting-key="sync">
	<SyncCard {...face}>
		{#snippet actions()}
			{#if status === 'off' || status === 'paused'}
				{#if !authStorage.isAuthenticated}
					<SettingsButton variant="suggested" onclick={() => openOverlay({ type: 'login' })}>Войти в DTF</SettingsButton>
				{:else}
					<SettingsButton variant="suggested" onclick={() => (dialog = 'connect')}>{status === 'off' ? 'Подключить' : 'Подключить этот аккаунт'}</SettingsButton>
				{/if}
			{:else if status === 'idle' || status === 'syncing'}
				<SettingsButton variant="suggested" disabled={status === 'syncing' || !anyGroup} onclick={() => act(() => sync.now())}>Синхронизировать</SettingsButton>
			{:else if status === 'needs-reconnect' || status === 'deleted'}
				<SettingsButton variant="suggested" onclick={() => (dialog = 'connect')}>Подключить заново</SettingsButton>
			{:else if status === 'password'}
				<SettingsButton variant="suggested" onclick={() => (dialog = 'unlock')}>Ввести фразу</SettingsButton>
			{:else if status === 'consent'}
				<SettingsButton variant="suggested" onclick={() => (dialog = 'consent')}>Подробнее</SettingsButton>
			{:else if status === 'weaker'}
				<SettingsButton variant="destructive" onclick={() => act(() => sync.allow())}>Это был я</SettingsButton>
			{:else if status === 'mass-delete'}
				<SettingsButton onclick={() => act(() => sync.now())}>Проверить снова</SettingsButton>
				<SettingsButton variant="destructive" onclick={() => act(() => sync.allow())}>Удалить и здесь</SettingsButton>
			{:else}
				<SettingsButton onclick={() => act(() => sync.now())}>Повторить</SettingsButton>
			{/if}
		{/snippet}

		{#if status !== 'off' && status !== 'paused'}
			<div data-setting-key="sync-groups">
				<GroupTiles items={tiles} selected={config.groups} onchange={(id, on) => sync.setGroup(id, on)} />
			</div>
		{/if}
	</SyncCard>
</div>

{#if notice}
	<Notice tone="error">{notice}</Notice>
{/if}

{#if status === 'idle' && (sync.updated.length || sync.held)}
	<SettingsGroup>
		{#if sync.updated.length}
			<SettingsRow title="Обновлено на этом устройстве" subtitle={sync.updated.join(', ')}>
				{#if sync.canUndo}
					<SettingsButton onclick={() => act(async () => sync.undo())}>Отменить</SettingsButton>
				{/if}
			</SettingsRow>
		{/if}
		{#if sync.held}
			<SettingsRow
				title="Токены и ключи на сервере"
				subtitle="Отличаются от здешних или отсутствуют здесь: {sync.held}"
			>
				<SettingsButton onclick={() => act(() => sync.takeSecrets())}>Взять сюда</SettingsButton>
			</SettingsRow>
		{/if}
	</SettingsGroup>
{/if}

{#if ready}
	<SettingsGroup settingKey="sync-security" title="Защита на сервере">
		{#key bump}
			<SettingsRow tag="label" title="Шифровать всё" subtitle="Сервер не сможет прочитать ваши данные">
				<SettingsSwitch checked={config.protection.encrypted && turningOff !== 'encrypted'} onchange={(v) => toggle('encrypted', v)} />
			</SettingsRow>
			<SettingsRow tag="label" {...SECRETS_ROW}>
				<SettingsSwitch checked={config.protection.secrets && turningOff !== 'secrets'} onchange={(v) => toggle('secrets', v)} />
			</SettingsRow>
		{/key}
		{#if config.protection.keyId}
			<SettingsRow title="Кодовая фраза" subtitle="Остальные устройства попросят новую">
				<SettingsButton onclick={() => (dialog = 'phrase')}>Сменить</SettingsButton>
			</SettingsRow>
		{/if}
	</SettingsGroup>
{/if}

{#if status !== 'off'}
	<SettingsGroup>
		<SettingsRow title="Отключение и удаление">
			<SettingsButton onclick={() => (dangerOpen = !dangerOpen)}>{dangerOpen ? 'Скрыть' : 'Показать'}</SettingsButton>
		</SettingsRow>
		{#if dangerOpen}
			<div transition:slide={{ duration: reducedMotion() ? 0 : 200 }}>
				<div class="row-line">
					<SettingsRow title="Отключить на этом устройстве" subtitle="Данные здесь и на сервере останутся">
						<SettingsButton onclick={disconnect}>Отключить</SettingsButton>
					</SettingsRow>
				</div>
				{#if ready}
					<div class="row-line">
						<SettingsRow title="Выйти на всех устройствах" subtitle="Если устройство потеряно. Завершите и его сеанс в самом DTF">
							<SettingsButton onclick={everywhere}>Выйти везде</SettingsButton>
						</SettingsRow>
					</div>
					<div class="row-line">
						<SettingsRow title="Удалить мои данные с сервера" subtitle="Синхронизация отключится на всех устройствах">
							<SettingsButton variant="destructive" onclick={erase}>Удалить</SettingsButton>
						</SettingsRow>
					</div>
				{/if}
			</div>
		{/if}
	</SettingsGroup>
{/if}

<ConfirmSlot bind:request={ask} />

{#if dialog === 'connect'}
	<SyncConnect onclose={() => ((dialog = null), refreshed++)} />
{:else if dialog === 'unlock'}
	<PhraseDialog
		title="Кодовая фраза синхронизации"
		mode="enter"
		note="Нужна фраза, придуманная при включении шифрования."
		action="Открыть"
		onsubmit={(phrase, remember) => sync.unlock(phrase, remember).then(() => refreshed++)}
		onclose={() => (dialog = null)}
	/>
{:else if dialog === 'encrypt' || dialog === 'secrets'}
	{@const field = dialog === 'encrypt' ? 'encrypted' : 'secrets'}
	<PhraseDialog
		title={field === 'encrypted' ? 'Включить шифрование' : SECRETS_ROW.title}
		text="Остальные ваши устройства попросят эту фразу один раз."
		mode="create"
		action="Включить"
		onsubmit={(phrase, remember) => must(sync.protect({ [field]: true }, phrase, remember))}
		onclose={() => (dialog = null)}
	/>
{:else if dialog === 'phrase'}
	<PhraseDialog
		title="Новая кодовая фраза"
		text="Данные будут зашифрованы заново. Остальные устройства попросят новую фразу."
		mode="create"
		action="Сменить"
		onsubmit={(phrase, remember) => must(sync.changePhrase(phrase, remember))}
		onclose={() => (dialog = null)}
	/>
{:else if dialog === 'everywhere'}
	<PhraseDialog
		title="Выйти на всех устройствах"
		text="Ключ шифрования сменится, и все устройства, включая это, придётся подключить заново."
		mode="enter"
		note="Нужна нынешняя фраза синхронизации."
		action="Выйти везде"
		variant="destructive"
		onsubmit={(phrase, remember) => sync.signOutEverywhere(phrase, remember)}
		onclose={() => (dialog = null)}
	/>
{:else if dialog === 'consent'}
	<Sheet title="Запасной адрес" onClose={() => (dialog = null)}>
		<ConsentText level={levelOf(config.protection)} />
		{#snippet footer()}
			<SettingsButton onclick={() => (dialog = null)}>Не сейчас</SettingsButton>
			<SettingsButton variant="suggested" onclick={() => ((dialog = null), act(() => sync.allow()))}>Разрешить</SettingsButton>
		{/snippet}
	</Sheet>
{/if}

<style>
	.row-line {
		border-top: 1px solid var(--st-separator);
	}
</style>
