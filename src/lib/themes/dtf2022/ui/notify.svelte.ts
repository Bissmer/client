import { haptics } from '$lib/haptics';

/**
 * Уведомления об успехе и ошибке — как $notify у DTF: плашка справа сверху, пропадает через 3 секунды.
 * `info` — сообщение, которого пользователь не ждал: без вибрации
 */
export type ToastType = 'success' | 'error' | 'info';

/** Кнопка в плашке, например «Отменить» */
export interface ToastAction {
	label: string;
	onclick: () => void;
}

export interface Toast {
	id: number;
	type: ToastType;
	message: string;
	actions: ToastAction[];
}

let nextId = 0;
let items = $state<Toast[]>([]);

export const toasts = {
	get items() {
		return items;
	},
	/** Новые сверху, как у оригинала */
	add(type: ToastType, message: string, ...actions: (ToastAction | undefined)[]) {
		if (type === 'error') haptics.error();
		else if (type === 'success') haptics.double();
		items = [{ id: nextId++, type, message, actions: actions.filter((action) => action !== undefined) }, ...items];
	},
	remove(id: number) {
		items = items.filter((toast) => toast.id !== id);
	}
};

export const notify = {
	success: (message: string, ...actions: (ToastAction | undefined)[]) => toasts.add('success', message, ...actions),
	error: (message: string) => toasts.add('error', message),
	info: (message: string, action?: ToastAction) => toasts.add('info', message, action)
};
