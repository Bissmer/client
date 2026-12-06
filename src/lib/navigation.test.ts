import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const mockPageState: { overlays: any[] } = { overlays: [] };
vi.mock('$app/state', () => ({
	page: {
		get state() {
			return mockPageState;
		},
		route: { id: '/' },
		params: {},
		url: new URL('http://localhost/')
	}
}));

vi.mock('$app/navigation', () => ({
	goto: vi.fn().mockResolvedValue(undefined)
}));

import { goto } from '$app/navigation';
import { page } from '$app/state';
import { getPostPath, getPostShareUrl, getProfileDetailsPath, getSettingsPath, getSidebarActive, pushSubstate, popSubstate, closeOverlay, resetSubstates, clearSubstates, openOverlay, openPost, openSearch, openDtfUrl, openDtfLink, openLightbox, takeLightboxOrigins, overlayReuser, isOnTop, layerHiding, coldLayers, UNDER_BUDGET } from './navigation';
import { settings } from './storage/settings.svelte';
import { embedToPost } from './api/embed';
import { clearPostCache, peekPost } from './postCache';
import fs from 'node:fs';
import path from 'node:path';

describe('navigation', () => {
	it('getPostPath строит правильные адреса для постов и комментариев', () => {
		expect(getPostPath({ id: 123, sourceId: 'dtf' })).toBe('/post/123');
		expect(getPostPath({ id: 123, sourceId: 'dtf' }, 456)).toBe('/post/123?comment=456');
		expect(getPostPath({ id: 123, sourceId: 'dtf' }, 'comments')).toBe('/post/123#comments');
		expect(getPostPath({ id: 123, sourceId: 'dtf' }, 'sobytiya')).toBe('/post/123#sobytiya');
		expect(getPostPath({ id: 123, sourceId: 'sourceX' })).toBe('/post/123?source=sourceX');
		expect(getPostPath({ id: 123, sourceId: 'sourceX' }, 456)).toBe('/post/123?source=sourceX&comment=456');
		expect(getPostPath({ id: 123, sourceId: 'sourceX' }, 'comments')).toBe('/post/123?source=sourceX#comments');
		expect(getPostPath({ id: 123, sourceId: 'sourceX' }, 'sobytiya')).toBe('/post/123?source=sourceX#sobytiya');
	});

	it('getPostShareUrl строит адрес через сервис превью или напрямую в зависимости от настроек, сервиса и источника', () => {
		const shareService = 'https://share.example.com';
		expect(getPostShareUrl({ id: 123, sourceId: 'dtf' }, undefined, undefined, shareService)).toBe('https://share.example.com/post/123');
		expect(getPostShareUrl({ id: 123, sourceId: 'dtf' }, 456, undefined, shareService)).toBe('https://share.example.com/post/123?comment=456');

		// Без адреса сервиса превью -> прямой адрес клиента
		expect(getPostShareUrl({ id: 123, sourceId: 'dtf' }, undefined, 'https://redtf.org', '')).toBe('https://redtf.org/post/123');

		// Для сторонних источников -> прямой адрес клиента
		expect(getPostShareUrl({ id: 123, sourceId: 'sourceX' }, undefined, 'https://redtf.org', shareService)).toBe('https://redtf.org/post/123?source=sourceX');

		// При отключённой настройке useSharePreview -> прямой адрес клиента
		settings.patch({ useSharePreview: false });
		try {
			expect(getPostShareUrl({ id: 123, sourceId: 'dtf' }, undefined, 'https://redtf.org', shareService)).toBe('https://redtf.org/post/123');
		} finally {
			settings.patch({ useSharePreview: true });
		}
	});

	it('getProfileDetailsPath строит адреса «Подробнее» как у DTF', () => {
		expect(getProfileDetailsPath(120658)).toBe('/u/120658/details');
		expect(getProfileDetailsPath(120658, 'subscribers')).toBe('/u/120658/details/subscribers');
		expect(getProfileDetailsPath('some name', 'subscriptions')).toBe('/u/some%20name/details/subscriptions');
	});

	it('getSettingsPath строит правильные адреса для настроек', () => {
		expect(getSettingsPath()).toBe('/settings');
		expect(getSettingsPath('about')).toBe('/settings?page=about');
		expect(getSettingsPath('help')).toBe('/settings?page=help');
		expect(getSettingsPath('about', 'documents')).toBe('/settings?page=about&section=documents');
	});

	it('SidebarLeft в dtf2022 содержит рабочие ссылки на «О приложении» и окно поддержки', () => {
		const filePath = path.resolve(__dirname, 'themes/dtf2022/SidebarLeft.svelte');
		const content = fs.readFileSync(filePath, 'utf-8');

		expect(content).toContain('?page=about');
		expect(content).toContain('https://github.com/re-dtf/client/releases/latest');
		expect(content).toContain('Скачать приложение');
		expect(content).toContain("resolve('/support')");
		expect(content).toContain('?page=about&section=documents');
		expect(content).toContain("openSettings(e, 'about')");
		expect(content).toContain('onclick={openSupport}');
		expect(content).toContain("openSettings(e, 'about', 'documents')");
	});

	it('SidebarLeft в redtf содержит рабочие ссылки на «О приложении» и окно поддержки', () => {
		const filePath = path.resolve(__dirname, 'themes/redtf/SidebarLeft.svelte');
		const content = fs.readFileSync(filePath, 'utf-8');

		expect(content).toContain('?page=about');
		expect(content).toContain('https://github.com/re-dtf/client/releases/latest');
		expect(content).toContain('Скачать приложение');
		expect(content).toContain("resolve('/support')");
		expect(content).toContain('?page=about&section=documents');
		expect(content).toContain("openSettings(e, 'about')");
		expect(content).toContain('onclick={openSupport}');
		expect(content).toContain("openSettings(e, 'about', 'documents')");
	});

	describe('substate navigation', () => {
		const listeners = new Map<string, Function[]>();
		let backCount = 0;
		let goDeltas: number[] = [];

		beforeEach(() => {
			clearSubstates();
			backCount = 0;
			goDeltas = [];

			vi.stubGlobal('window', {
				addEventListener: (event: string, fn: Function) => {
					const list = listeners.get(event) ?? [];
					list.push(fn);
					listeners.set(event, list);
				},
				location: { href: 'http://localhost/settings' }
			});

			vi.stubGlobal('history', {
				back: () => {
					backCount++;
					const popList = listeners.get('popstate') ?? [];
					for (const fn of popList) fn();
				},
				go: (delta: number) => {
					goDeltas.push(delta);
					const popList = listeners.get('popstate') ?? [];
					for (const fn of popList) fn();
				}
			});

			// Setup an active overlay in page.state
			mockPageState.overlays = [
				{ id: 'settings-overlay-1', type: 'settings', presentation: 'modal' }
			];
		});

		afterEach(() => {
			vi.unstubAllGlobals();
		});

		it('pushSubstate регистрирует шаг, popSubstate откатывает историю и вызывает callback', () => {
			let called = false;
			pushSubstate(() => {
				called = true;
			});

			expect(popSubstate()).toBe(true);
			expect(backCount).toBe(1);
			expect(called).toBe(true);
		});

		// SvelteKit на popstate ещё держит прежний стек оверлеев и обновляет его уже после слушателей
		const popstate = (href: string, overlays: any[]) => {
			window.location.href = href;
			const before = mockPageState.overlays;
			mockPageState.overlays = overlays;
			for (const listener of listeners.get('popstate') ?? []) listener();
			mockPageState.overlays = before;
		};

		it('возврат из профиля к настройкам не закрывает их вложенный шаг', () => {
			const onBack = vi.fn();
			const settings = mockPageState.overlays;
			const profile = { id: 'profile-1', type: 'profile', presentation: 'page' };
			pushSubstate(onBack);

			// «Назад» с профиля на запись настроек: стек ещё [настройки, профиль]
			popstate('http://localhost/settings', [...settings, profile]);
			mockPageState.overlays = settings;

			expect(onBack).not.toHaveBeenCalled();
			expect(popSubstate()).toBe(true);
			expect(onBack).toHaveBeenCalledTimes(1);
		});

		it('переход «Вперёд» на профиль не считается возвратом из вложенного шага', () => {
			const onBack = vi.fn();
			pushSubstate(onBack);

			// «Вперёд» к профилю: стек ещё [настройки], но адрес уже другой
			popstate('http://localhost/u/42', mockPageState.overlays);

			expect(onBack).not.toHaveBeenCalled();
		});

		it('вложенный шаг сбрасывается, когда его оверлей закрыт снаружи', () => {
			const onBack = vi.fn();
			pushSubstate(onBack);

			popstate('http://localhost/settings', [{ id: 'post-1', type: 'post', presentation: 'page' }]);

			expect(popSubstate()).toBe(false);
			expect(onBack).not.toHaveBeenCalled();
		});

		it('popSubstate возвращает false, если шагов нет', () => {
			expect(popSubstate()).toBe(false);
			expect(backCount).toBe(0);
		});

		it('closeOverlay при активных вложенных шагах откатывает историю на глубину + 1', () => {
			pushSubstate(() => {});
			pushSubstate(() => {});

			closeOverlay();

			expect(goDeltas).toEqual([-3]);
		});

		it('closeOverlay при отсутствии вложенных шагов делает обычный history.back()', () => {
			closeOverlay();

			expect(backCount).toBe(1);
			expect(goDeltas.length).toBe(0);
		});

		it('resetSubstates откатывает вложенные шаги до корня оверлея', () => {
			pushSubstate(() => {});
			pushSubstate(() => {});

			resetSubstates();

			expect(goDeltas).toEqual([-2]);
		});
	});

	describe('openDtfUrl и openDtfLink', () => {
		beforeEach(() => {
			vi.clearAllMocks();
			mockPageState.overlays = [];
		});

		it('сохраняет ленту открытия поста в состоянии оверлея', () => {
			class FeedLink {
				closest() {
					return { dataset: { seenFeed: 'recommendations' } };
				}
			}
			vi.stubGlobal('Element', FeedLink);
			try {
				const event = { button: 0, currentTarget: new FeedLink(), preventDefault: vi.fn() } as unknown as MouseEvent;
				openPost(event, { id: 123, sourceId: 'dtf' }, { toComments: true });
				openDtfLink(event, 'https://dtf.ru/games/123');
				for (const url of ['/post/123#comments', '/post/123']) {
					expect(goto).toHaveBeenCalledWith(url, expect.objectContaining({
						state: { overlays: [expect.objectContaining({ data: expect.objectContaining({ seenFeed: 'recommendations' }) })] }
					}));
				}
			} finally {
				vi.unstubAllGlobals();
			}
		});

		it('openDtfUrl открывает оверлей для ссылок на посты, профили и теги', () => {
			expect(openDtfUrl('https://dtf.ru/games/5394366-remejk')).toBe(true);
			expect(goto).toHaveBeenCalledWith(
				'/post/5394366',
				expect.objectContaining({
					shallow: true,
					state: expect.objectContaining({
						overlays: expect.arrayContaining([
							expect.objectContaining({
								type: 'post',
								data: expect.objectContaining({ postId: 5394366 })
							})
						])
					})
				})
			);

			expect(openDtfUrl('https://dtf.ru/u/120658-dzhamil')).toBe(true);
			expect(openDtfUrl('https://dtf.ru/tag/xbox')).toBe(true);
			expect(openDtfUrl('https://dtf.ru/notifications')).toBe(true);
		});

		it('открывает короткое имя профиля оверлеем без ожидания API', () => {
			const event = { button: 0, preventDefault: vi.fn() } as unknown as MouseEvent;
			expect(openDtfLink(event, 'https://dtf.ru/donatovnet')).toBe(true);
			expect(event.preventDefault).toHaveBeenCalled();
			expect(goto).toHaveBeenCalledWith('/u/donatovnet', expect.objectContaining({
				shallow: true,
				state: { overlays: [expect.objectContaining({ type: 'profile', data: { profileId: 'donatovnet' } })] }
			}));
		});

		it('открывает короткое имя в новой вкладке для Ctrl и средней кнопки', () => {
			const open = vi.fn();
			vi.stubGlobal('window', { open });
			try {
				for (const options of [{ button: 0, ctrlKey: true }, { button: 1 }]) {
					const event = { ...options, preventDefault: vi.fn() } as unknown as MouseEvent;
					expect(openDtfLink(event, 'https://dtf.ru/donatovnet')).toBe(true);
					expect(event.preventDefault).toHaveBeenCalled();
				}
				expect(open).toHaveBeenCalledTimes(2);
				expect(open).toHaveBeenCalledWith('/u/donatovnet', '_blank');
				expect(goto).not.toHaveBeenCalled();
			} finally {
				vi.unstubAllGlobals();
			}
		});

		it('не открывает ссылку повторно при всплытии уже обработанного клика', () => {
			const event = { defaultPrevented: true, button: 0, preventDefault: vi.fn() } as unknown as MouseEvent;
			expect(openDtfLink(event, '/u/donatovnet')).toBe(false);
			expect(goto).not.toHaveBeenCalled();
		});

		it('openDtfUrl возвращает false для неподдерживаемых адресов', () => {
			expect(openDtfUrl('https://dtf.ru/rules')).toBe(false);
			expect(openDtfUrl('https://example.com/test')).toBe(false);
		});

		it('openDtfLink отменяет стандартный клик и вызывает открытие', () => {
			const preventDefault = vi.fn();
			const event = {
				button: 0,
				ctrlKey: false,
				metaKey: false,
				shiftKey: false,
				preventDefault
			} as unknown as MouseEvent;

			expect(openDtfLink(event, 'https://dtf.ru/post/5394366')).toBe(true);
			expect(preventDefault).toHaveBeenCalled();
		});

		it('openDtfLink при клике с новой вкладкой открывает window.open', () => {
			const preventDefault = vi.fn();
			const openMock = vi.fn();
			vi.stubGlobal('window', { open: openMock });

			const event = {
				button: 1, // средняя кнопка мыши
				ctrlKey: false,
				metaKey: false,
				shiftKey: false,
				preventDefault
			} as unknown as MouseEvent;

			expect(openDtfLink(event, 'https://dtf.ru/post/5394366')).toBe(true);
			expect(preventDefault).toHaveBeenCalled();
			expect(openMock).toHaveBeenCalledWith('/post/5394366', '_blank');
			vi.unstubAllGlobals();
		});

		it('openPost не кладёт карточку репоста (embedToPost) в кэш полных постов', () => {
			clearPostCache();
			const embed = embedToPost({ original_id: 5404140, title: 'Оригинал', blocks: [{ type: 'text', cover: true, data: { text: 'превью' } }] });
			const event = { button: 0, preventDefault: vi.fn() } as unknown as MouseEvent;

			openPost(event, embed);

			expect(peekPost(5404140)).toBeUndefined();
		});

		it('closeOverlay очищает невостребованные lightboxOrigins', async () => {
			vi.stubGlobal('location', { href: 'http://localhost/' });
			vi.stubGlobal('window', {});
			vi.stubGlobal('history', { back: vi.fn(), go: vi.fn() });
			try {
				const img = { isConnected: true } as unknown as HTMLImageElement;
				await openLightbox([{ uuid: 'u1', width: 100, height: 100 }], 0, img);
				closeOverlay();
				expect(takeLightboxOrigins()).toBeUndefined();
			} finally {
				vi.unstubAllGlobals();
			}
		});

		it('openLightbox хранит список миниатюр галереи и отбрасывает отсоединённые узлы', async () => {
			vi.stubGlobal('location', { href: 'http://localhost/' });
			vi.stubGlobal('window', {});
			try {
				const a = { isConnected: true } as unknown as HTMLImageElement;
				const detached = { isConnected: false } as unknown as HTMLImageElement;
				const b = { isConnected: true } as unknown as HTMLImageElement;
				await openLightbox(
					[
						{ uuid: 'u1', width: 100, height: 100 },
						{ uuid: 'u2', width: 100, height: 100 },
						{ uuid: 'u3', width: 100, height: 100 }
					],
					1,
					[a, detached, b]
				);
				expect(takeLightboxOrigins()).toEqual([a, undefined, b]);
				expect(takeLightboxOrigins()).toBeUndefined();
			} finally {
				vi.unstubAllGlobals();
			}
		});
	});

	it('overlayReuser возвращает прежние объекты слоёв, пришедших из истории копией', () => {
		const reuse = overlayReuser();
		const profile = { type: 'profile', id: 'p1', presentation: 'page', data: { profileId: 1 } } as App.OverlayState;
		const post = { type: 'post', id: 'x1', presentation: 'page', data: { postId: 2, sourceId: 'dtf' } } as App.OverlayState;
		reuse([profile, post]);
		const [back] = reuse([structuredClone(profile)]);
		expect(back).toBe(profile);
		const changed = { ...profile, data: { profileId: 3 } } as App.OverlayState;
		expect(reuse([changed])[0]).toBe(changed);
	});

	it('openSearch на маршруте /search с пустым стеком оверлеев заменяет URL без дублирующего оверлея', () => {
		vi.clearAllMocks();
		mockPageState.overlays = [];
		const prevRouteId = page.route.id;
		(page.route as { id: string | null }).id = '/search';
		try {
			openSearch('новый запрос');
			expect(goto).toHaveBeenCalledTimes(1);
			expect(goto).toHaveBeenCalledWith(
				'/search?q=%D0%BD%D0%BE%D0%B2%D1%8B%D0%B9%20%D0%B7%D0%B0%D0%BF%D1%80%D0%BE%D1%81',
				{
					shallow: true,
					replace: true,
					state: mockPageState
				}
			);
		} finally {
			(page.route as { id: string | null }).id = prevRouteId;
		}
	});

	it('openOverlay не плодит подряд одинаковые слои notifications и account', () => {
		for (const type of ['notifications', 'account'] as const) {
			vi.clearAllMocks();
			mockPageState.overlays = [{ id: `${type}-1`, type, presentation: 'page' }];
			openOverlay({ type });
			expect(goto).not.toHaveBeenCalled();

			mockPageState.overlays = [];
			const prevRouteId = page.route.id;
			(page.route as { id: string | null }).id = `/${type}`;
			try {
				openOverlay({ type });
				expect(goto).not.toHaveBeenCalled();
			} finally {
				(page.route as { id: string | null }).id = prevRouteId;
			}
		}
	});

	it('isOnTop(feed): лента сверху, пока над ней нет страниц (окна её не закрывают)', () => {
		mockPageState.overlays = [];
		expect(isOnTop('feed')).toBe(true);
		mockPageState.overlays = [{ id: 'm1', type: 'settings', presentation: 'modal', data: {} }];
		expect(isOnTop('feed')).toBe(true);
		mockPageState.overlays = [{ id: 'n1', type: 'notifications', presentation: 'page' }];
		expect(isOnTop('feed')).toBe(false);
		mockPageState.overlays = [];
	});

	it('layerHiding: лента и разделы панели хранят раскладку на любой глубине, прочие страницы — в пределах бюджета', () => {
		for (const type of ['feed', 'notifications', 'account', 'messages'] as const) expect(layerHiding(type, 20)).toBe('under');
		expect(layerHiding('post', 1)).toBe('under');
		expect(layerHiding('profile', UNDER_BUDGET)).toBe('under');
		expect(layerHiding('profile', UNDER_BUDGET + 1)).toBe('deep');
	});

	it('coldLayers: слой холоден с ухода в deep до показа, закрытый выбывает', () => {
		let cold = coldLayers(new Set(), [['__feed__', 'under'], ['a', 'deep'], ['b', 'under'], ['c', undefined]]);
		expect([...cold]).toEqual(['a']);
		// a снова прямо под верхней (under), но раскладки у него по-прежнему нет
		cold = coldLayers(cold, [['__feed__', 'under'], ['a', 'under'], ['b', undefined]]);
		expect([...cold]).toEqual(['a']);
		// показан — согрелся; закрыт — выбыл
		expect([...coldLayers(cold, [['__feed__', 'under'], ['a', undefined]])]).toEqual([]);
		expect([...coldLayers(cold, [['__feed__', undefined]])]).toEqual([]);
	});

	it('getSidebarActive определяет ленту, подсайт, их сохранение под постом и сброс на других экранах', () => {
		const prevRouteId = page.route.id;
		const prevParams = { ...page.params };
		try {
			// На главной без оверлеев — активна лента
			mockPageState.overlays = [];
			(page.route as { id: string | null }).id = '/';
			expect(getSidebarActive()).toEqual({ feed: 'popular' });

			// Пост и модалка поверх главной — лента остаётся активной
			mockPageState.overlays = [
				{ id: 'p1', type: 'post', presentation: 'page', data: { postId: 1, sourceId: 'dtf' } },
				{ id: 's1', type: 'settings', presentation: 'modal', data: {} }
			];
			expect(getSidebarActive()).toEqual({ feed: 'popular' });

			// Профиль/подсайт и пост поверх него — активен профиль
			mockPageState.overlays = [
				{ id: 'u1', type: 'profile', presentation: 'page', data: { profileId: 64953 } },
				{ id: 'p2', type: 'post', presentation: 'page', data: { postId: 2, sourceId: 'dtf' } }
			];
			expect(getSidebarActive()).toEqual({ profileId: '64953' });

			// Другой экран (поиск, тег, уведомления) — выделение снято
			mockPageState.overlays = [{ id: 'sr1', type: 'search', presentation: 'page', data: { query: 'test' } }];
			expect(getSidebarActive()).toEqual({});

			// Прямая страница профиля и пост поверх неё
			mockPageState.overlays = [{ id: 'p3', type: 'post', presentation: 'page', data: { postId: 3, sourceId: 'dtf' } }];
			(page.route as { id: string | null }).id = '/u/[id]';
			(page.params as Record<string, string>).id = '64957';
			expect(getSidebarActive()).toEqual({ profileId: '64957' });

			// Прямая страница поста — выделение снято
			mockPageState.overlays = [];
			(page.route as { id: string | null }).id = '/post/[id]';
			expect(getSidebarActive()).toEqual({});
		} finally {
			mockPageState.overlays = [];
			(page.route as { id: string | null }).id = prevRouteId;
			page.params = prevParams;
		}
	});
});
