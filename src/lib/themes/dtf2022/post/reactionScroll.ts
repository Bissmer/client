import type { Attachment } from 'svelte/attachments';

/** Инерция текущего жеста остаётся в ряду даже после достижения края. */
export const horizontalWheel: Attachment<HTMLElement> = (node) => {
	let lastHandled = -Infinity;
	const onWheel = (event: WheelEvent) => {
		if (event.ctrlKey || Math.abs(event.deltaX) > Math.abs(event.deltaY) || !event.deltaY
			|| node.scrollWidth <= node.clientWidth) return;
		const previous = node.scrollLeft;
		const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? node.clientWidth : 1;
		node.scrollLeft += event.deltaY * unit;
		if (node.scrollLeft !== previous || event.timeStamp - lastHandled < 180) {
			event.preventDefault();
			lastHandled = event.timeStamp;
		}
	};
	node.addEventListener('wheel', onWheel, { passive: false });
	return () => node.removeEventListener('wheel', onWheel);
};
