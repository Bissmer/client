import { beforeEach, describe, expect, it, vi } from 'vitest';
import { canSaveTextFile, saveTextFile } from './fileSave';

const native = vi.hoisted(() => ({ on: true, plugin: true, save: vi.fn() }));

vi.mock('@capacitor/core', () => ({
	Capacitor: { isNativePlatform: () => native.on, isPluginAvailable: () => native.plugin },
	registerPlugin: () => ({ save: native.save })
}));

describe('сохранение файла', () => {
	beforeEach(() => {
		Object.assign(native, { on: true, plugin: true });
		native.save.mockReset();
	});

	it('в старой оболочке без плагина сохранить нечем, в браузере плагин не нужен', () => {
		native.plugin = false;
		expect(canSaveTextFile()).toBe(false);
		native.on = false;
		expect(canSaveTextFile()).toBe(true);
	});

	it('в приложении успех — только по ответу плагина, закрытое окно и ошибка записи им не считаются', async () => {
		native.save.mockResolvedValueOnce({ saved: true }).mockResolvedValueOnce({ saved: false }).mockRejectedValueOnce(new Error('нет места'));
		await expect(saveTextFile('a.json', '{}', 'application/json')).resolves.toBe('saved');
		await expect(saveTextFile('a.json', '{}', 'application/json')).resolves.toBe('cancelled');
		await expect(saveTextFile('a.json', '{}', 'application/json')).rejects.toThrow('нет места');
		expect(native.save).toHaveBeenCalledWith({ filename: 'a.json', text: '{}', mimeType: 'application/json' });
	});
});
