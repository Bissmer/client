import type { Badge, Checkmark, Comment, CommentEditorState, CommentMedia, CurrentUser, DonationAccount, IgnoredSubsite, Likes, LiveComment, LiveMedia, LiveMediaType, MentionUser, MessengerAuthor, MessengerChannel, MessengerMedia, MessengerMessage, Notification, NotificationPart, Post, Profile, ProfileListItem, QuizResult, ReactionAsset, Reactions, SearchSubsite, User, TopBlog } from '../../types';
import { communityOf, getLeonardoUrl, isAnimatedMedia } from '../../utils';
import { embedToPost } from '../../embed';
import { extractWatermark } from '$lib/watermark';

/*
 * Превращают ответы API DTF в наши типы (см. api/types.ts). Ответы приходят без схемы,
 * поэтому сырые данные здесь any, а наружу выходят уже типизированные объекты.
 */

const HTML_ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", nbsp: ' ' };
const decodeEntities = (s: string) => s.replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, name) => HTML_ENTITIES[name]);

export function mapAvatarUrl(subsite: any, size = '72x72'): string | undefined {
	return subsite?.avatar?.url
		|| (subsite?.avatar?.data?.uuid
			? getLeonardoUrl(subsite.avatar.data.uuid, { scale_crop: size, animated: isAnimatedMedia(subsite.avatar) })
			: subsite?.avatar_url);
}

/** Показанный значок DTF называет в `badge`; где его нет, остаётся флаг аккаунта */
function mapCheckmark(subsite: any): Checkmark | undefined {
	const badge = subsite?.badge ?? (subsite?.isVerified ? 'verified' : subsite?.isPro ? 'pro' : undefined);
	return badge === 'verified' || badge === 'pro' ? badge : undefined;
}

export function mapUser(author: any): User {
	return {
		id: author?.id || 0,
		name: author?.name || 'Аноним',
		avatarUrl: mapAvatarUrl(author),
		isCommunity: communityOf(author),
		description: author?.description || undefined,
		isPlus: !!author?.isPlus,
		badgeId: author?.badgeId || undefined,
		checkmark: mapCheckmark(author),
		isDonationsEnabled: author?.isDonationsEnabled || undefined,
		isFrozen: author?.isFrozen ? true : undefined
	};
}

export function mapMentionUser(user: any): MentionUser {
	return {
		id: user?.id || 0,
		name: user?.name || 'Аноним',
		nickname: user?.nickname || undefined,
		avatarUrl: mapAvatarUrl(user)
	};
}

const BADGE_TYPES = ['plus', 'verified', 'pro'];

/** Каталог бейджей из `assets`: берём статичную картинку, анимированная нужна только сайту */
export function mapBadges(raw: any): Badge[] {
	return (Array.isArray(raw) ? raw : [])
		.filter((badge) => badge?.id && badge.staticUuid && BADGE_TYPES.includes(badge.type))
		.map((badge) => ({ id: badge.id, type: badge.type, url: getLeonardoUrl(badge.staticUuid, { width: 64 }) }));
}

const UUID_RE = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

export function mapReactionCatalog(raw: unknown): ReactionAsset[] {
	if (!Array.isArray(raw)) return [];
	const assets = new Map<number, ReactionAsset>();
	for (const item of raw) {
		if (!Number.isSafeInteger(item?.id) || item.id <= 0 || typeof item.staticUuid !== 'string'
			|| !UUID_RE.test(item.staticUuid)) continue;
		const animatedUrl = typeof item.animatedUuid === 'string' && UUID_RE.test(item.animatedUuid)
			? getLeonardoUrl(item.animatedUuid, { scale_crop: '72x72', format: 'raw' })
			: undefined;
		const { category, tags, usageIndex } = item.meta ?? {};
		assets.set(item.id, {
			id: item.id,
			url: getLeonardoUrl(item.staticUuid, { scale_crop: '72x72', format: 'png' }),
			...(animatedUrl ? { animatedUrl } : {}),
			category: typeof category?.id === 'string' && typeof category?.title === 'string'
				? { id: category.id, title: category.title }
				: undefined,
			tags: Array.isArray(tags) ? tags.filter((tag: unknown) => typeof tag === 'string' && tag.trim()) : [],
			usageIndex: Number.isFinite(usageIndex) ? usageIndex : 0
		});
	}
	return [...assets.values()];
}

export function mapProfileListItem(subsite: any): ProfileListItem {
	return {
		id: subsite.id,
		name: subsite.name || 'Аноним',
		avatarUrl: mapAvatarUrl(subsite, '108x108'),
		isSubscribed: !!subsite.isSubscribed,
		isCommunity: communityOf(subsite)
	};
}

export function mapIgnoredSubsite(subsite: any): IgnoredSubsite {
	return {
		id: subsite.id,
		name: subsite.name || 'Аноним',
		description: subsite.description || undefined,
		avatarUrl: mapAvatarUrl(subsite, '108x108'),
		// type: 1 — пользователь, 2 — тема
		isCommunity: subsite.type === 2
	};
}

export function mapSearchSubsite(subsite: any): SearchSubsite {
	return {
		id: subsite.id,
		name: subsite.name || 'Аноним',
		description: subsite.description || undefined,
		avatarUrl: mapAvatarUrl(subsite, '108x108'),
		isCommunity: subsite.type === 2,
		subscribersCount: subsite.counters?.subscribers,
		isSubscribed: subsite.isSubscribed
	};
}

/**
 * Фрагмент выдачи поиска (`meta.highlight`) начинается с заголовка записи, а дальше без разделителя идёт текст.
 * Заголовок показывают отдельно, поэтому из начала фрагмента он убирается; если фрагмент им не начинается, остаётся как есть.
 */
export function mapSearchSnippet(highlight: unknown, title: string): string | undefined {
	if (typeof highlight !== 'string' || !highlight) return undefined;
	const wanted = title.trim();
	if (!wanted) return highlight;

	// Символы без разметки: тег — пустое место, `&amp;` — один символ
	const parts = highlight.match(/<[^>]*>|&#?\w+;|[\s\S]/g) ?? [];
	let matched = 0;
	let end = 0;
	for (const [index, part] of parts.entries()) {
		if (matched === wanted.length) break;
		end = index + 1;
		if (part.startsWith('<')) continue;
		const char = part.length > 1 ? HTML_ENTITIES[part.slice(1, -1)] ?? '' : part;
		if (char !== wanted[matched]) return highlight;
		matched++;
	}
	if (matched < wanted.length) return highlight;
	const rest = parts.slice(end).join('').trim();
	return rest.replace(/<\/?mark>/g, '') ? rest : undefined;
}

export function mapLikes(likes: any): Likes | undefined {
	if (!likes) return undefined;
	return {
		count: likes.counterLikes || 0,
		dislikes: likes.counterDislikes ?? undefined,
		// В постах приходит число (1/-1/0), в комментариях — boolean
		myVote: typeof likes.isLiked === 'boolean' ? Number(likes.isLiked) : (likes.isLiked || 0)
	};
}

export function mapReactions(reactions: any): Reactions | undefined {
	if (!reactions) return undefined;
	return { counters: reactions.counters || [], reactionId: reactions.reactionId || 0 };
}

/** Для неизвестного hash сервер отдаёт `items: []`, это тот же пустой опрос */
export function mapQuizResult(result: any): QuizResult {
	const items = Array.isArray(result?.items) ? {} : (result?.items ?? {});
	return { items, userVoted: result?.userVoted ?? null };
}

export function mapCommentEditor(editor: any): CommentEditorState | undefined {
	if (!editor || editor.enabled !== false) return undefined;
	return { enabled: false, text: editor.text || undefined };
}

/** Плашка редакции: заголовок необязателен, у DTF по умолчанию «От редакции» */
export function mapWarning(entry: any): Post['warning'] {
	const text = typeof entry.warningFromEditor === 'string' ? entry.warningFromEditor.trim() : '';
	if (!text) return undefined;
	return { title: entry.warningFromEditorTitle?.trim() || 'От редакции', text };
}

export function mapEntryToPost(entry: any): Post {
	const commentsCount = entry.counters?.comments || 0;
	const unreadCommentsCount = Math.max(0, commentsCount - (entry.commentsSeenCount?.count ?? commentsCount));

	return {
		id: entry.id,
		sourceId: 'dtf',
		title: entry.title?.trim() || '',
		blocks: entry.blocks || [],
		author: mapUser(entry.author),
		commentsCount,
		unreadCommentsCount: unreadCommentsCount > 0 ? unreadCommentsCount : undefined,
		createdAt: new Date((entry.date || Date.now() / 1000) * 1000).toISOString(),
		subsite: entry.subsite ? {
			id: entry.subsite.id,
			name: entry.subsite.name,
			avatarUrl: mapAvatarUrl(entry.subsite),
			isSubscribed: !!entry.subsite.isSubscribed,
			isCommunity: communityOf(entry.subsite)
		} : undefined,
		url: entry.url,
		likes: mapLikes(entry.likes),
		reactions: mapReactions(entry.reactions),
		favoritesCount: entry.counters?.favorites,
		// hitsCount/views сейчас приходят нулями, просмотры лежат в counters.total
		viewsCount: entry.hitsCount || entry.counters?.views || entry.counters?.total || undefined,
		isPinned: !!entry.isPinned,
		isFavorited: !!entry.isFavorited,
		repostsCount: entry.counters?.reposts || undefined,
		repost: mapRepost(entry),
		isSubscribedToComments: entry.subscribedToTreads,
		commentsDisabled: entry.isCommentsEnabled === false || undefined,
		commentEditor: mapCommentEditor(entry.commentEditor),
		isEditorial: entry.isEditorial || undefined,
		isBlur: entry.isBlur || undefined,
		isStillUpdating: entry.isStillUpdating || undefined,
		warning: mapWarning(entry),
		// Удалённый по просьбе автора пост приходит с isPublished: false, но это не черновик
		isDraft: (entry.isPublished === false && !entry.isRemovedByUserRequest) || undefined
	};
}

/** Репост у DTF — ответ на пост: исходный лежит в `repostData` (osnovaEmbed) */
function mapRepost(entry: any): Post['repost'] {
	const embed = entry.repostData?.data;
	const id = entry.repostId || embed?.original_id;
	if (!id) return undefined;
	return { id, original: embed && !embed.isNotAvailable ? embedToPost(embed) : undefined };
}

function mapCommentMedia(m: any): CommentMedia {
	const type = m.type || 'image';
	// link, video и прочие отдаём как есть: при правке комментария они уходят обратно на DTF
	if (type !== 'image' && type !== 'movie') return { type, data: m.data ?? {} };
	return {
		type,
		data: {
			uuid: m.data?.uuid || '',
			width: m.data?.width || 0,
			height: m.data?.height || 0,
			size: m.data?.size || 0,
			type: m.data?.type || '',
			color: m.data?.color,
			base64preview: m.data?.base64preview,
			duration: m.data?.duration,
			has_audio: m.data?.has_audio,
			isVideo: m.data?.isVideo
		}
	};
}

export function mapComment(item: any, postId: number): Comment {
	const { text: content, isRedtf } = extractWatermark(item.text || '');
	const isHiddenByBan = Boolean(item.isHiddenByBan);

	return {
		id: item.id,
		sourceId: 'dtf',
		postId,
		author: mapUser(item.author),
		content,
		isRedtf: isRedtf || undefined,
		deviceSource: item.source || undefined,
		createdAt: new Date((item.date || Date.now() / 1000) * 1000).toISOString(),
		lastModificationDate: typeof item.lastModificationDate === 'number' && Number.isFinite(item.lastModificationDate)
			? item.lastModificationDate
			: undefined,
		replyTo: item.replyTo,
		level: item.level,
		isIgnored: item.isIgnored,
		isRemoved: item.isRemoved,
		// Заморозка автора сюда не входит: аккаунт замораживают и по просьбе самого автора
		removedByModerator: item.isRemovedByModerator || isHiddenByBan ? true : undefined,
		isHiddenByBan: isHiddenByBan ? true : undefined,
		media: item.media?.length ? item.media.map(mapCommentMedia) : undefined,
		donation: item.donation || undefined,
		reactions: mapReactions(item.reactions),
		likes: mapLikes(item.likes),
		isPinned: !!item.isPinned,
		isFavorited: !!item.isFavorited,
		postTitle: item.entry?.title
	};
}

/** Блог из `discovery/blogs`: сам блог в `data`, прошлое место в `meta` */
export function mapTopBlog(item: any): TopBlog {
	const blog = item.data;
	return {
		id: blog.id,
		name: blog.name || 'Аноним',
		avatarUrl: mapAvatarUrl(blog, '108x108'),
		rank: blog.rank ?? item.meta?.rank ?? 0,
		prevRank: item.meta?.prevRank || undefined,
		subscribersCount: blog.counters?.subscribers ?? 0,
		isSubscribed: blog.isSubscribed,
		isPlus: blog.isPlus || undefined,
		checkmark: mapCheckmark(blog)
	};
}

const LIVE_THUMB_TYPES = new Set<LiveMediaType>(['image', 'video', 'movie']);
const LIVE_LINK_TYPES = new Set<LiveMediaType>(['link', 'tweet', 'telegram', 'instagram']);

function mapLiveMedia(raw: any): LiveMedia[] | undefined {
	if (!Array.isArray(raw) || raw.length === 0) return undefined;
	const out: LiveMedia[] = [];
	for (const m of raw) {
		const type = m?.type as LiveMediaType;
		if (LIVE_THUMB_TYPES.has(type) && typeof m.data?.uuid === 'string' && m.data.uuid) {
			out.push({ type, value: getLeonardoUrl(m.data.uuid, { scale_crop: '68x68', format: 'jpg' }) });
		} else if (LIVE_LINK_TYPES.has(type)) {
			const label = m.data?.title || m.data?.url || '';
			if (typeof label === 'string' && label) out.push({ type, value: label });
		}
	}
	return out.length ? out : undefined;
}

/**
 * Комментарий общей ленты (`/live` и канал `live`): плоская форма, не как у `/comments`.
 * Профиль автора — `user.id` (верхний `user_id` с ним расходится), аватар — только uuid.
 */
export function mapLiveComment(item: any): LiveComment | null {
	const commentId = Number(item?.comment_id);
	const postId = Number(item?.content?.id);
	if (!Number.isInteger(commentId) || commentId <= 0 || !Number.isInteger(postId) || postId <= 0) return null;
	const avatar = item.user?.avatar;
	const donate = typeof item.donation === 'number' ? item.donation : item.donation?.amount;
	const subsiteId = Number(item.subsite_id);
	return {
		hash: typeof item.hash === 'string' && item.hash ? item.hash : `c-${commentId}`,
		date: typeof item.date === 'number' ? item.date * 1000 : Date.now(),
		user: {
			id: Number(item.user?.id) || 0,
			name: item.user?.name || 'Аноним',
			avatarUrl: typeof avatar === 'string' && avatar ? getLeonardoUrl(avatar, { scale_crop: '72x72' }) : undefined,
			...(item.user?.isVerified && { isVerified: true })
		},
		text: extractWatermark(typeof item.text === 'string' ? item.text : '').text,
		postId,
		commentId,
		postTitle: typeof item.content?.title === 'string' ? item.content.title : '',
		...(typeof donate === 'number' && donate > 0 && { donate }),
		media: mapLiveMedia(item.media),
		...(Number.isInteger(subsiteId) && subsiteId > 0 && { subsiteId })
	};
}

/** Из html уведомления остаются только текст, `<b>` и `<a href>`; ссылки — только https */
export function parseNotificationHtml(html: string): NotificationPart[] {
	const parts: NotificationPart[] = [];
	let bold = false;
	let href: string | undefined;

	for (const token of html.split(/(<[^>]*>)/)) {
		if (!token) continue;
		if (token[0] !== '<') {
			parts.push({ text: decodeEntities(token), bold: bold || undefined, href });
		} else if (/^<b[\s>]/i.test(token)) {
			bold = true;
		} else if (/^<\/b>/i.test(token)) {
			bold = false;
		} else if (/^<a[\s>]/i.test(token)) {
			const url = /href="([^"]*)"/i.exec(token)?.[1];
			href = url?.startsWith('https://') ? decodeEntities(url) : undefined;
		} else if (/^<\/a>/i.test(token)) {
			href = undefined;
		}
	}
	return parts;
}

export function mapNotification(item: any): Notification {
	const text = item.text || '';
	const parts = item.html ? parseNotificationHtml(item.html) : [];

	return {
		id: item.id,
		isRead: item.status === 2,
		text,
		parts: parts.length > 0 ? parts : [{ text }],
		type: item.type || 0,
		icon: item.icon || undefined,
		color: item.color || undefined,
		commentText: item.comment_text || undefined,
		url: item.url,
		createdAt: new Date((item.date || Date.now() / 1000) * 1000).toISOString(),
		avatarUrl: mapAvatarUrl(item.users?.[0]),
		userIds: Array.isArray(item.users) ? item.users.map((user: any) => user?.id).filter(Number.isFinite) : undefined
	};
}

export function mapProfile(subsite: any): Profile {
	const avatar = subsite.avatar?.data;
	const avatarAnimated = isAnimatedMedia(subsite.avatar);
	return {
		id: subsite.id,
		sourceId: 'dtf',
		name: subsite.name || 'Аноним',
		description: subsite.description || undefined,
		avatarUrl: mapAvatarUrl(subsite, '200x200'),
		avatarMedia: avatar?.uuid && avatar.width && avatar.height
			? { uuid: avatar.uuid, width: avatar.width, height: avatar.height, ...(avatarAnimated && { video: true, type: avatar.type }) }
			: undefined,
		coverUrl: subsite.cover?.data?.uuid
			? getLeonardoUrl(subsite.cover.data.uuid, { width: 1920, animated: isAnimatedMedia(subsite.cover) })
			: undefined,
		coverRaw: subsite.cover?.data?.uuid ? subsite.cover : undefined,
		coverY: subsite.coverY ?? undefined,
		isPlus: !!subsite.isPlus,
		badgeId: subsite.badgeId || undefined,
		checkmark: mapCheckmark(subsite),
		rating: subsite.rating ?? undefined,
		subscribersCount: subsite.counters?.subscribers,
		subscriptionsCount: subsite.counters?.subscriptions,
		isSubscribed: subsite.isSubscribed,
		isSubscribedToNewPosts: subsite.isSubscribedToNewPosts,
		isMuted: subsite.isMuted,
		createdAt: subsite.created ? new Date(subsite.created * 1000).toISOString() : undefined,
		url: subsite.url,
		isCommunity: subsite.type === 2
	};
}

/** Без подключённых донатов DTF отвечает пустым массивом вместо объекта */
export function mapDonationAccount(result: any): DonationAccount | null {
	if (!result || Array.isArray(result)) return null;
	return { balance: Number(result.balance) || 0, isConfirmed: !!result.isConfirmed };
}

// /subsite/me отдаёт тот же объект подсайта, что и профиль: обложку и счётчики берём тем же разбором
export function mapCurrentUser(me: any): CurrentUser {
	const { avatarUrl: avatarLargeUrl, coverUrl, coverY, rating, subscribersCount, subscriptionsCount } = mapProfile(me);
	return {
		id: me.id,
		name: me.name || 'Аноним',
		avatarUrl: mapAvatarUrl(me, '80x80'),
		description: me.description || undefined,
		avatarLargeUrl,
		coverUrl,
		coverY,
		rating,
		subscribersCount,
		subscriptionsCount
	};
}

// ---------- Мессенджер ----------

function normalizeUnixSeconds(value: unknown): number {
	const num = Number(value);
	if (!Number.isFinite(num) || num <= 0) return 0;
	return num > 1e12 ? num / 1000 : num;
}

function mapMessengerPicture(picture: unknown, pictureData: any, size = '72x72'): string | undefined {
	const uuid = pictureData?.data?.uuid;
	if (typeof uuid === 'string' && uuid) {
		return getLeonardoUrl(uuid, { scale_crop: size, animated: isAnimatedMedia(pictureData) });
	}
	return typeof picture === 'string' && /^https?:\/\//.test(picture) ? picture : undefined;
}

export function mapMessengerAuthor(raw: any): MessengerAuthor | undefined {
	if (!raw || typeof raw !== 'object') return undefined;
	const id = raw.id != null ? String(raw.id) : '';
	if (!id) return undefined;
	return {
		id,
		name: typeof raw.title === 'string' && raw.title.trim() ? raw.title : 'Пользователь',
		avatarUrl: mapMessengerPicture(raw.picture, raw.pictureData),
		isVerified: raw.isVerified ? true : undefined,
		isBanned: raw.isBanned ? true : undefined
	};
}

function mapMessengerMediaItem(raw: any): MessengerMedia | null {
	if (!raw || typeof raw !== 'object') return null;
	const type = typeof raw.type === 'string' ? raw.type : 'unknown';
	const data = raw.data && typeof raw.data === 'object' ? raw.data : raw;
	const uuid = typeof data.uuid === 'string' && data.uuid ? data.uuid : undefined;
	const url = uuid
		? getLeonardoUrl(uuid, { width: 640 })
		: typeof data.url === 'string' && /^https?:\/\//.test(data.url)
			? data.url
			: undefined;
	return {
		type,
		...(uuid && { uuid }),
		...(url && { url }),
		...(typeof data.width === 'number' && { width: data.width }),
		...(typeof data.height === 'number' && { height: data.height })
	};
}

export function mapMessengerMessage(raw: any, fallbackChannelId = ''): MessengerMessage {
	const channelId = String(raw?.channel?.id ?? fallbackChannelId ?? '');
	const replyRaw = raw?.replyTo && typeof raw.replyTo === 'object' ? raw.replyTo : undefined;
	const media = Array.isArray(raw?.media)
		? raw.media.map(mapMessengerMediaItem).filter((item: MessengerMedia | null): item is MessengerMedia => item !== null)
		: undefined;
	const idTmp = raw?.idTmp != null && Number.isFinite(Number(raw.idTmp)) ? Number(raw.idTmp) : undefined;
	return {
		id: String(raw?.id ?? ''),
		...(idTmp !== undefined && { idTmp }),
		channelId,
		type: Number.isFinite(Number(raw?.type)) ? Number(raw.type) : 0,
		status: Number.isFinite(Number(raw?.status)) ? Number(raw.status) : 1,
		removed: raw?.removed ? true : undefined,
		dtCreated: normalizeUnixSeconds(raw?.dtCreated),
		isEdited: raw?.isEdited ? true : undefined,
		author: mapMessengerAuthor(raw?.author),
		text: typeof raw?.text === 'string' ? raw.text : '',
		...(media && media.length > 0 && { media }),
		...(replyRaw && {
			replyTo: {
				id: String(replyRaw.id ?? ''),
				authorName: typeof replyRaw.author?.title === 'string' ? replyRaw.author.title : undefined,
				text: typeof replyRaw.text === 'string' ? replyRaw.text : ''
			}
		})
	};
}

export function mapMessengerChannel(raw: any): MessengerChannel {
	const id = String(raw?.id ?? raw?.idOriginal ?? '');
	const idOriginal = String(raw?.idOriginal ?? raw?.id ?? '');
	return {
		id,
		idOriginal,
		type: Number.isFinite(Number(raw?.type)) ? Number(raw.type) : 1,
		title: typeof raw?.title === 'string' && raw.title.trim() ? raw.title : 'Диалог',
		avatarUrl: mapMessengerPicture(raw?.picture, raw?.pictureData, '108x108'),
		dtCreated: normalizeUnixSeconds(raw?.dtCreated),
		dtUpdated: normalizeUnixSeconds(raw?.dtUpdated),
		unreadCount: Math.max(0, Number(raw?.unreadCount) || 0),
		isMuted: raw?.isMuted ? true : undefined,
		isBanned: raw?.isBanned ? true : undefined,
		isIgnored: raw?.isIgnored ? true : undefined,
		isVerified: raw?.isVerified ? true : undefined,
		isPlus: raw?.isPlus ? true : undefined,
		isPro: raw?.isPro ? true : undefined,
		lastMessage: raw?.lastMessage && typeof raw.lastMessage === 'object' ? mapMessengerMessage(raw.lastMessage, id) : undefined
	};
}
