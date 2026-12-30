import { describe, it, expect, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => ({
	setPostIgnored: vi.fn(),
	setSubsiteIgnored: vi.fn(),
	openOverlay: vi.fn(),
	openExternalUrl: vi.fn(),
	auth: { isAuthenticated: true }
}));

vi.mock('$lib/api/index.svelte', () => ({
	api: { setPostIgnored: mocks.setPostIgnored, setSubsiteIgnored: mocks.setSubsiteIgnored }
}));
vi.mock('$app/paths', () => ({ resolve: (path: string) => path }));
vi.mock('$lib/capacitor', () => ({ isNative: () => false, openExternalUrl: mocks.openExternalUrl }));
vi.mock('$lib/navigation', () => ({ openOverlay: mocks.openOverlay, getProfilePath: (id: number) => `/u/${id}` }));
vi.mock('$lib/storage/auth.svelte', () => ({ authStorage: mocks.auth }));
vi.mock('$lib/api/currentUser.svelte', () => ({ currentUser: { value: undefined as { id: number } | undefined } }));
vi.mock('./ui/notify.svelte', () => ({ notify: { success: vi.fn(), error: vi.fn() } }));

import { currentUser } from '$lib/api/currentUser.svelte';
import { filterSettings, removeIgnoredTag } from '$lib/storage/filter.svelte';
import { settings } from '$lib/storage/settings.svelte';
import { hiddenPostsLog } from '$lib/storage/hiddenPosts.svelte';
import { notify } from './ui/notify.svelte';
import { removeRemark, setRemark } from '$lib/storage/remarks.svelte';
import { authorMenuItems, hidePost, remarkEditor, isPostHidden, isSubsiteMuted, postProfileTarget, profileActionItems, profileMenu, runAuthorAction, runProfileAction, setSubsiteMuted, toggleIgnoredTag } from './actions.svelte';

const post = (id: number, authorId = 1) => ({ id, sourceId: 'dtf', author: { id: authorId, name: 'Автор' } }) as any;
const flush = () => new Promise((resolve) => setTimeout(resolve));

describe('скрытие через меню «⋯»', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mocks.auth.isAuthenticated = true;
	});

	it('скрывает пост сразу и отправляет запрос', async () => {
		mocks.setPostIgnored.mockResolvedValue(undefined);
		hidePost(post(10));
		expect(isPostHidden(post(10))).toBe(true);
		expect(mocks.setPostIgnored).toHaveBeenCalledWith(10, true);
		await flush();
		expect(isPostHidden(post(10))).toBe(true);
	});

	it('возвращает пост при ошибке', async () => {
		mocks.setPostIgnored.mockRejectedValue(new Error('fail'));
		hidePost(post(11));
		await flush();
		expect(isPostHidden(post(11))).toBe(false);
	});

	it('«Отменить» в тосте возвращает пост, а журнал скрытых ведётся', async () => {
		mocks.setPostIgnored.mockResolvedValue(undefined);
		const ids = () => hiddenPostsLog.value.map((item) => item.id);

		hidePost(post(40));
		expect(ids()).toContain(40);
		await flush();

		const undo = vi.mocked(notify.success).mock.calls.at(-1)![1]!;
		expect(undo.label).toBe('Отменить');
		undo.onclick();
		expect(isPostHidden(post(40))).toBe(false);
		expect(ids()).not.toContain(40);
		expect(mocks.setPostIgnored).toHaveBeenLastCalledWith(40, false);

		// если вернуть не вышло, пост остаётся скрытым и в журнале
		mocks.setPostIgnored.mockRejectedValueOnce(new Error('fail'));
		undo.onclick();
		await flush();
		expect(isPostHidden(post(40))).toBe(true);
		expect(ids()).toContain(40);
	});

	it('скрытый автор прячет все свои посты, при ошибке возвращает', async () => {
		mocks.setSubsiteIgnored.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('fail'));
		setSubsiteMuted(post(20, 7).author, true);
		expect(isPostHidden(post(21, 7))).toBe(true);
		expect(isPostHidden(post(22, 8))).toBe(false);
		setSubsiteMuted(post(23, 9).author, true);
		await flush();
		expect(isPostHidden(post(24, 9))).toBe(false);
	});

	it('профиль: состояние чёрного списка берётся из профиля, пока его не меняли, потом возвращается и откатывается', async () => {
		expect(isSubsiteMuted(50, true)).toBe(true);
		mocks.setSubsiteIgnored.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('fail'));

		setSubsiteMuted({ id: 50, name: 'Имя' }, false);
		expect(isSubsiteMuted(50, true)).toBe(false);
		expect(mocks.setSubsiteIgnored).toHaveBeenCalledWith(50, false);
		await flush();

		setSubsiteMuted({ id: 50, name: 'Имя' }, true);
		await flush();
		expect(isSubsiteMuted(50, true)).toBe(false);
	});

	it('скрыть автора работает без входа и не трогает чёрный список DTF; блокировка есть только после входа', () => {
		const author = { id: 70, name: 'Имя' };
		const values = () => authorMenuItems(author).map((item) => item.value).filter((value) => value !== 'remark_author');

		(currentUser as any).value = undefined;
		expect(values()).toEqual(['hide_author']);

		runAuthorAction('hide_author', author);
		expect(values()).toEqual(['unhide_author']);
		const [, undo, remark] = vi.mocked(notify.success).mock.calls.at(-1)!;
		expect(undo?.label).toBe('Отменить');
		expect(remark?.label).toBe('Добавить заметку');
		undo?.onclick();
		expect(values()).toEqual(['hide_author']);
		expect(mocks.setSubsiteIgnored).not.toHaveBeenCalled();

		runAuthorAction('hide_author', author);
		(currentUser as any).value = { id: 1 };
		expect(values()).toEqual(['unhide_author', 'block_author']);
		expect(authorMenuItems(author, { blocked: true }).map((item) => item.value)).toEqual(['remark_author', 'unhide_author', 'unblock_author']);

		runAuthorAction('unhide_author', author);
		expect(values()).toEqual(['hide_author', 'block_author']);
		(currentUser as any).value = undefined;
	});

	it('«Отменить» убирает только скрытый тег из локального списка', () => {
		try {
			toggleIgnoredTag('Другое');
			toggleIgnoredTag('Проверка');
			expect(filterSettings.value.tags).toContain('проверка');
			const [, undo] = vi.mocked(notify.success).mock.calls.at(-1)!;
			expect(undo?.label).toBe('Отменить');
			undo?.onclick();
			undo?.onclick();
			expect(filterSettings.value.tags).not.toContain('проверка');
			expect(filterSettings.value.tags).toContain('другое');
		} finally {
			removeIgnoredTag('Проверка');
			removeIgnoredTag('Другое');
		}
	});

	it('пункт заметки открывает окно заметки, а у автора с заметкой предлагает её изменить', () => {
		const author = { id: 71, name: 'Имя' };
		expect(authorMenuItems(author)[0]).toMatchObject({ value: 'remark_author', label: 'Добавить заметку' });
		runAuthorAction('remark_author', author);
		expect(remarkEditor.target).toEqual(author);
		remarkEditor.close();

		setRemark(author, 'тролль');
		expect(authorMenuItems(author)[0].label).toBe('Изменить заметку');
		removeRemark(author.id);
	});

	it('подсайт записи получает своё название и иконку, а блокировка темы не предлагает заметку', async () => {
		const author = { id: 72, name: 'Автор' };
		const subsite = { id: 73, name: 'Тема' };
		const topic = postProfileTarget({ author, subsite });
		const blog = postProfileTarget({ author, subsite: author });
		const topicItems = profileMenu(topic).items;

		expect(topicItems[0]).toMatchObject({ label: 'Открыть подсайт', icon: 'v_grid' });
		expect(topicItems.map((item) => item.id)).not.toContain('remark');
		expect(authorMenuItems(topic).map((item) => item.value)).not.toContain('remark_author');
		expect(profileMenu(blog).items[0]).toMatchObject({ label: 'Открыть профиль', icon: 'v_person' });
		expect(profileMenu(blog).items.map((item) => item.id)).toContain('remark');

		runAuthorAction('remark_author', topic);
		expect(remarkEditor.target).toBeNull();
		mocks.setSubsiteIgnored.mockResolvedValueOnce(undefined);
		runAuthorAction('block_author', topic);
		await flush();
		expect(notify.success).toHaveBeenCalledWith('Подсайт «Тема» заблокирован', undefined);
	});

	it('меню профиля: добавляет «Открыть на DTF» с группировкой и открывает через openExternalUrl', () => {
		const other = { id: 80, sourceId: 'dtf', name: 'Автор', url: 'https://dtf.ru/games' };
		const otherItems = profileActionItems(other, {
			extra: [{ value: 'toggle_pin' as const, label: 'Закрепить', icon: 'ui_pin_stroked', group: 'content' }]
		});
		expect(otherItems.slice(0, 2)).toEqual([
			{ value: 'open_dtf', label: 'Открыть на DTF', icon: 'v_external', group: 'content' },
			{ value: 'toggle_pin', label: 'Закрепить', icon: 'ui_pin_stroked', group: 'content' }
		]);
		expect(otherItems.slice(2).every((item) => !('group' in item))).toBe(true);

		expect(profileActionItems(other, { isMe: true })).toEqual([
			{ value: 'open_dtf', label: 'Открыть на DTF', icon: 'v_external', group: 'content' }
		]);
		expect(profileActionItems({ ...other, sourceId: 'custom' }, { isMe: true })).toEqual([]);
		settings.patch({ openOnDtf: false });
		expect(profileActionItems(other, { isMe: true })).toEqual([]);
		settings.patch({ openOnDtf: true });

		runProfileAction('open_dtf', other);
		expect(mocks.openExternalUrl).toHaveBeenLastCalledWith('https://dtf.ru/games');

		runProfileAction('open_dtf', { id: 81, name: 'Без ссылки' });
		expect(mocks.openExternalUrl).toHaveBeenLastCalledWith('https://dtf.ru/id81');
	});

	it('без входа открывает окно входа и ничего не скрывает', () => {
		mocks.auth.isAuthenticated = false;
		hidePost(post(30));
		expect(mocks.openOverlay).toHaveBeenCalledWith({ type: 'login' });
		expect(isPostHidden(post(30))).toBe(false);
	});
});
