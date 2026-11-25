/** Адрес, куда можно слать токены и ключи: https или http на этот же компьютер */
export function isSecureUrl(raw: string): boolean {
	try {
		const { protocol, hostname } = new URL(raw);
		return protocol === 'https:' || (protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(hostname));
	} catch {
		return false;
	}
}
