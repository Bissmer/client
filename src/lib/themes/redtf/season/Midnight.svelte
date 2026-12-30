<script lang="ts">
	/* Салют ровно в новогоднюю полночь, если приложение открыто и на экране */
	import { untilNewYear } from '$lib/season';

	const DAY = 86_400_000;
	let shown = $state(false);

	$effect(() => {
		let timer: ReturnType<typeof setTimeout>;
		const strike = () => {
			// Устройство спало или вкладка скрыта: полночь уже прошла или её никто не видит
			const late = Date.now() - new Date(new Date().getFullYear(), 0, 1).getTime();
			if (!document.hidden && late < 60_000) shown = true;
			plan();
		};
		const plan = () => {
			clearTimeout(timer);
			// Запас: таймер может сработать чуть раньше срока, ещё в старом году
			const left = untilNewYear() + 50;
			// После праздника до следующей полуночи почти год, такой срок в setTimeout не помещается: ждём не дольше суток и считаем заново
			timer = setTimeout(left > DAY ? plan : strike, Math.min(left, DAY));
		};
		plan();
		// После сна устройства таймер отстаёт: вернулись — считаем заново
		document.addEventListener('visibilitychange', plan);
		return () => {
			clearTimeout(timer);
			document.removeEventListener('visibilitychange', plan);
		};
	});
</script>

{#if shown}
	{#await import('$lib/components/NewYearSalute.svelte') then { default: NewYearSalute }}
		<NewYearSalute ondone={() => (shown = false)} />
	{/await}
{/if}
