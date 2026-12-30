import { describe, it, expect, vi } from 'vitest';
import { render } from 'svelte/server';
import SettingsScreen from './SettingsScreen.svelte';
import FilterSettings from './FilterSettings.svelte';
import IgnoredSettings from './IgnoredSettings.svelte';
import SupportersSettings from './SupportersSettings.svelte';
import DebugSettings from './DebugSettings.svelte';
import { authStorage } from '$lib/storage/auth.svelte';
import { activeTheme } from '$lib/themes/index.svelte';
import { activeThemeSettings } from '$lib/themes/settings.svelte';
import { resolveInitialNav } from './settingsConfig';

describe('SettingsScreen', () => {
	it('рендерит основные категории и пункты Уровня 1', () => {
		const { body } = render(SettingsScreen, {
			props: {
				onclose: () => {}
			}
		});

		// Заголовок окна
		expect(body).toContain('Настройки');

		// Основные категории первого уровня
		expect(body).toContain('Аккаунт');
		expect(body).toContain('Контент');
		expect(body).toContain('Персонализация');
		expect(body).toContain('Данные');
		expect(body).toContain('О проекте');
		expect(body).toContain('Разработка');

		// Пункты меню первого уровня
		expect(body).toContain('Мой профиль');
		expect(body).toContain('Уведомления');
		expect(body).toContain('Фильтрация');
		expect(body).toContain('Чёрный список');
		expect(body).toContain('Моя лента');
		expect(body).toContain('Выбор темы');
		expect(body).toContain('Интерфейс');
		expect(body).toContain('Реестр реакций');
		expect(body).toContain('Приложение');
		expect(body).toContain('Источники данных');
		expect(body).toContain('Сеть и прокси');
		expect(body).toContain('Моя статистика');
		expect(body).toContain('Хочу помочь');
		expect(body).toContain('Поддержавшие проект');
		expect(body).toContain('О приложении');
		expect(body).toContain('Дебаг');
	});

	it('по умолчанию открывается пустым с заглушкой по центру', () => {
		const { body } = render(SettingsScreen, {
			props: {
				onclose: () => {}
			}
		});

		expect(body).toContain('Выберите раздел в меню слева');
		expect(body).toContain('empty-state');
		expect(body).not.toContain('nav__item--active');
	});

	it('открывает источники при явной передаче page: sources', () => {
		const { body } = render(SettingsScreen, {
			props: {
				onclose: () => {},
				page: 'sources'
			}
		});

		expect(body).toContain('nav__item--active');
		expect(body).not.toContain('Выберите раздел в меню слева');
	});

	it('рендерит режим solo с кнопкой возврата', () => {
		const { body } = render(SettingsScreen, {
			props: {
				onclose: () => {},
				page: 'ignored',
				solo: true
			}
		});

		expect(body).toContain('data-solo="true"');
		expect(body).toContain('solo-back-button');
		expect(body).toContain('solo-back-button--menu');
		expect(body).toContain('Показать меню');
	});

	it('рендерит страницу «О приложении» при передаче page: about', () => {
		const { body } = render(SettingsScreen, {
			props: {
				onclose: () => {},
				page: 'about'
			}
		});

		expect(body).toContain('reDTF');
		expect(body).toContain('Переосмысление клиентского опыта для DTF');
		expect(body).toContain('Пользовательское соглашение');
		expect(body).toContain('id="about-documents"');
	});

	it('рендерит страницу «Хочу помочь» при передаче page: help', () => {
		const { body } = render(SettingsScreen, {
			props: {
				onclose: () => {},
				page: 'help'
			}
		});

		expect(body).toContain('Поддержите reDTF');
		expect(body).toContain('Расскажите о проекте');
		expect(body).toContain('Поддержать проект');
	});

	// Страницы-«тяжеловесы» грузятся по требованию, на сервере их нет: содержимое проверяем у самих страниц
	it('рендерит страницу «Поддержавшие проект» при передаче page: supporters', () => {
		const screen = render(SettingsScreen, { props: { onclose: () => {}, page: 'supporters' } }).body;
		expect(screen).toContain('Поддержавшие проект');
		expect(screen).toContain('nav__item--active');

		expect(render(SupportersSettings).body).toContain('Загрузка списка спонсоров...');
	});

	it('открывает «О приложении» при передаче page: legal', () => {
		const { body } = render(SettingsScreen, {
			props: {
				onclose: () => {},
				page: 'legal'
			}
		});

		expect(body).toContain('Пользовательское соглашение');
		expect(body).toContain('Политика конфиденциальности');
	});

	it('рендерит страницу «Дебаг» при передаче page: debug', () => {
		expect(render(SettingsScreen, { props: { onclose: () => {}, page: 'debug' } }).body).toContain('nav__item--active');

		const { body } = render(DebugSettings, { props: { ondisable: () => {} } });
		expect(body).toContain('Подсветка Safe Area и панелей');
		expect(body).toContain('Плавающий HUD метрик');
		expect(body).toContain('Безопасная область (Safe Area)');
		expect(body).toContain('Верхняя панель (--header-height)');
	});

	it('рендерит подменю раздела со стрелкой назад справа от заголовка', () => {
		const { body } = render(SettingsScreen, {
			props: {
				onclose: () => {},
				section: 'interface'
			}
		});

		expect(body).toContain('Интерфейс');
		expect(body).toContain('folder-back');
		expect(body).toContain('aria-label="Назад к разделам"');

		// Заголовок предшествует кнопке возврата в разметке шапки сайдбара
		const titleIndex = body.indexOf('side-title');
		const backIndex = body.indexOf('folder-back');
		expect(titleIndex).toBeGreaterThan(-1);
		expect(backIndex).toBeGreaterThan(-1);
		expect(titleIndex).toBeLessThan(backIndex);
	});

	it('скрывает настройки для мобильных на десктопе и показывает настройки для десктопа', () => {
		const { body } = render(SettingsScreen, {
			props: {
				onclose: () => {},
				section: 'interface',
				page: 'interface-content',
				device: 'desktop'
			}
		});

		// В подменю на десктопе видна Верхняя панель, скрыта Мобильная панель
		expect(body).toContain('Верхняя панель');
		expect(body).not.toContain('Мобильная панель');

		// Десктопная настройка ширины контента видна
		expect(body).toContain('Ширина контента');
	});

	it('показывает настройки для мобильных на смартфонах и скрывает десктопные', () => {
		const { body } = render(SettingsScreen, {
			props: {
				onclose: () => {},
				section: 'interface',
				page: 'interface-mobile-bar',
				device: 'mobile'
			}
		});

		// В подменю на смартфонах видны обе панели
		expect(body).toContain('Мобильная панель');
		expect(body).toContain('Верхняя панель');

		// Мобильные настройки видны
		expect(body).toContain('Блюр мобильного бара');
		expect(body).toContain('Плавающий мобильный бар');
		// Десктопная настройка ширины контента скрыта
		expect(body).not.toContain('Ширина контента');
	});

	it('верхняя панель на смартфоне показывает свои настройки, на десктопе их нет', () => {
		const props = { onclose: () => {}, section: 'interface', page: 'interface-top-bar' };
		const mobile = render(SettingsScreen, { props: { ...props, device: 'mobile' } }).body;
		for (const text of ['Вид верхней панели', 'Блюр верхней панели', 'Заголовок поста в верхней панели', 'Скрывать верхнюю панель при прокрутке']) {
			expect(mobile).toContain(text);
		}
		// Настройки, которые есть и в визуальном редакторе, на странице на виду вместе с вариантами
		expect(mobile).toContain('Как на сайте');

		const desktop = render(SettingsScreen, { props: { ...props, device: 'desktop' } }).body;
		expect(desktop).toContain('Блюр верхней панели');
		expect(desktop).not.toContain('Вид верхней панели');
	});

	it('пункт «Верхняя панель» на смартфоне есть у redtf и скрыт у темы без её полей', () => {
		const props = { onclose: () => {}, section: 'interface', page: 'interface-content', device: 'mobile' as const };
		const previousTheme = activeTheme.id;
		try {
			activeTheme.set('redtf');
			expect(render(SettingsScreen, { props }).body).toContain('Верхняя панель');
			activeTheme.set('dtf2022');
			expect(render(SettingsScreen, { props }).body).not.toContain('Верхняя панель');
		} finally {
			activeTheme.set(previousTheme);
		}
	});

	it('показывает «Анимации» в подменю интерфейса только при наличии настроек', () => {
		const props = { onclose: () => {}, page: 'animations' };
		const previousTheme = activeTheme.id;
		try {
			activeTheme.set('redtf');
			const mobile = render(SettingsScreen, { props: { ...props, device: 'mobile' } }).body;
			const [, rootMenu, interfaceMenu] = mobile.split(/class="nav-layer[^"]*"/);
			expect(rootMenu).not.toContain('Анимации');
			expect(interfaceMenu).toMatch(/class="nav__title[^"]*">Анимации<\/span>/);
			expect(mobile).toContain('Переходы между страницами');
			const desktop = render(SettingsScreen, { props: { ...props, device: 'desktop' } }).body;
			expect(desktop).not.toContain('Анимации');
			activeTheme.set('dtf2022');
			const noFields = render(SettingsScreen, { props: { ...props, device: 'mobile', solo: true } }).body;
			expect(noFields).not.toContain('Анимации');
			expect(noFields).toContain('data-view="list"');
			expect(noFields).toContain('data-solo="false"');
		} finally {
			activeTheme.set(previousTheme);
		}
	});

	it('меняет местами блоки в выборе темы: сначала тема, затем режим и палитра', () => {
		const { body } = render(SettingsScreen, {
			props: {
				onclose: () => {},
				page: 'theme-select'
			}
		});

		const themeIndex = body.indexOf('Выбор темы');
		const modeIndex = body.indexOf('Оформление');
		const darkPaletteIndex = body.indexOf('Тёмная палитра');
		expect(themeIndex).toBeGreaterThan(-1);
		expect(modeIndex).toBeGreaterThan(-1);
		expect(darkPaletteIndex).toBeGreaterThan(-1);
		expect(themeIndex).toBeLessThan(modeIndex);
		expect(modeIndex).toBeLessThan(darkPaletteIndex);
	});

	it('рендерит раздел Приложение с нужными параметрами и фильтрует их по платформе и Capacitor', () => {
		const desktop = render(SettingsScreen, {
			props: {
				onclose: () => {},
				page: 'app',
				platform: 'windows',
				native: false
			}
		}).body;

		expect(desktop).not.toContain('Тактильный отклик');
		expect(desktop).not.toContain('Управление на Android');
		expect(desktop).not.toContain('Поддержка Predictive Gesture');
		expect(desktop).toContain('data-setting-key="openOnDtf"');
		expect(desktop).toContain('data-setting-key="watermark"');
		expect(desktop).not.toContain('data-setting-key="useSharePreview"');
		expect(desktop).toMatch(/Внешний вид[\s\S]*?<button[^>]*class="row[^>]*>[\s\S]*?Иконка приложения[\s\S]*?data-setting-key="transparencyEffects"/);
		expect(desktop).toContain('Продвинутые визуальные эффекты');

		const androidWeb = render(SettingsScreen, {
			props: {
				onclose: () => {},
				page: 'app',
				platform: 'android',
				native: false
			}
		}).body;

		expect(androidWeb).toContain('Тактильный отклик');
		expect(androidWeb).toContain('Управление на Android');
		expect(androidWeb).not.toContain('Поддержка Predictive Gesture');
		expect(androidWeb).toContain('Сеть и прокси');

		const androidNative = render(SettingsScreen, {
			props: {
				onclose: () => {},
				page: 'app',
				platform: 'android',
				native: true
			}
		}).body;

		expect(androidNative).toContain('Таптик или вибрация при различных действиях');
		expect(androidNative).toContain('Поддержка Predictive Gesture');
		expect(androidNative).not.toContain('(для Android)');
		expect(androidNative).not.toContain('Сеть и прокси');

		const iosNative = render(SettingsScreen, {
			props: {
				onclose: () => {},
				page: 'app',
				platform: 'ios',
				native: true
			}
		}).body;

		expect(iosNative).toContain('Тактильный отклик');
		expect(iosNative).toContain('Управление');
		expect(iosNative).not.toContain('Управление на Android');
		expect(iosNative).not.toContain('Поддержка Predictive Gesture');
	});

	it('рендерит раздел Верхняя панель с меню аватара и блюром', () => {
		const { body } = render(SettingsScreen, {
			props: {
				onclose: () => {},
				page: 'interface-top-bar',
				device: 'desktop'
			}
		});

		expect(body).toContain('Меню по клику на аватар');
		expect(body).toContain('Блюр верхней панели');
	});

	it('рендерит раздел Лента и контент с соло-ссылками на трафик и фильтрацию', () => {
		const { body } = render(SettingsScreen, {
			props: {
				onclose: () => {},
				page: 'interface-content'
			}
		});

		expect(body).not.toContain('Сортировать по моему рейтингу');
		expect(body).toContain('Ширина медиа');
		expect(body).toContain('Трафик и загрузка');
		expect(body).toContain('Фильтрация и стоп-слова');
		expect(body).not.toContain('data-setting-key="videoAutoplay"');
	});

	it('рендерит раздел Трафик и загрузка с экономией трафика, автозапуском и рекомендациями', () => {
		const { body } = render(SettingsScreen, {
			props: {
				onclose: () => {},
				page: 'traffic'
			}
		});

		expect(body).toContain('Экономия трафика');
		expect(body).toMatch(/Автозапуск и анимации[\s\S]*?data-setting-key="videoAutoplay"[\s\S]*?data-setting-key="gifAutoplay"[\s\S]*?data-setting-key="animatedReactions"/);
		expect(body).toContain('Анимированные аватарки');
		expect(body).toContain('Ширина картинок в ленте');
		expect(body).toContain('Рекомендации под постом');
	});

	it('разделяет страницы «Фильтрация» и «Чёрный список»', () => {
		const filtersScreen = render(SettingsScreen, {
			props: { onclose: () => {}, page: 'filters' }
		}).body;
		expect(filtersScreen).toContain('nav__item--active');

		const filtersBody = render(FilterSettings).body;
		expect(filtersBody).toContain('Скрытые теги');
		expect(filtersBody).toContain('Скрытые ключевые слова и фразы');
		expect(filtersBody).toContain('Режим скрытия');
		expect(filtersBody).toContain('Фильтровать новости');
		expect(filtersBody).toContain('Фильтрация по рейтингу');
		expect(filtersBody).not.toContain('Скрытые пользователи');
		expect(filtersBody).not.toContain('Чёрный список на DTF');

		const ignoredBody = render(IgnoredSettings).body;
		expect(ignoredBody).toContain('Скрытые пользователи');
		expect(ignoredBody).toContain('Чёрный список на DTF');
		expect(ignoredBody).not.toContain('Скрытые теги');
		expect(ignoredBody).not.toContain('Режим скрытия');
	});

	it('рендерит раздел Моя лента с рейтингом и заглушкой входа без сессии', () => {
		authStorage.logout();
		const { body } = render(SettingsScreen, {
			props: {
				onclose: () => {},
				page: 'feed'
			}
		});

		expect(body).toContain('Сортировать по моему рейтингу');
		expect(body).toContain('Нужен вход в DTF');
	});

	it('рендерит раздел Моя лента с рейтингом и группой настроек DTF при авторизации', () => {
		authStorage.session = {
			type: 'Bearer',
			accessToken: 'test-token',
			refreshToken: 'test-refresh',
			accessExpTimestamp: 0,
			refreshExpTimestamp: 0
		};

		const { body } = render(SettingsScreen, {
			props: {
				onclose: () => {},
				page: 'feed'
			}
		});

		expect(body).toContain('Сортировать по моему рейтингу');
		expect(body).toContain('Настройки с DTF');

		authStorage.logout();
	});

	it('рендерит Оценки с соло-ссылкой на Реестр реакций', () => {
		const { body } = render(SettingsScreen, {
			props: {
				onclose: () => {},
				page: 'interface-votes'
			}
		});

		expect(body).toContain('Оценки');
		expect(body).toContain('Реестр реакций');
		expect(body).toContain('Вес реакций и подсчёт рейтинга');
	});

	it('ведёт из Комментариев к подписи в Приложении и учитывает touch-флаг', () => {
		const { body: desktopBody } = render(SettingsScreen, {
			props: {
				onclose: () => {},
				page: 'interface-comments',
				device: 'desktop',
				touch: false
			}
		});

		expect(desktopBody).toContain('Голос за себя при публикации');
		expect(desktopBody).toContain('Вложенные комментарии');
		expect(desktopBody).toContain('Виртуализация комментариев');
		expect(desktopBody).toMatch(/Публикация[\s\S]*?data-setting-key="autoUpvoteComments"[\s\S]*?<button[^>]*class="row[\s\S]*?Невидимая подпись reDTF/);
		expect(desktopBody).not.toContain('data-setting-key="watermark"');
		expect(desktopBody).not.toContain('Действия свайпа по комментарию');

		const { body: tabletBody } = render(SettingsScreen, {
			props: {
				onclose: () => {},
				page: 'interface-comments',
				device: 'desktop',
				touch: true
			}
		});
		expect(tabletBody).toContain('Действия свайпа по комментарию');
	});

	it('пускает в визуальный редактор только из подменю «Интерфейс»', () => {
		const { body } = render(SettingsScreen, {
			props: { onclose: () => {}, section: 'interface', page: 'interface-comments', device: 'desktop' }
		});

		expect(body.match(/Визуальный редактор/g)).toHaveLength(1);
		expect(body).toContain('data-blueprint-entry');
		expect(body).toContain('эксперимент');
	});

	it('рендерит настройку типографики на странице Редактор', () => {
		const { body } = render(SettingsScreen, {
			props: {
				onclose: () => {},
				page: 'interface-editor'
			}
		});

		expect(body).toContain('Редактор');
		expect(body).toContain('Типографика при вводе');
	});

	it('разрешает алиасы страниц и разделов через resolveInitialNav', () => {
		expect(resolveInitialNav('themes', undefined, false)).toEqual({
			folderId: null,
			pageId: 'theme-select',
			section: undefined
		});
		expect(resolveInitialNav('behavior-comments', undefined, false)).toEqual({
			folderId: 'interface',
			pageId: 'interface-comments',
			section: undefined
		});
		expect(resolveInitialNav('legal', 'other', false)).toEqual({
			folderId: null,
			pageId: 'about',
			section: 'documents'
		});
		expect(resolveInitialNav(undefined, 'appearance', false)).toEqual({
			folderId: 'interface',
			pageId: null,
			section: 'appearance'
		});
		expect(resolveInitialNav('debug', undefined, false)).toEqual({
			folderId: null,
			pageId: null,
			section: undefined
		});
	});

	it('показывает поиск только на главной (в корневом слое сайдбара)', () => {
		const desktopMain = render(SettingsScreen, {
			props: { onclose: () => {}, device: 'desktop' }
		});
		expect(desktopMain.body).toMatch(/class="nav-layer[^"]*">\s*<div class="nav[^"]*">[\s\S]*?class="search-box/);

		const desktopPage = render(SettingsScreen, {
			props: { onclose: () => {}, device: 'desktop', page: 'sources' }
		});
		expect(desktopPage.body).toMatch(/class="nav-layer[^"]*">\s*<div class="nav[^"]*">[\s\S]*?class="search-box/);

		const desktopFolder = render(SettingsScreen, {
			props: { onclose: () => {}, device: 'desktop', section: 'appearance' }
		});
		expect(desktopFolder.body).toMatch(/nav-layer[^>]*inert[^>]*>\s*<div class="nav[^"]*">[\s\S]*?class="search-box/);

		const mobilePage = render(SettingsScreen, {
			props: { onclose: () => {}, device: 'mobile', page: 'sources' }
		});
		expect(mobilePage.body).toContain('data-view="page"');
	});

	it('на мобильном внутренние переходы Настроек слушаются mobileTransition и transitionSpeed темы', () => {
		const previousTheme = activeTheme.id;
		try {
			vi.stubGlobal('window', {
				matchMedia: (q: string) => ({ matches: q.includes('max-width') })
			});
			activeTheme.set('redtf');
			activeThemeSettings().patch({ mobileTransition: 'material', transitionSpeed: 'fast' });
			const material = render(SettingsScreen, { props: { onclose: () => {}, device: 'mobile' } }).body;
			expect(material).toContain('data-transition="material"');
			expect(material).toContain('--slide-duration: 300ms');
			expect(material).not.toContain('data-modal-swipe-lock');

			activeThemeSettings().patch({ mobileTransition: 'zoom' });
			const zoom = render(SettingsScreen, { props: { onclose: () => {}, device: 'mobile', page: 'sources' } }).body;
			expect(zoom).toContain('data-transition="zoom"');
			expect(zoom).toContain('--slide-duration: 400ms');
			expect(zoom).toContain('data-modal-swipe-lock');

			activeTheme.set('dtf2022');
			const plain = render(SettingsScreen, { props: { onclose: () => {}, device: 'mobile' } }).body;
			expect(plain).toContain('--slide-duration: 0ms');
			expect(plain).toContain('--slide-move: none');
		} finally {
			vi.unstubAllGlobals();
			activeTheme.set('redtf');
			activeThemeSettings().patch({ mobileTransition: 'slide', transitionSpeed: 'smooth' });
			activeTheme.set(previousTheme);
		}
	});
});
