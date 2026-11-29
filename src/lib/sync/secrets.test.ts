import { describe, expect, it, vi } from 'vitest';
import { applySecrets, heldCount, mergeSecrets, secretsBaseOf, toBlock, toEntries } from './secrets';

// Настоящий Capacitor ругается на регистрацию плагинов вне приложения
vi.mock('@capacitor/core', async (original) => ({ ...(await original<object>()), registerPlugin: () => ({}) }));

describe('протухший свой токен', () => {
	const name = 'sources/a';
	const old = { token: 'old', origin: 'https://a.test', expiresAt: 1 };
	const synced = secretsBaseOf({ [name]: old }, { [name]: old });

	it('не стирается с сервера, а продлённый на другом устройстве принимается, даже если спор выиграло бы это', () => {
		// Из своих секретов протухший пропал сам: `local` пуст
		const kept = mergeSecrets(synced, {}, { [name]: old }, true);
		expect(kept).toEqual({ local: {}, remote: { [name]: old } });
		const later = secretsBaseOf({}, kept.remote);
		expect(heldCount(later)).toBe(0);

		const fresh = { [name]: { ...old, token: 'new', expiresAt: Date.now() + 60_000 } };
		for (const base of [synced, later]) expect(mergeSecrets(base, {}, fresh, true)).toEqual({ local: fresh, remote: fresh });
	});

	it('удалённый на другом устройстве не возвращается', () => {
		expect(mergeSecrets(synced, {}, {}, true)).toEqual({ local: {}, remote: {} });
	});
});

describe('секреты из более новой версии', () => {
	const block = { t: 5, intelligence: { 'new-provider': { key: 'k', origin: '' } }, sources: {}, wallets: { main: 'x' } };

	it('проходят насквозь: не применяются, не стираются и не предлагаются к переносу', () => {
		const theirs = toEntries(block);
		expect(toBlock(theirs, 5)).toEqual(block);

		const merged = mergeSecrets(undefined, {}, theirs, false);
		expect(merged).toEqual({ local: {}, remote: theirs });
		expect(() => applySecrets({}, theirs)).not.toThrow();
		expect(heldCount(secretsBaseOf({}, merged.remote))).toBe(0);

		// Новая версия изменила свою запись: старая принимает изменение, а не возвращает прежнее
		const changed = { ...theirs, 'wallets/main': 'y' };
		expect(mergeSecrets(secretsBaseOf({}, theirs), {}, changed, true).remote).toEqual(changed);
	});

	it('имя вида из чужих данных не достаётся прототипу', () => {
		const rebuilt = toBlock(toEntries(JSON.parse('{"__proto__":{"polluted":"y"}}')), 0);

		expect(({} as Record<string, unknown>).polluted).toBeUndefined();
		expect(Object.keys(rebuilt)).toContain('__proto__');
	});
});
