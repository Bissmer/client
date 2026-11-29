import { describe, it, expect } from 'vitest';
import { render } from 'svelte/server';
import UserBadge from './UserBadge.svelte';

describe('UserBadge', () => {
	it('не рендерит ничего, если у пользователя нет Плюса', () => {
		const { body } = render(UserBadge, {
			props: {
				author: { isPlus: false }
			}
		});

		expect(body).not.toContain('plus-badge');
		expect(body).not.toContain('<button');
	});

	it('рендерит кнопку бейджа с алмазом по умолчанию', () => {
		const { body } = render(UserBadge, {
			props: {
				author: { isPlus: true },
				size: 20
			}
		});

		expect(body).toContain('plus-badge');
		expect(body).toContain('ui_badge_plus');
		expect(body).toContain('width="20"');
		expect(body).toContain('height="20"');
	});

	it('вместо значка Плюса показывает галочку аккаунта, и она не нажимается', () => {
		const { body } = render(UserBadge, {
			props: {
				author: { isPlus: true, checkmark: 'verified' },
				size: 20
			}
		});

		expect(body).toContain('href="#ui_verified"');
		expect(body).toContain('title="Официальная страница"');
		expect(body).toContain('width="14"');
		expect(body).not.toContain('ui_badge_plus');
		expect(body).not.toContain('<button');
	});

	it('у аккаунта DTF Pro галочка чёрная', () => {
		const { body } = render(UserBadge, { props: { author: { checkmark: 'pro' } } });

		expect(body).toContain('href="#ui_verified_pro"');
		expect(body).toContain('title="Аккаунт DTF Pro"');
	});
});
