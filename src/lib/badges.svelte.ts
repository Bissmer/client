import { api } from '$lib/api/index.svelte';

// Каталог бейджей DTF: id → картинка. Грузится один раз и только когда нужны свои бейджи
let urls = $state.raw<Record<string, string>>({});
let plusSample = $state<string>();
let requested = false;

export const badges = {
	/** Картинка бейджа; пока каталог не загружен (или id в нём нет) — undefined, и показывается значок по умолчанию */
	urlOf(id: string): string | undefined {
		return urls[id];
	},

	/** Какой-нибудь бейдж Плюса из каталога: для образца в визуальном редакторе настроек */
	get plusSample(): string | undefined {
		return plusSample;
	},

	async load() {
		if (requested) return;
		requested = true;
		try {
			const list = await api.getBadges();
			urls = Object.fromEntries(list.map((badge) => [badge.id, badge.url]));
			plusSample = list.find((badge) => badge.type === 'plus')?.id;
		} catch {
			// без каталога остаётся классический значок; повторим при следующем запуске
		}
	}
};
