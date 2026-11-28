import type { Comment, CommentMedia, CommentPatch, CommentVersion, CommentVersionRecord } from '../types';
import { isStubComment } from '../utils';
import { sanitizeMediaItem, sanitizeString } from './response-mapping';

/** Медиа проходят очистку и тут: источник формата redtf-native мимо маппинга. Остаются только картинки и гифки: ссылки и видео
 * несут внешние адреса (см. sanitizeMediaItem), поэтому в истории версий их нет и на сравнение версий они не влияют */
function cleanMedia(media: unknown): CommentMedia[] {
	return Array.isArray(media) ? media.map(sanitizeMediaItem).filter((item) => item !== null) : [];
}

const textKey = (content: string) => sanitizeString(content).replace(/\r\n/g, '\n').trim();
const sameVersion = (a: CommentVersion, b: CommentVersion) =>
	textKey(a.content) === textKey(b.content) && a.media.map((m) => m.data.uuid).join() === b.media.map((m) => m.data.uuid).join();

/**
 * Собирает историю от старой версии к новой: первая копия из архива, правки по времени и то, что сейчас на DTF.
 * Архив может отставать от DTF, тогда текущая версия добавляется в конец. У заглушки (удалён, скрыт) текущей версии нет.
 */
export function buildCommentVersions(
	comment: Comment,
	original: CommentVersionRecord | undefined,
	edits: CommentVersionRecord[]
): CommentVersion[] {
	const versions: CommentVersion[] = [];
	const add = (record: CommentVersionRecord, extra?: Partial<CommentVersion>) => {
		if (typeof record?.content !== 'string' || (record.id !== undefined && record.id !== comment.id)) return;
		const version = { date: record.date, content: record.content, media: cleanMedia(record.media), ...extra };
		const last = versions.at(-1);
		// Повтор той же версии не показываем, но запоминаем, что она и есть текущая
		if (last && sameVersion(last, version)) last.current ||= version.current;
		else versions.push(version);
	};

	if (original) add(original, { date: comment.createdAt, original: true });
	const time = (record: CommentVersionRecord) => Date.parse(record?.date ?? '') || 0;
	for (const edit of [...edits].sort((a, b) => time(a) - time(b))) add(edit);

	if (versions.length && !isStubComment(comment)) {
		const date = comment.lastModificationDate ? new Date(comment.lastModificationDate * 1000).toISOString() : undefined;
		add({ date, content: comment.content, media: comment.media }, { current: true });
	}
	return versions;
}

/**
 * Восстановление берёт из архива первую копию комментария. Если были правки, показываем последнюю из них:
 * меняются только текст и вложения, автор остаётся из копии. Пустая запись ничего не заменяет.
 */
export function applyLatestVersions(patches: CommentPatch[], latest: CommentPatch[]): CommentPatch[] {
	const byId = new Map(latest.map((patch) => [Number(patch.id), patch]));
	return patches.map((patch) => {
		const edit = byId.get(Number(patch.id));
		return edit && (edit.content || edit.media?.length) ? { ...patch, content: edit.content ?? '', media: edit.media } : patch;
	});
}

/** Меняли ли комментарий после публикации: DTF двигает дату изменения и при быстрых правках, которые не помечает сам */
export function isCommentModified(comment: Comment): boolean {
	return (comment.lastModificationDate ?? 0) > Math.floor(Date.parse(comment.createdAt) / 1000);
}
