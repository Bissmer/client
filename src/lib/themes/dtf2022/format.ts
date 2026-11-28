import type { DonationAccount } from '$lib/api/types';

const MONTHS = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];

const pluralRules = new Intl.PluralRules('ru-RU');
const numberFormat = new Intl.NumberFormat('ru-RU');

/** plural(5, ['комментарий', 'комментария', 'комментариев']) → «комментариев» */
export function plural(n: number, [one, few, many]: [string, string, string]): string {
	const rule = pluralRules.select(n);
	return rule === 'one' ? one : rule === 'few' ? few : many;
}

const UNITS = {
	second: ['секунду', 'секунды', 'секунд'],
	minute: ['минуту', 'минуты', 'минут'],
	hour: ['час', 'часа', 'часов'],
	day: ['день', 'дня', 'дней']
} satisfies Record<string, [string, string, string]>;

/** count(5, 'minute') → «5 минут» */
const count = (n: number, unit: keyof typeof UNITS) => `${n} ${plural(n, UNITS[unit])}`;

/** Промежуток в самых крупных целых единицах: «40 секунд», «5 минут», «2 часа», «3 дня» */
export function formatDuration(seconds: number): string {
	if (seconds < 60) return count(seconds, 'second');
	if (seconds < 3600) return count(Math.floor(seconds / 60), 'minute');
	if (seconds < 86400) return count(Math.floor(seconds / 3600), 'hour');
	return count(Math.floor(seconds / 86400), 'day');
}

/** 41437 → «41 437» (с неразрывным пробелом) */
export function formatNumber(n: number): string {
	return numberFormat.format(n);
}

/** Подпись к «Донатам»: баланс подключённых, «Не подключены» или ничего, пока ответа нет */
export function donationsNote(account: DonationAccount | null | undefined): string | undefined {
	if (account === undefined) return undefined;
	// Как баланс на DTF: «1 500 ₽», перед знаком неразрывный пробел
	return account?.isConfirmed ? `${numberFormat.format(account.balance)} ₽` : 'Не подключены';
}

/** Рейтинг со знаком: 690337 → «+690 337» */
export function formatRating(n: number): string {
	return (n > 0 ? '+' : '') + formatNumber(n);
}

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * Дата как на DTF: «4 часа», «26 фев», «30.12.2022».
 * withTime — для страницы поста: «26 фев в 21:15».
 */
export function formatTime(iso: string, withTime = false, now = Date.now()): string {
	const date = new Date(iso);
	const minutes = Math.floor((now - date.getTime()) / 60000);

	if (!withTime) {
		if (minutes < 1) return 'только что';
		if (minutes < 60) return count(minutes, 'minute');
		const hours = Math.floor(minutes / 60);
		if (hours < 24) return count(hours, 'hour');
	}

	const day =
		date.getFullYear() === new Date(now).getFullYear()
			? `${date.getDate()} ${MONTHS[date.getMonth()]}`
			: `${pad(date.getDate())}.${pad(date.getMonth() + 1)}.${date.getFullYear()}`;

	return withTime ? `${day} в ${pad(date.getHours())}:${pad(date.getMinutes())}` : day;
}

const MONTHS_GENITIVE = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];

/** «1 марта» */
export function formatDay(date: Date): string {
	return `${date.getDate()} ${MONTHS_GENITIVE[date.getMonth()]}`;
}

/** «4 мар 2019» */
export function formatDate(iso: string): string {
	const date = new Date(iso);
	return `${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}`;
}

/** Полная дата для title: «28.02.2023 20:46:25» */
export function formatFullDate(iso: string): string {
	return new Date(iso).toLocaleString('ru-RU');
}

/**
 * Время в списке уведомлений: «12 минут назад», «3 часа назад», затем «сегодня в 06:38»,
 * «вчера в 21:10», «26 фев в 21:15». Порог в 4 часа выбран по скриншотам старого дизайна.
 */
export function formatNotificationTime(iso: string, now = Date.now()): string {
	const date = new Date(iso);
	const minutes = Math.max(0, Math.floor((now - date.getTime()) / 60000));
	const hours = Math.floor(minutes / 60);

	if (minutes < 60) return `${count(Math.max(1, minutes), 'minute')} назад`;
	if (hours < 4) return `${count(hours, 'hour')} назад`;

	const today = new Date(now);
	const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
	const daysAgo = Math.round((dayStart(today) - dayStart(date)) / 86400000);
	const time = `${pad(date.getHours())}:${pad(date.getMinutes())}`;

	if (daysAgo === 0) return `сегодня в ${time}`;
	if (daysAgo === 1) return `вчера в ${time}`;
	return formatTime(iso, true, now);
}
