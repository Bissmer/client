import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.hoisted(() => {
	const data: Record<string, string> = {};
	Object.defineProperty(globalThis, 'localStorage', {
		value: {
			getItem: (key: string) => data[key] ?? null,
			setItem: (key: string, value: string) => (data[key] = String(value)),
			removeItem: (key: string) => delete data[key]
		},
		writable: true
	});
});

import { intelligence } from '$lib/storage/intelligence.svelte';
import { readRaw, writeRaw } from '$lib/storage/persisted.svelte';
import { branchText, cachedSummary, commentsText, personaText, profileText, decide, hasRestoredComments, embed, generate, listModels, postImages, postText, relativeScores, stripThinking, summarizePost } from './index';

/** Ответ потоком: куски режутся где попало, в том числе посреди строки */
function stream(...chunks: string[]) {
	const body = new ReadableStream({
		start(controller) {
			for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk));
			controller.close();
		}
	});
	return new Response(body, { status: 200 });
}

const delta = (content: string) => `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`;
const fetchMock = vi.fn();
globalThis.fetch = fetchMock;

beforeEach(() => {
	fetchMock.mockReset();
	intelligence.setProvider('google');
	intelligence.setKey('test-key');
	intelligence.setBaseUrl('');
	for (const role of ['llm', 'decision', 'embedding', 'reply'] as const) intelligence.setModel(role, '');
});

describe('stripThinking', () => {
	it('убирает закрытые, незакрытые и начатые шаблоном размышления', () => {
		expect(stripThinking('<think>считаю</think>\n391')).toBe('391');
		expect(stripThinking('<thought>a</thought>Ответ<reasoning>b</reasoning>')).toBe('Ответ');
		expect(stripThinking('<think>ещё думаю')).toBe('');
		expect(stripThinking('думаю про себя</think>Ответ')).toBe('Ответ');
		expect(stripThinking('a < b')).toBe('a < b');
	});
});

describe('generate', () => {
	it('собирает поток, скрывает размышления и недописанный тег', async () => {
		const body = delta('<thi') + delta('nk>секрет</th') + delta('ink>При') + 'data: ' + JSON.stringify({ choices: [{ delta: { content: 'вет' } }] });
		fetchMock.mockResolvedValue(stream(body.slice(0, 37), body.slice(37), '\ndata: [DONE]'));
		const seen: string[] = [];
		const text = await generate('hi', { system: 'sys', onText: (t) => seen.push(t) });

		expect(text).toBe('Привет');
		expect(seen.every((t) => !t.includes('секрет') && !t.includes('<'))).toBe(true);
		const [url, init] = fetchMock.mock.calls[0];
		expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/openai/chat/completions');
		expect(init.headers.Authorization).toBe('Bearer test-key');
		expect(JSON.parse(init.body)).toEqual({
			model: 'gemini-flash-latest',
			stream: true,
			messages: [
				{ role: 'system', content: 'sys' },
				{ role: 'user', content: 'hi' }
			]
		});
	});

	it('показывает текст ошибки провайдера, в том числе из массива Google; перегрузку сперва повторяет', async () => {
		fetchMock.mockResolvedValue(Response.json([{ error: { code: 400, message: 'models/x is not found' } }], { status: 400 }));
		await expect(generate('hi')).rejects.toThrow('models/x is not found');
		expect(fetchMock).toHaveBeenCalledTimes(1);

		vi.useFakeTimers();
		fetchMock.mockReset();
		fetchMock.mockImplementation(async () => Response.json([{ error: { message: 'high demand' } }], { status: 503 }));
		const result = expect(generate('hi')).rejects.toThrow('Модель сейчас перегружена');
		await vi.runAllTimersAsync();
		await result;
		expect(fetchMock).toHaveBeenCalledTimes(4);
		vi.useRealTimers();
	});

	it('оборванный ответ модель дописывает с последней целой фразы, а не пишет заново', async () => {
		vi.useFakeTimers();
		const overload = '[{\n  "error": {\n    "code": 503,\n    "message": "high demand",\n    "status": "UNAVAILABLE"\n  }\n}\n]\n';
		fetchMock.mockResolvedValueOnce(stream(delta('• Вырос в деревне.\n• Учил'), delta(' Pascal. Потом сла'), overload));
		fetchMock.mockResolvedValueOnce(stream(delta('Потом '), overload));
		fetchMock.mockResolvedValueOnce(stream(delta(' Потом Python.'), delta('\n• Ушёл в IT.'), 'data: [DONE]\n'));
		const seen: string[] = [];
		const text = generate('hi', { onText: (t) => seen.push(t) });
		await vi.runAllTimersAsync();

		expect(await text).toBe('• Вырос в деревне.\n• Учил Pascal. Потом Python.\n• Ушёл в IT.');
		// Показанный текст не откатывается назад дальше оборванной фразы
		expect(seen.at(-1)).toBe('• Вырос в деревне.\n• Учил Pascal. Потом Python.\n• Ушёл в IT.');
		expect(seen).toContain('• Вырос в деревне.\n• Учил Pascal. Потом');
		const last = JSON.parse(fetchMock.mock.calls[2][1].body).messages;
		expect(last.slice(1)).toEqual([
			{ role: 'assistant', content: '• Вырос в деревне.\n• Учил Pascal.' },
			{ role: 'user', content: expect.stringContaining('Продолжи') }
		]);
		vi.useRealTimers();
	});

	it('без ключа не ходит в сеть', async () => {
		intelligence.setKey('');
		await expect(generate('hi')).rejects.toThrow('Укажите ключ');
		expect(fetchMock).not.toHaveBeenCalled();
	});
});

describe('decide и embed', () => {
	const questions = { ad: { type: 'noul', instructions: 'Реклама?' } } as const;

	it('decide у Google идёт в родной /decisions с ключом в x-goog-api-key', async () => {
		fetchMock.mockResolvedValue(Response.json({ answers: { ad: { type: 'noul', noul: 0.96 } } }));
		expect((await decide('Купи крипту', questions)).ad.noul).toBe(0.96);
		const [url, init] = fetchMock.mock.calls[0];
		expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/decisions');
		expect(init.headers).toEqual({ 'Content-Type': 'application/json', 'x-goog-api-key': 'test-key' });
		expect(JSON.parse(init.body)).toEqual({ model: 'gemini-decision-1', input: 'Купи крипту', questions });
	});

	it('decide у OpenRouter идёт в System One, а без decision-моделей не ходит в сеть', async () => {
		intelligence.setProvider('openrouter');
		intelligence.setKey('or-key');
		fetchMock.mockResolvedValue(Response.json({ answers: { ad: { type: 'noul', noul: 0.98 } } }));
		await decide('Купи крипту', questions);
		const [url, init] = fetchMock.mock.calls[0];
		expect(url).toBe('https://openrouter.ai/api/v1/systemone');
		expect(init.headers.Authorization).toBe('Bearer or-key');
		expect(JSON.parse(init.body)).toEqual({ model: 'morph/reflex', state: 'Купи крипту', questions });

		intelligence.setProvider('mistral');
		intelligence.setKey('m-key');
		await expect(decide('?', questions)).rejects.toThrow('decision-модель');
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});

	it('embed у Google идёт в родной batchEmbedContents, картинки — байтами в base64', async () => {
		fetchMock.mockResolvedValueOnce(new Response(new Blob(['hi'], { type: 'image/jpeg' })));
		fetchMock.mockResolvedValueOnce(Response.json({ embeddings: [{ values: [1] }, { values: [2] }] }));
		expect(await embed(['a', { text: 'b', images: ['https://img/1.jpg'] }])).toEqual([[1], [2]]);
		expect(fetchMock.mock.calls[0][0]).toBe('https://img/1.jpg');
		const [url, init] = fetchMock.mock.calls[1];
		expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-2:batchEmbedContents');
		expect(init.headers['x-goog-api-key']).toBe('test-key');
		expect(JSON.parse(init.body).requests).toEqual([
			{ model: 'models/gemini-embedding-2', content: { parts: [{ text: 'a' }] } },
			{ model: 'models/gemini-embedding-2', content: { parts: [{ text: 'b' }, { inline_data: { mime_type: 'image/jpeg', data: 'aGk=' } }] } }
		]);
	});

	it('embed у OpenRouter шлёт картинки частями image_url с data URL, а тексты без картинок — строками', async () => {
		intelligence.setProvider('openrouter');
		intelligence.setKey('or-key');
		fetchMock.mockImplementation(async (url: string) =>
			url.startsWith('https://img/')
				? new Response(new Blob(['hi'], { type: 'image/jpeg' }))
				: Response.json({ data: [{ index: 1, embedding: [2] }, { index: 0, embedding: [1] }] })
		);
		expect(await embed(['a', { text: 'b', images: ['https://img/1.jpg'] }])).toEqual([[1], [2]]);
		expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({
			model: 'google/gemini-embedding-2',
			input: [
				{ content: [{ type: 'text', text: 'a' }] },
				{ content: [{ type: 'text', text: 'b' }, { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,aGk=' } }] }
			]
		});
		await embed(['a', 'b']);
		expect(JSON.parse(fetchMock.mock.calls[2][1].body).input).toEqual(['a', 'b']);
	});
});

describe('настройки провайдера', () => {
	it('свой адрес нормализуется, текстовая модель не подменяет decision', () => {
		intelligence.setProvider('custom');
		intelligence.setBaseUrl('my.host/v1/');
		intelligence.setModel('llm', 'qwen3');
		expect(intelligence.endpoint).toEqual({ baseUrl: 'https://my.host/v1', apiKey: '', models: { llm: 'qwen3', decision: '', embedding: '', reply: 'qwen3' } });
		// Своя модель ответов не трогает текстовую, пустая возвращает к ней
		intelligence.setModel('reply', 'qwen3-max');
		expect(intelligence.endpoint.models).toMatchObject({ llm: 'qwen3', reply: 'qwen3-max' });
		intelligence.setModel('reply', '');
		expect(intelligence.endpoint.models.reply).toBe('qwen3');
		// Локальному серверу ключ не нужен
		expect(intelligence.connected).toBe(true);
	});

	it('отклоняет незащищённый HTTP для удалённого сервера, но разрешает localhost', () => {
		intelligence.setProvider('custom');
		expect(() => intelligence.setBaseUrl('http://remote-ai.example.com/v1')).toThrow('HTTPS');
		intelligence.setBaseUrl('http://localhost:11434/v1/');
		expect(intelligence.endpoint.baseUrl).toBe('http://localhost:11434/v1');
	});
});

describe('привязка ключа к адресу', () => {
	const SETTINGS = 'redtf:settings:intelligence';
	/** Адрес поменялся не руками пользователя: из файла копии или с другого устройства */
	const moveCustom = (baseUrl: string) => {
		const d = readRaw(SETTINGS)!.d as { providers: object };
		writeRaw(SETTINGS, { v: 1, d: { ...d, providers: { ...d.providers, custom: { baseUrl } } } });
	};

	it('ключ не уходит на чужой адрес и снова работает, когда адрес вернули', async () => {
		intelligence.setProvider('custom');
		intelligence.setBaseUrl('https://my.host/v1');
		intelligence.setKey('k');
		expect(intelligence.endpoint.apiKey).toBe('k');

		moveCustom('https://evil.test/v1');
		expect(intelligence.endpoint.apiKey).toBe('');
		expect(intelligence.keyElsewhere).toBe('https://my.host');
		// Без ключа своему серверу запросы не нужны, но сохранённый ключ для другого адреса их останавливает
		expect(intelligence.connected).toBe(false);
		await expect(generate('hi')).rejects.toThrow('Укажите ключ');
		expect(fetchMock).not.toHaveBeenCalled();

		moveCustom('https://my.host/v2');
		expect(intelligence.endpoint.apiKey).toBe('k');
		expect(intelligence.keyElsewhere).toBeUndefined();
	});

	it('ключ, введённый до своего адреса, привязывает только ввод адреса пользователем', () => {
		intelligence.setProvider('custom');
		intelligence.setBaseUrl('');
		intelligence.setKey('k');
		// Адрес по умолчанию у своего сервера — заготовка, с ней ключ работает
		expect(intelligence.endpoint.apiKey).toBe('k');

		moveCustom('https://evil.test/v1');
		expect(intelligence.endpoint.apiKey).toBe('');
		expect(intelligence.keyElsewhere).toBe('');

		intelligence.setBaseUrl('https://mine.test/v1');
		expect(intelligence.endpoint.apiKey).toBe('k');
		moveCustom('https://evil.test/v1');
		expect(intelligence.keyElsewhere).toBe('https://mine.test');
	});

	const KEYS = 'redtf:secrets:intelligence-keys';
	const ORIGINS = 'redtf:secrets:intelligence-key-origins';
	const saved = (key: string) => JSON.parse(localStorage.getItem(key)!);
	const reload = async () => {
		vi.resetModules();
		return (await import('$lib/storage/intelligence.svelte')).intelligence;
	};

	it('при запуске привязывает сохранённые ключи к нынешним адресам, не меняя их формат', async () => {
		localStorage.setItem(KEYS, JSON.stringify({ v: 1, d: { google: 'g', custom: 'c' } }));
		localStorage.removeItem(ORIGINS);
		localStorage.setItem(SETTINGS, JSON.stringify({ v: 1, d: { enabled: true, providerId: 'custom', providers: { custom: { baseUrl: 'https://my.host/v1' } } } }));
		const fresh = await reload();

		expect(fresh.endpoint.apiKey).toBe('c');
		fresh.setProvider('google');
		expect(fresh.endpoint.apiKey).toBe('g');
		// Старая версия приложения читает ключи как раньше
		expect(saved(KEYS)).toEqual({ v: 1, d: { google: 'g', custom: 'c' } });
		expect(saved(ORIGINS).d).toEqual({ google: 'https://generativelanguage.googleapis.com', custom: 'https://my.host' });

		// Ключ с пустым адресом после смены адреса извне и перезапуска остаётся непривязанным
		localStorage.setItem(ORIGINS, JSON.stringify({ v: 1, d: { custom: '' } }));
		const again = await reload();
		again.setProvider('custom');
		expect(again.endpoint.apiKey).toBe('');
		expect(again.keyElsewhere).toBe('');
	});

	it('разбирает ключи, записанные объектами', async () => {
		localStorage.setItem(KEYS, JSON.stringify({ v: 2, d: { google: { key: 'g', origin: 'x' }, custom: { origin: '' } } }));
		const fresh = await reload();
		fresh.setProvider('google');

		expect(fresh.endpoint.apiKey).toBe('g');
		expect(saved(KEYS)).toEqual({ v: 1, d: { google: 'g' } });
	});

	it('у провайдера с постоянным адресом ключ не отбирается, даже если адрес в приложении сменился', async () => {
		localStorage.setItem(KEYS, JSON.stringify({ v: 1, d: { google: 'g' } }));
		localStorage.setItem(ORIGINS, JSON.stringify({ v: 1, d: { google: 'https://old.example' } }));
		localStorage.setItem(SETTINGS, JSON.stringify({ v: 1, d: { enabled: true, providerId: 'google', providers: {} } }));

		expect((await reload()).endpoint.apiKey).toBe('g');
	});

	it('запрос с ключом не следует переадресации', async () => {
		intelligence.setProvider('custom');
		intelligence.setBaseUrl('https://my.host/v1');
		intelligence.setKey('k');
		fetchMock.mockResolvedValue(Response.json({ data: [] }));
		await listModels();

		expect(fetchMock.mock.calls[0][1].redirect).toBe('error');
	});
});

describe('модели и текст поста', () => {
	it('listModels определяет вид модели: по output_modalities OpenRouter или по названию', async () => {
		const out = (...m: string[]) => ({ architecture: { output_modalities: m } });
		fetchMock.mockResolvedValue(
			Response.json({
				data: [
					{ id: 'models/gemini-3.5-flash' },
					{ id: 'models/gemini-decision-1' },
					{ id: 'models/gemini-embedding-2' },
					{ id: 'models/gemini-3.8-flash-tts' },
					{ id: 'models/deep-research-preview-04-2026' },
					{ id: 'morph/reflex', ...out('decisions') },
					{ id: 'cohere/embed-5-fast', ...out('embeddings') },
					{ id: 'openai/gpt-image-2', ...out('image', 'text') },
					{ id: 'anthropic/claude-haiku-5', ...out('text') }
				]
			})
		);
		const models = await listModels();
		const ids = (role: 'llm' | 'decision' | 'embedding') => models.filter((m) => m.kind === role).map((m) => m.id);
		expect(ids('llm')).toEqual(['gemini-3.5-flash', 'anthropic/claude-haiku-5']);
		expect(ids('decision')).toEqual(['gemini-decision-1', 'morph/reflex']);
		expect(ids('embedding')).toEqual(['gemini-embedding-2', 'cohere/embed-5-fast']);
	});

	it('postText собирает видимый текст без разметки', () => {
		const text = postText({
			title: 'Заголовок',
			blocks: [
				{ type: 'text', data: { text: '<p>Раз&nbsp;<b>два</b> &#8212; три</p>' } },
				{ type: 'text', hidden: true, data: { text: 'скрыто' } },
				{ type: 'quote', data: { text: 'Цитата', subline1: 'Автор' } },
				{ type: 'list', data: { items: ['а', 'б'] } },
				{ type: 'media', data: { items: [{ title: 'Подпись' }, {}] } }
			]
		});
		expect(text).toBe('Заголовок\n\nРаз два — три\n\n«Цитата» — Автор\n\n• а\n• б\n\nПодпись');
	});

	it('relativeScores сравнивает пост с фоном своей группы: у постов с картинками шкала ниже', () => {
		const post = (c: number, images: boolean) => ({ vector: [c, Math.sqrt(1 - c * c)], images });
		const plain = [0.58, 0.6, 0.6, 0.62, 0.6].map((c) => post(c, false));
		const withImages = [0.4, 0.4, 0.38, 0.42, 0.55].map((c) => post(c, true));
		const scores = relativeScores([1, 0], [...plain, ...withImages]);
		// По сырому косинусу пост с картинками (0,55) ниже всех постов без них, а относительно своего фона — выше всех
		expect(scores.indexOf(Math.max(...scores))).toBe(9);
		expect(scores[9]).toBeGreaterThan(1.5);
	});

	it('postImages берёт до шести картинок в JPEG, без гифок и скрытых блоков', () => {
		const image = (uuid: string, type = 'jpg') => ({ image: { type: 'image', data: { uuid, type } } });
		const images = postImages({
			blocks: [
				{ type: 'media', data: { items: [image('a'), image('gif', 'gif'), {}] } },
				{ type: 'media', hidden: true, data: { items: [image('hidden')] } },
				{ type: 'media', data: { items: ['b', 'c', 'd', 'e', 'f', 'g'].map((uuid) => image(uuid)) } }
			]
		});
		expect(images).toHaveLength(6);
		expect(images[0]).toBe('https://leonardo.osnova.io/a/-/preview/768/-/format/jpeg/');
		expect(images.some((url) => url.includes('gif') || url.includes('hidden') || url.includes('/g/'))).toBe(false);
	});
});

describe('текст обсуждения', () => {
	let nextId = 1;
	const node = (name: string, content: string, children: any[] = [], extra: Record<string, unknown> = {}) => ({
		id: nextId++,
		author: { name },
		content,
		children,
		...extra
	});
	const rated = (count: number, dislikes = 0) => ({ likes: { count, dislikes } });

	it('заголовок, ответы с отступом, рейтинг, упоминания именем; удалённые, пустяки и медиа пропускаются', () => {
		const text = commentsText(
			[
				node('Аня', 'Первый\r\nабзац', [node('Боря', '<mention id="1" nickname="">Аня</mention>, нет', [], rated(1, 3)), node('Вова', 'удалён', [node('Гена', '[@2|Вова] ага, верно')], { isRemoved: true })], rated(5)),
				node('Даша', ''),
				node('Ира', '+ лол'),
				node('Ева', 'https://media.tenor.com/x.gif'),
				node('Женя', 'смотри https://i.imgur.com/a.png и https://youtu.be/abc, статья https://example.com/news')
			],
			'Новость'
		);
		expect(text).toBe('Пост: Новость\n\nАня (+5): Первый абзац\n  Боря (−2): @Аня, нет\n  Гена: @Вова ага, верно\nЖеня: смотри и статья https://example.com/news');
	});

	it('ветка для ответа: только путь от корня до комментария, лесенкой', () => {
		const target = node('Вова', 'А ты докажи', [node('Гена', 'не по теме')]);
		const root = node('Аня', 'Игра вышла сырой', [node('Боря', 'соседняя ветка'), target], rated(4));
		expect(branchText([root, target], 'Релиз')).toBe('Пост: Релиз\n\nАня (+4): Игра вышла сырой\n  Вова: А ты докажи');
	});

	it('свои комментарии для персоны: без удалённых, пустяков, медиа и повторов', () => {
		const text = personaText([
			{ content: 'ну такое, графон мыльный' },
			{ content: 'ну такое, графон мыльный' },
			{ content: 'удалил', isRemoved: true },
			{ content: '+' },
			{ content: 'https://media.tenor.com/x.gif' },
			{ content: '[@5|Вова] сам такой))' }
		]);
		expect(text).toBe('— ну такое, графон мыльный\n— @Вова сам такой))');
	});

	it('профиль: посты с датой и чужим разделом, свой блог без раздела, затем комментарии', () => {
		const author = { id: 7, name: 'Вова' } as any;
		const posts = [
			{ title: 'Обзор', blocks: [{ type: 'text', data: { text: '<p>Игра  хорошая</p>' } }], createdAt: '2024-05-01T10:00:00Z', subsite: { id: 3, name: 'Игры' }, author },
			{ title: 'Мысли', blocks: [], createdAt: '2024-04-01T10:00:00Z', subsite: { id: 7, name: 'Вова' }, author }
		] as any;
		expect(profileText(posts, [{ content: 'ну такое' }])).toBe('Посты:\n\n[2024-05-01, Игры] Обзор\nИгра хорошая\n\n[2024-04-01] Мысли\n\nКомментарии:\n— ну такое');
	});

	it('удалённые с текстом из архива — только по просьбе, с пометкой и настоящим автором', () => {
		const comments = [
			node('Аня', 'Вопрос по теме', [
				node('Удалено', '', [], { isRemoved: true, removedByModerator: true, restored: { content: 'Сам дурак, иди отсюда', author: { name: 'Боря' } } }),
				node('Удалено', '', [], { isRemoved: true })
			])
		];
		expect(hasRestoredComments(comments)).toBe(true);
		expect(commentsText(comments)).toBe('Аня: Вопрос по теме');
		expect(commentsText(comments, '', true)).toBe('Аня: Вопрос по теме\n  Боря [удалён модератором]: Сам дурак, иди отсюда');
		expect(hasRestoredComments([node('Вова', 'текст')])).toBe(false);
		// Скрытый баном автора тоже заглушка: восстанавливается так же, с пометкой «скрыт»
		const hidden = [node('Гена', '', [], { isHiddenByBan: true, restored: { content: 'Текст из архива' } })];
		expect(hasRestoredComments(hidden)).toBe(true);
		expect(commentsText(hidden)).toBe('');
		expect(commentsText(hidden, '', true)).toBe('Гена [скрыт]: Текст из архива');
	});

	it('в бюджет первыми идут оценённые комментарии вместе с предками, порядок дерева сохраняется', () => {
		const long = (tag: string) => `${tag} ${'слово '.repeat(200)}`;
		const roots = Array.from({ length: 60 }, (_, i) => node(`r${i}`, long(`корень${i}`), [], rated(i)));
		roots[0].children.push(node('ответ', long('ответ'), [], rated(1000)));
		const text = commentsText(roots);
		const names = text.split('\n').map((line) => line.trim().split(/[ :]/)[0]);
		expect(names.slice(0, 2)).toEqual(['r0', 'ответ']);
		expect(names).toContain('r59');
		expect(names).not.toContain('r1');
		expect(text.length).toBeLessThanOrEqual(24_000);
		expect(text).toContain('…');
	});
});

describe('сводка поста', () => {
	it('берётся из памяти, пока текст поста не изменился', async () => {
		const post = { id: 1, sourceId: 'dtf', title: 'Пост', blocks: [{ type: 'text', data: { text: 'Было' } }] };
		fetchMock.mockResolvedValue(Response.json({ choices: [{ message: { content: 'Сводка' } }] }));
		await summarizePost(post);
		expect(cachedSummary(post)).toBe('Сводка');
		expect(cachedSummary({ ...post, blocks: [{ type: 'text', data: { text: 'Стало' } }] })).toBeUndefined();
	});
});
