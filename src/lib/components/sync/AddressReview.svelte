<script lang="ts">
	import { getPermissionDescription } from '$lib/components/sources/utils';
	import type { BackupReview } from '$lib/sync/backup';
	import Notice from '$lib/components/settings/Notice.svelte';

	/* Новые адреса и разрешения из файла или с сервера: показываются до того, как что-то загрузится */
	let { review }: { review: BackupReview } = $props();
</script>

{#if review.sources.length || review.proxies.length || review.addresses.length}
	<Notice>
		<b>Проверьте новые адреса.</b> Туда пойдут ваши запросы. Источники и прокси добавятся выключенными.
		<ul>
			{#each review.sources as source, i (i)}
				<li>
					Источник «{source.name}»: <code>{source.address}</code>{#if source.updatesFrom}, обновления берёт из <code>{source.updatesFrom}</code>{/if}
					{#if source.permissions.length}
						<ul>
							{#each source.permissions as permission, j (j)}
								<li>{getPermissionDescription(permission)}</li>
							{/each}
						</ul>
					{/if}
				</li>
			{/each}
			{#each review.proxies as proxy, i (i)}
				<li>Прокси «{proxy.name}»: <code>{proxy.url}</code>. Через него идут вход и токены DTF</li>
			{/each}
			{#each review.addresses as address, i (i)}
				<li>Сервер нейросети: <code>{address}</code></li>
			{/each}
		</ul>
	</Notice>
{/if}
