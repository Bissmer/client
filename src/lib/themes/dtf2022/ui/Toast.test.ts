import { describe, it, expect, vi } from 'vitest';
import { render } from 'svelte/server';
import Toast from './Toast.svelte';

describe('Toast', () => {
	it('показывает все переданные действия', () => {
		const withActions = render(Toast, {
			props: {
				type: 'success',
				message: 'Автор скрыт',
				actions: [
					{ label: 'Отменить', onclick: vi.fn() },
					{ label: 'Добавить заметку', onclick: vi.fn() }
				],
				onhide: vi.fn()
			}
		});
		expect(withActions.body).toContain('Автор скрыт');
		expect(withActions.body).toContain('Отменить');
		expect(withActions.body).toContain('Добавить заметку');

		const plain = render(Toast, { props: { type: 'success', message: 'Пост скрыт', onhide: vi.fn() } });
		expect(plain.body).not.toContain('notify-item__action');
	});
});
