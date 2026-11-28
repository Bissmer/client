import type { CommentMedia } from '$lib/api/types';
import { getLeonardoUrl } from '$lib/api/utils';

/** Картинка вложения. Вместо uuid DTF кладёт готовый адрес значка сайта на Leonardo; прочие адреса отбрасываются */
export function attachmentImageUrl(uuid: string | undefined, width: number): string | undefined {
	if (!uuid) return undefined;
	if (uuid.startsWith('https://leonardo.osnova.io/')) return uuid;
	return /^[\w-]+$/.test(uuid) ? getLeonardoUrl(uuid, { width }) : undefined;
}

/** Миниатюра вложения в редакторе: сама картинка, превью видео или картинка ссылки */
export function attachmentThumbUrl({ data }: CommentMedia, width: number): string | undefined {
	return attachmentImageUrl(data.uuid || data.thumbnail?.data?.uuid || data.image?.data?.uuid, width);
}
