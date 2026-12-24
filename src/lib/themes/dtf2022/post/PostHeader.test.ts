import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

describe('PostHeader menu items', () => {
	it('содержит пункт меню "Открыть на DTF" со ссылкой формата https://dtf.ru/{id}', () => {
		const svelteContent = fs.readFileSync(path.join(__dirname, 'PostHeader.svelte'), 'utf8');

		expect(svelteContent).toContain("openDtfItem(post.sourceId, 'content')");
		expect(svelteContent).toContain('openExternalUrl(`https://dtf.ru/${post.id}`)');
		expect(svelteContent).not.toContain('window.open(');
	});

	it('содержит пункт меню "Копировать ссылку"', () => {
		const svelteContent = fs.readFileSync(path.join(__dirname, 'PostHeader.svelte'), 'utf8');

		expect(svelteContent).toContain("label: 'Копировать ссылку'");
		expect(svelteContent).toContain("icon: 'v_link'");
		expect(svelteContent).toContain('navigator.clipboard.writeText');
		expect(svelteContent).toContain("notify.success('Ссылка скопирована')");
		expect(svelteContent).toContain("notify.error('Не удалось скопировать ссылку')");
	});

	it('проверяет etcControls.editEntry и копирует пост в черновики', () => {
		const svelteContent = fs.readFileSync(path.join(__dirname, 'PostHeader.svelte'), 'utf8');

		expect(svelteContent).toContain('controls?.editEntry');
		expect(svelteContent).toContain("value: 'copy_to_draft' as const");
		expect(svelteContent).toContain('api.copyPostToDraft(post.id)');
		expect(svelteContent).toContain("openOverlay({ type: 'editor', data: { postId } })");
	});

	it('проверяет etcControls.remove и подтверждает удаление своего поста', () => {
		const svelteContent = fs.readFileSync(path.join(__dirname, 'PostHeader.svelte'), 'utf8');

		expect(svelteContent).toContain('api.getContentControls(post.id)');
		expect(svelteContent).toContain("value: 'delete_post' as const, label: 'Удалить', icon: 'v_delete'");
		expect(svelteContent).toContain('ConfirmPopup');
		expect(svelteContent).toContain('api.deletePost(post.id)');
	});

	it('на узком мобильном экране оставляет у кнопки подписки только иконку с aria-label и защищает дату от сжатия', () => {
		const svelteContent = fs.readFileSync(path.join(__dirname, 'PostHeader.svelte'), 'utf8');

		expect(svelteContent).toContain('aria-label="Подписаться"');
		expect(svelteContent).toContain('@media (max-width: 639px)');
		expect(svelteContent).toMatch(/\.subscribe-button::after[\s\S]*?height:\s*44px/);
		expect(svelteContent).toMatch(/\.post-header-time[\s\S]*?flex-shrink:\s*0/);
	});
});
