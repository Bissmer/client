import { persistedState } from '$lib/storage/persisted.svelte';
import { loadManifest } from './manifest-loader';
import { compareManifests, hasManifestChanges, sourceRegistry } from './registry.svelte';
import type { SourceManifest, SourceState } from './types';

/*
 * Подсказка об обновлениях источников. Манифест установленного источника сам не меняется, поэтому раз в сутки
 * клиент перечитывает его по тому же адресу и запоминает, что нашёл. Применяет обновление только пользователь.
 */

const CHECK_INTERVAL = 24 * 60 * 60 * 1000;

interface FoundUpdate {
	/** Адрес, по которому нашли: после переустановки с другого адреса находка не действует */
	url: string;
	manifest: SourceManifest;
}

const state = persistedState<{ checkedAt: number; found: Record<string, FoundUpdate> }>('redtf:cache:source-updates', {
	checkedAt: 0,
	found: {}
});

const differs = (from: SourceManifest, to: SourceManifest) => hasManifestChanges(compareManifests(from, to));

/** Отметку читают при каждой отрисовке: итог сравнения хранится, пока не сменится ни находка, ни установленный манифест */
const compared = new WeakMap<SourceManifest, { installed: SourceManifest; differs: boolean }>();

/** Сравнивается с установленным сейчас: после обновления любым путём отметка пропадает сама */
function pending(source: SourceState): string | undefined {
	const found = state.value.found[source.manifest.id];
	if (found?.url !== source.manifestUrl) return undefined;
	let memo = compared.get(found.manifest);
	if (memo?.installed !== source.manifest) {
		memo = { installed: source.manifest, differs: differs(source.manifest, found.manifest) };
		compared.set(found.manifest, memo);
	}
	return memo.differs ? found.manifest.version : undefined;
}

let checking = false;
let announce: ((sources: SourceState[]) => void) | undefined;

export const sourceUpdates = {
	pending,

	/** Как сообщить о новых находках, решает тема: проверку запускает корневой layout, плашку рисует она. Возвращает отписку */
	onFound(listener: (sources: SourceState[]) => void): () => void {
		announce = listener;
		return () => {
			if (announce === listener) announce = undefined;
		};
	},

	/** Сколько включённых источников ждут обновления */
	get count(): number {
		return sourceRegistry.activeSources.filter((source) => pending(source) !== undefined).length;
	},

	/** Ручная проверка показала, что обновлять нечего */
	forget(sourceId: string): void {
		const { [sourceId]: _, ...found } = state.value.found;
		state.patch({ found });
	},

	/**
	 * Перечитывает манифесты включённых источников, не чаще раза в сутки. Источники, об обновлении которых
	 * ещё не сообщали, отдаёт подписчику `onFound` и возвращает. Ошибки сети не показываются.
	 */
	async check(now = Date.now()): Promise<SourceState[]> {
		const sources = sourceRegistry.activeSources;
		if (checking || !sources.length || Math.abs(now - state.value.checkedAt) < CHECK_INTERVAL) return [];
		checking = true;
		try {
			const results = await Promise.allSettled(sources.map((s) => loadManifest(s.manifestUrl, s.isBuiltin)));
			// Не ответил никто (например, нет сети): проверим при следующем случае
			if (results.every((result) => result.status === 'rejected')) return [];

			const found = { ...state.value.found };
			const fresh: SourceState[] = [];
			results.forEach((result, i) => {
				const source = sources[i];
				const id = source.manifest.id;
				if (result.status !== 'fulfilled' || result.value.id !== id) return;
				const previous = found[id];
				if (!differs(source.manifest, result.value)) {
					delete found[id];
					return;
				}
				if (previous?.url !== source.manifestUrl || differs(previous.manifest, result.value)) fresh.push(source);
				found[id] = { url: source.manifestUrl, manifest: result.value };
			});
			state.value = { checkedAt: now, found };
			if (fresh.length) announce?.(fresh);
			return fresh;
		} finally {
			checking = false;
		}
	}
};
