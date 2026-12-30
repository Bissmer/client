import type { dtfApiProvider } from '$lib/api/providers/dtf';

/*
 * Провайдер витрины: подменяет DTF в фасаде, когда клиент собран с VITE_SHOWCASE=1. Отвечает вымышленными данными
 * из data.ts и никуда не ходит. Витрину смотрят без входа, поэтому методов аккаунта здесь нет. Чего здесь нет,
 * отвечает ошибкой: страница покажет её, как показала бы сбой сети.
 *
 * Фасад импортирует модуль всегда, поэтому побочных эффектов здесь нет (данные лениво, `@__PURE__`): см. docs/architecture/showcase.md
 */
const data = () => import('./data');
const page = <T>(items: T[]) => ({ items });
const nothing = () => () => {};

const methods: Partial<typeof dtfApiProvider> = {
	getPosts: async () => page((await data()).posts()),
	getPost: async (id: number) => {
		const post = (await data()).posts().find((each) => each.id === id);
		if (!post) throw new Error('Пост не найден');
		return post;
	},
	getComments: async (postId: number) => page(postId === -1 ? (await data()).comments() : []),
	getProfile: async (id: number) => {
		const user = Object.values((await data()).people).find((each) => each.id === Number(id));
		if (!user) throw new Error('Профиль не найден');
		return { ...user, sourceId: 'dtf' };
	},
	getBadges: async () => [],
	getReactionCatalog: async () => [],
	getNotifications: async () => [],
	getNotificationsUnreadCount: async () => 0,
	getMessengerChannels: async () => [],
	getMessengerChannel: async () => null,
	getMessengerMessages: async () => [],
	getMessengerCounter: async () => 0,
	getRecommendations: async () => page([]),
	getReposts: async () => [],
	getEditorialNews: async () => page([]),
	getTopBlogs: async () => [],
	getPopularComments: async () => [],
	getLiveComments: async () => [],
	getDonationAccount: async () => null,
	subscribeComments: nothing,
	subscribeLiveComments: nothing,
	subscribeNotifications: nothing,
	subscribeMessenger: nothing,
	restoreSession: async () => false
};

export const showcaseProvider = /* @__PURE__ */ new Proxy({ name: 'Витрина' } as unknown as typeof dtfApiProvider, {
	get(target, key) {
		if (key in target) return target[key as keyof typeof target];
		// then: иначе объект приняли бы за промис
		if (typeof key !== 'string' || key === 'then') return undefined;
		return methods[key as keyof typeof methods] ?? (() => Promise.reject(new Error(`В витрине нет «${key}»`)));
	}
});
