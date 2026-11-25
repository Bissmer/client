import { persistedState } from './persisted.svelte';

/*
 * Настройки Generative Intelligence: включено ли, какой провайдер выбран, и у каждого провайдера свои адрес и модели.
 * Ключи лежат отдельно, в слое secrets: они не попадают в экспорт настроек и уходят только на адрес своего провайдера.
 */

export type ProviderId = 'google' | 'openai' | 'mistral' | 'openrouter' | 'custom';

/** Задачи, под которые выбирается модель: текст, решения (decision-модели: вероятности вместо текста) и векторы */
export type Role = 'llm' | 'decision' | 'embedding';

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
	models?: Partial<Record<Role, string>>;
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
	models: Record<Role, string>;
}

const settings = persistedState<IntelligenceSettings>('redtf:settings:intelligence', { enabled: false, providerId: 'google', providers: {} });
const keys = persistedState<Partial<Record<ProviderId, string>>>('redtf:secrets:intelligence-keys', {});

/** «api.example.com/v1/» → «https://api.example.com/v1» */
function normalizeBaseUrl(raw: string): string {
	const url = raw.trim().replace(/\/+$/, '');
	return !url || /^https?:\/\//i.test(url) ? url : `https://${url}`;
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

	/** Адрес, ключ и модели выбранного провайдера с учётом того, что поменял пользователь */
	get endpoint(): Endpoint {
		const provider = this.provider;
		const own = settings.value.providers[provider.id] ?? {};
		const model = (role: Role) => own.models?.[role]?.trim() || provider.models[role];
		return {
			baseUrl: own.baseUrl || provider.baseUrl,
			apiKey: keys.value[provider.id]?.trim() ?? '',
			models: { llm: model('llm'), decision: provider.decisions ? model('decision') : '', embedding: model('embedding') }
		};
	},

	/** Ключ на месте (у провайдеров, где он нужен) и есть адрес */
	get connected(): boolean {
		const { baseUrl, apiKey } = this.endpoint;
		return Boolean(baseUrl && (apiKey || !this.provider.keyUrl));
	},

	setKey(key: string) {
		const id = this.provider.id;
		const { [id]: _, ...rest } = keys.value;
		keys.value = key.trim() ? { ...rest, [id]: key.trim() } : rest;
	},

	/** Пустое значение возвращает адрес провайдера по умолчанию */
	setBaseUrl(url: string) {
		patchProvider({ baseUrl: normalizeBaseUrl(url) });
	},

	/** Пустое значение возвращает модель провайдера по умолчанию */
	setModel(role: Role, model: string) {
		const own = settings.value.providers[this.provider.id];
		patchProvider({ models: { ...own?.models, [role]: model.trim() } });
	}
};
