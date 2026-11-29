/** Замок по имени: задачи под ним идут по одной, в том числе между вкладками */
export function createLock(name: string) {
	let queue: Promise<unknown> = Promise.resolve();
	return <T>(task: () => Promise<T>): Promise<T> => {
		if (globalThis.navigator?.locks) return navigator.locks.request(name, task) as Promise<T>;
		// ponytail: без Web Locks очередь только внутри вкладки
		const run = queue.then(task, task);
		queue = run.catch(() => {});
		return run;
	};
}
