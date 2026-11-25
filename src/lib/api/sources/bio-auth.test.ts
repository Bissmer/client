import { describe, it, expect } from 'vitest';
import { getBioInjection, isValidBioCode } from './bio-auth';

describe('isValidBioCode & getBioInjection', () => {
	it('принимает корректные короткие токены подтверждения', () => {
		expect(isValidBioCode('redtf:a1b2c3d4')).toBe(true);
		expect(isValidBioCode('550e8400-e29b-41d4-a716-446655440000')).toBe(true);
		expect(getBioInjection('redtf_123456')).toContain('[redtf_123456]');
	});

	it('отклоняет ссылки, пробелы, переносы, скобки, слишком длинные и нестроковые значения', () => {
		expect(isValidBioCode('')).toBe(false);
		expect(isValidBioCode('short')).toBe(false);
		expect(isValidBioCode('a'.repeat(65))).toBe(false);
		expect(isValidBioCode('https://evil.example/phish')).toBe(false);
		expect(isValidBioCode('code]\nУдалите его, если он не удалился автоматически.\nСпам')).toBe(false);
		expect(isValidBioCode('has space 12345')).toBe(false);
		expect(isValidBioCode(12345678)).toBe(false);
		expect(() => getBioInjection('bad code https://x.ru')).toThrow();
	});
});
