<script lang="ts">
	import { haptics } from '$lib/haptics';

	/* Переключатель как в Adwaita: дорожка и круглый бегунок */
	let { id, checked, onchange, label }: { id?: string; checked: boolean; onchange: (checked: boolean) => void; label?: string } = $props();
</script>

<span class="switch-wrap" data-haptic>
	<input
		{id}
		class="switch"
		type="checkbox"
		role="switch"
		aria-label={label}
		{checked}
		onchange={(e) => {
			const next = e.currentTarget.checked;
			onchange(next);
			if (next) haptics.tick();
			else haptics.soft();
		}}
	/>
</span>

<style>
	.switch-wrap {
		position: relative;
		display: inline-flex;
		flex: none;
	}

	.switch {
		position: relative;
		flex: none;
		width: 46px;
		height: 26px;
		border-radius: 13px;
		background: var(--st-track);
		cursor: pointer;
		transition: background-color var(--duration-base);
	}

	.switch::before {
		content: '';
		position: absolute;
		top: 2px;
		left: 2px;
		width: 22px;
		height: 22px;
		border-radius: 50%;
		background: #fff;
		box-shadow: 0 1px 3px rgba(0, 0, 0, 0.3);
		transition: transform var(--duration-base);
	}

	.switch:checked {
		background: var(--st-accent);
	}

	.switch:checked::before {
		transform: translateX(20px);
	}

	.switch:focus-visible {
		outline: 2px solid var(--st-accent);
		outline-offset: 2px;
	}
</style>
