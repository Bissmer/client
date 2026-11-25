import { describe, it, expect } from 'vitest';
import { linkifyHashtags, postHashtags } from './hashtags';

describe('linkifyHashtags', () => {
	it('превращает теги в ссылки на страницу тега', () => {
		expect(linkifyHashtags('<p>#новости #xbox #контроллеры </p>')).toBe(
			'<p><a href="https://dtf.ru/tag/%D0%BD%D0%BE%D0%B2%D0%BE%D1%81%D1%82%D0%B8">#новости</a> <a href="https://dtf.ru/tag/xbox">#xbox</a> <a href="https://dtf.ru/tag/%D0%BA%D0%BE%D0%BD%D1%82%D1%80%D0%BE%D0%BB%D0%BB%D0%B5%D1%80%D1%8B">#контроллеры</a> </p>'
		);
	});

	it('не трогает решётку внутри слова, цвета в ссылках и код', () => {
		expect(linkifyHashtags('<p>C#sharp и a#b</p>')).toBe('<p>C#sharp и a#b</p>');
		expect(linkifyHashtags('<p><a href="https://dtf.ru/x">#уже ссылка</a></p>')).toBe('<p><a href="https://dtf.ru/x">#уже ссылка</a></p>');
		expect(linkifyHashtags('<code>#fff</code> и <pre>#000</pre>')).toBe('<code>#fff</code> и <pre>#000</pre>');
		expect(linkifyHashtags('<p>&#39;кавычка&#39;</p>')).toBe('<p>&#39;кавычка&#39;</p>');
	});

	it('после ссылки теги снова работают', () => {
		expect(linkifyHashtags('<a href="/x">ссылка</a> #тег')).toBe('<a href="/x">ссылка</a> <a href="https://dtf.ru/tag/%D1%82%D0%B5%D0%B3">#тег</a>');
	});

	it('не ломает атрибуты, содержащие `>` или закрывающие теги внутри кавычек', () => {
		const inTitle = '<span title="a> #tag <b>x</b>">текст #ok</span>';
		expect(linkifyHashtags(inTitle)).toBe('<span title="a> #tag <b>x</b>">текст <a href="https://dtf.ru/tag/ok">#ok</a></span>');

		const inHref = '<a href="https://example.com/a></a> #tag <img>">ссылка #skip</a> #ok';
		expect(linkifyHashtags(inHref)).toBe('<a href="https://example.com/a></a> #tag <img>">ссылка #skip</a> <a href="https://dtf.ru/tag/ok">#ok</a>');
	});
});

describe('postHashtags', () => {
	it('извлекает теги из текста, списков и плашки без дублей и в нижнем регистре, пропуская ссылки и код', () => {
		expect(
			postHashtags({
				warning: { text: '<p>Обновление #Новости и #Игры</p>' },
				blocks: [
					{ type: 'text', data: { text: '<p>#игры #Xbox <a href="https://dtf.ru/x">#ссылка</a> <code>#код</code> <pre>#пре</pre></p>' } },
					{ type: 'list', data: { items: ['Первый #Кино', 'Второй #xbox'] } },
					{ type: 'header', data: { text: '#Заголовок' } }
				]
			})
		).toEqual(['новости', 'игры', 'xbox', 'кино']);
	});
});
