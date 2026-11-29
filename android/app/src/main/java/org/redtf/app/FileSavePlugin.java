package org.redtf.app;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ContentResolver;
import android.content.Intent;
import android.net.Uri;
import android.provider.DocumentsContract;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;

/**
 * Сохранение текстового файла через системное окно «Сохранить как»: WebView не скачивает blob-ссылки.
 * `saved: true` отдаётся только после записи и закрытия файла.
 */
@CapacitorPlugin(name = "FileSave")
public class FileSavePlugin extends Plugin {
	@PluginMethod
	public void save(PluginCall call) {
		String filename = call.getString("filename");
		String text = call.getString("text");
		if (filename == null || text == null) {
			call.reject("Нечего сохранять");
			return;
		}
		try (OutputStream out = new FileOutputStream(staged())) {
			out.write(text.getBytes(StandardCharsets.UTF_8));
		} catch (IOException error) {
			discard();
			call.reject("Не удалось подготовить файл. Проверьте, есть ли свободное место", error);
			return;
		}
		// Пока открыто системное окно, Capacitor кладёт параметры вызова в Bundle, а большой Bundle роняет приложение.
		// Поэтому текст ждёт во временном файле: он переживает и перезапуск приложения за этим окном
		call.getData().remove("text");

		Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT)
			.addCategory(Intent.CATEGORY_OPENABLE)
			.setType(call.getString("mimeType", "application/octet-stream"))
			.putExtra(Intent.EXTRA_TITLE, filename);
		try {
			startActivityForResult(call, intent, "saveResult");
		} catch (ActivityNotFoundException error) {
			discard();
			call.reject("На устройстве нет приложения для выбора места сохранения", error);
		}
	}

	@ActivityCallback
	private void saveResult(PluginCall call, ActivityResult result) {
		if (call == null) return;
		Intent data = result.getData();
		Uri uri = result.getResultCode() == Activity.RESULT_OK && data != null ? data.getData() : null;
		if (uri == null) {
			discard();
			resolve(call, false);
			return;
		}
		execute(() -> {
			try {
				write(uri);
				resolve(call, true);
			} catch (IOException | RuntimeException error) {
				// Неполный файл не должен выглядеть как годная копия
				delete(uri);
				call.reject("Не удалось записать файл. Выберите другое место и попробуйте ещё раз", error);
			} finally {
				discard();
			}
		});
	}

	private void write(Uri uri) throws IOException {
		byte[] bytes;
		try (InputStream in = new FileInputStream(staged())) {
			bytes = readAll(in);
		}
		ContentResolver resolver = getContext().getContentResolver();
		try (OutputStream out = resolver.openOutputStream(uri, "wt")) {
			if (out == null) throw new IOException("Хранилище не открыло файл");
			out.write(bytes);
		}
		byte[] written;
		try (InputStream in = resolver.openInputStream(uri)) {
			if (in == null) return;
			written = readAll(in);
		} catch (IOException | RuntimeException unreadable) {
			// Некоторые хранилища не дают сразу прочитать записанное. Запись и закрытие прошли без ошибок
			return;
		}
		if (!Arrays.equals(bytes, written)) throw new IOException("Записанное не совпадает с копией");
	}

	private static byte[] readAll(InputStream in) throws IOException {
		ByteArrayOutputStream out = new ByteArrayOutputStream();
		byte[] chunk = new byte[64 * 1024];
		for (int n = in.read(chunk); n != -1; n = in.read(chunk)) out.write(chunk, 0, n);
		return out.toByteArray();
	}

	private void delete(Uri uri) {
		try {
			DocumentsContract.deleteDocument(getContext().getContentResolver(), uri);
		} catch (Exception ignored) {
			// Хранилище не умеет удалять: об ошибке пользователь всё равно узнает
		}
	}

	/** Копия может быть без шифрования, поэтому лежит в кэше приложения только до конца сохранения */
	private File staged() {
		return new File(getContext().getCacheDir(), "file-save.tmp");
	}

	private void discard() {
		File file = staged();
		if (file.exists() && !file.delete()) file.deleteOnExit();
	}

	private static void resolve(PluginCall call, boolean saved) {
		JSObject response = new JSObject();
		response.put("saved", saved);
		call.resolve(response);
	}
}
