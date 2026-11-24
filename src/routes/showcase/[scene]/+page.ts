import { error } from '@sveltejs/kit';
import type { PageLoad } from './$types';

// Витрина: только в сборке с VITE_SHOWCASE=1. Импорт сцен внутри условия, иначе их чанк попал бы в обычную сборку (docs/architecture/showcase.md)
export const prerender = false;

export const load: PageLoad = async ({ params, url }) => {
	if (import.meta.env.VITE_SHOWCASE === '1') {
		const { apply, show } = await import('../../../showcase/run');
		const scene = apply(params.scene, Number(url.searchParams.get('variant')) || 0);
		if (scene) return { scene, show };
	}
	error(404, 'Not Found');
};
