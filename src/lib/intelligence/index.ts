import type { Comment, Post } from '$lib/api/types';
import { getLeonardoUrl, isAnimatedMedia } from '$lib/api/utils';
import { intelligence, type Role } from '$lib/storage/intelligence.svelte';
import { isSecureUrl } from '$lib/secureUrl';
import { scoreOf } from '$lib/reactions';
import type { ReplyTone } from '$lib/storage/settings.svelte';

/*
 * Generative Intelligence: запросы к OpenAI-совместимому API выбранного провайдера прямо из браузера.
 * Три вызова на все случаи: generate (текст, можно потоком), decide (решения decision-моделью), embed (векторы текстов и картинок).
 * Размышления моделей (<think> и подобные) в ответ не попадают.
 */

export interface Message {
	role: 'system' | 'user' | 'assistant';
	content: string;
}

export interface GenerateOptions {
	/** Системная инструкция первым сообщением */
	system?: string;
	temperature?: number;
	/** Своя модель вместо текстовой модели провайдера */
	model?: string;
	/** Просить ответ в JSON (response_format: json_object) */
	json?: boolean;
	signal?: AbortSignal;
	/** Ответ потоком: вызывается с уже пришедшим текстом, пока модель пишет */
	onText?: (text: string) => void;
}

export interface ModelInfo {
	id: string;
	name?: string;
	/** Для какой задачи модель; без вида — модель не для нас (картинки, звук, агенты) */
	kind?: Role;
}

/*
 * Вопрос decision-модели. Она не пишет текст, а сразу отвечает вероятностями, поэтому выходных токенов нет:
 * noul — да или нет, choice — один вариант из criteria { ключ: описание }, score — уровень шкалы criteria [от меньшего к большему]
 */
export type Question =
	| { type: 'noul'; instructions: string }
	| { type: 'choice'; instructions: string; criteria: Record<string, string> }
	| { type: 'score'; instructions: string; criteria: string[] };

/** noul — вероятность «да»; score — ожидаемый номер уровня (0 — первый); probabilities — по вариантам или уровням */
export type Answer<Q extends Question> = Q extends { type: 'noul' }
	? { noul: number }
	: Q extends { type: 'choice'; criteria: infer C }
		? { choice: Extract<keyof C, string>; probabilities: Record<string, number> }
		: { score: number; probabilities: Record<string, number> };

const THINK_TAGS = 'think|thinking|thought|reasoning';
const THINK_BLOCK = new RegExp(`<(${THINK_TAGS})>[\\s\\S]*?(?:</\\1>|$)`, 'gi');
// Шаблон чата сам открыл размышление, и модель пишет только закрывающий тег: всё до него — размышления
const THINK_TAIL = new RegExp(`^[\\s\\S]*</(?:${THINK_TAGS})>`, 'i');

/** Убирает из ответа размышления модели, в том числе ещё не закрытые (ответ идёт потоком) */
export function stripThinking(text: string): string {
	return text.replace(THINK_BLOCK, '').replace(THINK_TAIL, '').trim();
}

// Частые ошибки понятнее по-русски; остальные (неизвестная модель, неверный запрос) объясняет сам провайдер
const STATUS_TEXT: Record<number, string> = {
	401: 'Провайдер не принял ключ',
	403: 'Провайдер не принял ключ',
	402: 'На счёте провайдера закончились средства',
	429: 'Слишком много запросов или исчерпан лимит, попробуйте позже',
	503: 'Модель сейчас перегружена, попробуйте позже или выберите другую'
};

async function errorText(res: Response): Promise<string> {
	if (STATUS_TEXT[res.status]) return STATUS_TEXT[res.status];
	const raw = await res.json().catch(() => null);
	// Google отвечает массивом [{ error }], остальные — объектом { error }
	const data = Array.isArray(raw) ? raw[0] : raw;
	const message = data?.error?.message ?? (typeof data?.error === 'string' ? data.error : data?.message);
	return typeof message === 'string' && message.trim() ? message.trim() : `Провайдер ответил ошибкой ${res.status}`;
}

/** Запрос к провайдеру. `google` — родной API Gemini: адрес без `/openai` и ключ в своём заголовке, Bearer он не принимает */
async function request(path: string, { body, signal, google = false }: { body?: object; signal?: AbortSignal; google?: boolean } = {}): Promise<Response> {
	if (!intelligence.connected) throw new Error('Укажите ключ провайдера в настройках Generative Intelligence');
	const { baseUrl, apiKey } = intelligence.endpoint;
	if (!isSecureUrl(baseUrl)) throw new Error('Для удалённого сервера требуется HTTPS');
	const headers: Record<string, string> = body ? { 'Content-Type': 'application/json' } : {};
	if (apiKey && google) headers['x-goog-api-key'] = apiKey;
	else if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
	let res: Response;
	try {
		res = await fetch((google ? baseUrl.replace(/\/openai$/, '') : baseUrl) + path, { method: body ? 'POST' : 'GET', headers, body: body && JSON.stringify(body), signal, ...(apiKey && { redirect: 'error' as const }) });
	} catch (e) {
		if (signal?.aborted) throw e;
		throw new Error('Не удалось связаться с провайдером: нет сети или он не принимает запросы из браузера');
	}
	if (!res.ok) {
		const message = await errorText(res);
		throw RETRY_STATUS.has(res.status) ? new Transient(message) : new Error(message);
	}
	return res;
}

// Перегрузка и сбои провайдера обычно проходят за секунды: такие запросы повторяем
const RETRY_STATUS = new Set([429, 500, 502, 503, 504]);
const RETRY_DELAYS = [1000, 3000, 6000];

/** Временная ошибка: перегрузка или оборванный ответ, стоит попробовать снова. `partial` — что модель успела написать */
class Transient extends Error {
	partial: string;
	constructor(message: string, partial = '') {
		super(message);
		this.partial = partial;
	}
}

function pause(ms: number, signal?: AbortSignal) {
	return new Promise<void>((resolve, reject) => {
		const timer = setTimeout(resolve, ms);
		signal?.addEventListener('abort', () => (clearTimeout(timer), reject(signal.reason)), { once: true });
	});
}

/** Куски ответа в формате server-sent events: по объекту на строку `data: {…}` */
async function* events(res: Response): AsyncGenerator<any> {
	const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
	let buffer = '';
	// Google, оборвав поток, дописывает ошибку голым JSON без `data:`
	let rest = '';
	for (;;) {
		const { value, done } = await reader.read();
		// Последняя строка может прийти без перевода строки
		const lines = (buffer + (value ?? '') + (done ? '\n' : '')).split('\n');
		buffer = lines.pop()!;
		for (const line of lines) {
			const data = line.match(/^data:\s*(.+)/)?.[1].trim();
			if (data && data !== '[DONE]') yield JSON.parse(data);
			else if (!data && !/^(\w+:|:)/.test(line)) rest += line;
		}
		if (done) break;
	}
	if (!rest.trim()) return;
	const raw = (() => {
		try {
			return JSON.parse(rest);
		} catch {
			return null;
		}
	})();
	yield { error: (Array.isArray(raw) ? raw[0] : raw)?.error ?? {} };
}

const CONTINUE = 'Ответ оборвался. Продолжи его ровно с того места, где он остановился: не повторяй уже написанное и ничего не пиши перед продолжением.';

/** Начало ответа до последней целой строки или фразы: с него модель продолжит после обрыва */
function wholePart(text: string): string {
	let end = text.lastIndexOf('\n') + 1;
	for (const m of text.matchAll(/[.!?…]+[»")]*(?=\s|$)/g)) end = Math.max(end, m.index + m[0].length);
	return text.slice(0, end);
}

/** Склеивает написанное до обрыва с продолжением: новый пункт списка — с новой строки, остальное — через пробел */
function glue(done: string, rest: string): string {
	rest = rest.trimStart();
	if (!done || !rest) return done.trimEnd() || rest;
	return done.trimEnd() + (done.endsWith('\n') || /^[•*\-–]\s/.test(rest) ? '\n' : ' ') + rest;
}

/**
 * Текст от модели через `/chat/completions`. Перегрузку и оборванный поток повторяет с паузами.
 * Оборванный текст не пропадает: модель дописывает его с последней целой фразы (кроме JSON, его пишет заново)
 */
export async function generate(input: string | Message[], options: GenerateOptions = {}): Promise<string> {
	const { signal, onText, json } = options;
	const messages: Message[] = typeof input === 'string' ? [{ role: 'user', content: input }] : input;
	let done = '';
	for (let i = 0; ; i++) {
		try {
			const rest = await attempt(done ? [...messages, { role: 'assistant', content: done.trimEnd() }, { role: 'user', content: CONTINUE }] : messages, {
				...options,
				onText: onText && ((text) => onText(glue(done, text)))
			});
			const answer = glue(done, rest);
			if (!answer) throw new Error('Модель вернула пустой ответ');
			return answer;
		} catch (e) {
			if (!(e instanceof Transient) || signal?.aborted || i === RETRY_DELAYS.length) throw e;
			if (!json) done = wholePart(glue(done, e.partial));
		}
		await pause(RETRY_DELAYS[i], signal);
	}
}

/** Один запрос: ответ без размышлений, может быть пустым */
async function attempt(messages: Message[], { system, model, temperature, json, signal, onText }: GenerateOptions): Promise<string> {
	const res = await request('/chat/completions', {
		body: {
			model: model || intelligence.endpoint.models.llm,
			messages: system ? [{ role: 'system', content: system }, ...messages] : messages,
			temperature,
			response_format: json ? { type: 'json_object' } : undefined,
			stream: onText ? true : undefined
		},
		signal
	});

	let text = '';
	if (onText) {
		try {
			for await (const chunk of events(res)) {
				if (chunk.error) throw new Transient(STATUS_TEXT[chunk.error.code] ?? chunk.error.message ?? 'Провайдер оборвал ответ, попробуйте ещё раз');
				const delta = chunk.choices?.[0]?.delta?.content;
				if (typeof delta !== 'string' || !delta) continue;
				text += delta;
				// Недописанный тег в конце («<thi») ещё не ясно чем станет: не показываем
				onText(stripThinking(text.replace(/<\/?[a-z]*$/i, '')));
			}
		} catch (e) {
			if (signal?.aborted || e instanceof SyntaxError) throw e;
			// Провайдер или связь оборвали ответ посреди текста
			const partial = stripThinking(text);
			throw new Transient(e instanceof Transient ? e.message : 'Связь с провайдером оборвалась, попробуйте ещё раз', partial);
		}
	} else {
		text = (await res.json())?.choices?.[0]?.message?.content ?? '';
	}
	return stripThinking(text);
}

/**
 * Ответы decision-модели на именованные вопросы о тексте, за один запрос.
 * Только decision-модели: генерирующие для такого слишком дороги. Google принимает их на своём `/decisions`,
 * OpenRouter и совместимые — на `/systemone` (System One); вопросы и ответы у них одинаковые
 */
export async function decide<Qs extends Record<string, Question>>(text: string, questions: Qs, signal?: AbortSignal): Promise<{ [K in keyof Qs]: Answer<Qs[K]> }> {
	const { decisions } = intelligence.provider;
	const model = intelligence.endpoint.models.decision;
	if (!decisions || !model) throw new Error('Выберите decision-модель в настройках Generative Intelligence');
	const google = decisions === 'google';
	const res = await request(google ? '/decisions' : '/systemone', { body: { model, [google ? 'input' : 'state']: text, questions }, signal, google });
	const answers = (await res.json())?.answers;
	if (!answers) throw new Error('Decision-модель вернула пустой ответ');
	return answers;
}

/** Что превратить в вектор: текст или текст с картинками (адреса PNG или JPEG); всё вместе — один вектор */
export type EmbedInput = string | { text?: string; images?: string[] };

// Картинки понимают только мультимодальные векторные модели; остальным их не шлём
const MULTIMODAL_EMBEDDING = /gemini-embedding-2|multimodal/i;

/** Выбранная векторная модель понимает картинки */
export function embedsImages(): boolean {
	return MULTIMODAL_EMBEDDING.test(intelligence.endpoint.models.embedding);
}

/**
 * Картинка байтами в base64. Адрес провайдеру не отдаём: родной API Google ссылок не берёт,
 * а Vertex AI за OpenRouter не скачивает картинки DTF (их закрывает robots.txt)
 */
async function imageData(url: string, signal?: AbortSignal) {
	const res = await fetch(url, { signal }).catch((e) => {
		if (signal?.aborted) throw e;
		throw new Error('Не удалось загрузить картинку для вектора');
	});
	if (!res.ok) throw new Error('Не удалось загрузить картинку для вектора');
	const blob = await res.blob();
	let binary = '';
	for (const byte of new Uint8Array(await blob.arrayBuffer())) binary += String.fromCharCode(byte);
	return { mime: blob.type || 'image/jpeg', data: btoa(binary) };
}

/**
 * Векторы в том же порядке, что входы. Google — через родной `batchEmbedContents`: его OpenAI-совместимый `/embeddings`
 * картинок не принимает. Остальные — через `/embeddings`, картинки частями `image_url` с data URL (так их берёт OpenRouter)
 */
export async function embed(inputs: EmbedInput[], signal?: AbortSignal): Promise<number[][]> {
	if (!inputs.length) return [];
	const model = intelligence.endpoint.models.embedding;
	const items = await Promise.all(
		inputs.map(async (input) => {
			const { text, images = [] } = typeof input === 'string' ? { text: input } : input;
			return { text, images: await Promise.all(images.map((url) => imageData(url, signal))) };
		})
	);
	let vectors: number[][];

	if (intelligence.provider.id === 'google') {
		const requests = items.map(({ text, images }) => ({
			model: `models/${model}`,
			content: { parts: [...(text ? [{ text }] : []), ...images.map(({ mime, data }) => ({ inline_data: { mime_type: mime, data } }))] }
		}));
		const res = await request(`/models/${model}:batchEmbedContents`, { body: { requests }, signal, google: true });
		vectors = ((await res.json())?.embeddings ?? []).map((item: { values: number[] }) => item.values);
	} else {
		const multimodal = items.some((item) => item.images.length);
		const input = multimodal
			? items.map(({ text, images }) => ({
					content: [
						...(text ? [{ type: 'text', text }] : []),
						...images.map(({ mime, data }) => ({ type: 'image_url', image_url: { url: `data:${mime};base64,${data}` } }))
					]
				}))
			: items.map((item) => item.text ?? '');
		const res = await request('/embeddings', { body: { model, input }, signal });
		const data: { index: number; embedding: number[] }[] = (await res.json())?.data ?? [];
		vectors = data.toSorted((a, b) => a.index - b.index).map((item) => item.embedding);
	}

	if (vectors.length !== inputs.length) throw new Error('Провайдер вернул не все векторы');
	return vectors;
}

const DECISION_MODEL = /decision|decider/i;
const EMBEDDING_MODEL = /embed|bge|e5-/i;
// Не текстовые: озвучка, картинки, видео, музыка, живой голос, роботы, агенты
const NOT_TEXT_MODEL = /tts|image|banana|sora|lyria|transcribe|live|realtime|audio|robotics|computer-use|genie|whisper|dall-e|moderation|deep-research|antigravity|^aqa$/i;

/** Вид модели. OpenRouter прямо пишет, что модель выдаёт; у остальных судим по названию */
function kindOf(model: any, id: string): Role | undefined {
	const out: string[] | undefined = model?.architecture?.output_modalities;
	if (out) return out.includes('decisions') ? 'decision' : out.includes('embeddings') ? 'embedding' : out.join() === 'text' ? 'llm' : undefined;
	if (DECISION_MODEL.test(id)) return 'decision';
	if (EMBEDDING_MODEL.test(id)) return 'embedding';
	return NOT_TEXT_MODEL.test(id) ? undefined : 'llm';
}

/** Модели провайдера (`GET /models`) с видом каждой */
export async function listModels(signal?: AbortSignal): Promise<ModelInfo[]> {
	const res = await request('/models' + (intelligence.provider.modelsQuery ?? ''), { signal });
	const raw = await res.json().catch(() => null);
	const list: any[] = raw?.data ?? raw?.models ?? [];
	return list.flatMap((m) => {
		const id = String(m?.id ?? '').replace(/^models\//, '');
		return id ? [{ id, name: m?.display_name ?? m?.name, kind: kindOf(m, id) }] : [];
	});
}

const ENTITIES: Record<string, string> = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', laquo: '«', raquo: '»', mdash: '—', ndash: '–' };

function plain(html: unknown): string {
	if (typeof html !== 'string') return '';
	return html
		.replace(/<br\s*\/?>|<\/p>/gi, '\n')
		.replace(/<[^>]*>/g, '')
		.replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
		.replace(/&(\w+);/g, (m, name) => ENTITIES[name] ?? m)
		.trim();
}

/** Текст поста для модели: заголовок, абзацы, цитаты, списки, код и подписи к медиа */
export function postText(post: Pick<Post, 'title' | 'blocks'>): string {
	const parts = [plain(post.title)];
	for (const { type, data, hidden } of post.blocks ?? []) {
		if (hidden || !data) continue;
		if (type === 'text' || type === 'header' || type === 'code') parts.push(plain(data.text));
		else if (type === 'quote') parts.push(`«${plain(data.text)}»${data.subline1 ? ` — ${plain(data.subline1)}` : ''}`);
		else if (type === 'list') parts.push((data.items ?? []).map((item: unknown) => `• ${plain(item)}`).join('\n'));
		else if (type === 'media') parts.push(...(data.items ?? []).map((item: any) => plain(item?.title)));
	}
	return parts.filter(Boolean).join('\n\n');
}

// Больше шести картинок Google в один вектор не берёт
const MAX_IMAGES = 6;

/** Картинки поста для вектора: первые шесть, без гифок и видео, уменьшенные и в JPEG (PNG и JPEG понимают все модели) */
export function postImages(post: Pick<Post, 'blocks'>): string[] {
	const media = (post.blocks ?? []).flatMap(({ type, data, hidden }) => (type === 'media' && !hidden ? (data?.items ?? []) : []));
	return media
		.map((item: any) => item?.image)
		.filter((image: any) => image?.data?.uuid && !isAnimatedMedia(image))
		.slice(0, MAX_IMAGES)
		.map((image: any) => getLeonardoUrl(image.data.uuid, { width: 768, format: 'jpeg' }));
}

/** Вектор поста и есть ли в нём картинки: от этого зависит его шкала (см. relativeScores) */
export interface PostVector {
	vector: number[];
	images: boolean;
}

/** Векторы постов одним запросом: текст и, если модель понимает картинки, картинки из них */
export async function embedPosts(posts: Pick<Post, 'title' | 'blocks'>[], signal?: AbortSignal): Promise<PostVector[]> {
	const inputs = posts.map((post) => ({ text: postText(post), images: embedsImages() ? postImages(post) : [] }));
	const vectors = await embed(inputs, signal);
	return vectors.map((vector, i) => ({ vector, images: inputs[i].images.length > 0 }));
}

export function cosine(a: number[], b: number[]): number {
	let dot = 0;
	let aa = 0;
	let bb = 0;
	for (let i = 0; i < a.length; i++) {
		dot += a[i] * b[i];
		aa += a[i] * a[i];
		bb += b[i] * b[i];
	}
	return dot / Math.sqrt(aa * bb) || 0;
}

// Меньше постов в группе — её фон ненадёжен, берём фон всех постов
const MIN_GROUP = 5;

/**
 * Насколько каждый пост ближе к запросу, чем фон: в стандартных отклонениях от среднего (0 — как все, больше 1 — заметно ближе).
 * Сам косинус сравнивать нельзя: у любого текста он около 0,5–0,6, а у постов с картинками вся шкала ниже, примерно на 0,2.
 * Поэтому фон считается отдельно для постов с картинками и без; фоном служат сами посты, например страница ленты
 */
export function relativeScores(query: number[], posts: PostVector[]): number[] {
	const similarity = posts.map((post) => cosine(query, post.vector));
	const stats = (xs: number[]) => {
		const mean = xs.reduce((sum, x) => sum + x, 0) / xs.length;
		const sd = Math.sqrt(xs.reduce((sum, x) => sum + (x - mean) ** 2, 0) / xs.length);
		return { mean, sd: sd || 1 };
	};
	const all = stats(similarity);
	const group = (images: boolean) => {
		const xs = similarity.filter((_, i) => posts[i].images === images);
		return xs.length >= MIN_GROUP ? stats(xs) : all;
	};
	const withImages = group(true);
	const withoutImages = group(false);
	return similarity.map((s, i) => {
		const { mean, sd } = posts[i].images ? withImages : withoutImages;
		return (s - mean) / sd;
	});
}

const SUMMARY_PROMPT =
	'Ты помогаешь читать DTF. Перескажи пост коротко: главная мысль, факты и выводы автора, без вступлений вроде «В посте автор рассказывает». ' +
	'Пиши по-русски, простым текстом без разметки. Несколько отдельных мыслей или новостей — короткий список, каждый пункт с новой строки после «• ». Одна мысль — один-два коротких абзаца.';

const COMMENTS_SUMMARY_PROMPT =
	'Ты помогаешь читать DTF. Первая строка — заголовок поста, дальше самые оценённые комментарии к нему: ответ сдвинут под свой комментарий, ' +
	'в скобках после имени — рейтинг комментария (чем выше, тем больше читателей согласны). ' +
	'Перескажи обсуждение коротко: о чём спорят, какие мнения преобладают и какие звучат против, интересные факты и общий настрой. ' +
	'Без вступлений вроде «В комментариях обсуждают», ники называй, только если без них не понять. ' +
	'Пиши по-русски, простым текстом без разметки: короткий список, каждый пункт с новой строки после «• ».\n\n' +
	'После списка оцени токсичность обсуждения ровно шестью строками, каждая строго в виде «Название: N/10», N — целое от 0 до 10:\n' +
	'Токсичность: N/10 — общий вывод в несколько слов\n' +
	'Оскорбления: N/10 — грубость, ругань и обзывательства в адрес собеседников\n' +
	'Переход на личности: N/10 — нападки на автора поста или комментатора вместо спора по существу\n' +
	'Ненависть: N/10 — враждебность к группам людей: национальности, полу, ориентации, религии, стране\n' +
	'Пассивная агрессия: N/10 — сарказм, снисходительность, высмеивание\n' +
	'Угрозы: N/10 — пожелания вреда, угрозы, призывы к травле\n' +
	'Пояснение пиши только у первой строки, у остальных — только оценку.\n\n' +
	'Общая токсичность по баллам: 0 — дружелюбно и поддерживающе; 1 — нейтрально; 2 — единичные колкости; 3 — спор на повышенных тонах; ' +
	'4 — колкости регулярны; 5 — грубость заметна, но разговор ещё по существу; 6 — частые переходы на личности; 7 — оскорбления у многих участников; ' +
	'8 — оскорбления преобладают над содержанием; 9 — травля или открытая ненависть; 10 — почти только ненависть, угрозы и травля. ' +
	'Каждый вид оценивай так же: 0 — нет совсем, 1–3 — единичные случаи, 4–6 — заметная часть обсуждения, 7–10 — преобладает. ' +
	'Пометка [удалён], [удалён модератором] или [скрыт] после имени — комментарий удалён или скрыт на DTF, его текст восстановлен из архива: ' +
	'учитывай его наравне с остальными, удалённые модератором особенно важны для оценки токсичности. ' +
	'Учитывай рейтинг: заплюсованный токсичный комментарий показывает настрой многих и весит больше одиночного, заминусованный — меньше. ' +
	'Мат сам по себе не токсичность, если никого не задевает; резкая, но аргументированная критика — тоже нет.';

/** Сколько символов комментариев отдаём модели: обсуждения бывают на тысячи комментариев, а смысл держат самые оценённые */
const MAX_COMMENTS_TEXT = 24_000;
/** Простыня обрезается: суть обычно в начале */
const MAX_COMMENT_TEXT = 600;

// Ссылки на картинки, гифки и видео: модель их не откроет, а в тексте они только шум
const MEDIA_URL =
	/^https?:\/\/(?:[^/\s]*\.)?(?:leonardo\.osnova\.io|giphy\.com|tenor\.com|imgur\.com|youtube\.com|youtu\.be|coub\.com|rutube\.ru|twitch\.tv|vkvideo\.ru)\/|^https?:\/\/vk\.com\/(?:video|clip)|\.(?:jpe?g|png|gif|webp|avif|heic|bmp|mp4|webm|mov|m4v|gifv)(?:[?#]\S*)?$/i;

/** Текст комментария для модели: упоминание `<mention id="1">Имя</mention>` или `[@1|Имя]` → `@Имя`, без разметки поиска и ссылок на медиа */
const commentPlain = (raw: string) =>
	plain(
		raw
			.replace(/<mention\b[^>]*>([\s\S]*?)<\/mention\s*>/g, '@$1')
			.replace(/\[@\d+\|([^\]]+)\]/g, '@$1')
			.replace(/https?:\/\/\S+/g, (url) => (MEDIA_URL.test(url) ? '' : url))
	);

type CommentNode = Pick<Comment, 'id' | 'content' | 'isRemoved' | 'isIgnored' | 'removedByModerator' | 'reactions' | 'likes'> & {
	author: { name: string };
	/** Текст удалённого комментария из внешнего архива */
	restored?: { content: string; author?: { name: string } };
	children: CommentNode[];
};

/** Комментарий без смысла для пересказа: «+», «лол», одни смайлы */
const isTrivial = (text: string) => text.replace(/[^\p{L}\p{N}]/gu, '').length < 4;

interface CommentLine {
	id: number;
	line: string;
	score: number;
	parent: number;
}

/** Текст заглушки DTF (удалённый, скрытый баном, от замороженного аккаунта), восстановленный из архива */
const restoredText = (comment: CommentNode) => comment.restored?.content ?? '';

/** Среди комментариев есть удалённые с текстом из архива: только тогда есть смысл их учитывать */
export function hasRestoredComments(comments: CommentNode[]): boolean {
	return comments.some((comment) => !!restoredText(comment) || hasRestoredComments(comment.children));
}

/**
 * Строки комментариев с текстом в порядке дерева; parent — индекс ближайшего предка со строкой (-1 — нет).
 * deleted — брать удалённые и скрытые DTF комментарии, если их текст восстановлен из архива, с пометкой после имени
 */
function commentLines(comments: CommentNode[], deleted = false): CommentLine[] {
	const lines: CommentLine[] = [];
	const walk = (nodes: CommentNode[], depth: number, parent: number) => {
		for (const comment of nodes) {
			const fromArchive = deleted && !!restoredText(comment);
			const raw = fromArchive ? restoredText(comment) : comment.isRemoved || comment.isIgnored || comment.restored ? '' : comment.content;
			let text = commentPlain(raw ?? '').replace(/\s+/g, ' ').trim();
			if (isTrivial(text)) text = '';
			if (text.length > MAX_COMMENT_TEXT) text = text.slice(0, MAX_COMMENT_TEXT).trimEnd() + '…';
			let own = parent;
			if (text) {
				const score = scoreOf(comment);
				const rating = score ? ` (${score > 0 ? '+' : '−'}${Math.abs(score)})` : '';
				const mark = comment.removedByModerator ? 'удалён модератором' : comment.isRemoved ? 'удалён' : 'скрыт';
				const name = fromArchive ? `${comment.restored?.author?.name ?? comment.author.name} [${mark}]` : comment.author.name;
				lines.push({ id: comment.id, line: `${'  '.repeat(depth)}${name}${rating}: ${text}`, score, parent });
				own = lines.length - 1;
			}
			walk(comment.children, text ? depth + 1 : depth, own);
		}
	};
	walk(comments, 0, -1);
	return lines;
}

/**
 * Текст обсуждения для модели: заголовок, затем «Имя (рейтинг): текст», ответ — с отступом под своим комментарием.
 * В бюджет первыми идут самые оценённые комментарии (при любой сортировке) вместе со своими предками — без них ответ непонятен.
 * Скрытые, пустяковые и комментарии из одних картинок, гифок и видео пропускаем: вложения (`media`) модели не уходят.
 * Удалённые — тоже, если не просили их учесть (deleted) и их текст не восстановлен из архива
 */
export function commentsText(comments: CommentNode[], title = '', deleted = false): string {
	const lines = commentLines(comments, deleted);
	const chosen = new Set<number>();
	let length = 0;
	const byScore = lines.map((_, i) => i).sort((a, b) => lines[b].score - lines[a].score || a - b);
	for (const index of byScore) {
		const missing: number[] = [];
		for (let i = index; i !== -1 && !chosen.has(i); i = lines[i].parent) missing.push(i);
		const cost = missing.reduce((sum, i) => sum + lines[i].line.length + 1, 0);
		if (length + cost > MAX_COMMENTS_TEXT) continue;
		for (const i of missing) chosen.add(i);
		length += cost;
	}
	const body = lines.filter((_, i) => chosen.has(i)).map((item) => item.line);
	const heading = plain(title);
	return (body.length && heading ? [`Пост: ${heading}`, '', ...body] : body).join('\n');
}

/** Подпись обсуждения для кэша: набор комментариев с текстом, без рейтингов — от каждого голоса сводка не устаревает */
const commentsSignature = (comments: CommentNode[], title: string, deleted: boolean) => title + '\n' + commentLines(comments, deleted).map((item) => item.id).join(',');

// ponytail: сводки живут в памяти до перезагрузки страницы. Рядом лежит текст, по которому сводку писали:
// пост отредактировали или пришли новые комментарии — текст другой, и сводка пишется заново
const summaries = new Map<string, { source: string; summary: string }>();
const summaryKey = (post: Pick<Post, 'id' | 'sourceId'>) => `${post.sourceId ?? 'dtf'}:${post.id}`;

type SummaryOptions = { signal?: AbortSignal; onText?: (text: string) => void };

function cached(key: string, source: string): string | undefined {
	const entry = summaries.get(key);
	return entry?.source === source ? entry.summary : undefined;
}

/** signature — по чему судить, устарела ли сводка; по умолчанию сам текст для модели */
async function summarize(key: string, text: string, system: string, options: SummaryOptions, signature = text): Promise<string> {
	const summary = await generate(text, { system, ...options });
	summaries.set(key, { source: signature, summary });
	return summary;
}

/** Готовое краткое содержание из памяти, если пост уже сокращали и с тех пор он не менялся */
export function cachedSummary(post: Pick<Post, 'id' | 'sourceId' | 'title' | 'blocks'>): string | undefined {
	return cached(summaryKey(post), postText(post));
}

/** Краткое содержание поста текстовой моделью; с `onText` оно приходит потоком */
export async function summarizePost(post: Pick<Post, 'id' | 'sourceId' | 'title' | 'blocks'>, options: SummaryOptions = {}): Promise<string> {
	const text = postText(post);
	if (!text) throw new Error('В посте нет текста');
	return summarize(summaryKey(post), text, SUMMARY_PROMPT, options);
}

type CommentsPost = Pick<Post, 'id' | 'sourceId'> & { title?: string };

// Сводки с удалёнными и без хранятся отдельно: переключение туда и обратно не пишет их заново
const commentsKey = (post: CommentsPost, deleted: boolean) => `comments${deleted ? '+deleted' : ''}:${summaryKey(post)}`;

/** Готовая сводка загруженных комментариев, если с тех пор не появилось новых; deleted — с удалёнными из архива */
export function cachedCommentsSummary(post: CommentsPost, comments: CommentNode[], deleted = false): string | undefined {
	return cached(commentsKey(post, deleted), commentsSignature(comments, post.title ?? '', deleted));
}

/** Сводка загруженных комментариев поста; с `onText` она приходит потоком; deleted — с удалёнными из архива */
export async function summarizeComments(post: CommentsPost, comments: CommentNode[], options: SummaryOptions = {}, deleted = false): Promise<string> {
	const text = commentsText(comments, post.title, deleted);
	if (!text) throw new Error('В комментариях нет текста');
	return summarize(commentsKey(post, deleted), text, COMMENTS_SUMMARY_PROMPT, options, commentsSignature(comments, post.title ?? '', deleted));
}

const REPLY_PROMPT =
	'Ты помогаешь писать комментарии на DTF. Первая строка — заголовок поста, дальше комментарии: ответ сдвинут под свой комментарий, в скобках после имени — рейтинг. ';
const REPLY_TASK = {
	branch: 'Это ветка обсуждения от первого комментария до того, на который нужно ответить. Напиши ответ на последний комментарий ветки с учётом всей ветки. ',
	post: 'Это самые оценённые комментарии к посту. Напиши новый комментарий к посту с учётом обсуждения: не повторяй уже сказанное. '
};
const REPLY_TONE: Record<ReplyTone, string> = {
	toxic:
		'Тон — токсичный: язвительно, с сарказмом, подколками и снисходительностью, можно грубовато. ' +
		'Без угроз, пожеланий вреда, ненависти к группам людей (национальности, полу, ориентации, религии) и без чужих личных данных. ',
	neutral: 'Тон — нейтральный: спокойно и по существу, без оценок собеседника. ',
	positive: 'Тон — дружелюбный: поддержи собеседника или согласись, где можно, несогласие вырази мягко и уважительно. '
};
const REPLY_STYLE =
	'Пиши по-русски, как живой комментатор: одно-три коротких предложения, без приветствий, хэштегов и обращения по нику в начале. ' +
	'В ответе только текст комментария: без кавычек вокруг, пояснений и вариантов.';

/** Ветка для модели: заголовок, затем комментарии от корня до того, на который отвечаем, лесенкой */
export function branchText(path: CommentNode[], title = '', deleted = false): string {
	const chain = path.reduceRight<CommentNode | undefined>((child, node) => ({ ...node, children: child ? [child] : [] }), undefined);
	const body = chain ? commentLines([chain], deleted).map((item) => item.line) : [];
	const heading = plain(title);
	return (body.length && heading ? [`Пост: ${heading}`, '', ...body] : body).join('\n');
}

/** Модели любят обрамлять ответ кавычками */
const unquote = (text: string) => text.trim().replace(/^[«"“](.*)[»"”]$/s, '$1');

/** Что нужно для предлагаемого ответа. persona — описание манеры пользователя (`buildPersona`), чтобы ответ звучал как он */
export interface ReplyRequest {
	post: CommentsPost;
	comments: CommentNode[];
	/** Ветка от корня до комментария, на который отвечаем; без неё — новый комментарий к посту */
	path?: CommentNode[];
	tone: ReplyTone;
	/** С удалёнными комментариями из архива */
	deleted?: boolean;
	persona?: string;
}

/**
 * Предлагаемый ответ: на последний комментарий ветки или, без неё, новый комментарий к посту по обсуждению.
 * С `onText` текст приходит потоком
 */
export async function suggestReply({ post, comments, path, tone, deleted = false, persona = '' }: ReplyRequest, options: SummaryOptions = {}): Promise<string> {
	// Комментариев ещё нет — пишем по одному заголовку
	const text = path?.length ? branchText(path, post.title, deleted) : commentsText(comments, post.title, deleted) || (post.title ? `Пост: ${plain(post.title)}` : '');
	if (!text) throw new Error(path?.length ? 'В ветке нет текста' : 'В комментариях нет текста');
	let system = REPLY_PROMPT + REPLY_TASK[path?.length ? 'branch' : 'post'] + REPLY_TONE[tone] + REPLY_STYLE;
	if (persona.trim()) system += REPLY_PERSONA + persona.trim();
	const onText = options.onText;
	return unquote(await generate(text, { system, model: intelligence.endpoint.models.reply, temperature: 0.8, signal: options.signal, onText: onText && ((part) => onText(unquote(part))) }));
}

const REPLY_PERSONA =
	'\n\nПиши в манере пользователя, от чьего имени ответ: длина и строение фраз, словечки, пунктуация, юмор, привычные взгляды. ' +
	'Выбранный тон важнее манеры, а длина — не больше трёх предложений. Характерные выражения не вставляй в каждый ответ. Описание манеры:\n';

const PERSONA_PROMPT =
	'Ниже — комментарии одного пользователя DTF, каждый с новой строки после «— ». Опиши его манеру письма так, чтобы по описанию ' +
	'можно было писать новые комментарии неотличимо от него. Коротко, по пунктам, каждый с новой строки после «• »: ' +
	'длина и строение фраз; регистр, пунктуация, эмодзи и скобочки; лексика, сленг, мат, мемы; юмор и обычный тон; ' +
	'как спорит и обращается к собеседникам; любимые темы и устойчивые взгляды; в конце 3–5 характерных выражений дословно. ' +
	'Не пересказывай комментарии, не оценивай человека и не пиши о нём личного: только манера. По-русски, без другой разметки.';

/** Сколько символов своих комментариев отдаём на персону: манеры хватает и на сотню-другую реплик */
const MAX_PERSONA_TEXT = 16_000;
/** Длинная реплика манеру не добавляет, а бюджет съедает */
const MAX_PERSONA_COMMENT = 400;

/** Свои комментарии для персоны: по реплике на строку, без медиа, пустяков, удалённых и повторов */
export function personaText(comments: Pick<Comment, 'content' | 'isRemoved'>[]): string {
	const seen = new Set<string>();
	const lines: string[] = [];
	let length = 0;
	for (const comment of comments) {
		if (comment.isRemoved) continue;
		let text = commentPlain(comment.content ?? '').replace(/\s+/g, ' ').trim();
		if (isTrivial(text) || seen.has(text)) continue;
		seen.add(text);
		if (text.length > MAX_PERSONA_COMMENT) text = text.slice(0, MAX_PERSONA_COMMENT).trimEnd() + '…';
		if (length + text.length + 3 > MAX_PERSONA_TEXT) break;
		lines.push(`— ${text}`);
		length += text.length + 3;
	}
	return lines.join('\n');
}

/** Описание манеры по своим комментариям; с `onText` приходит потоком */
export async function buildPersona(comments: Pick<Comment, 'content' | 'isRemoved'>[], options: SummaryOptions = {}): Promise<string> {
	const text = personaText(comments);
	if (!text) throw new Error('Нет комментариев с текстом');
	return generate(text, { system: PERSONA_PROMPT, model: intelligence.endpoint.models.reply, ...options });
}

const PROFILE_PROMPT =
	'Ниже — публичные посты и комментарии одного пользователя DTF: посты с датой, разделом, заголовком и началом текста, комментарии по одному на строку после «— ». ' +
	'Составь по ним профиль этого человека. Разделы, каждый с заголовком отдельной строкой, пункты после «• »: ' +
	'Кратко — 2–3 предложения о том, кто он на DTF; Темы и интересы — игры, жанры, разделы, кино и прочее, о чём пишет; ' +
	'Взгляды и мнения — что хвалит и ругает, устойчивые позиции, в том числе спорные; Манера — тон, юмор, лексика, как спорит и общается с людьми; ' +
	'Активность — посты или комментарии, о чём и как часто пишет; Факты о себе — только то, что он сам прямо сообщил о себе. ' +
	'Главное правило: каждое утверждение должно прямо следовать из текстов ниже. Ничего не додумывай и не угадывай, не делай выводов о том, чего в текстах нет; ' +
	'где можно, подкрепляй пункт короткой дословной цитатой в «ёлочках». Если данных для раздела нет, напиши «нет данных». По-русски, без другой разметки.';

/** Сколько символов постов и комментариев отдаём на профиль */
const MAX_PROFILE_POSTS_TEXT = 14_000;
const MAX_PROFILE_POST = 600;

/** Посты и комментарии пользователя для профиля: посты — датой, разделом, заголовком и началом текста, комментарии — как для персоны */
export function profileText(posts: Pick<Post, 'title' | 'blocks' | 'createdAt' | 'subsite' | 'author'>[], comments: Pick<Comment, 'content' | 'isRemoved'>[]): string {
	const lines: string[] = [];
	let length = 0;
	for (const post of posts) {
		const [title = '', ...rest] = postText(post).split('\n\n');
		let body = rest.join(' ').replace(/\s+/g, ' ').trim();
		if (body.length > MAX_PROFILE_POST) body = body.slice(0, MAX_PROFILE_POST).trimEnd() + '…';
		const line = `[${post.createdAt.slice(0, 10)}${post.subsite && post.subsite.id !== post.author?.id ? `, ${post.subsite.name}` : ''}] ${title}${body ? `\n${body}` : ''}`;
		if (length + line.length > MAX_PROFILE_POSTS_TEXT) break;
		lines.push(line);
		length += line.length;
	}
	const said = personaText(comments);
	return [lines.length ? `Посты:\n\n${lines.join('\n\n')}` : '', said ? `Комментарии:\n${said}` : ''].filter(Boolean).join('\n\n');
}

/** Профиль пользователя по его постам и комментариям; с `onText` приходит потоком */
export async function analyzeProfile(name: string, posts: Parameters<typeof profileText>[0], comments: Parameters<typeof profileText>[1], options: SummaryOptions = {}): Promise<string> {
	const text = profileText(posts, comments);
	if (!text) throw new Error('Нет постов и комментариев с текстом');
	return generate(`Пользователь: ${name}\n\n${text}`, { system: PROFILE_PROMPT, model: intelligence.endpoint.models.reply, ...options });
}
