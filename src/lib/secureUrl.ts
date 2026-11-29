/** Адрес, куда можно слать токены и ключи: https или http на этот же компьютер */
export function isSecureUrl(raw: string): boolean {
	try {
		const { protocol, hostname } = new URL(raw);
		return protocol === 'https:' || (protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(hostname));
	} catch {
		return false;
	}
}

/** Сервер адреса (`https://host:port`), к которому привязываются токены и ключи. `undefined` — адрес не разобрать */
export function originOf(raw: string): string | undefined {
	try {
		const { origin } = new URL(raw);
		return origin === 'null' ? undefined : origin;
	} catch {
		return undefined;
	}
}
