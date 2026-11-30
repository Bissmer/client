import { expect, it, vi } from 'vitest';
import { showcaseProvider } from './provider';

it('правая колонка может загрузиться и снять подписку без живых данных DTF', async () => {
	const onUpdate = vi.fn();
	const stop = showcaseProvider.subscribeLiveComments(onUpdate);
	await expect(Promise.all([
		showcaseProvider.getLiveComments(),
		showcaseProvider.getTopBlogs(),
		showcaseProvider.getPopularComments()
	])).resolves.toEqual([[], [], []]);
	stop();
	expect(onUpdate).not.toHaveBeenCalled();
});
