import { describe, expect, it } from 'vitest';
import { BLUEPRINT_IDS, blueprintGroups, variantOf } from './config';

describe('blueprintGroups', () => {
	it('собирает варианты поста в одну вкладку и сохраняет порядок элементов', () => {
		const groups = blueprintGroups(BLUEPRINT_IDS);
		expect(groups.map((group) => group.title)).toEqual(['Шапка', 'Пост', 'Комментарии', 'Нижняя панель']);
		expect(groups[1].ids.map(variantOf)).toEqual(['В ленте', 'В посте']);
		// Темы без одного из вариантов получают вкладку без переключателя
		expect(blueprintGroups(['header', 'post']).map((group) => group.ids)).toEqual([['header'], ['post']]);
	});
});
