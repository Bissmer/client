import { describe, expect, it } from 'vitest';
import { autoplayAllowed, feedImageWidth, isDataSaverActive } from './dataSaver.svelte';

describe('isDataSaverActive', () => {
	it('следует системе в «авто» и принудительно включает/выключает экономию', () => {
		expect(isDataSaverActive('auto', false)).toBe(false);
		expect(isDataSaverActive('auto', true)).toBe(true);
		expect(isDataSaverActive('on', false)).toBe(true);
		expect(isDataSaverActive('off', true)).toBe(false);
	});
});

describe('autoplayAllowed', () => {
	it('«всегда» грузит и при экономии трафика, «по нажатию» не грузит никогда', () => {
		expect(autoplayAllowed('always', true)).toBe(true);
		expect(autoplayAllowed('off', false)).toBe(false);
	});

	it('«авто» не грузит только при включённой экономии трафика', () => {
		expect(autoplayAllowed('auto', false)).toBe(true);
		expect(autoplayAllowed('auto', true)).toBe(false);
	});
});

describe('feedImageWidth', () => {
	it('в «авто» снижает ширину до 680 px при экономии и ограничивает максимумом блока', () => {
		expect(feedImageWidth(1024, 'auto', false)).toBe(1024);
		expect(feedImageWidth(1024, 'auto', true)).toBe(680);
		expect(feedImageWidth(680, '1024', false)).toBe(680);
		expect(feedImageWidth(800, '480', false)).toBe(480);
	});
});
