/*
 * Приняли ли предупреждение о том, что визуальный редактор экспериментальный. Показывается перед первым входом
 * на каждом устройстве, поэтому флаг не синхронизируется.
 */
import { persistedState } from '$lib/storage/persisted.svelte';

const store = persistedState('redtf:data:blueprint-notice', { accepted: false });

export const blueprintConsent = {
	get accepted() {
		return store.value.accepted;
	},
	accept: () => store.patch({ accepted: true })
};
