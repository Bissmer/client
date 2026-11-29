import { describe, expect, it, vi } from 'vitest';
import type { GroupId } from '$lib/sync/groups';
import { actionsOf, planChoices } from './connectChoices';

// Настоящий Capacitor ругается на регистрацию плагинов вне приложения
vi.mock('@capacitor/core', async (original) => ({ ...(await original<object>()), registerPlugin: () => ({}) }));

const contents = (entries: [GroupId, number?][]) => new Map<GroupId, number | undefined>(entries.map(([id, count]) => [id, count]));
const local = contents([['app'], ['remarks', 2], ['seen', 5], ['stats']]);
const server = contents([['remarks', 1], ['hidden', 3], ['stats']]);
const valuesOf = (plan: ReturnType<typeof planChoices>) => Object.fromEntries(plan.rows.map((row) => [row.id, row.options.map((o) => o.value)]));

describe('выбор по группам при подключении', () => {
	it('предлагает только то, что имеет смысл для группы', () => {
		const plan = planChoices(local, server, false);

		expect(valuesOf(plan)).toEqual({
			app: ['local', 'off'],
			remarks: ['merge', 'server', 'local', 'off'],
			hidden: ['server', 'off'],
			seen: ['local', 'off'],
			stats: ['merge', 'off']
		});
		expect(plan.choices).toMatchObject({ app: 'local', remarks: 'merge', hidden: 'server', seen: 'local', stats: 'merge' });
		expect(plan.rows.find((row) => row.id === 'remarks')!.detail).toBe('Здесь 2 заметки, на сервере 1 заметка');
		expect(plan.rows.find((row) => row.id === 'app')!.detail).toBe('Есть только здесь');
	});

	it('пустые с обеих сторон не спрашивает, но синхронизирует', () => {
		const plan = planChoices(local, server, false);

		expect(plan.quiet).toEqual(['themes', 'filters', 'proxies', 'sources']);
		expect(actionsOf(plan.choices)).toMatchObject({ themes: 'local', sources: 'local' });
	});

	it('после другого аккаунта берёт с сервера там, где это возможно', () => {
		const plan = planChoices(local, server, true);

		expect(plan.choices).toMatchObject({ remarks: 'server', hidden: 'server', seen: 'local', stats: 'merge' });
	});

	it('выключенную группу в действия не берёт', () => {
		expect(actionsOf({ remarks: 'off', seen: 'merge' })).toEqual({ seen: 'merge' });
	});
});
