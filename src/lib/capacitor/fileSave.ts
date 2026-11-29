import { Capacitor, registerPlugin } from '@capacitor/core';
import { downloadBlob } from '$lib/downloadBlob';

/*
 * Сохранение текстового файла. Приложение для Android не скачивает blob-ссылки и пишет файл плагином FileSave через
 * системное окно «Сохранить как». OTA обновляет только JS, поэтому в старых оболочках плагина нет.
 */
const FileSave = registerPlugin<{
	save: (options: { filename: string; text: string; mimeType: string }) => Promise<{ saved: boolean }>;
}>('FileSave');

export const canSaveTextFile = () => !Capacitor.isNativePlatform() || Capacitor.isPluginAvailable('FileSave');

/**
 * `saved` — приложение записало файл; `downloaded` — файл отдан загрузкам браузера, а дошёл ли он, узнать нельзя;
 * `cancelled` — пользователь закрыл системное окно.
 */
export async function saveTextFile(filename: string, text: string, mimeType: string): Promise<'saved' | 'downloaded' | 'cancelled'> {
	if (Capacitor.isNativePlatform()) {
		const { saved } = await FileSave.save({ filename, text, mimeType });
		return saved ? 'saved' : 'cancelled';
	}
	downloadBlob(new Blob([text], { type: mimeType }), filename);
	return 'downloaded';
}
