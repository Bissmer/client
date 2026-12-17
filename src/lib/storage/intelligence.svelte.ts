import { persistedState } from './persisted.svelte';
import { isObject } from '$lib/isObject';
import { isSecureUrl, originOf } from '$lib/secureUrl';

/*
 * Настройки Generative Intelligence: включено ли, какой провайдер выбран, и у каждого провайдера свои адрес и модели.
 * Ключи лежат отдельно, в слое secrets: они не попадают в экспорт настроек и уходят только на адрес своего провайдера.
 */

export type ProviderId = 'google' | 'openai' | 'mistral' | 'openrouter' | 'custom';

/** Задачи, под которые выбирается модель: текст, решения (decision-модели: вероятности вместо текста) и векторы */
export type Role = 'llm' | 'decision' | 'embedding';
/** Где выбирается модель: задачи и отдельная текстовая модель для предлагаемых ответов и персоны (пусто — как для текста) */
export type ModelSlot = Role | 'reply';

export interface Provider {
	id: ProviderId;
	name: string;
	/** Адрес OpenAI-совместимого API, без `/chat/completions` */
	baseUrl: string;
	/** Модели, пока пользователь не выбрал свои */
	models: Record<Role, string>;
	/** Где получить ключ; без ссылки ключ необязателен (локальный сервер) */
	keyUrl?: string;
	/** Как провайдер принимает decision-модели: родной API Google или System One (OpenRouter); без поля их нет */
	decisions?: 'google' | 'systemone';
	/** Добавка к `/models`, если по умолчанию провайдер показывает не все модели */
	modelsQuery?: string;
}

export const PROVIDERS: readonly Provider[] = [
	{
		id: 'google',
		name: 'Google Gemini',
		baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
		models: { llm: 'gemini-flash-latest', decision: 'gemini-decision-1', embedding: 'gemini-embedding-2' },
		keyUrl: 'https://aistudio.google.com/apikey',
		decisions: 'google'
	},
	{
		id: 'openai',
		name: 'OpenAI',
		baseUrl: 'https://api.openai.com/v1',
		models: { llm: 'gpt-5-mini', decision: '', embedding: 'text-embedding-3-small' },
		keyUrl: 'https://platform.openai.com/api-keys'
	},
	{
		id: 'mistral',
		name: 'Mistral',
		baseUrl: 'https://api.mistral.ai/v1',
		models: { llm: 'mistral-small-latest', decision: '', embedding: 'mistral-embed' },
		keyUrl: 'https://console.mistral.ai/api-keys'
	},
	{
		id: 'openrouter',
		name: 'OpenRouter',
		baseUrl: 'https://openrouter.ai/api/v1',
		models: { llm: 'google/gemini-2.5-flash', decision: 'morph/reflex', embedding: 'google/gemini-embedding-2' },
		keyUrl: 'https://openrouter.ai/keys',
		decisions: 'systemone',
		// Без этого OpenRouter прячет decision- и векторные модели
		modelsQuery: '?output_modalities=all'
	},
	{
		id: 'custom',
		name: 'Свой сервер',
		baseUrl: 'http://localhost:11434/v1',
		models: { llm: '', decision: '', embedding: '' },
		decisions: 'systemone'
	}
];

interface ProviderOverride {
	baseUrl?: string;
	models?: Partial<Record<ModelSlot, string>>;
}

interface IntelligenceSettings {
	enabled: boolean;
	providerId: ProviderId;
	providers: Partial<Record<ProviderId, ProviderOverride>>;
}

/** Всё, что нужно для запроса к провайдеру */
export interface Endpoint {
	baseUrl: string;
	apiKey: string;
	models: Record<ModelSlot, string>;
}

const settings = persistedState<IntelligenceSettings>('redtf:settings:intelligence', { enabled: false, providerId: 'google', providers: {} });
// Формат ключей не меняется: вкладка со старой версией из кэша и откат релиза должны читать их как раньше.
// `migrate` разбирает записи вида `{ key }`
const keys = persistedState<Partial<Record<ProviderId, string>>>('redtf:secrets:intelligence-keys', {}, 1, (saved) =>
	Object.fromEntries(Object.entries(saved as Record<string, { key?: unknown }>).flatMap(([id, v]) => (typeof v?.key === 'string' ? [[id, v.key]] : [])))
);
/*
 * Сервер, для которого введён ключ. Ключ уходит только туда: адрес в настройках может смениться из резервной копии
 * или синхронизации. `''` — своего адреса на момент ввода не было: ключ работает с адресом провайдера по умолчанию,
 * а к своему адресу его привязывает только ввод адреса пользователем. Записи нет у ключей, сохранённых до привязки:
 * они привязываются при запуске
 */
const origins = persistedState<Partial<Record<ProviderId, string>>>('redtf:secrets:intelligence-key-origins', {});

/**
 * Адрес, к которому сейчас привязан бы ключ провайдера: свой адрес, иначе адрес по умолчанию. У своего сервера
 * адрес по умолчанию — `''`: это заготовка, а не адрес пользователя. `undefined` — свой адрес не разобрать
 */
function currentOrigin(id: ProviderId): string | undefined {
	const own = settings.value.providers[id]?.baseUrl;
	const provider = PROVIDERS.find((p) => p.id === id);
	if (own) return originOf(own);
	return provider?.keyUrl ? originOf(provider.baseUrl) : '';
}

/** Запуск, до любого импорта: ключи без адреса привязываются к нынешнему адресу своего провайдера */
const unbound = (Object.keys(keys.value) as ProviderId[]).filter((id) => !Object.hasOwn(origins.value, id));
if (unbound.length) origins.rewrite({ ...origins.value, ...Object.fromEntries(unbound.map((id) => [id, currentOrigin(id) ?? ''])) });

/** Сохранённый ключ провайдера и подходит ли он нынешнему адресу. Единственное место, где ключ читают */
function storedKey(id: ProviderId): { key: string; origin?: string; matches: boolean } | undefined {
	const key = keys.value[id]?.trim();
	if (!key) return undefined;
	const origin = origins.value[id];
	// Постоянный адрес провайдера подменить нечем (свой адрес у него не задаётся и из снимка не принимается),
	// а смена адреса в релизе не должна отбирать ключи
	const fixed = !!PROVIDERS.find((p) => p.id === id)?.keyUrl && !settings.value.providers[id]?.baseUrl;
	return { key, origin, matches: fixed || (origin !== undefined && origin === currentOrigin(id)) };
}

/** «api.example.com/v1/» → «https://api.example.com/v1»; для удалённых серверов разрешён только HTTPS */
function normalizeBaseUrl(raw: string): string {
	let url = raw.trim().replace(/\/+$/, '');
	if (!url) return '';
	if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) url = `https://${url}`;
	if (!isSecureUrl(url)) throw new Error('Для удалённого сервера требуется HTTPS');
	return url;
}

/** Правка своих значений выбранного провайдера */
function patchProvider(patch: ProviderOverride) {
	const id = intelligence.provider.id;
	settings.patch({ providers: { ...settings.value.providers, [id]: { ...settings.value.providers[id], ...patch } } });
}

export const intelligence = {
	get enabled(): boolean {
		return settings.value.enabled === true;
	},
	setEnabled(enabled: boolean) {
		settings.patch({ enabled });
	},

	get provider(): Provider {
		return PROVIDERS.find((p) => p.id === settings.value.providerId) ?? PROVIDERS[0];
	},
	setProvider(id: ProviderId) {
		settings.patch({ providerId: id });
	},

	/** Адрес, ключ и модели выбранного провайдера с учётом того, что поменял пользователь. Ключ — только для нынешнего адреса */
	get endpoint(): Endpoint {
		const provider = this.provider;
		const own = settings.value.providers[provider.id] ?? {};
		const model = (role: Role) => own.models?.[role]?.trim() || provider.models[role];
		const llm = model('llm');
		const key = storedKey(provider.id);
		return {
			baseUrl: own.baseUrl || provider.baseUrl,
			apiKey: key?.matches ? key.key : '',
			models: { llm, decision: provider.decisions ? model('decision') : '', embedding: model('embedding'), reply: own.models?.reply?.trim() || llm }
		};
	},

	/** Ключ сохранён, но введён для другого адреса: origin того адреса (`''` — своего адреса тогда не было). Иначе `undefined` */
	get keyElsewhere(): string | undefined {
		const key = storedKey(this.provider.id);
		return key && !key.matches ? (key.origin ?? '') : undefined;
	},

	/** Ключ на месте (у провайдеров, где он нужен) и есть адрес. Ключ для другого адреса не даёт слать запросы и без ключа */
	get connected(): boolean {
		const { baseUrl, apiKey } = this.endpoint;
		return Boolean(baseUrl && (apiKey || !this.provider.keyUrl) && this.keyElsewhere === undefined);
	},

	setKey(key: string) {
		const id = this.provider.id;
		const { [id]: _, ...rest } = keys.value;
		// Адрес пишется раньше ключа: ключ без адреса при следующем запуске привязался бы к тому, что окажется в настройках
		if (key.trim()) origins.patch({ [id]: currentOrigin(id) ?? '' });
		keys.value = key.trim() ? { ...rest, [id]: key.trim() } : rest;
	},

	/**
	 * Убрать ключ провайдера, не обязательно выбранного: удаление пришло с другого устройства. Не записалось — ошибка
	 */
	removeKey(id: ProviderId) {
		const { [id]: _, ...rest } = keys.value;
		keys.commit(rest);
	},

	/** Пустое значение возвращает адрес провайдера по умолчанию. Ключ, введённый до своего адреса, привязывается к новому */
	setBaseUrl(url: string) {
		patchProvider({ baseUrl: normalizeBaseUrl(url) });
		const id = this.provider.id;
		if (keys.value[id] && origins.value[id] === '') origins.patch({ [id]: currentOrigin(id) ?? '' });
	},

	/** Ключи вместе с их адресами для резервной копии и синхронизации. Наружу они уходят только зашифрованными */
	exportKeys(): Partial<Record<ProviderId, { key: string; origin: string }>> {
		return Object.fromEntries(Object.entries(keys.value).map(([id, key]) => [id, { key, origin: origins.value[id as ProviderId] ?? '' }]));
	},

	/**
	 * Ключи из копии заменяют ключи тех же провайдеров и сохраняют свой адрес. Недоверенный ввод: негодное
	 * пропускается. Не записалось — ошибка
	 */
	importKeys(incoming: unknown) {
		if (!isObject(incoming)) return;
		for (const { id } of PROVIDERS) {
			const entry = incoming[id] as { key?: unknown; origin?: unknown } | undefined;
			if (typeof entry?.key !== 'string' || !entry.key.trim() || typeof entry.origin !== 'string') continue;
			origins.commit({ ...origins.value, [id]: entry.origin });
			keys.commit({ ...keys.value, [id]: entry.key.trim() });
		}
	},

	/** Пустое значение возвращает модель провайдера по умолчанию */
	setModel(role: ModelSlot, model: string) {
		const own = settings.value.providers[this.provider.id];
		patchProvider({ models: { ...own?.models, [role]: model.trim() } });
	}
};
