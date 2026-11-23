import type { Attachment } from 'svelte/attachments';

/**
 * Разметка частей образца визуального редактора: ключ настройки → селекторы по убыванию точности.
 * Метятся все видимые элементы первого подошедшего селектора (у лайков это лайк и дизлайк); если видимых нет
 * (бейджи выключены), выноска ведёт к месту, где элемент был бы. Видимость часто решают data-атрибуты корня
 * (вид панели на телефоне), поэтому разметка обновляется и при их смене.
 * Наблюдаем только разметку и классы: свои атрибуты data-blueprint наблюдатель не видит, поэтому не зацикливается.
 * Атрибуты меняются только там, где разметка разошлась: редактор перемеряет образец на каждое изменение
 */
export function blueprintParts(parts: [key: string, selectors: string[]][]): Attachment<HTMLElement> {
	return (node) => {
		const tag = () => {
			const want = new Map<HTMLElement, string>();
			for (const [key, selectors] of parts) {
				const found = selectors.map((s) => [...node.querySelectorAll<HTMLElement>(s)].filter((el) => el.getClientRects().length)).find((list) => list.length) ?? [];
				for (const el of found) want.set(el, want.has(el) ? `${want.get(el)} ${key}` : key);
			}
			for (const el of node.querySelectorAll<HTMLElement>('[data-blueprint]')) if (!want.has(el)) el.removeAttribute('data-blueprint');
			for (const [el, keys] of want) if (el.dataset.blueprint !== keys) el.dataset.blueprint = keys;
		};
		tag();
		const observer = new MutationObserver(tag);
		observer.observe(node, { childList: true, subtree: true, attributeFilter: ['class'] });
		const root = new MutationObserver(tag);
		root.observe(document.documentElement, { attributes: true });
		return () => {
			observer.disconnect();
			root.disconnect();
		};
	};
}
