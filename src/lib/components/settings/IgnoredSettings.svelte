<script lang="ts">
	import AccountGate from './AccountGate.svelte';
	import FilterChips from './FilterChips.svelte';
	import IgnoredDtfList from './IgnoredDtfList.svelte';
	import SettingsGroup from './SettingsGroup.svelte';
	import { filterSettings, unhideUser } from '$lib/storage/filter.svelte';

	/*
	 * Страница «Чёрный список»:
	 * 1. Скрытые пользователи: локальный чёрный список без авторизации на DTF.
	 * 2. Серверный ЧС: пользователи и темы DTF (IgnoredDtfList, нужен вход).
	 */
</script>

<!-- Локально скрытые пользователи -->
<SettingsGroup
	title="Скрытые пользователи"
	description="Скрывает их посты, комментарии и уведомления на этом устройстве"
>
	<div class="users-card">
		<FilterChips
			items={filterSettings.value.users.map((user) => ({
				key: user.id,
				label: user.name,
				removeLabel: `Показывать ${user.name}`
			}))}
			label="Скрытые пользователи"
			emptyHint="Нет скрытых пользователей. Скрыть можно из меню «⋯» у записи, комментария или в профиле."
			onremove={unhideUser}
		/>
	</div>
</SettingsGroup>

<!-- Серверный ЧС DTF -->
<SettingsGroup title="Чёрный список на DTF" layout="subgroups">
	<AccountGate nested>
		<IgnoredDtfList />
	</AccountGate>
</SettingsGroup>

<style>
	.users-card {
		padding: 16px 20px;
	}

	@container (max-width: 719px) {
		.users-card {
			padding: 14px 16px;
		}
	}
</style>
