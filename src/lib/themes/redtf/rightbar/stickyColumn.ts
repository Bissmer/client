/**
 * Положение «умной» липкой колонки по `top`/`bottom` у `position: sticky`.
 * Колонка помещается под шапкой — прилипает верхом. Выше окна: при прокрутке вниз её низ у низа окна (`top` отрицательный),
 * при прокрутке вверх верх колонки у шапки (`bottom` отрицательный).
 */
export function stickyPosition(height: number, viewport: number, header: number, direction: 'down' | 'up'): { top?: string; bottom?: string } {
	if (height <= viewport - header) return { top: `${header}px` };
	return direction === 'down' ? { top: `${viewport - height}px` } : { bottom: `${viewport - height - header}px` };
}
