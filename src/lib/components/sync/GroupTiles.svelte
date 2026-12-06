<script lang="ts">
	import SettingsIcon from '$lib/components/settings/SettingsIcon.svelte';
	import { haptics } from '$lib/haptics';
	import { groupTitle, type GroupId } from '$lib/sync/groups';
	import { GROUP_VIEW } from './describe';

	/*
	 * Выбор групп плитками: один вид на странице, в окнах копии и в окне подключения. Плитка — метка с
	 * настоящим флажком, поэтому работает с клавиатуры и читается скринридером.
	 */
	let { items, selected, onchange }: {
		/** `detail` — что стоит под названием: число записей или пояснение */
		items: { id: GroupId; detail: string }[];
		selected: Partial<Record<GroupId, boolean>>;
		onchange: (id: GroupId, checked: boolean) => void;
	} = $props();
</script>

<div class="tiles">
	{#each items as item (item.id)}
		<label class="tile" data-haptic>
			<input
				type="checkbox"
				checked={!!selected[item.id]}
				onchange={(e) => {
					const next = e.currentTarget.checked;
					onchange(item.id, next);
					if (next) haptics.tick();
					else haptics.soft();
				}}
			/>
			<span class="tile__icon"><SettingsIcon name={GROUP_VIEW[item.id].icon} /></span>
			<span class="tile__mark" aria-hidden="true">
				<svg viewBox="0 0 16 16" width="12" height="12"><path d="M3.5 8.5l3 3 6-7" /></svg>
			</span>
			<span class="tile__title">{groupTitle(item.id)}</span>
			<span class="tile__detail">{item.detail}</span>
		</label>
	{/each}
</div>

<style>
	.tiles {
		display: grid;
		/* Не меньше двух столбцов даже на узком телефоне: девять плиток в один столбец не окинуть взглядом */
		grid-template-columns: repeat(auto-fill, minmax(min(150px, calc(50% - 4px)), 1fr));
		gap: 8px;
	}

	.tile {
		position: relative;
		display: grid;
		grid-template-columns: 1fr auto;
		grid-template-rows: auto auto 1fr;
		align-content: start;
		gap: 2px 8px;
		padding: 12px;
		border-radius: 12px;
		background: color-mix(in srgb, var(--st-text) 4%, transparent);
		box-shadow: inset 0 0 0 1px var(--st-separator);
		cursor: pointer;
		transition: background-color var(--duration-base), box-shadow var(--duration-base);
	}

	.tile:hover {
		background: color-mix(in srgb, var(--st-text) 7%, transparent);
	}

	.tile:has(:checked) {
		background: color-mix(in srgb, var(--st-accent) 12%, transparent);
		box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--st-accent) 45%, transparent);
	}

	.tile:has(:focus-visible) {
		outline: 2px solid var(--st-accent);
		outline-offset: 1px;
	}

	/* Флажок невидим, но остаётся в порядке обхода */
	input {
		position: absolute;
		width: 1px;
		height: 1px;
		opacity: 0;
	}

	.tile__icon {
		display: flex;
		align-items: center;
		height: 20px;
		margin-bottom: 8px;
		color: var(--st-muted);
		transition: color var(--duration-base);
	}

	.tile:has(:checked) .tile__icon {
		color: var(--st-accent);
	}

	.tile__mark {
		display: grid;
		place-items: center;
		width: 20px;
		height: 20px;
		border-radius: 50%;
		box-shadow: inset 0 0 0 1.5px var(--st-track);
		color: transparent;
		transition: background-color var(--duration-base), box-shadow var(--duration-base), color var(--duration-base);
	}

	.tile:has(:checked) .tile__mark {
		background: var(--st-accent);
		box-shadow: none;
		color: #fff;
	}

	/* Стили темы (svg { fill }) сильнее атрибутов, поэтому контур задан здесь */
	.tile__mark path {
		fill: none;
		stroke: currentColor;
		stroke-width: 2.2;
		stroke-linecap: round;
		stroke-linejoin: round;
	}

	.tile__title,
	.tile__detail {
		grid-column: 1 / -1;
		overflow-wrap: anywhere;
	}

	.tile__title {
		font-size: 14px;
		font-weight: 500;
		line-height: 18px;
	}

	.tile__detail {
		color: var(--st-muted);
		font-size: 12px;
		line-height: 16px;
	}
</style>
