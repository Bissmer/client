<script lang="ts">
	import AccountGate from './AccountGate.svelte';
	import SettingsGroup from './SettingsGroup.svelte';
	import SettingsRow from './SettingsRow.svelte';
	import SettingsSwitch from './SettingsSwitch.svelte';
	import { api } from '$lib/api/index.svelte';
	import type { NotificationChannel } from '$lib/api/types';
	import { isNative } from '$lib/capacitor';
	import { push } from '$lib/push.svelte';
	import { pwa } from '$lib/pwa.svelte';

	/*
	 * Страница «Уведомления»: пуши этого браузера или (в приложении) этого устройства и настройки уведомлений по каналам на сервере DTF.
	 */
	let channels = $state<NotificationChannel[]>();
	let channelsError = $state<string>();

	api.getNotificationSettings().then(
		(value) => (channels = value),
		(e: Error) => (channelsError = e.message)
	);

	async function setNotifications(values: Record<string, boolean>) {
		if (!channels) return;
		const before = channels;
		channels = channels.map((channel) => ({
			...channel,
			items: channel.items.map((item) => (item.key in values ? { ...item, enabled: values[item.key] } : item))
		}));
		channelsError = undefined;
		try {
			channels = await api.setNotificationSettings(values);
		} catch (e) {
			channels = before;
			channelsError = (e as Error).message;
		}
	}

	// Пока запрос идёт, переключатель показывает выбранное; после — то, что вышло на деле
	let pushPending = $state<boolean>();
	let pushError = $state<string>();

	async function setPush(on: boolean) {
		if (pushPending !== undefined) return;
		pushPending = on;
		pushError = undefined;
		try {
			await push.set(on);
		} catch (e) {
			pushError = (e as Error).message;
		} finally {
			pushPending = undefined;
		}
	}

	// Обработчик пушей появляется в service worker вместе с этим экраном; ждущее обновление значит, что работает старый воркер
	const pushWaitsUpdate = $derived(pwa.needRefresh && !push.subscribed);
	const native = isNative();
	const pushTitle = native ? 'Push-уведомления на этом устройстве' : 'Push-уведомления в этом браузере';
	const pushStatus = $derived(
		!push.supported
			? 'Браузер не поддерживает push-уведомления'
			: push.permission === 'denied'
				? native
					? 'Запрещены в настройках Android'
					: 'Запрещены в настройках браузера'
				: pushWaitsUpdate
					? 'Станут доступны после обновления приложения'
					: push.subscribed
						? 'Включены'
						: 'Выключены'
	);

	/** «Все» в группе: включить или выключить сразу каждый пункт */
	const setChannel = (channel: NotificationChannel, enabled: boolean) =>
		setNotifications(Object.fromEntries(channel.items.map((item) => [item.key, enabled])));
</script>

<AccountGate>
	<!-- В сборке без адреса сервиса пушей приложению показывать нечего -->
	{#if !native || push.supported}
		<SettingsGroup
			title={pushTitle}
			description={native
				? 'Уведомления приходят, даже когда приложение закрыто. О чём присылать, выбирается галочками уведомлений ниже.'
				: 'Уведомления присылает сервер DTF, даже когда вкладка закрыта. О чём присылать, выбирается в группе пушей ниже. Если пуши включены и на dtf.ru в этом же браузере, уведомления будут приходить дважды.'}
		>
			<SettingsRow tag="label" title="Получать уведомления" subtitle={pushStatus}>
				{#if push.supported && !pushWaitsUpdate}
					<SettingsSwitch checked={pushPending ?? push.subscribed} label={pushTitle} onchange={setPush} />
				{/if}
			</SettingsRow>
		</SettingsGroup>
		{#if pushError}<p class="status status--error">{pushError}</p>{/if}
	{/if}
	{#if channels}
		{#each channels as channel (channel.key)}
			<SettingsGroup title={channel.title}>
				<SettingsRow tag="label" title="Все">
					<SettingsSwitch
						checked={channel.items.every((item) => item.enabled)}
						label="Все: {channel.title}"
						onchange={(checked) => setChannel(channel, checked)}
					/>
				</SettingsRow>
				{#each channel.items as item (item.key)}
					<SettingsRow tag="label" title={item.title}>
						<SettingsSwitch
							checked={item.enabled}
							label={item.title}
							onchange={(checked) => setNotifications({ [item.key]: checked })}
						/>
					</SettingsRow>
				{/each}
			</SettingsGroup>
		{/each}
	{:else if !channelsError}
		<p class="status">Загрузка…</p>
	{/if}
	{#if channelsError}<p class="status status--error">{channelsError}</p>{/if}
</AccountGate>

<style>
	.status {
		margin: 0 4px 24px;
		color: var(--st-muted);
		font-size: 14px;
	}

	.status--error {
		color: var(--st-danger);
	}
</style>
