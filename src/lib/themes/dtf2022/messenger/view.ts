import type { MessengerChannel, MessengerMessage } from '$lib/api/types';
import { formatDay, formatTime } from '../format';

/** Подряд идущие сообщения одного автора собираются в группу, пока между ними меньше часа (как у DTF) */
const GROUP_GAP = 3600;

const pad = (n: number) => String(n).padStart(2, '0');
const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

export function sameDay(a: number, b: number): boolean {
	return dayStart(new Date(a * 1000)) === dayStart(new Date(b * 1000));
}

export function sameGroup(prev: MessengerMessage | undefined, msg: MessengerMessage | undefined): boolean {
	if (!prev?.author || !msg?.author || prev.author.id !== msg.author.id) return false;
	return msg.dtCreated - prev.dtCreated < GROUP_GAP && sameDay(prev.dtCreated, msg.dtCreated);
}

/** Переписка по дням: подпись дня в каноническом виде прилипает к верху, пока на экране сообщения этого дня */
export function groupByDay(items: MessengerMessage[]): { day: number; messages: MessengerMessage[] }[] {
	const groups: { day: number; messages: MessengerMessage[] }[] = [];
	for (const msg of items) {
		const day = dayStart(new Date(msg.dtCreated * 1000));
		const current = groups.at(-1);
		if (current?.day === day) current.messages.push(msg);
		else groups.push({ day, messages: [msg] });
	}
	return groups;
}

export function clockTime(unixSeconds: number): string {
	if (!unixSeconds) return '';
	const d = new Date(unixSeconds * 1000);
	return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function daysAgo(unixSeconds: number, now: number): number {
	return Math.round((dayStart(new Date(now)) - dayStart(new Date(unixSeconds * 1000))) / 86_400_000);
}

/** Подпись дня в переписке: «Сегодня», «Вчера», «24 декабря», «24 декабря 2025» */
export function dayLabel(unixSeconds: number, now = Date.now()): string {
	const days = daysAgo(unixSeconds, now);
	if (days === 0) return 'Сегодня';
	if (days === 1) return 'Вчера';
	return dateLabel(unixSeconds, now);
}

/** Подпись дня, как в мессенджере DTF: всегда дата */
export function dateLabel(unixSeconds: number, now = Date.now()): string {
	const d = new Date(unixSeconds * 1000);
	return d.getFullYear() === new Date(now).getFullYear() ? formatDay(d) : `${formatDay(d)} ${d.getFullYear()}`;
}

/** Время последнего сообщения в списке диалогов: «10:21», «Вчера», «23 дек» */
export function channelTime(unixSeconds: number, now = Date.now()): string {
	if (!unixSeconds) return '';
	const days = daysAgo(unixSeconds, now);
	if (days === 0) return clockTime(unixSeconds);
	if (days === 1) return 'Вчера';
	return formatTime(new Date(unixSeconds * 1000).toISOString(), false, now);
}

/** Последнее сообщение в строке диалога */
export function previewText({ lastMessage: msg }: MessengerChannel, mine: boolean): string {
	if (!msg) return 'Нет сообщений';
	const text = msg.removed ? 'Сообщение удалено' : msg.text || (msg.media?.length ? 'Вложение' : 'Сообщение');
	return mine ? `Вы: ${text}` : text;
}

const WEEKDAYS = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];

/** Время в списке, как в мессенджере DTF: «10:21» первые сутки, «Ср» в пределах недели, затем «12.12.26» */
export function plainChannelTime(unixSeconds: number, now = Date.now()): string {
	if (!unixSeconds) return '';
	const d = new Date(unixSeconds * 1000);
	const days = Math.floor((now - d.getTime()) / 86_400_000);
	if (days > 7) return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${pad(d.getFullYear() % 100)}`;
	return days >= 1 ? WEEKDAYS[d.getDay()] : clockTime(unixSeconds);
}

/** Последнее сообщение, как в мессенджере DTF: автор назван только в группах, у картинки подпись «Изображение» */
export function plainPreviewText({ type, lastMessage: msg }: MessengerChannel, mine: boolean): string {
	if (!msg) return '...';
	const text = msg.removed ? 'Сообщение удалено' : msg.text || (msg.media?.length ? 'Изображение' : 'Сообщение');
	const author = mine ? 'Вы' : msg.author?.name;
	return type === 2 && author ? `${author}: ${text}` : text;
}

/** Id собеседника: у личного диалога id совпадает с id пользователя, у группового профиля нет */
export function peerIdOf(channelId: string | null | undefined, channel: MessengerChannel | undefined): number | undefined {
	return channelId && channel?.type !== 2 && /^\d+$/.test(channelId) ? Number(channelId) : undefined;
}
