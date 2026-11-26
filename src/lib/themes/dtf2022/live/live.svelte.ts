import type { Comment } from '$lib/api/types';
import { isUserHidden, matchCommentFilter } from '$lib/storage/filter.svelte';
import { isSubsiteMuted } from '../actions.svelte';
import { applyEvents, isVisible, visibleItems, type LiveContent, type LiveEvent, type LiveFilter, type LiveItem } from './liveModel';
import { connectLive } from './source';

let items = $state.raw<LiveItem[]>([]);

/** Поток карточек Live. Источник данных (live/source.ts) зовёт `push`, колонка читает `visible` */
export const liveFeed = {
	/** Карточки по порядку прихода */
	get items() {
		return items;
	},
	/** Что показать: новые сверху, без скрытых и заглушённых авторов и без того, что ловят фильтры комментариев */
	visible(content: LiveContent): LiveItem[] {
		return visibleItems(items, content).filter(
			(item) => !isUserHidden(item.user.id) && !isSubsiteMuted(item.user.id) && !matchCommentFilter({ sourceId: 'dtf', author: item.user, content: item.text } as Comment)
		);
	},
	/**
	 * Новая пачка событий. Вебсокет передаёт `filter` (подписки и игнор пользователя),
	 * тогда лишние события отбрасываются здесь; без фильтра пропускаются все.
	 */
	push(events: LiveEvent[], filter?: LiveFilter) {
		items = applyEvents(items, filter ? events.filter((e) => isVisible(e, filter)) : events);
	},
	/** Плашку-уведомление открыли: убираем её из потока. Вебсокет здесь же помечает уведомление прочитанным (`POST /notifications/mark-as-read`) */
	dismiss(hash: string) {
		items = items.filter((i) => i.hash !== hash);
	},
	/** Подключает поток на время жизни колонки; возвращает отключение, которое заодно очищает поток. Звать из `$effect` через `untrack` */
	connect(): () => void {
		const stop = connectLive(
			(events) => this.push(events),
			() => new Set(items.map((item) => item.hash))
		);
		return () => {
			stop();
			items = [];
		};
	}
};
