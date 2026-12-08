import { describe, expect, it } from 'vitest';
import { autoplayAllowed, feedImageWidth, isDataSaverActive, reactionAnimationMode } from './dataSaver.svelte';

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

describe('reactionAnimationMode', () => {
	it('учитывает экономию трафика, пикер (defer) и reducedMotion', () => {
		expect(reactionAnimationMode('auto', false, false, false)).toBe('animate');
		expect(reactionAnimationMode('auto', true, false, false)).toBe('hover');
		expect(reactionAnimationMode('auto', false, true, false)).toBe('off');
		expect(reactionAnimationMode('always', true, true, false)).toBe('animate');
		expect(reactionAnimationMode('hover', false, true, false)).toBe('hover');
		expect(reactionAnimationMode('always', false, false, true)).toBe('off');
		expect(reactionAnimationMode('off', false, false, false)).toBe('off');
	});
});
