import { afterEach, expect, it, vi } from 'vitest';
import { lockScroll } from './scrollLock';

afterEach(() => vi.unstubAllGlobals());

it('прокрутка возвращается, только когда сняты все запреты, повторное снятие не считается', () => {
	const body = { style: { overflow: '' } };
	vi.stubGlobal('document', { body });
	const drawer = lockScroll();
	const modal = lockScroll();
	expect(body.style.overflow).toBe('hidden');
	drawer();
	drawer();
	expect(body.style.overflow).toBe('hidden');
	modal();
	expect(body.style.overflow).toBe('');
});
