import { describe, expect, it } from 'vitest';
import { stickyPosition } from './stickyColumn';

describe('stickyPosition', () => {
	it('помещается — прилипает под шапкой, выше окна — низом или верхом по направлению', () => {
		expect(stickyPosition(500, 900, 60, 'down')).toEqual({ top: '60px' });
		expect(stickyPosition(1200, 900, 60, 'down')).toEqual({ top: '-300px' });
		expect(stickyPosition(1200, 900, 60, 'up')).toEqual({ bottom: '-360px' });
	});
});
