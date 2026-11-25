import { describe, it, expect } from 'vitest';
import { isMatchingRedirectUrl } from './oauth-auth';

describe('isMatchingRedirectUrl', () => {
	it('совпадает с тем же origin и pathname (с query и без хвостового слэша)', () => {
		expect(isMatchingRedirectUrl('https://redtf.org/?code=123&state=abc', 'https://redtf.org')).toBe(true);
		expect(isMatchingRedirectUrl('https://user.github.io/reDTF/?code=1', 'https://user.github.io/reDTF')).toBe(true);
		expect(isMatchingRedirectUrl('https://user.github.io/reDTF?code=1', 'https://user.github.io/reDTF/')).toBe(true);
	});

	it('отклоняет другой origin или префикс-коллизию pathname', () => {
		expect(isMatchingRedirectUrl('https://redtf.org.evil.com/?code=1', 'https://redtf.org')).toBe(false);
		expect(isMatchingRedirectUrl('https://user.github.io/reDTF-other?code=1', 'https://user.github.io/reDTF')).toBe(false);
		expect(isMatchingRedirectUrl('javascript:alert(1)', 'https://redtf.org')).toBe(false);
	});
});
