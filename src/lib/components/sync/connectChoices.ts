/*
 * Выбор по группам в окне подключения: что сказать о каждой и что с ней можно сделать
 */
import type { GroupAction } from '$lib/sync/cycle';
import { GROUP_IDS, type GroupId } from '$lib/sync/groups';
import { amount } from './describe';

export type Choice = GroupAction | 'off';

export interface ChoiceRow {
	id: GroupId;
	detail: string;
	options: { value: Choice; title: string }[];
}

/** Группы, в которых что-то есть, и сколько (`contentsOf`) */
type Contents = Map<GroupId, number | undefined>;

/** Что лежит здесь и на сервере. У настроек и статистики считать нечего: сказано только, где они есть */
function compare(id: GroupId, local: Contents, server: Contents) {
	const [mine, theirs] = [local.get(id), server.get(id)];
	if (mine !== undefined || theirs !== undefined) {
		return `Здесь ${local.has(id) ? amount(id, mine) : 'пусто'}, на сервере ${server.has(id) ? amount(id, theirs) : 'пусто'}`;
	}
	return local.has(id) && server.has(id) ? 'Есть и здесь, и на сервере' : local.has(id) ? 'Есть только здесь' : 'Есть только на сервере';
}

function optionsFor(id: GroupId, here: boolean, there: boolean): ChoiceRow['options'] {
	const off = { value: 'off' as const, title: 'Не синхронизировать' };
	if (!there) return [{ value: 'local', title: 'Синхронизировать' }, off];
	// Статистика складывается по устройствам: брать с сервера или оставлять свою нечего
	if (id === 'stats') return [{ value: 'merge', title: 'Синхронизировать' }, off];
	if (!here) return [{ value: 'server', title: 'Взять с сервера' }, off];
	return [{ value: 'merge', title: 'Объединить' }, { value: 'server', title: 'Взять с сервера' }, { value: 'local', title: 'Оставить моё' }, off];
}

/**
 * `quiet` — группы, где пусто и здесь, и на сервере: спрашивать о них нечего, они синхронизируются. `otherAccount` —
 * раньше здесь был другой аккаунт: тогда по умолчанию берётся с сервера, чтобы чужое не уехало в этот
 */
export function planChoices(local: Contents, server: Contents, otherAccount: boolean) {
	const quiet = GROUP_IDS.filter((id) => !local.has(id) && !server.has(id));
	const choices: Partial<Record<GroupId, Choice>> = Object.fromEntries(quiet.map((id) => [id, 'local']));
	const rows = GROUP_IDS.filter((id) => !quiet.includes(id)).map((id): ChoiceRow => {
		const options = optionsFor(id, local.has(id), server.has(id));
		choices[id] = otherAccount && options.some((o) => o.value === 'server') ? 'server' : options[0].value;
		return { id, detail: compare(id, local, server), options };
	});
	return { rows, quiet, choices };
}

/** Что делать с каждой группой, которую решили синхронизировать */
export const actionsOf = (choices: Partial<Record<GroupId, Choice>>) =>
	Object.fromEntries(Object.entries(choices).filter(([, choice]) => choice !== 'off')) as Partial<Record<GroupId, GroupAction>>;
