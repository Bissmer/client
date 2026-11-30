import type { PageLoad } from './$types';

export const load = (({ url }) => {
	const page = url.searchParams.get('page') || undefined;
	const section = url.searchParams.get('section') || undefined;
	return {
		linkedModal: { type: 'settings', data: page || section ? { page, section } : undefined }
	} satisfies App.PageData;
}) satisfies PageLoad;
