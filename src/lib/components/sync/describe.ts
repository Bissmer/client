/*
 * Как показать группу: значок и что сказать о ней одной строкой — сколько в ней записей на этом устройстве, в файле
 * или на сервере. Какие ключи и записи в неё входят, описано в `sync/groups.ts`.
 */
import { backupGroups } from '$lib/sync/backup';
import { GROUP_IDS, type GroupId } from '$lib/sync/groups';
import { readSnapshot, type Snapshot } from '$lib/sync/snapshot';

type Nouns = [one: string, few: string, many: string];

/** `icon` — имя значка `SettingsIcon`. `nouns` — в чём считать; `hint` — что входит в группу, где считать нечего */
export const GROUP_VIEW: Record<GroupId, { icon: string; nouns?: Nouns; hint?: string }> = {
	app: { icon: 'app', hint: 'Лента, реакции, закрепы' },
	themes: { icon: 'themes', nouns: ['тема', 'темы', 'тем'] },
	filters: { icon: 'filters', nouns: ['правило', 'правила', 'правил'] },
	proxies: { icon: 'network', nouns: ['прокси', 'прокси', 'прокси'] },
	remarks: { icon: 'editor', nouns: ['заметка', 'заметки', 'заметок'] },
	hidden: { icon: 'ignored', nouns: ['пост', 'поста', 'постов'] },
	seen: { icon: 'seen', nouns: ['пост', 'поста', 'постов'] },
	stats: { icon: 'stats', hint: 'Время и счётчики' },
	sources: { icon: 'sources', nouns: ['источник', 'источника', 'источников'] }
};

const rules = new Intl.PluralRules('ru-RU');
export const plural = (n: number, [one, few, many]: Nouns) =>
	`${n.toLocaleString('ru-RU')} ${rules.select(n) === 'one' ? one : rules.select(n) === 'few' ? few : many}`;

/** Группы, в которых что-то есть, и сколько: `undefined` — есть, но не в штуках */
export function contentsOf(snapshot: Snapshot): Map<GroupId, number | undefined> {
	return new Map(
		backupGroups({ snapshot })
			.filter((group) => group.count !== 0)
			.map((group) => [group.id, group.count])
	);
}

export function amount(id: GroupId, count: number | undefined): string {
	if (count === 0) return 'пусто';
	const { nouns, hint } = GROUP_VIEW[id];
	return nouns && count !== undefined ? plural(count, nouns) : (hint ?? 'есть');
}

/** Плитки выбора: все группы с тем, что в них сейчас на этом устройстве */
export function localTiles(): { id: GroupId; detail: string }[] {
	const contents = contentsOf(readSnapshot(GROUP_IDS));
	return GROUP_IDS.map((id) => ({ id, detail: GROUP_VIEW[id].hint ?? (contents.has(id) ? amount(id, contents.get(id)) : 'Пока пусто') }));
}
