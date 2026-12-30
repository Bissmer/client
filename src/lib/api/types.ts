export interface Block {
	type: string;
	cover?: boolean;
	hidden?: boolean;
	anchor?: string;
	data: any;
}

export interface DtfEditorBlock {
	type: string;
	cover?: boolean;
	hidden?: boolean;
	anchor?: string;
	data: any;
}

export interface DtfEditorEntry {
	id: number;
	user_id?: number;
	type?: number;
	subsite_id: number;
	title: string;
	entry: {
		blocks: DtfEditorBlock[];
	};
	is_published?: boolean;
	is_adult?: boolean;
	[key: string]: any;
}

export interface SubsiteItem {
	value: number;
	label: string;
	image?: string;
	isNoTheme?: boolean;
	additionalData?: {
		url?: string;
		isBlog?: boolean;
	};
}

export interface CursorData {
	lastId: number;
	lastSortingValue: number;
}

/** Курсор рекомендаций: обе строки отдаёт сервер, `excludeIds` — непрозрачный список уже показанного */
export interface RecommendationsCursor {
	lastId: string;
	excludeIds: string;
}

export interface PaginatedResult<T> {
	items: T[];
	lastId?: number;
	lastSortingValue?: number;
	cursors?: Record<string, CursorData>;
}

/** Можно ли текущему пользователю писать комментарии к посту: бан, чёрный список, ограничение автора */
export interface CommentEditorState {
	enabled: boolean;
	/** Объяснение от сервера; при бане с оставшимся временем */
	text?: string;
}

export interface Post {
	id: number;
	sourceId: string;
	title: string;
	blocks: Block[];
	author: User;
	commentsCount: number;
	unreadCommentsCount?: number;
	createdAt: string;
	// Необязательные поля: заполняет DTF, кастомные источники могут не присылать
	/** Тема или блог, где опубликован пост. У личного блога совпадает с автором. */
	subsite?: Subsite;
	/** Ссылка на оригинал поста */
	url?: string;
	likes?: Likes;
	reactions?: Reactions;
	favoritesCount?: number;
	viewsCount?: number;
	isPinned?: boolean;
	isFavorited?: boolean;
	/** Сколько раз на пост написали репост (ответ) */
	repostsCount?: number;
	/** Пост — репост другого: `original` нет, если исходный удалён или недоступен */
	repost?: { id: number; original?: Post };
	/** Подписан ли пользователь на новые комментарии поста (колокольчик) */
	isSubscribedToComments?: boolean;
	/** Комментарии не поддерживаются на уровне записи (например, технические посты, `isCommentsEnabled === false`) */
	commentsDisabled?: boolean;
	/** Состояние редактора комментариев для текущего пользователя; нет — писать можно */
	commentEditor?: CommentEditorState;
	/** Материал редакции: синяя галочка у заголовка */
	isEditorial?: boolean;
	/** Запись 18+: в ленте закрыта размытием (если пользователь аноним или включил «Размывать NSFW») */
	isBlur?: boolean;
	/** Материал дополняется: после текста пометка «Дополняется» */
	isStillUpdating?: boolean;
	/** Плашка от редакции под заголовком («Обновление» и т. п.) */
	warning?: { title: string; text: string };
	/** Не опубликован: черновик */
	isDraft?: boolean;
	/** Фрагмент текста с найденными словами в `<mark>`; приходит только в выдаче поиска */
	searchSnippet?: string;
}

export interface User {
	id: number;
	name: string;
	avatarUrl?: string;
	isCommunity?: boolean;
	description?: string;
	isPlus?: boolean;
	/** Бейдж, выбранный подписчиком Плюса; картинку по id отдаёт `getBadges` */
	badgeId?: string;
	checkmark?: Checkmark;
	isDonationsEnabled?: boolean;
	isFrozen?: boolean;
}

/**
 * Галочка у имени, DTF показывает её вместо значка Плюса: `verified` — синяя (персонал DTF и официальные страницы),
 * `pro` — чёрная (аккаунт DTF Pro, обычно компания или сервис)
 */
export type Checkmark = 'verified' | 'pro';

/** Пользователь из селектора упоминаний (`@`) */
export interface MentionUser {
	id: number;
	name: string;
	nickname?: string;
	avatarUrl?: string;
}

/** Картинка бейджа из каталога DTF (у Плюса можно выбрать любой из своего типа) */
export interface Badge {
	id: string;
	type: 'plus' | 'verified' | 'pro';
	url: string;
}

export interface Subsite {
	id: number;
	name: string;
	avatarUrl?: string;
	isSubscribed?: boolean;
	isCommunity?: boolean;
}

export interface Likes {
	count: number;
	dislikes?: number;
	/** 1 — лайк, -1 — дизлайк, 0 — нет голоса */
	myVote: number;
}

export interface Reactions {
	counters: { id: number; count: number }[];
	/** Реакция текущего пользователя, 0 — нет */
	reactionId: number;
}

export interface ReactionAsset {
	id: number;
	url: string;
	animatedUrl?: string;
	tags: string[];
	category?: { id: string; title: string };
	usageIndex: number;
}

/** Результат опроса (блок quiz); ключи items — id вариантов из данных блока */
export interface QuizResult {
	items: Record<string, { count: number; total: number; percentage: number; isWinner: boolean }>;
	/** Вариант, за который проголосовал текущий пользователь */
	userVoted: string | null;
}

/** Профиль пользователя или подсайта */
export interface Profile {
	id: number;
	sourceId: string;
	name: string;
	description?: string;
	avatarUrl?: string;
	/** Исходная аватарка для просмотра на весь экран; нет, если пришла только готовая ссылка */
	avatarMedia?: { uuid: string; width: number; height: number; video?: boolean; type?: string };
	coverUrl?: string;
	/** Обложка как её отдаёт DTF: нужна, чтобы сохранить новую позицию, не загружая файл заново */
	coverRaw?: unknown;
	/** Вертикальная позиция обложки, % */
	coverY?: number;
	isPlus?: boolean;
	badgeId?: string;
	checkmark?: Checkmark;
	rating?: number;
	subscribersCount?: number;
	subscriptionsCount?: number;
	/** Только после входа: подписан ли вошедший пользователь и включён ли колокольчик */
	isSubscribed?: boolean;
	isSubscribedToNewPosts?: boolean;
	/** Только после входа: в чёрном списке ли профиль у вошедшего */
	isMuted?: boolean;
	createdAt?: string;
	url?: string;
	/** Тема (сообщество), а не пользователь или личный блог */
	isCommunity?: boolean;
}

/** Сортировка постов в профиле или подсайте */
export type ProfileSorting = 'popular' | 'new';

/** Пользователь, блог или тема (сообщество) из выдачи поиска */
export interface SearchSubsite {
	id: number;
	name: string;
	description?: string;
	avatarUrl?: string;
	/** Тема (сообщество), а не пользователь или блог */
	isCommunity: boolean;
	subscribersCount?: number;
	isSubscribed?: boolean;
}

/** Порядок выдачи поиска по записям */
export type SearchSorting = 'relevance' | 'date';

/** Уточнения поиска по записям: только заголовки, только редакция, точное совпадение, автор */
export interface SearchFilters {
	title: boolean;
	editorial: boolean;
	strict: boolean;
	authorId?: number;
}

/** Параметры поиска по комментариям (`GET /v2.51/search/comments`) */
export interface SearchCommentsOptions {
	/** Текст запроса (необязателен, если указан `authorId`) */
	query?: string;
	sorting?: SearchSorting;
	strict?: boolean;
	authorId?: number;
	/** Номер страницы, начиная с 1 */
	page?: number;
}

/** Результат поиска по комментариям */
export interface SearchCommentsResult {
	items: Comment[];
	total: number;
	page: number;
	hasMore: boolean;
	lastId?: number;
	lastSortingValue?: number;
}

export interface ProfileListItem {
	id: number;
	name: string;
	avatarUrl?: string;
	isCommunity?: boolean;
	/** DTF присылает true для всех элементов списка (отношение к запрашиваемому подсайту, не к зрителю) */
	isSubscribed?: boolean;
}



export interface CommentMedia {
	/** Показываются `image`, `movie`, `link` и `video`, остальные типы — заглушкой */
	type: string;
	/**
	 * У `image` и `movie` — поля файла. У остальных типов `data` приходит от DTF как есть и уходит обратно
	 * при правке комментария: полей файла там нет, у `video` есть только размеры.
	 */
	data: {
		uuid: string;
		width: number;
		height: number;
		size: number;
		type: string; // 'jpg', 'png', 'mp4', etc.
		color?: string;
		base64preview?: string;
		duration?: number;
		has_audio?: boolean;
		isVideo?: boolean;
		/** `link` */
		url?: string;
		title?: string;
		description?: string;
		hostname?: string;
		image?: { data?: { uuid?: string } } | null;
		/** `video`: превью, плеер и секунда начала */
		thumbnail?: { data?: { uuid?: string; color?: string } } | null;
		external_service?: { name?: string; id?: string };
		time?: number;
	};
}

/** Гиф для вложения: превью для выбора и готовое вложение */
export interface GifResult {
	previewUrl: string;
	media: CommentMedia;
}

/** Блог из топа DTF */
export interface TopBlog {
	id: number;
	name: string;
	avatarUrl?: string;
	rank: number;
	/** Место неделей раньше; нет у блога, которого раньше в топе не было */
	prevRank?: number;
	subscribersCount: number;
	/** Только после входа */
	isSubscribed?: boolean;
	isPlus?: boolean;
	checkmark?: Checkmark;
}

export type LiveMediaType = 'image' | 'video' | 'movie' | 'link' | 'tweet' | 'telegram' | 'instagram';

export interface LiveMedia {
	type: LiveMediaType;
	/** Для картинок и видео — адрес миниатюры, для ссылок — подпись */
	value: string;
}

/** Комментарий общей ленты DTF (`/v2.5/live` и канал `live`) */
export interface LiveComment {
	hash: string;
	/** Время события, мс */
	date: number;
	user: { id: number; name: string; avatarUrl?: string; isVerified?: boolean };
	text: string;
	postId: number;
	commentId: number;
	postTitle: string;
	donate?: number;
	media?: LiveMedia[];
	subsiteId?: number;
}

/** Событие общей ленты комментариев DTF (канал `live`) */
export type RealtimeLiveEvent =
	| { type: 'comment_add'; item: LiveComment }
	| { type: 'comment_edited'; commentId: number; text: string }
	| { type: 'comment_removed'; commentId: number };

export interface Comment {
	id: number;
	sourceId: string;
	postId: number;
	author: User;
	content: string;
	createdAt: string;
	lastModificationDate?: number;
	replyTo?: number;
	level?: number;
	isIgnored?: boolean;
	isRemoved?: boolean;
	/** Комментарий удален модератором (а не самим автором) */
	removedByModerator?: boolean;
	/** Комментарий скрыт из-за блокировки автора */
	isHiddenByBan?: boolean;
	/** Восстановленное из внешнего архива содержимое (накладка поверх заглушки) */
	restored?: {
		content: string;
		media?: CommentMedia[];
		sourceId: string;
		/** Настоящий автор по данным архива: у удалённого комментария DTF подставляет безымянного */
		author?: { id: number; name: string; avatarUrl?: string };
	};
	media?: CommentMedia[];
	donation?: number;
	reactions?: Reactions;
	likes?: Likes;
	isPinned?: boolean;
	isFavorited?: boolean;
	isReplaced?: boolean;
	originalSourceId?: string;
	/** Заголовок поста: приходит в списке комментариев профиля и в поиске */
	postTitle?: string;
	/** ID подсайта поста: приходит в выдаче поиска комментариев */
	postSubsiteId?: number;
	/** Фрагмент текста из поиска с тегами `<mark>` вокруг совпадений */
	searchSnippet?: string;
	/** Комментарий отправлен или отредактирован через клиент reDTF */
	isRedtf?: boolean;
	/** Платформа/приложение по данным DTF (например, 'android-app', 'ios-app') */
	deviceSource?: string;
}

/**
 * Частичные данные комментария от стороннего источника (для режима restore).
 */
export interface CommentPatch {
	id: number;
	sourceId?: string;
	postId?: number;
	authorId?: number;
	authorName?: string;
	/** Готовый адрес аватара (манифест превращает uuid через `leonardoImage`) */
	authorAvatar?: string;
	content?: string;
	media?: CommentMedia[];
}

/** Правка комментария: готовый патч либо функция от его текущего состояния (откат на живых данных) */
export type CommentUpdate = Partial<Comment> | ((current: Comment) => Partial<Comment>);

export interface CommentTreeItem extends Comment {
	children: CommentTreeItem[];
	parentKey?: string;
	_totalReplies?: number;
	_formattedDate?: string;
}

export interface Session {
	type: string;
	accessToken: string;
	refreshToken: string;
	accessExpTimestamp: number;
	refreshExpTimestamp: number;
}

export interface UploadResult {
	uuid: string;
	width?: number;
	height?: number;
	size?: number;
	type?: string;
	color?: string;
	/** Гифка и видео: их длина и звук нужны плееру */
	isVideo?: boolean;
	duration?: number;
	has_audio?: boolean;
}

export interface PostHistoryVersion {
	id: number;
	dateCreated: number;
}

export interface GetPostsOptions {
	pageName?: 'popular' | 'new' | 'my';
	sorting?: string;
	cursor?: CursorData;
	cursors?: Record<string, CursorData>;
}

/** Вошедший пользователь DTF */
export interface CurrentUser {
	id: number;
	name: string;
	avatarUrl?: string;
	/** Био как есть, без разметки */
	description?: string;
	/** Для страницы аккаунта: крупная аватарка, обложка и счётчики (тот же ответ, отдельного запроса профиля не нужно) */
	avatarLargeUrl?: string;
	coverUrl?: string;
	coverY?: number;
	rating?: number;
	subscribersCount?: number;
	subscriptionsCount?: number;
}

/** Счёт донатов вошедшего (выплаты через CloudTips). Телефон из ответа DTF сюда не берётся */
export interface DonationAccount {
	/** Рубли */
	balance: number;
	/** Счёт подтверждён: донаты подключены */
	isConfirmed: boolean;
}

/** Настройки аккаунта DTF: блог (имя, био) и ленты. Значения те же, что принимает `subsite/update` */
export interface AccountSettings {
	id: number;
	name: string;
	description: string;
	/** Кто может комментировать профиль; меняется только вместе с блогом, поэтому возвращаем как пришло */
	commentingPermissions: string;
	defaultFeed: string;
	myFeedSorting: string;
	isBlurNsfw: boolean;
	hideViewedPostsFromFeeds: boolean;
}

/** Пользователь или тема из чёрного списка */
export interface IgnoredSubsite {
	id: number;
	name: string;
	description?: string;
	avatarUrl?: string;
	/** Тема (сообщество), а не пользователь */
	isCommunity: boolean;
}

/** Откуда скрывают пост: сайт шлёт это вместе с запросом (адрес ленты и идентификатор показа) */
export interface PostIgnoreSource {
	location?: string;
	previousPage?: string;
	fromFeed?: string;
	hitId?: string;
}

/** Группа уведомлений DTF (письма, колокольчик, push) */
export interface NotificationChannel {
	key: string;
	title: string;
	items: { key: string; title: string; enabled: boolean }[];
}

/** Подписка браузера на веб-пуши: адрес службы пушей и ключи шифрования (base64url) */
export interface WebPushSubscription {
	endpoint: string;
	p256dh: string;
	auth: string;
}

export type CommentPermission = 'everyone' | 'nobody' | 'only_plus' | 'only_subscribers';

/** Что пользователь может сделать с комментарием */
export interface CommentControls {
	edit: boolean;
}

/** Что пользователь может сделать с постом */
export interface ContentControls {
	editEntry: boolean;
	pinContent: boolean;
	remove: boolean;
}

/** Кусок текста уведомления: DTF присылает его с ссылками и выделением */
export interface NotificationPart {
	text: string;
	bold?: boolean;
	href?: string;
}

export interface Notification {
	id: number;
	/** Статус `1` у DTF — не прочитано */
	isRead: boolean;
	text: string;
	/** Тот же текст, разобранный из `html`: ссылки на пост и автора отдельно */
	parts: NotificationPart[];
	/** Битовая маска вида у DTF: 2 — реакция, 4 — ответ, 8 — блокировка, 32 — новый комментарий, 8192 — новый пост */
	type: number;
	/** Имя значка и цвет, как их выбрал DTF */
	icon?: string;
	color?: 'blue' | 'red' | 'green' | 'yellow';
	/** Текст комментария, о котором уведомление (приходит у ответов); его показывает «Развернуть» */
	commentText?: string;
	url?: string;
	createdAt: string;
	avatarUrl?: string;
	/** Кто это сделал: по ним скрытые локально пользователи убирают свои уведомления */
	userIds?: number[];
}

/**
 * Что умеет источник данных. Обязательное есть у всех источников, остальное — по возможностям:
 * если метода нет, источник этого не умеет. Источники из манифестов умеют только чтение
 * и реакции (см. providers/source.ts), всё остальное делает только DTF.
 */
export interface UploadProgress {
	/** Доля отправленных байтов (0..1) */
	progress: number;
	loaded: number;
	total: number;
	/** Файл отправлен на сервер, ждём завершения обработки и ответа */
	processing?: boolean;
}

export interface UploadOptions {
	onProgress?: (info: UploadProgress) => void;
	signal?: AbortSignal;
}

/** Сохранённая источником версия комментария: сами правки и первая копия */
export interface CommentVersionRecord {
	/** id комментария, если источник его называет: чужие записи отбрасываются */
	id?: number;
	/** Когда появилась эта версия (ISO) */
	date?: string;
	content?: string;
	media?: CommentMedia[];
}

/** Версия комментария в окне «История версий» */
export interface CommentVersion {
	date?: string;
	content: string;
	media: CommentMedia[];
	/** Первая копия из архива */
	original?: boolean;
	/** Совпадает с тем, что сейчас на DTF */
	current?: boolean;
}

export interface ApiProvider {
	/** Название для сообщений об ошибках */
	name: string;

	// Чтение
	getPosts(options?: GetPostsOptions): Promise<PaginatedResult<Post>>;
	getPost(id: number): Promise<Post>;
	getComments(postId: number, cursor?: CursorData, sorting?: string): Promise<PaginatedResult<Comment>>;
	/** Комментарии, которыми источник подменяет основные (разрешение mutate:comments:replace) */
	getReplacedComments?(postId: number, cursor?: CursorData, sorting?: string): Promise<PaginatedResult<Comment>>;
	/** Восстановленные комментарии из архива (разрешение mutate:comments:restore) */
	getRestoredComments?(postId: number, cursor?: CursorData, sorting?: string): Promise<PaginatedResult<CommentPatch>>;
	/** Последние сохранённые версии изменённых комментариев поста, ими обновляется восстановленное (эндпоинт getRestoredEdits) */
	getRestoredEdits?(postId: number): Promise<CommentPatch[]>;
	/** Правки комментария, сохранённые источником (эндпоинт getCommentHistory) */
	getCommentHistory?(commentId: number): Promise<CommentVersionRecord[]>;
	/** Первая сохранённая копия, если источник отдаёт её отдельно от правок (эндпоинт getCommentOriginal) */
	getCommentOriginal?(commentId: number): Promise<CommentVersionRecord | undefined>;
	getEditorialNews?(lastId?: number): Promise<PaginatedResult<Post>>;
	getTopBlogs?(): Promise<TopBlog[]>;
	getPopularComments?(): Promise<Comment[]>;
	getLiveComments?(): Promise<LiveComment[]>;
	subscribeLiveComments?(
		onUpdate: (event: RealtimeLiveEvent) => void,
		options?: RealtimeSubscriptionOptions
	): () => void;
	reactToComment?(commentId: number, reactionId: number): Promise<void>;
	/** reactionId 0 снимает свою реакцию; отвечает актуальными реакциями */
	reactToPost?(postId: number, reactionId: number): Promise<Reactions>;
	getQuizResults?(hash: string): Promise<QuizResult>;
	/** Без itemId снимает свой голос; отвечает актуальными результатами */
	voteQuiz?(hash: string, postId: number, itemId?: string): Promise<QuizResult>;
	/** Отвечает, сколько теперь в закладках у объекта */
	setFavorite?(id: number, kind: 'post' | 'comment', favorite: boolean): Promise<number>;
	addComment?(postId: number, text: string, replyTo?: number, media?: CommentMedia[]): Promise<Comment>;
	editComment?(commentId: number, postId: number, text: string, media?: CommentMedia[]): Promise<Comment>;
	/** Включает или выключает уведомления о новых комментариях поста; отвечает новым состоянием */
	setCommentsSubscription?(postId: number, subscribed: boolean): Promise<void>;
	getFavoriteGifs?(): Promise<GifResult[]>;
	addFavoriteGif?(media: { uuid: string; width?: number; height?: number; size?: number }): Promise<GifResult>;
	removeFavoriteGif?(uuid: string): Promise<void>;
	searchGifs?(query: string, cursor?: string): Promise<{ items: GifResult[]; cursor?: string }>;
	searchMentions?(query?: string, options?: { signal?: AbortSignal }): Promise<MentionUser[]>;
	getCommentControls?(commentId: number): Promise<CommentControls>;
	/** Каталог бейджей DTF; публичный, не зависит от входа */
	getBadges?(): Promise<Badge[]>;
	getReactionCatalog?(): Promise<ReactionAsset[]>;
	complain?(kind: 'post' | 'comment', id: number, reasonId: number): Promise<void>;
	/** Комментарий с донатом появляется после оплаты; отвечает ссылкой на оплату */
	createDonation?(postId: number, text: string, replyTo: number | undefined, media: CommentMedia[], amount: number): Promise<string>;

	// Подписки
	setSubscription?(subsiteId: number, subscribed: boolean): Promise<void>;
	setSubscriptionNotifications?(subsiteId: number, enabled: boolean): Promise<void>;

	// Уведомления и realtime
	getNotifications?(): Promise<Notification[]>;
	getNotificationsUnreadCount?(): Promise<number>;
	markNotificationsRead?(ids: number[]): Promise<void>;
	markAllNotificationsRead?(): Promise<void>;
	subscribeComments?(
		postId: number,
		onUpdate: (event: RealtimeCommentEvent) => void,
		options?: RealtimeSubscriptionOptions
	): () => void;
	subscribeNotifications?(
		onUpdate: (event: RealtimeNotificationEvent) => void,
		options?: RealtimeSubscriptionOptions
	): () => void;

	// Мессенджер (личные сообщения)
	getMessengerChannels?(page?: number): Promise<MessengerChannel[]>;
	getMessengerChannel?(id: string): Promise<MessengerChannel | null>;
	getMessengerMessages?(channelId: string, beforeTime?: number): Promise<MessengerMessage[]>;
	sendMessengerMessage?(
		channelId: string,
		text: string,
		options?: { idTmp?: number; ts?: number; replyTo?: string }
	): Promise<{ message: MessengerMessage; channel?: MessengerChannel }>;
	markMessengerRead?(channelId: string): Promise<void>;
	getMessengerCounter?(): Promise<number>;
	subscribeMessenger?(
		onUpdate: (event: RealtimeMessengerEvent) => void,
		options?: RealtimeSubscriptionOptions
	): () => void;

	// Вход
	login?(email: string, password: string): Promise<Session>;
	loginByToken?(token: string): Promise<Session>;
	restoreSession?(force?: boolean): Promise<boolean>;
	getMe?(): Promise<CurrentUser>;
	/** Счёт донатов; null, если донаты не подключали */
	getDonationAccount?(): Promise<DonationAccount | null>;
	updateBio?(description: string, userId: number): Promise<void>;
	getAccountSettings?(options?: { fetch?: typeof fetch }): Promise<AccountSettings>;
	updateAccountSettings?(userId: number, patch: Partial<AccountSettings>): Promise<void>;
	setProfileImage?(userId: number, kind: 'avatar' | 'cover', file: File): Promise<void>;
	setProfileCoverPosition?(userId: number, cover: unknown, coverY: number): Promise<void>;
	removeProfileCover?(userId: number): Promise<void>;
	getNotificationSettings?(): Promise<NotificationChannel[]>;
	setNotificationSettings?(values: Record<string, boolean>): Promise<NotificationChannel[]>;
	subscribeWebPush?(sub: WebPushSubscription): Promise<void>;
	unsubscribeWebPush?(endpoint: string): Promise<void>;
	/** Хеш личного канала `mobile:{userHash}`; `undefined`, если сервер его не дал */
	getUserHash?(): Promise<string | undefined>;
	getIgnoredSubsites?(): Promise<IgnoredSubsite[]>;
	setSubsiteIgnored?(subsiteId: number, ignored: boolean): Promise<void>;
	setPostIgnored?(postId: number, ignored: boolean, source?: PostIgnoreSource): Promise<void>;

	// Профили
	getProfile?(id: number): Promise<Profile>;
	getProfilePosts?(id: number, sorting: ProfileSorting, cursor?: CursorData, isCommunity?: boolean): Promise<PaginatedResult<Post>>;
	getProfileSubscribers?(id: number, cursor?: CursorData): Promise<PaginatedResult<ProfileListItem>>;
	getProfileSubscriptions?(id: number): Promise<ProfileListItem[]>;
	getProfileComments?(id: number, sorting?: ProfileSorting, cursor?: CursorData): Promise<PaginatedResult<Comment>>;

	// Репосты (ответы на пост)
	getReposts?(postId: number): Promise<Post[]>;
	/** Рекомендации под постом; `cursor` в ответе нет, когда записи кончились */
	getRecommendations?(postId: number, cursor?: RecommendationsCursor): Promise<{ items: Post[]; cursor?: RecommendationsCursor }>;

	// Теги, поиск, черновики
	getTagPosts?(tag: string): Promise<Post[]>;
	searchPosts?(query: string, sorting: SearchSorting, filters: SearchFilters, cursor?: CursorData): Promise<PaginatedResult<Post> & { total?: number }>;
	searchSubsites?(query: string, communities: boolean): Promise<{ items: SearchSubsite[]; total: number }>;
	getTopics?(): Promise<SearchSubsite[]>;
	searchComments?(options?: SearchCommentsOptions): Promise<SearchCommentsResult>;
	getDrafts?(offset?: number): Promise<Post[]>;
	getBookmarkedPosts?(offset?: number): Promise<Post[]>;
	getBookmarkedComments?(lastSortingValue?: number): Promise<PaginatedResult<Comment>>;

	// Редактор
	getEditorEntry?(postId: number): Promise<DtfEditorEntry>;
	saveDraft?(entry: DtfEditorEntry): Promise<DtfEditorEntry>;
	copyPostToDraft?(postId: number): Promise<number>;
	getContentControls?(postId: number): Promise<ContentControls>;
	deletePost?(postId: number): Promise<void>;
	uploadMedia?(file: File, options?: UploadOptions): Promise<UploadResult>;
	getSubsites?(): Promise<SubsiteItem[]>;
	getCommentPermissions?(postId: number): Promise<CommentPermission>;
	setCommentPermissions?(postId: number, permission: CommentPermission): Promise<void>;
	getPostHistory?(postId: number): Promise<PostHistoryVersion[]>;
	getPostHistoryVersion?(postId: number, versionId: number): Promise<DtfEditorEntry>;
}

export interface RealtimeCommentCreatedOrEditedEvent {
	type: 'comment_created' | 'comment_edited';
	comment: Comment;
	postId: number;
}

export interface RealtimeCommentVotedEvent {
	type: 'comment_voted';
	postId: number;
	commentId: number;
	fromReactionId: number;
	reactionId: number;
	reactionCount: number;
	actorId?: number;
}

export interface RealtimeCommentDonationEvent {
	type: 'change_donation_amount_for_comment';
	postId: number;
	commentId: number;
	amount: number;
}

export type RealtimeCommentEvent =
	| RealtimeCommentCreatedOrEditedEvent
	| RealtimeCommentVotedEvent
	| RealtimeCommentDonationEvent;

export interface RealtimeNotificationEvent {
	type: number;
	unread: number;
}

export interface MessengerAuthor {
	id: string;
	name: string;
	avatarUrl?: string;
	isVerified?: boolean;
	isBanned?: boolean;
}

export interface MessengerMedia {
	type: string;
	uuid?: string;
	url?: string;
	width?: number;
	height?: number;
}

export interface MessengerReply {
	id: string;
	authorName?: string;
	text: string;
}

export interface MessengerMessage {
	id: string;
	/** Временный локальный id для склейки оптимистичного сообщения с ответом сервера и WebSocket */
	idTmp?: number;
	channelId: string;
	type: number;
	/** -1 — отправляется локально, 1 — доставлено, 2 — прочитано */
	status: number;
	removed?: boolean;
	/** Unix-время создания в секундах (с дробной частью, как в ответах DTF) */
	dtCreated: number;
	isEdited?: boolean;
	author?: MessengerAuthor;
	text: string;
	media?: MessengerMedia[];
	replyTo?: MessengerReply;
	/** Ошибка локальной отправки */
	failed?: boolean;
}

export interface MessengerChannel {
	/** Внешний id диалога (в ЛС 1-на-1 — userId собеседника; используется в запросах /v2.1/m/*) */
	id: string;
	/** Канонический id канала на сервере */
	idOriginal: string;
	/** 1 — личный диалог, 2 — групповой чат */
	type: number;
	title: string;
	avatarUrl?: string;
	/** Unix-время в секундах */
	dtCreated: number;
	dtUpdated: number;
	unreadCount: number;
	isMuted?: boolean;
	isBanned?: boolean;
	isIgnored?: boolean;
	isVerified?: boolean;
	isPlus?: boolean;
	isPro?: boolean;
	lastMessage?: MessengerMessage;
}

export type RealtimeMessengerEvent =
	| { type: 'addMessage'; channelId: string; message: MessengerMessage; channel?: MessengerChannel; counter?: number }
	| { type: 'messageEdited'; channelId?: string; messageId: string; text: string; counter?: number }
	| { type: 'messagesRemoved'; channelId?: string; messagesIds: string[]; counter?: number }
	/** `isSelf` — диалог прочитали мы сами на другом устройстве, а не собеседник */
	| { type: 'markAsRead'; channelId: string; beforeTime?: number; isSelf?: boolean; counter?: number }
	| { type: 'counterChanged'; counter: number };

export interface RealtimeSubscriptionOptions {
	onReady?: (info: { reconnected: boolean }) => void;
	onError?: (error: Error) => void;
}
