/*
 * Запрет прокрутки страницы под окнами и боковой панелью. Причин бывает несколько сразу (панель закрывается, когда из неё
 * открылось окно), поэтому прокрутка возвращается, только когда сняты все.
 */
let locks = 0;

/** Запретить прокрутку страницы; возвращает функцию, которая снимает именно этот запрет */
export function lockScroll() {
	if (!locks++) document.body.style.overflow = 'hidden';
	let held = true;
	return () => {
		if (!held) return;
		held = false;
		if (!--locks) document.body.style.overflow = '';
	};
}
