package org.redtf.app;

import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * Обновление APK внутри приложения: скачивает файл в кеш с прогрессом (событие `progress`),
 * проверяет хост, SHA-256, подпись пакета и разрешение «Установка неизвестных приложений», затем открывает системный установщик.
 * Файлы лежат в `cache/updates`, который открыт через FileProvider (`file_paths.xml`).
 */
@CapacitorPlugin(name = "NativeInstaller")
public class NativeInstallerPlugin extends Plugin {

    private static final String DIR = "updates";
    private static final int MAX_REDIRECTS = 5;
    private static final Pattern SAFE_APK_NAME = Pattern.compile("^[A-Za-z0-9._-]+\\.apk$");
    private static final Pattern SHA256_HEX = Pattern.compile("^[a-fA-F0-9]{64}$");
    private static final Set<String> ALLOWED_HOSTS = new HashSet<>(Arrays.asList(
        "github.com",
        "objects.githubusercontent.com",
        "release-assets.githubusercontent.com",
        "github-releases.githubusercontent.com"
    ));

    private volatile boolean cancelled;
    private volatile Thread worker;

    private File dir() {
        File dir = new File(getContext().getCacheDir(), DIR);
        if (!dir.exists()) dir.mkdirs();
        return dir;
    }

    /** Только безопасное имя `.apk` внутри `cache/updates` без выхода за пределы каталога */
    private File file(String name) throws Exception {
        if (name == null || !SAFE_APK_NAME.matcher(name).matches() || name.contains("..")) {
            throw new IllegalArgumentException("Некорректное имя файла обновления");
        }
        File baseDir = dir().getCanonicalFile();
        File target = new File(baseDir, name).getCanonicalFile();
        if (!target.getPath().startsWith(baseDir.getPath() + File.separator)) {
            throw new IllegalArgumentException("Некорректный путь файла обновления");
        }
        return target;
    }

    private static boolean isAllowedDownloadUrl(String raw) {
        if (raw == null || raw.isEmpty()) return false;
        try {
            URL u = new URL(raw);
            if (!"https".equalsIgnoreCase(u.getProtocol())) return false;
            String host = u.getHost();
            return host != null && ALLOWED_HOSTS.contains(host.toLowerCase(Locale.ROOT));
        } catch (Exception e) {
            return false;
        }
    }

    private static String toHex(byte[] bytes) {
        StringBuilder sb = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) {
            sb.append(String.format(Locale.ROOT, "%02x", b));
        }
        return sb.toString();
    }

    @SuppressWarnings("deprecation")
    private boolean verifyApkMatchesCurrentApp(File apk) {
        try {
            PackageManager pm = getContext().getPackageManager();
            String pkg = getContext().getPackageName();
            Signature[] archiveSigners;
            Signature[] currentSigners;

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                PackageInfo archive = pm.getPackageArchiveInfo(apk.getAbsolutePath(), PackageManager.GET_SIGNING_CERTIFICATES);
                PackageInfo current = pm.getPackageInfo(pkg, PackageManager.GET_SIGNING_CERTIFICATES);
                if (archive == null || !pkg.equals(archive.packageName) || archive.signingInfo == null || current.signingInfo == null) {
                    return false;
                }
                archiveSigners = archive.signingInfo.getApkContentsSigners();
                currentSigners = current.signingInfo.getApkContentsSigners();
            } else {
                PackageInfo archive = pm.getPackageArchiveInfo(apk.getAbsolutePath(), PackageManager.GET_SIGNATURES);
                PackageInfo current = pm.getPackageInfo(pkg, PackageManager.GET_SIGNATURES);
                if (archive == null || !pkg.equals(archive.packageName)) {
                    return false;
                }
                archiveSigners = archive.signatures;
                currentSigners = current.signatures;
            }

            if (archiveSigners == null || currentSigners == null || archiveSigners.length == 0 || archiveSigners.length != currentSigners.length) {
                return false;
            }
            for (Signature expected : currentSigners) {
                boolean matched = false;
                for (Signature actual : archiveSigners) {
                    if (MessageDigest.isEqual(expected.toByteArray(), actual.toByteArray())) {
                        matched = true;
                        break;
                    }
                }
                if (!matched) return false;
            }
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    private boolean canInstall() {
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.O || getContext().getPackageManager().canRequestPackageInstalls();
    }

    @PluginMethod
    public void canInstall(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("allowed", canInstall());
        call.resolve(ret);
    }

    /** Экран разрешения установки для этого приложения. После возврата страница сама повторяет установку */
    @PluginMethod
    public void openInstallSettings(PluginCall call) {
        try {
            Intent intent = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getContext().getPackageName()));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            call.reject("Не удалось открыть настройки: " + e.getMessage());
        }
    }

    @PluginMethod
    public void download(PluginCall call) {
        String url = call.getString("url");
        String filename = call.getString("filename", "redtf.apk");
        String expectedSha256 = call.getString("sha256");
        if (!isAllowedDownloadUrl(url)) {
            call.reject("Недопустимый источник файла обновления");
            return;
        }
        if (expectedSha256 == null || !SHA256_HEX.matcher(expectedSha256).matches()) {
            call.reject("Отсутствует контрольная сумма SHA-256 обновления");
            return;
        }
        if (worker != null && worker.isAlive()) {
            call.reject("Загрузка уже идёт");
            return;
        }

        final File target;
        try {
            target = file(filename);
        } catch (Exception e) {
            call.reject(e.getMessage());
            return;
        }

        cancelled = false;
        final String expectedHex = expectedSha256.toLowerCase(Locale.ROOT);
        File part = new File(target.getPath() + ".part");
        worker = new Thread(() -> {
            HttpURLConnection conn = null;
            try {
                // Релизы GitHub отдают файл через редирект на другой домен: проверяем белый список на каждом шаге
                String current = url;
                for (int i = 0; ; i++) {
                    if (!isAllowedDownloadUrl(current)) throw new Exception("Недопустимый адрес перенаправления");
                    conn = (HttpURLConnection) new URL(current).openConnection();
                    conn.setInstanceFollowRedirects(false);
                    conn.setConnectTimeout(15000);
                    conn.setReadTimeout(30000);
                    int code = conn.getResponseCode();
                    if (code >= 300 && code < 400 && i < MAX_REDIRECTS) {
                        String next = conn.getHeaderField("Location");
                        conn.disconnect();
                        if (!isAllowedDownloadUrl(next)) throw new Exception("Недопустимое перенаправление");
                        current = next;
                        continue;
                    }
                    if (code != 200) throw new Exception("Сервер ответил " + code);
                    break;
                }

                long total = conn.getContentLengthLong();
                long loaded = 0;
                long lastEmit = 0;
                MessageDigest digest = MessageDigest.getInstance("SHA-256");
                try (InputStream in = conn.getInputStream(); OutputStream out = new FileOutputStream(part)) {
                    byte[] buf = new byte[64 * 1024];
                    int n;
                    while ((n = in.read(buf)) != -1) {
                        if (cancelled) throw new InterruptedException();
                        digest.update(buf, 0, n);
                        out.write(buf, 0, n);
                        loaded += n;
                        long now = System.currentTimeMillis();
                        if (now - lastEmit >= 150) {
                            lastEmit = now;
                            emitProgress(loaded, total);
                        }
                    }
                }
                String actualHex = toHex(digest.digest());
                if (!MessageDigest.isEqual(actualHex.getBytes(StandardCharsets.US_ASCII), expectedHex.getBytes(StandardCharsets.US_ASCII))) {
                    throw new Exception("Контрольная сумма APK не совпала");
                }
                emitProgress(loaded, total);
                if (target.exists()) target.delete();
                if (!part.renameTo(target)) throw new Exception("Не удалось сохранить файл");
                call.resolve();
            } catch (InterruptedException e) {
                part.delete();
                call.reject("cancelled");
            } catch (Exception e) {
                part.delete();
                call.reject(e.getMessage() != null ? e.getMessage() : "Ошибка загрузки");
            } finally {
                if (conn != null) conn.disconnect();
            }
        }, "redtf-apk-download");
        worker.start();
    }

    private void emitProgress(long loaded, long total) {
        JSObject data = new JSObject();
        data.put("loaded", loaded);
        data.put("total", total);
        notifyListeners("progress", data);
    }

    @PluginMethod
    public void cancel(PluginCall call) {
        cancelled = true;
        call.resolve();
    }

    /** Открывает системный установщик. Если разрешения нет, отвечает `needsPermission`, а экран настроек открывает страница */
    @PluginMethod
    public void install(PluginCall call) {
        final File apk;
        try {
            apk = file(call.getString("filename", "redtf.apk"));
        } catch (Exception e) {
            call.reject(e.getMessage());
            return;
        }
        if (!apk.exists()) {
            call.reject("Файл обновления не найден");
            return;
        }
        if (!verifyApkMatchesCurrentApp(apk)) {
            apk.delete();
            call.reject("Подпись или идентификатор пакета APK не совпадает с приложением");
            return;
        }
        if (!canInstall()) {
            JSObject ret = new JSObject();
            ret.put("needsPermission", true);
            call.resolve(ret);
            return;
        }
        try {
            Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", apk);
            Intent intent = new Intent(Intent.ACTION_VIEW);
            intent.setDataAndType(uri, "application/vnd.android.package-archive");
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve(new JSObject());
        } catch (Exception e) {
            call.reject("Не удалось открыть установщик: " + e.getMessage());
        }
    }

    /** Удаляет скачанные ранее файлы: после установки новой сборки они не нужны */
    @PluginMethod
    public void cleanup(PluginCall call) {
        File[] files = dir().listFiles();
        if (files != null) {
            for (File f : files) f.delete();
        }
        call.resolve();
    }
}
