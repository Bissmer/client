import { expect, it, vi } from 'vitest';
import { contextMenuState } from '$lib/contextMenu.svelte';
import { removeIgnoredTag } from '$lib/storage/filter.svelte';
import { tagLinksContextMenu } from './actions.svelte';

function link(href: string) {
	return Object.assign(new EventTarget(), {
		getAttribute: () => href,
		setAttribute: vi.fn(),
		removeAttribute: vi.fn()
	});
}

function rightClick(target: EventTarget) {
	const event = Object.assign(new Event('contextmenu', { cancelable: true }), {
		button: 2, clientX: 10, clientY: 20
	});
	target.dispatchEvent(event);
	return event;
}

it('открывает меню только на ссылке тега и меняет действие после скрытия', () => {
	const tag = 'Проверка';
	const href = `/tag/${encodeURIComponent(tag)}`;
	const tagLink = link(href);
	const otherLink = link(`https://example.com${href}`);
	const node = { querySelectorAll: () => [tagLink, otherLink] } as unknown as HTMLElement;
	const detach = tagLinksContextMenu(`<a href="${href}">#${tag}</a>`)?.(node);

	try {
		expect(rightClick(otherLink).defaultPrevented).toBe(false);
		expect(rightClick(tagLink).defaultPrevented).toBe(true);
		expect(contextMenuState.current?.title).toBe(`#${tag}`);
		expect(contextMenuState.current?.items.find((item) => item.id === 'open-tab')?.href).toBe(href);
		const ignore = () => contextMenuState.current?.items.find((item) => item.id === 'ignore');
		expect(ignore()?.label).toBe('Не показывать тег');
		ignore()?.action?.();
		rightClick(tagLink);
		expect(ignore()?.label).toBe('Показывать тег');
		ignore()?.action?.();
		rightClick(tagLink);
		expect(ignore()?.label).toBe('Не показывать тег');
	} finally {
		detach?.();
		contextMenuState.close();
		removeIgnoredTag(tag);
	}
	expect(rightClick(tagLink).defaultPrevented).toBe(false);
});
