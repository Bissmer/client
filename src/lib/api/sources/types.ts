import { isSecureUrl } from '$lib/secureUrl';

/**
 * Встроенный источник синхронизации. Его манифест — константа в коде: проверку манифеста он не проходит,
 * поэтому извне источник с таким id не придёт. Его токен не попадает ни в копию, ни в синхронизацию
 */
export const SYNC_SOURCE_ID = 'redtf-sync';

/**
 * Тип авторизации источника данных.
 * - 'none': публичный API, авторизация не требуется.
 * - 'bio_verification': re:connect, авторизация через проверочный код в Bio пользователя на DTF.
 * - 'token_header': ручной ввод API-ключа пользователем.
 * - 'oauth2_pkce': стандартная авторизация OAuth2 Authorization Code + PKCE.
 */
export type SourceAuthType = 'none' | 'bio_verification' | 'token_header' | 'oauth2_pkce';

/**
 * Разрешение для источника данных.
 * Запрашивается только для действий, отправляющих или модифицирующих контент (write/mutate).
 */
export interface SourcePermission {
	id: string; // Например, 'write:comments', 'mutate:comments:replace'
	target?: string; // ID целевого источника (например, 'dtf'), для которого происходит модификация
	description: string; // Человекочитаемое описание разрешения для UI
	required?: boolean; // Принудительное разрешение, без которого источник не может функционировать
}

/**
 * Поддерживаемые трансформации полей при декларативном маппинге ответов источника.
 */
export const MAPPING_TRANSFORMS = ['string', 'number', 'unixToIso', 'leonardoImage'] as const;
export type MappingTransform = (typeof MAPPING_TRANSFORMS)[number];

/**
 * Описание маппинга одного поля.
 */
export interface FieldMapping {
	from: string; // путь через точки к свойству (например, 'data.text' или 'id')
	as?: MappingTransform; // преобразование из белого списка
}

/**
 * Декларативная схема маппинга ответа эндпоинта.
 */
export interface EndpointMapping {
	items?: string; // путь к списку сущностей (например, 'data'); если опущен, корень ответа
	keyedBy?: string; // по пути `items` не список, а объект: его ключ кладётся в это поле элемента
	last?: string; // путь внутри записи к массиву; элементом становится его последняя запись
	emptyStatuses?: number[]; // HTTP-коды, означающие отсутствие данных (например, [404])
	fields?: Record<string, FieldMapping>; // сопоставление полей
}

/**
 * Описание конечной точки (endpoint) API источника.
 */
export interface SourceEndpoint {
	label: string; // Человекочитаемое название действия (например, «Получение комментариев поста»)
	description: string; // Описание того, что делает конечная точка
	path: string; // Относительный путь (например, '/comments/{postId}')
	method: 'GET' | 'POST' | 'PUT' | 'DELETE';
	params?: Record<string, string>; // Шаблоны параметров запроса
	timeoutMs?: number; // Таймаут запроса в мс (до 15000)
	paged?: boolean; // false для источников без пагинации (загружаемых один раз на пост)
	mapping?: EndpointMapping; // Декларативный маппинг ответа
}

/**
 * Зависимость от другого источника данных.
 */
export interface SourceDependency {
	sourceId: string; // ID зависимого источника (например, 'dtf-official')
	reason: string; // Объяснение причины зависимости
}

/**
 * Манифест внешнего источника данных (redtf-source.json).
 */
export interface SourceManifest {
	manifestVersion: number; // Версия спецификации манифеста (на данный момент 1)
	id: string; // Уникальный строковый идентификатор источника
	name: string; // Отображаемое название источника
	description: string; // Описание источника
	version: string; // Версия источника (например, '1.0.0')
	author: {
		name: string;
		url?: string;
	};
	icon?: string; // Ссылка на иконку
	homepage?: string; // Домашняя страница проекта
	tags?: string[]; // Теги для категоризации

	api: {
		baseUrl: string; // Базовый URL API сервера
		defaultHeaders?: Record<string, string>; // Заголовки по умолчанию
	};

	auth: {
		type: SourceAuthType;
		bioVerification?: {
			challengeEndpoint: string;
			challengeMethod: 'GET' | 'POST';
			verifyEndpoint: string;
			verifyMethod: 'GET' | 'POST';
			tokenHeader: string;
			tokenPrefix?: string;
		};
		tokenHeader?: {
			headerName: string;
			inputLabel: string;
		};
		oauth2?: {
			authorizationUrl: string;
			tokenUrl: string;
			clientId: string;
			scopes: string[];
			tokenHeader: string;
			tokenPrefix?: string;
		};
	};

	permissions: SourcePermission[];
	endpoints: Record<string, SourceEndpoint>;
	dependencies?: SourceDependency[];

	responseFormat: 'redtf-native' | 'mapped'; // 'redtf-native' или декларативно преобразованный 'mapped'
	responseMapping: null; // Зарезервировано для v2 (JSONPath маппинг)
}

/**
 * Состояние подключенного источника данных в локальном хранилище.
 */
export interface SourceState {
	manifestUrl: string; // URL, с которого был загружен манифест
	manifest: SourceManifest; // Кэшированный манифест
	enabled: boolean; // Включен ли источник
	grantedPermissions: string[]; // Список предоставленных разрешений (формат: 'id' или 'id:target')
	addedAt: number; // Время добавления источника (timestamp)
	lastUpdated: number; // Время последнего обновления манифеста (timestamp)
	isBuiltin: boolean; // Флаг встроенного источника (нельзя удалить, только выключить)
	needsReview?: boolean; // Пришёл из копии или с другого устройства: до включения нужно показать разрешения. Поле устройства
}

/**
 * Состояние отложенной очистки Bio (используется для bio_verification).
 */
export interface PendingBioCleanup {
	originalBio: string; // Исходный текст био пользователя до начала верификации
	sourceId: string; // ID верифицируемого источника
	code: string; // Код подтверждения, записанный в био
	timestamp: number; // Время записи кода (timestamp)
	dtfUserId: number; // Идентификатор пользователя, начавшего верификацию
	hasSecret?: boolean; // Сервер выдал секрет для verify. Сам секрет хранится только в памяти вкладки: без него проверку начинают заново
	origin?: string; // Сервер, выдавший код. Код и секрет уходят только на него. Нет у записей, сделанных до этого поля
	unseen?: boolean; // Последняя очистка прочитала профиль и не нашла код: DTF отстаёт или его стёрли вручную. Что кода там нет, неизвестно
}

/**
 * Строгий Type Guard для валидации структуры SourceManifest.
 * Проверяет обязательные поля, их типы и безопасность API URL.
 */
/**
 * Проверяет, является ли URL безопасным веб-адресом (http/https).
 */
function isSafeWebUrl(url: string): boolean {
	try {
		const parsed = new URL(url);
		return parsed.protocol === 'https:' || parsed.protocol === 'http:';
	} catch {
		return false;
	}
}

/**
 * Проверяет, является ли имя HTTP-заголовка валидным токеном согласно RFC 7230.
 */
function isValidHeaderName(name: string): boolean {
	return /^[a-zA-Z0-9!#$%&'*+-.^_`|~]+$/.test(name);
}

/**
 * Проверяет безопасность относительного пути (защита от URL hijacking и XSS).
 * Ведущие слэши отбрасываются при сборке адреса, поэтому `/https://…` — тоже чужой хост.
 */
function isSafeRelativePath(path: string): boolean {
	try {
		const decoded = decodeURIComponent(path.trim());
		return !decoded.startsWith('//') &&
			!/[\\\r\n\t\0]/.test(decoded) &&
			!decoded.includes('..') &&
			!/^\/*[a-z][a-z0-9+.-]*:/i.test(decoded);
	} catch {
		return false;
	}
}

/**
 * Проверяет безопасность пути для извлечения свойств (защита от Prototype Pollution).
 */
export function isSafePath(path: string): boolean {
	if (typeof path !== 'string') return false;
	const trimmed = path.trim();
	if (!trimmed) return false;
	const parts = trimmed.split('.');
	for (const part of parts) {
		if (part === '__proto__' || part === 'prototype' || part === 'constructor') {
			return false;
		}
		if (!/^[a-zA-Z0-9_]+$/.test(part)) {
			return false;
		}
	}
	return true;
}

/**
 * Проверяет валидность структуры EndpointMapping.
 */
export function isValidEndpointMapping(obj: unknown): boolean {
	if (typeof obj !== 'object' || obj === null || Array.isArray(obj)) {
		return false;
	}
	const mapping = obj as Record<string, any>;
	if (mapping.items !== undefined) {
		if (typeof mapping.items !== 'string' || (mapping.items.length > 0 && !isSafePath(mapping.items))) {
			return false;
		}
	}
	for (const path of [mapping.keyedBy, mapping.last]) {
		if (path !== undefined && (typeof path !== 'string' || !isSafePath(path))) {
			return false;
		}
	}
	// Ключ становится свойством элемента, поэтому это имя, а не путь
	if (mapping.keyedBy?.includes('.')) {
		return false;
	}
	if (mapping.emptyStatuses !== undefined) {
		if (!Array.isArray(mapping.emptyStatuses)) {
			return false;
		}
		for (const status of mapping.emptyStatuses) {
			if (typeof status !== 'number' || !Number.isInteger(status) || status < 100 || status > 599) {
				return false;
			}
		}
	}
	if (mapping.fields !== undefined) {
		if (typeof mapping.fields !== 'object' || mapping.fields === null || Array.isArray(mapping.fields)) {
			return false;
		}
		for (const [key, val] of Object.entries(mapping.fields)) {
			if (typeof key !== 'string' || !/^[a-zA-Z0-9_]+$/.test(key) || key === '__proto__' || key === 'prototype' || key === 'constructor') {
				return false;
			}
			if (typeof val !== 'object' || val === null || Array.isArray(val)) {
				return false;
			}
			const field = val as Record<string, any>;
			if (typeof field.from !== 'string' || !isSafePath(field.from)) {
				return false;
			}
			if (field.as !== undefined && !MAPPING_TRANSFORMS.includes(field.as)) {
				return false;
			}
		}
	}
	return true;
}

/**
 * Безопасно объединяет базовый URL источника и относительный путь эндпоинта.
 * Сохраняет subpaths (например, /api/v1) в baseUrl и гарантирует сохранение origin.
 */
export function resolveSourceUrl(baseUrl: string, path: string): string {
	const base = new URL(baseUrl.endsWith('/') ? baseUrl : baseUrl + '/');
	const resolved = new URL(path.trim().replace(/^\/+/, ''), base);
	if (!isSafeRelativePath(path) || resolved.origin !== base.origin) {
		throw new Error(`Unsafe source endpoint path: ${path}`);
	}
	return resolved.href;
}

export function isSourceManifest(obj: unknown, isBuiltin = false): obj is SourceManifest {
	if (typeof obj !== 'object' || obj === null || Array.isArray(obj)) {
		return false;
	}

	const manifest = obj as Record<string, any>;

	// 1. Метаданные
	if (typeof manifest.manifestVersion !== 'number' || manifest.manifestVersion <= 0) {
		return false;
	}
	// Валидация ID источника (только безопасные символы для исключения коллизий в composite ID)
	if (typeof manifest.id !== 'string' || !/^[a-z0-9-_]+$/i.test(manifest.id)) {
		return false;
	}

	const primaryReserved = ['dtf', 'dtf-official', SYNC_SOURCE_ID];
	const builtinIds = ['dtf-deleted-comments', 'dtf-extended-feed'];
	const lowerId = manifest.id.toLowerCase();

	if (primaryReserved.includes(lowerId)) {
		return false;
	}
	if (!isBuiltin && builtinIds.includes(lowerId)) {
		return false;
	}
	if (typeof manifest.name !== 'string' || manifest.name.trim() === '') {
		return false;
	}
	if (typeof manifest.description !== 'string') {
		return false;
	}
	if (typeof manifest.version !== 'string' || manifest.version.trim() === '') {
		return false;
	}

	// 2. Автор
	if (typeof manifest.author !== 'object' || manifest.author === null || Array.isArray(manifest.author)) {
		return false;
	}
	if (typeof manifest.author.name !== 'string' || manifest.author.name.trim() === '') {
		return false;
	}
	if (manifest.author.url !== undefined) {
		if (typeof manifest.author.url !== 'string' || !isSafeWebUrl(manifest.author.url)) {
			return false;
		}
	}

	// 3. Опциональные поля метаданных
	if (manifest.icon !== undefined) {
		if (typeof manifest.icon !== 'string' || !isSafeWebUrl(manifest.icon)) {
			return false;
		}
	}
	if (manifest.homepage !== undefined) {
		if (typeof manifest.homepage !== 'string' || !isSafeWebUrl(manifest.homepage)) {
			return false;
		}
	}
	if (manifest.tags !== undefined) {
		if (!Array.isArray(manifest.tags) || !manifest.tags.every((tag) => typeof tag === 'string')) {
			return false;
		}
	}

	// 4. API Подключение
	if (typeof manifest.api !== 'object' || manifest.api === null || Array.isArray(manifest.api)) {
		return false;
	}
	const api = manifest.api as Record<string, any>;
	if (typeof api.baseUrl !== 'string' || api.baseUrl.trim() === '') {
		return false;
	}
	if (!isSecureUrl(api.baseUrl)) {
		return false;
	}
	if (api.defaultHeaders !== undefined) {
		if (typeof api.defaultHeaders !== 'object' || api.defaultHeaders === null || Array.isArray(api.defaultHeaders)) {
			return false;
		}
		for (const [key, val] of Object.entries(api.defaultHeaders)) {
			if (typeof key !== 'string' || typeof val !== 'string' || !isValidHeaderName(key)) {
				return false;
			}
		}
	}

	// 5. Авторизация
	if (typeof manifest.auth !== 'object' || manifest.auth === null || Array.isArray(manifest.auth)) {
		return false;
	}
	const auth = manifest.auth as Record<string, any>;
	const validAuthTypes: SourceAuthType[] = ['none', 'bio_verification', 'token_header', 'oauth2_pkce'];
	if (!validAuthTypes.includes(auth.type)) {
		return false;
	}

	if (auth.type === 'bio_verification') {
		if (typeof auth.bioVerification !== 'object' || auth.bioVerification === null || Array.isArray(auth.bioVerification)) {
			return false;
		}
		const bv = auth.bioVerification as Record<string, any>;
		if (typeof bv.challengeEndpoint !== 'string' || !isSafeRelativePath(bv.challengeEndpoint)) {
			return false;
		}
		if (bv.challengeMethod !== 'GET' && bv.challengeMethod !== 'POST') {
			return false;
		}
		if (typeof bv.verifyEndpoint !== 'string' || !isSafeRelativePath(bv.verifyEndpoint)) {
			return false;
		}
		if (bv.verifyMethod !== 'GET' && bv.verifyMethod !== 'POST') {
			return false;
		}
		if (typeof bv.tokenHeader !== 'string' || bv.tokenHeader.trim() === '' || !isValidHeaderName(bv.tokenHeader)) {
			return false;
		}
		if (bv.tokenPrefix !== undefined && typeof bv.tokenPrefix !== 'string') {
			return false;
		}
	}

	if (auth.type === 'token_header') {
		if (typeof auth.tokenHeader !== 'object' || auth.tokenHeader === null || Array.isArray(auth.tokenHeader)) {
			return false;
		}
		const th = auth.tokenHeader as Record<string, any>;
		if (typeof th.headerName !== 'string' || th.headerName.trim() === '' || !isValidHeaderName(th.headerName)) {
			return false;
		}
		if (typeof th.inputLabel !== 'string' || th.inputLabel.trim() === '') {
			return false;
		}
	}

	if (auth.type === 'oauth2_pkce') {
		if (typeof auth.oauth2 !== 'object' || auth.oauth2 === null || Array.isArray(auth.oauth2)) {
			return false;
		}
		const oa = auth.oauth2 as Record<string, any>;
		if (typeof oa.authorizationUrl !== 'string' || oa.authorizationUrl.trim() === '') {
			return false;
		}
		if (!isSecureUrl(oa.authorizationUrl)) {
			return false;
		}
		if (typeof oa.tokenUrl !== 'string' || oa.tokenUrl.trim() === '') {
			return false;
		}
		if (!isSecureUrl(oa.tokenUrl)) {
			return false;
		}
		if (typeof oa.clientId !== 'string' || oa.clientId.trim() === '') {
			return false;
		}
		if (!Array.isArray(oa.scopes) || !oa.scopes.every((s) => typeof s === 'string')) {
			return false;
		}
		if (typeof oa.tokenHeader !== 'string' || oa.tokenHeader.trim() === '' || !isValidHeaderName(oa.tokenHeader)) {
			return false;
		}
		if (oa.tokenPrefix !== undefined && typeof oa.tokenPrefix !== 'string') {
			return false;
		}
	}

	// 6. Разрешения (Permissions)
	if (!Array.isArray(manifest.permissions)) {
		return false;
	}
	for (const perm of manifest.permissions) {
		if (typeof perm !== 'object' || perm === null || Array.isArray(perm)) {
			return false;
		}
		if (typeof perm.id !== 'string' || perm.id.trim() === '') {
			return false;
		}
		if (perm.target !== undefined && typeof perm.target !== 'string') {
			return false;
		}
		if (typeof perm.description !== 'string') {
			return false;
		}
		if (perm.required !== undefined && typeof perm.required !== 'boolean') {
			return false;
		}
	}

	// 7. Конечные точки (Endpoints)
	if (typeof manifest.endpoints !== 'object' || manifest.endpoints === null || Array.isArray(manifest.endpoints)) {
		return false;
	}
	for (const [key, val] of Object.entries(manifest.endpoints)) {
		if (typeof key !== 'string' || key.trim() === '') {
			return false;
		}
		if (typeof val !== 'object' || val === null || Array.isArray(val)) {
			return false;
		}
		const ep = val as Record<string, any>;
		if (typeof ep.label !== 'string' || ep.label.trim() === '') {
			return false;
		}
		if (typeof ep.description !== 'string') {
			return false;
		}
		if (typeof ep.path !== 'string' || !isSafeRelativePath(ep.path)) {
			return false;
		}
		const validMethods = ['GET', 'POST', 'PUT', 'DELETE'];
		if (!validMethods.includes(ep.method)) {
			return false;
		}
		if (ep.params !== undefined) {
			if (typeof ep.params !== 'object' || ep.params === null || Array.isArray(ep.params)) {
				return false;
			}
			for (const [paramKey, paramVal] of Object.entries(ep.params)) {
				if (typeof paramKey !== 'string' || typeof paramVal !== 'string') {
					return false;
				}
			}
		}
		if (ep.timeoutMs !== undefined) {
			if (typeof ep.timeoutMs !== 'number' || !Number.isFinite(ep.timeoutMs) || ep.timeoutMs <= 0 || ep.timeoutMs > 15000) {
				return false;
			}
		}
		if (ep.paged !== undefined && typeof ep.paged !== 'boolean') {
			return false;
		}
		if (ep.mapping !== undefined) {
			if (!isValidEndpointMapping(ep.mapping)) {
				return false;
			}
		}
	}

	// 8. Зависимости (Dependencies)
	if (manifest.dependencies !== undefined) {
		if (!Array.isArray(manifest.dependencies)) {
			return false;
		}
		for (const dep of manifest.dependencies) {
			if (typeof dep !== 'object' || dep === null || Array.isArray(dep)) {
				return false;
			}
			if (typeof dep.sourceId !== 'string' || dep.sourceId.trim() === '') {
				return false;
			}
			if (typeof dep.reason !== 'string') {
				return false;
			}
		}
	}

	// 9. Формат и отображение
	if (manifest.responseFormat !== 'redtf-native' && manifest.responseFormat !== 'mapped') {
		return false;
	}
	if (manifest.responseFormat === 'mapped') {
		const hasAnyMapping = Object.values(manifest.endpoints).some(
			(ep: any) => ep && typeof ep.mapping === 'object' && ep.mapping !== null
		);
		if (!hasAnyMapping) {
			return false;
		}
	}
	if (manifest.responseMapping !== null && manifest.responseMapping !== undefined) {
		return false;
	}

	return true;
}
