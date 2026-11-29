import type { Attachment } from 'svelte/attachments';

export const positionPopover: Attachment<HTMLElement> = (menu) => {
	const anchor = menu.parentElement;
	const list = menu.querySelector<HTMLElement>('.popover__content');
	if (!anchor || !list) return;

	const viewport = window.visualViewport;
	let frame = 0;
	const place = () => {
		const { top, bottom } = anchor.getBoundingClientRect();
		const viewTop = viewport?.offsetTop ?? 0;
		const viewBottom = viewTop + (viewport?.height ?? window.innerHeight);
		const style = getComputedStyle(menu);
		const gap = parseFloat(style.getPropertyValue('--popover-gap') || '8');
		const above = top - viewTop - gap - parseFloat(style.scrollMarginTop);
		const below = viewBottom - bottom - gap - parseFloat(style.scrollMarginBottom);
		// scrollHeight учитывает скрытые пункты, а разница высот сохраняет место для поля поиска.
		const height = menu.offsetHeight - list.offsetHeight + Math.min(list.scrollHeight, parseFloat(getComputedStyle(list).maxHeight));
		const up = below < height && above > below;
		menu.toggleAttribute('data-up', up);
		menu.style.maxHeight = `${Math.max(0, Math.floor(up ? above : below))}px`;
	};

	function schedule(event?: Event) {
		if (event?.target === list || frame) return;
		frame = requestAnimationFrame(() => {
			frame = 0;
			place();
		});
	}

	place();
	const observer = new ResizeObserver(() => schedule());
	observer.observe(anchor);
	observer.observe(menu);
	const listeners = new AbortController();
	const options = { capture: true, passive: true, signal: listeners.signal };
	window.addEventListener('scroll', schedule, options);
	window.addEventListener('resize', schedule, options);
	viewport?.addEventListener('scroll', schedule, options);
	viewport?.addEventListener('resize', schedule, options);
	return () => {
		listeners.abort();
		observer.disconnect();
		cancelAnimationFrame(frame);
	};
};
