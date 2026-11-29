/** Текст ошибки для человека; `fallback` — когда бросили не `Error` */
export const errorMessage = (e: unknown, fallback = 'Не получилось') => (e instanceof Error ? e.message : fallback);
