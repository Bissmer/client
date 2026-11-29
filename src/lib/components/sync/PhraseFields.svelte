<script lang="ts" module>
	/** Новую фразу вводят дважды */
	export const PHRASE_MISMATCH = 'Фразы не совпадают';
</script>

<script lang="ts">
	import { MIN_PASSWORD_LENGTH } from '$lib/sync/crypto';

	/*
	 * Поля кодовой фразы. Названа не паролем намеренно: пароль от DTF здесь не нужен, и это сказано рядом с полем.
	 * Скрытое имя учётной записи не даёт менеджеру паролей подставить сохранённый пароль DTF (вход в reDTF идёт
	 * с того же сайта) и сохраняет фразу отдельной записью.
	 */
	let { mode, account = 'Кодовая фраза reDTF', note, value = $bindable(''), repeat = $bindable('') }: {
		/** `create` — придумать новую (с повтором), `enter` — ввести придуманную раньше */
		mode: 'create' | 'enter';
		account?: string;
		/** Откуда эта фраза, для `enter` */
		note?: string;
		value?: string;
		repeat?: string;
	} = $props();

	const id = $props.id();
	let shown = $state(false);
</script>

<div class="phrase">
	<!-- Кнопки стоят в подвале окна, вне формы, а полей в ней два: без своей кнопки отправки Enter её не отправит -->
	<button type="submit" hidden aria-hidden="true" tabindex="-1"></button>
	<input class="account" type="text" autocomplete="username" value={account} readonly tabindex="-1" aria-hidden="true" />
	<label for="{id}-a">{mode === 'create' ? 'Придумайте кодовую фразу' : 'Кодовая фраза'}</label>
	<span class="field">
		<input
			id="{id}-a"
			type={shown ? 'text' : 'password'}
			autocomplete={mode === 'create' ? 'new-password' : 'current-password'}
			autocapitalize="off"
			spellcheck="false"
			placeholder={mode === 'create' ? `Не короче ${MIN_PASSWORD_LENGTH} символов` : ''}
			aria-describedby="{id}-note"
			bind:value
		/>
		<button type="button" aria-pressed={shown} onclick={() => (shown = !shown)}>{shown ? 'Скрыть' : 'Показать'}</button>
	</span>
	{#if mode === 'create'}
		<span class="field">
			<input type={shown ? 'text' : 'password'} autocomplete="new-password" autocapitalize="off" spellcheck="false" placeholder="Ещё раз" aria-label="Кодовая фраза ещё раз" bind:value={repeat} />
		</span>
	{/if}
	<p id="{id}-note">
		<b>Это не пароль от DTF</b> — его здесь вводить не нужно.
		{#if mode === 'create'}
			Подойдёт несколько случайных слов. Забытую фразу восстановить нельзя.
		{:else if note}
			{note}
		{/if}
	</p>
</div>

<style>
	.phrase {
		position: relative;
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.account {
		position: absolute;
		width: 1px;
		height: 1px;
		opacity: 0;
		pointer-events: none;
	}

	label {
		font-size: 14px;
		font-weight: 500;
	}

	.field {
		display: flex;
		align-items: center;
		height: 40px;
		padding-right: 6px;
		border-radius: 20px;
		background: var(--st-field);
	}

	.field:focus-within {
		outline: 2px solid var(--st-accent);
	}

	.field input {
		flex: 1;
		min-width: 0;
		height: 100%;
		padding: 0 16px;
		border: none;
		background: none;
		color: inherit;
		font-size: 14px;
		outline: none;
	}

	button {
		flex: none;
		min-height: 28px;
		padding: 0 10px;
		border-radius: 14px;
		color: var(--st-muted);
		font-size: 13px;
		cursor: pointer;
	}

	button:hover {
		background: var(--st-button);
	}

	button:focus-visible {
		outline: 2px solid var(--st-accent);
	}

	p {
		color: var(--st-muted);
		font-size: 13px;
		line-height: 19px;
	}

	p b {
		color: var(--st-text);
		font-weight: 500;
	}
</style>
