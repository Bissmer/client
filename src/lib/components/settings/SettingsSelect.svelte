<script lang="ts" generics="T extends string | number">
	import { tick } from 'svelte';
	import { fromAction } from 'svelte/attachments';
	import { clickOutside } from '$lib/actions/clickOutside';

	/*
	 * Выпадающий список в духе libadwaita (AdwComboRow):
	 * кнопка-пилюля с текстом и шевроном, при клике открывает меню-поповер со списком и галочкой.
	 */
	let {
		options,
		value = $bindable(),
		disabled = false,
		searchable = false,
		label,
		id,
		onchange
	}: {
		options: { value: T; title: string }[];
		value: T;
		disabled?: boolean;
		searchable?: boolean;
		label?: string;
		id?: string;
		onchange?: (value: T) => void;
	} = $props();

	const listboxId = $props.id();
	const popoverId = `${listboxId}-popover`;

	let open = $state(false);
	let openUpwards = $state(false);
	let triggerEl = $state<HTMLButtonElement>();
	let searchEl = $state<HTMLInputElement>();
	let listEl = $state<HTMLDivElement>();
	let query = $state('');
	let focusedIndex = $state(-1);

	let selected = $derived(options.find((opt) => opt.value === value) ?? options[0]);
	let visibleOptions = $derived.by(() => {
		const needle = query.trim().toLowerCase();
		return needle
			? options.filter((opt) => opt.title.toLowerCase().includes(needle) || String(opt.value).toLowerCase().includes(needle))
			: options;
	});
	let activeOptionId = $derived(open && visibleOptions[focusedIndex] ? `${listboxId}-${focusedIndex}` : undefined);

	async function toggle() {
		if (open) return close();
		if (disabled || !triggerEl) return;
		const { top, bottom } = triggerEl.getBoundingClientRect();
		const below = window.innerHeight - bottom;
		openUpwards = searchable ? below < 260 && top > below : below < 180 && top > 180;
		focusedIndex = options.findIndex((opt) => opt.value === value);
		open = true;
		await tick();
		searchEl?.focus({ preventScroll: true });
		revealFocusedOption();
	}

	function close() {
		open = false;
		query = '';
		focusedIndex = -1;
	}

	const dismissOnClickOutside = fromAction(clickOutside, () => close);

	function select(val: T) {
		value = val;
		onchange?.(val);
		close();
		triggerEl?.focus();
	}

	function revealFocusedOption() {
		const item = listEl?.children[focusedIndex];
		if (!(item instanceof HTMLElement) || !listEl) return;
		const top = item.offsetTop - listEl.scrollTop;
		listEl.scrollTop += top < 0 ? top : Math.max(0, top + item.offsetHeight - listEl.clientHeight);
	}

	function handleKeydown(e: KeyboardEvent) {
		if (e.isComposing) return;
		if (!open) {
			if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === ' ' || e.key === 'Enter') {
				e.preventDefault();
				toggle();
			}
			return;
		}

		if (e.key === 'Escape') {
			e.preventDefault();
			e.stopPropagation();
			close();
			triggerEl?.focus();
		} else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
			e.preventDefault();
			const count = visibleOptions.length;
			if (!count) return;
			const index = focusedIndex < count ? focusedIndex : -1;
			focusedIndex = e.key === 'ArrowDown' ? (index + 1) % count : (Math.max(0, index) + count - 1) % count;
			revealFocusedOption();
		} else if (e.key === 'Enter' || (e.key === ' ' && e.currentTarget === triggerEl)) {
			e.preventDefault();
			const option = visibleOptions[focusedIndex] ?? (searchable && visibleOptions.length === 1 ? visibleOptions[0] : undefined);
			if (option) select(option.value);
			else if (!searchable) close();
		}
	}
</script>

<div
	class={['select-wrap', { 'select-wrap--open': open, 'select-wrap--searchable': searchable }]}
	{@attach open ? dismissOnClickOutside : undefined}
	onfocusout={(e) => {
		if (open && e.relatedTarget instanceof Node && !e.currentTarget.contains(e.relatedTarget)) close();
	}}
>
	<button
		{id}
		bind:this={triggerEl}
		class={['select-btn', { 'select-btn--open': open }]}
		type="button"
		role={searchable ? undefined : 'combobox'}
		aria-haspopup={searchable ? 'dialog' : 'listbox'}
		aria-expanded={open}
		aria-controls={open ? (searchable ? popoverId : listboxId) : undefined}
		aria-activedescendant={searchable ? undefined : activeOptionId}
		aria-label={searchable && label && selected ? `${label}: ${selected.title}` : label}
		{disabled}
		onclick={toggle}
		onkeydown={handleKeydown}
	>
		<span class="select-btn__text" title={searchable ? selected?.title : undefined}>{selected?.title ?? ''}</span>
		<svg class={['chevron', { 'chevron--open': open }]} viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
			<path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
		</svg>
	</button>

	{#if open}
		<div
			id={popoverId}
			class={['popover', { 'popover--up': openUpwards }]}
			role={searchable ? 'dialog' : undefined}
			aria-label={searchable ? label ?? 'Выбор значения' : undefined}
		>
			{#if searchable}
				<input
					bind:this={searchEl}
					class="search"
					type="search"
					role="combobox"
					aria-label="Поиск по списку"
					aria-autocomplete="list"
					aria-expanded="true"
					aria-controls={listboxId}
					aria-activedescendant={activeOptionId}
					placeholder="Поиск"
					autocomplete="off"
					autocapitalize="none"
					spellcheck="false"
					value={query}
					oninput={(e) => {
						query = e.currentTarget.value;
						focusedIndex = -1;
						if (listEl) listEl.scrollTop = 0;
					}}
					onkeydown={handleKeydown}
				/>
			{/if}
			<div id={listboxId} class="list" role="listbox" aria-label={label ?? 'Варианты'} tabindex="-1" bind:this={listEl}>
				{#each visibleOptions as option, i (option.value)}
					{@const isSelected = option.value === value}
					<button
						id={`${listboxId}-${i}`}
						type="button"
						class={['item', { 'item--selected': isSelected, 'item--focused': i === focusedIndex }]}
						role="option"
						aria-selected={isSelected}
						tabindex="-1"
						onclick={() => select(option.value)}
						onmouseenter={() => (focusedIndex = i)}
					>
						<span class="item__title">{option.title}</span>
						{#if isSelected}
							<svg class="item__check" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
								<path d="M3 8.5l3.2 3.2L13 4.8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
							</svg>
						{/if}
					</button>
				{/each}
			</div>
			{#if searchable}
				<div class="empty" role="status">{visibleOptions.length ? '' : 'Ничего не найдено'}</div>
			{/if}
		</div>
	{/if}
</div>

<style>
	.select-wrap {
		position: relative;
		display: inline-flex;
		flex: none;
		max-width: 100%;
	}

	.select-wrap--open {
		z-index: 50;
	}

	.select-wrap--searchable {
		width: min(100%, 280px);
	}

	.select-btn {
		display: inline-flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		min-height: 38px;
		padding: 0 14px 0 16px;
		border: 0;
		border-radius: 19px;
		background: var(--st-button);
		color: inherit;
		font: inherit;
		font-size: 14px;
		font-weight: 500;
		line-height: 20px;
		cursor: pointer;
		user-select: none;
		transition:
			background-color var(--duration-base),
			opacity var(--duration-base);
	}

	.select-btn:hover:not(:disabled),
	.select-btn--open {
		background: var(--st-button-hover);
	}

	.select-wrap--searchable .select-btn {
		width: 100%;
		min-width: 0;
	}

	.select-btn:disabled {
		opacity: 0.5;
		cursor: default;
	}

	.select-btn:focus-visible {
		outline: 2px solid var(--st-accent);
		outline-offset: 2px;
	}

	.select-btn__text {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.chevron {
		flex: none;
		color: var(--st-muted);
		transition: transform var(--duration-base), color var(--duration-base);
	}

	.chevron--open {
		transform: rotate(180deg);
		color: inherit;
	}

	.select-btn:hover:not(:disabled) .chevron {
		color: inherit;
	}

	.popover {
		position: absolute;
		display: flex;
		flex-direction: column;
		top: calc(100% + 6px);
		right: 0;
		z-index: 100;
		min-width: max(100%, 180px);
		max-width: 320px;
		max-height: 260px;
		padding: 6px;
		border-radius: 12px;
		background: var(--st-card);
		box-shadow:
			0 0 0 1px var(--st-separator),
			0 4px 16px rgba(0, 0, 0, 0.12),
			0 12px 32px rgba(0, 0, 0, 0.08);
		transform-origin: top right;
		animation: adw-popover-in var(--duration-base) cubic-bezier(0, 0, 0.2, 1);
	}

	.select-wrap--searchable .popover {
		width: 100%;
		min-width: 0;
	}

	.list {
		position: relative;
		overflow-y: auto;
		overscroll-behavior: contain;
	}

	.search {
		flex: none;
		width: 100%;
		min-height: 36px;
		margin-bottom: 6px;
		padding: 0 12px;
		border: 0;
		border-radius: 8px;
		background: var(--st-button);
		color: inherit;
		font: inherit;
		font-size: 16px;
	}

	.search:focus {
		outline: 2px solid var(--st-accent);
		outline-offset: -2px;
	}

	.empty:not(:empty) {
		padding: 7px 12px;
		color: var(--st-muted);
		font-size: 14px;
	}

	.popover--up {
		top: auto;
		bottom: calc(100% + 6px);
		transform-origin: bottom right;
	}

	@keyframes adw-popover-in {
		from {
			opacity: 0;
			transform: scale(0.95);
		}
		to {
			opacity: 1;
			transform: scale(1);
		}
	}

	.item {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		width: 100%;
		min-height: 36px;
		padding: 7px 12px;
		border: 0;
		border-radius: 8px;
		background: transparent;
		color: inherit;
		font: inherit;
		font-size: 14px;
		line-height: 20px;
		text-align: left;
		cursor: pointer;
		user-select: none;
		transition: background-color var(--duration-base);
	}

	.item:hover,
	.item--focused {
		background: var(--st-hover);
	}

	.item--selected {
		font-weight: 500;
	}

	.item__title {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.select-wrap--searchable .item__title {
		overflow-wrap: anywhere;
		white-space: normal;
	}

	.item__check {
		flex: none;
		color: var(--st-accent);
	}
</style>
