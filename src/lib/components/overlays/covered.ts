import { getContext, setContext } from 'svelte';

/*
 * Окно закрыто страницей, открытой поверх (настройки → профиль), но остаётся в стеке со своим состоянием.
 * ModalShell сообщает об этом содержимому: оно может обновить данные, когда окно снова показано.
 */
const KEY = Symbol('modal-covered');

export function provideCovered(isCovered: () => boolean) {
	setContext(KEY, isCovered);
}

/** Закрыто ли окно, в котором стоит компонент; вне окна всегда `false` */
export function useCovered(): () => boolean {
	return getContext<(() => boolean) | undefined>(KEY) ?? (() => false);
}
