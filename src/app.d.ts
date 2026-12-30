// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces
import type { SeenFeed } from '$lib/storage/settings.svelte';

declare global {
	namespace App {
		// interface Error {}
		// interface Locals {}
		interface PageData {
			/** Окно, которое маршрут по прямой ссылке открывает поверх ленты */
			linkedModal?: OverlayData;
		}

		/**
		 * Оверлей поверх ленты. Что открыть и с какими данными. Новый тип оверлея описывается здесь,
		 * в src/lib/navigation.ts (адрес и способ показа) и в src/routes/+layout.svelte (компонент).
		 */
		type OverlayData =
			| { type: 'post'; data: { postId: number; sourceId: string; commentId?: number; focusNonce?: number; toComments?: boolean; anchor?: string; seenFeed?: SeenFeed } }
			| { type: 'profile'; data: { profileId: number | string } }
			| { type: 'profileDetails'; data: { profileId: number | string; page?: 'subscribers' | 'subscriptions' } }
			| { type: 'settings'; data?: { page?: string; section?: string; solo?: boolean } }
			| { type: 'notifications' }
			| { type: 'messages'; data?: { channelId?: string } }
			| { type: 'tag'; data: { tag: string } }
			| { type: 'reposts'; data: { postId: number } }
			| { type: 'search'; data: { query: string } }
			| { type: 'drafts' }
			| { type: 'top' }
			| { type: 'bookmarks' }
			| { type: 'account' }
			| { type: 'login' }
			| { type: 'support' }
			| { type: 'editor'; data?: { postId?: number | null; repostId?: number; subsiteId?: number } }
			| { type: 'lightbox'; data: { images: { uuid: string; width: number; height: number; type?: string; video?: boolean; gif?: boolean; caption?: string }[]; index: number } };

		/** Оверлей в стеке: то, что открыли, плюс служебные поля */
		type OverlayState = OverlayData & {
			id: string;
			/** page — вместо страницы, лента под ним скрыта; modal — окно поверх; fullscreen — рисует себя сам на весь экран */
			presentation: 'page' | 'modal' | 'fullscreen';
		};

		interface PageState {
			overlays?: OverlayState[];
		}
		// interface Platform {}
	}
}

export {};
