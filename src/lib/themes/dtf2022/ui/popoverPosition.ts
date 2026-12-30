import type { Attachment } from 'svelte/attachments';

export const positionPopover: Attachment<HTMLElement> = (menu) => {
	const anchor = menu.parentElement;
	const list = menu.querySelector<HTMLElement>('.popover__content');
	if (!anchor || !list) return;

	const viewport = window.visualViewport;
	let frame = 0;
	const place = () => {
		const { top, bottom, left, right } = anchor.getBoundingClientRect();
		const viewTop = viewport?.offsetTop ?? 0;
		const viewBottom = viewTop + (viewport?.height ?? window.innerHeight);
		const viewLeft = viewport?.offsetLeft ?? 0;
		const viewRight = viewLeft + (viewport?.width ?? window.innerWidth);
		const style = getComputedStyle(menu);
		const gap = parseFloat(style.getPropertyValue('--popover-gap') || '8');
		const above = top - viewTop - gap - parseFloat(style.scrollMarginTop);
		const below = viewBottom - bottom - gap - parseFloat(style.scrollMarginBottom);
		// scrollHeight учитывает скрытые пункты, а разница высот сохраняет место для поля поиска.
		const height = menu.offsetHeight - list.offsetHeight + Math.min(list.scrollHeight, parseFloat(getComputedStyle(list).maxHeight));
		const up = below < height && above > below;
		menu.toggleAttribute('data-up', up);
		menu.style.maxHeight = `${Math.max(0, Math.floor(up ? above : below))}px`;

		const minLeft = viewLeft + (parseFloat(style.scrollMarginLeft) || 0);
		const maxRight = viewRight - (parseFloat(style.scrollMarginRight) || 0);
		const width = menu.offsetWidth;
		const leftOffset = parseFloat(style.getPropertyValue('--popover-left') || '0') || 0;
		const isLeft = menu.classList.contains('popover--left');
		const isCenter = menu.classList.contains('popover--center');
		const spaceRight = maxRight - (left + leftOffset);
		const spaceLeft = right - minLeft;
		const flipX = !isCenter && (isLeft ? spaceRight < width && spaceLeft > spaceRight : spaceLeft < width && spaceRight > spaceLeft);
		menu.toggleAttribute('data-flip-x', flipX);

		const alignedLeft = isCenter
			? (left + right - width) / 2
			: (isLeft !== flipX ? left + leftOffset : right - width);
		let shift = 0;
		if (alignedLeft + width > maxRight) shift = maxRight - (alignedLeft + width);
		if (alignedLeft + shift < minLeft) shift = minLeft - alignedLeft;
		menu.style.translate = shift ? `${Math.round(shift)}px 0` : '';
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
