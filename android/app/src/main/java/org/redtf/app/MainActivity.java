package org.redtf.app;

import android.app.DownloadManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInfo;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.URLUtil;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.core.content.pm.PackageInfoCompat;
import com.getcapacitor.BridgeActivity;
import java.io.File;

public class MainActivity extends BridgeActivity {
    private static boolean isHttpUri(Uri uri) {
        if (uri == null) return false;
        String scheme = uri.getScheme();
        return scheme != null && (scheme.equalsIgnoreCase("http") || scheme.equalsIgnoreCase("https"));
    }

    /** Безопасное имя файла без разделителей пути, `..` и управляющих символов */
    private static String sanitizeFilename(String filename) {
        if (filename == null) return null;
        String base = new File(filename).getName().replaceAll("[\\r\\n\\t\\x00/\\\\]", "").trim();
        if (base.isEmpty() || base.equals(".") || base.equals("..")) return null;
        return base;
    }

    public class AndroidBridge {
        @JavascriptInterface
        public boolean openExternalUrl(String url) {
            try {
                if (url == null || url.isEmpty()) return false;
                Uri uri = Uri.parse(url);
                if (!isHttpUri(uri)) {
                    return false;
                }
                Intent viewIntent = new Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE);
                Intent chooser = Intent.createChooser(viewIntent, null);
                chooser.putExtra(Intent.EXTRA_EXCLUDE_COMPONENTS, new ComponentName[] {
                    new ComponentName(MainActivity.this, MainActivity.class)
                });
                startActivity(chooser);
                return true;
            } catch (Exception e) {
                e.printStackTrace();
                return false;
            }
        }

        @JavascriptInterface
        public boolean download(String url, String filename, String mimeType) {
            try {
                if (url == null || url.isEmpty()) return false;
                Uri uri = Uri.parse(url);
                if (!isHttpUri(uri)) return false;
                DownloadManager dm = (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
                if (dm != null) {
                    DownloadManager.Request request = new DownloadManager.Request(uri);
                    String safeName = sanitizeFilename(filename);
                    if (safeName != null) {
                        request.setTitle(safeName);
                        request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, safeName);
                    }
                    if (mimeType != null && !mimeType.isEmpty()) {
                        request.setMimeType(mimeType);
                    }
                    request.setDescription("reDTF");
                    request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                    dm.enqueue(request);
                    return true;
                }
            } catch (Exception e) {
                e.printStackTrace();
            }
            return false;
        }
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(NativeHapticsPlugin.class);
        registerPlugin(NativeBackPlugin.class);
        registerPlugin(NativeInstallerPlugin.class);
		registerPlugin(AppIconPlugin.class);
		registerPlugin(FileSavePlugin.class);
		registerPlugin(SelectionMenuPlugin.class);
        super.onCreate(savedInstanceState);

        try {
            WebView webView = getBridge() != null ? getBridge().getWebView() : null;
            if (webView != null) {
                webView.addJavascriptInterface(new AndroidBridge(), "AndroidBridge");
                webView.setDownloadListener((url, userAgent, contentDisposition, mimetype, contentLength) -> {
                    try {
                        Uri uri = Uri.parse(url);
                        if (!isHttpUri(uri)) return;
                        String filename = sanitizeFilename(URLUtil.guessFileName(url, contentDisposition, mimetype));
                        if (filename == null) filename = "download";
                        DownloadManager dm = (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
                        if (dm != null) {
                            DownloadManager.Request request = new DownloadManager.Request(uri);
                            request.setTitle(filename);
                            request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, filename);
                            request.setDescription("reDTF");
                            if (mimetype != null && !mimetype.isEmpty()) {
                                request.setMimeType(mimetype);
                            }
                            request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                            dm.enqueue(request);
                        }
                    } catch (Exception ignored) {}
                });

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    webView.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_YES);
                }

                boolean isDebug = (getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
                PackageInfo pInfo = getPackageManager().getPackageInfo(getPackageName(), 0);
                long currentVersion = PackageInfoCompat.getLongVersionCode(pInfo);

                SharedPreferences prefs = getSharedPreferences("redtf_native_prefs", MODE_PRIVATE);
                long lastVersion = prefs.getLong("last_version_code", -1);

                if (isDebug || lastVersion != currentVersion) {
                    webView.clearCache(true);
                    prefs.edit().putLong("last_version_code", currentVersion).apply();
                }

                if (isDebug) {
                    webView.getSettings().setCacheMode(WebSettings.LOAD_NO_CACHE);
                }
            }
        } catch (Exception ignored) {}
    }
}
