import { untrack } from 'svelte';
import { api } from '$lib/api/index.svelte';
import type { Comment, CommentMedia } from '$lib/api/types';
import { discardCollage, type CollageDraft } from '$lib/collage';
import { commentDraftKey, createDraftWriter, loadCommentDraft } from '$lib/storage/commentDrafts.svelte';
import type { CommentsLogic } from './commentsLogic.svelte';

interface Options {
	logic: CommentsLogic;
	/** Писать нельзя: ни нового комментария, ни ответа (правка своего остаётся на усмотрение сервера) */
	blocked: () => boolean;
	ensureLogin: () => boolean;
	/** Ключ строки комментария в списке темы */
	keyOf: (comment: Comment) => string;
	/** Комментарий отправлен или правка сохранена: показать результат */
	onSent: (key: string) => void;
}

/** Цитата в комментарии DTF — строки с «>». Пустые строки выбрасываем: они разбили бы её на несколько */
const toQuote = (text: string) =>
	text
		.split(/\r?\n/)
		.map((line) => line.trim())
		.filter(Boolean)
		.map((line) => `> ${line}`)
		.join('\n');

/**
 * Редактор комментариев под постом, общий для тем: куда он встал (ответ, правка), что в нём набрано
 * и отправка. Набранное сохраняется черновиком (`commentDrafts`), тема только рисует `CommentEditor`.
 */
export class CommentEditorState {
	/** Комментарий, под которым стоит редактор; `null` — редактор под постом */
	replyTo = $state<string | null>(null);
	/** Редактор под комментарием правит его, а не отвечает */
	editMode = $state(false);
	media = $state<CommentMedia[]>([]);
	/** Фото, из которых соберётся одна картинка; владелец черновика, как у `media` */
	collage = $state.raw<CollageDraft | null>(null);
	donation = $state(0);
	paymentLink = $state('');
	sending = $state(false);
	sendError = $state('');

	#draft = $state('');
	#drafts = createDraftWriter();
	#opts: Options;

	constructor(opts: Options) {
		this.#opts = opts;
		this.#draft = loadCommentDraft(this.#key());
		let prevPost = untrack(() => this.#postKey());

		$effect(() => {
			const nextPost = this.#postKey();
			if (nextPost === prevPost) return;
			prevPost = nextPost;
			untrack(() => {
				this.#clear();
				this.moveTo(null);
			});
		});

		// Черновик пишется не на каждую букву: уходим со страницы или со вкладки — дописываем сразу
		$effect(() => {
			const flush = () => this.#drafts.flush();
			const hide = () => document.visibilityState === 'hidden' && flush();
			window.addEventListener('pagehide', flush);
			document.addEventListener('visibilitychange', hide);
			return () => {
				window.removeEventListener('pagehide', flush);
				document.removeEventListener('visibilitychange', hide);
				flush();
			};
		});
	}

	get draft() {
		return this.#draft;
	}

	/** Правка черновика не имеет: сохраняем только текст нового комментария или ответа */
	set draft(next: string) {
		this.#draft = next;
		if (!this.editMode) this.#drafts.write(this.#key(), next);
	}

	/** Автор целевого комментария принимает донаты */
	get canDonate() {
		return !this.editMode && !!this.replyTo && !!this.#opts.logic.allCommentsMap.get(this.replyTo)?.author.isDonationsEnabled;
	}

	#postKey() {
		return `${this.#opts.logic.sourceId}_${this.#opts.logic.postId}`;
	}

	/** Место ввода, чей черновик сейчас в редакторе */
	#key() {
		return commentDraftKey(this.#opts.logic.sourceId, this.#opts.logic.postId, this.replyTo);
	}

	#clear() {
		this.#draft = '';
		this.media = [];
		this.collage = discardCollage(this.collage);
		this.donation = 0;
	}

	/** Редактор переехал: текст прежнего места остаётся черновиком, у нового места подставляется его черновик */
	moveTo(key: string | null, edited?: { content: string; attached: CommentMedia[] }) {
		this.#drafts.flush();
		if (this.editMode) this.#clear();
		this.replyTo = key;
		this.editMode = !!edited;
		this.donation = 0;
		this.sendError = '';
		if (edited) {
			this.#draft = edited.content;
			this.media = [...edited.attached];
			this.collage = discardCollage(this.collage);
		} else {
			this.#draft = loadCommentDraft(this.#key());
		}
	}

	reply(key: string) {
		if (!this.#opts.blocked()) this.moveTo(key);
	}

	edit(key: string, content: string, attached: CommentMedia[] = []) {
		this.moveTo(key, { content, attached });
	}

	/**
	 * Цитата в конец набранного: из комментария — в ответ на него, из поста (`key` пуст) — в комментарий под постом.
	 * Начатую правку переезд редактора стёр бы, поэтому тогда цитата дописывается в неё. Во время отправки не берём:
	 * после неё редактор очистится вместе с цитатой
	 */
	quote(key: string | null, text: string) {
		if (this.#opts.blocked() || this.sending) return;
		if (!this.editMode && key !== this.replyTo) this.moveTo(key);
		const before = this.#draft.trimEnd();
		this.draft = `${before && `${before}\n\n`}${toQuote(text)}\n`;
	}

	/** «Отмена» выбрасывает набранное, в том числе сохранённый черновик */
	cancel() {
		if (!this.editMode) this.#drafts.drop(this.#key());
		this.#clear();
		this.moveTo(null);
	}

	/** Комментарий ушёл: черновик не нужен, редактор возвращается к комментарию под постом */
	#finish(slot: string) {
		if (!this.editMode) this.#drafts.drop(slot);
		this.#clear();
		this.moveTo(null);
	}

	/** Новый комментарий, ответ или правка; после отправки показываем результат */
	async submit() {
		const { logic, blocked, ensureLogin, keyOf, onSent } = this.#opts;
		const text = this.#draft.trim();
		if ((!text && this.media.length === 0) || this.sending || logic.sourceId !== 'dtf' || (blocked() && !this.editMode) || !ensureLogin()) return;

		this.sending = true;
		this.sendError = '';
		this.paymentLink = '';
		try {
			const slot = this.#key();
			const postId = logic.postId;
			const target = this.replyTo ? logic.allCommentsMap.get(this.replyTo) : undefined;
			let key = this.replyTo ?? '';
			if (this.editMode) {
				// Правка без найденного комментария не должна превращаться в новый корневой
				if (!target) throw new Error('Не удалось найти комментарий для правки');
				logic.updateComment(await api.editComment(target.id, postId, text, this.media));
			} else if (this.donation > 0) {
				// С донатом комментарий появится после оплаты, поэтому в список его не вставляем
				this.paymentLink = await api.createDonation(postId, text, target?.id, this.media, this.donation);
				this.#finish(slot);
				return;
			} else {
				const created = await api.addComment(postId, text, target?.id, this.media);
				logic.addComment(created);
				key = keyOf(created);
			}
			this.#finish(slot);
			onSent(key);
		} catch (e) {
			this.sendError = (e as Error).message;
		} finally {
			this.sending = false;
		}
	}
}
