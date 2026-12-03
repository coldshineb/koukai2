package xyz.coldshine.unchartedwaters2;

import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.res.AssetFileDescriptor;
import android.content.res.AssetManager;
import android.graphics.Color;
import android.graphics.Insets;
import android.media.AudioAttributes;
import android.media.MediaPlayer;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.Log;
import android.view.DisplayCutout;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;

import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.Closeable;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.FilterInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.PrintWriter;
import java.io.StringWriter;
import java.net.HttpURLConnection;
import java.net.URI;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;

public class MainActivity extends Activity {
    private static final String TAG = "UW2Remake";
    private static final String APP_HOST = "uw2.local";
    private static final String APP_ORIGIN = "https://" + APP_HOST;
    private static final String WWW_ROOT = "www";
    private static final String FILE_SAVES = "uw2_saves_v2.json";
    private static final String FILE_PREFS = "uw2_prefs_v1.json";
    private static final int REQ_IMPORT_FILE = 1001;
    private static final int REQ_EXPORT_FILE = 1002;

    private final Object fileLock = new Object();
    private final AndroidBgmController bgmController = new AndroidBgmController();
    private final AndroidAppBridge appBridge = new AndroidAppBridge();
    private WebView webView;
    private ValueCallback<Uri[]> fileChooserCallback;
    private String pendingExportReqId;
    private String pendingExportContent;
    private long lastBackPressMs = 0L;
    private Object backInvokedCallback;
    private volatile int safeTopPx = 0;
    private volatile int safeRightPx = 0;
    private volatile int safeBottomPx = 0;
    private volatile int safeLeftPx = 0;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        try {
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            configureDisplayCutout();

            webView = new WebView(this);
            webView.setBackgroundColor(Color.parseColor("#040914"));
            configureWebView(webView);
            setContentView(webView);

            webView.post(() -> {
                applyImmersiveModeSafe();
                if (webView != null) {
                    webView.requestApplyInsets();
                }
            });
            registerPredictiveBackIfSupported();

            if (savedInstanceState != null) {
                webView.restoreState(savedInstanceState);
            } else {
                webView.loadUrl(APP_ORIGIN + "/index.html");
            }
        } catch (Throwable t) {
            Log.e(TAG, "Failed to initialize MainActivity", t);
            showFatalFallback(t);
        }
    }

    private void showFatalFallback(Throwable t) {
        StringWriter sw = new StringWriter();
        t.printStackTrace(new PrintWriter(sw));
        String report = "启动失败，请将以下信息截图反馈：\n\n" + sw;
        ScrollView scroll = new ScrollView(this);
        scroll.setBackgroundColor(Color.parseColor("#091322"));
        TextView tv = new TextView(this);
        tv.setTextColor(Color.parseColor("#f4ead2"));
        tv.setTextSize(13f);
        tv.setPadding(36, 36, 36, 36);
        tv.setTextIsSelectable(true);
        tv.setText(report);
        scroll.addView(tv);
        setContentView(scroll);
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (webView != null) {
            webView.saveState(outState);
        }
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus && webView != null) {
            applyImmersiveModeSafe();
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        bgmController.onActivityResume();
        try {
            if (webView != null) {
                webView.onResume();
                webView.post(() -> {
                    applyImmersiveModeSafe();
                    if (webView != null) {
                        webView.requestApplyInsets();
                        webView.evaluateJavascript("window.dispatchEvent(new Event('focus'))", null);
                    }
                });
            }
        } catch (Throwable t) {
            Log.e(TAG, "onResume error", t);
        }
    }

    @Override
    protected void onPause() {
        bgmController.onActivityPause();
        if (webView != null) {
            webView.onPause();
        }
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        unregisterPredictiveBackIfSupported();
        bgmController.shutdown();
        appBridge.shutdown();
        if (fileChooserCallback != null) {
            fileChooserCallback.onReceiveValue(null);
            fileChooserCallback = null;
        }
        if (webView != null) {
            webView.removeJavascriptInterface("uw2Storage");
            webView.removeJavascriptInterface("uw2Bgm");
            webView.removeJavascriptInterface("uw2App");
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    private void handleHardwareBack() {
        if (webView == null) {
            finish();
            return;
        }
        webView.evaluateJavascript("window.__uw2HandleBack ? window.__uw2HandleBack() : false", value -> {
            if ("true".equals(value)) {
                return;
            }
            long now = System.currentTimeMillis();
            if (now - lastBackPressMs < 2000L) {
                finish();
            } else {
                lastBackPressMs = now;
                Toast.makeText(MainActivity.this, "再按一次返回键退出游戏", Toast.LENGTH_SHORT).show();
            }
        });
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        handleHardwareBack();
    }

    private void registerPredictiveBackIfSupported() {
        if (Build.VERSION.SDK_INT >= 33) {
            try {
                backInvokedCallback = Api33BackHelper.register(this, this::handleHardwareBack);
            } catch (Throwable ignored) {
            }
        }
    }

    private void unregisterPredictiveBackIfSupported() {
        if (Build.VERSION.SDK_INT >= 33 && backInvokedCallback != null) {
            try {
                Api33BackHelper.unregister(this, backInvokedCallback);
            } catch (Throwable ignored) {
            }
            backInvokedCallback = null;
        }
    }

    @Override
    @SuppressWarnings("deprecation")
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == REQ_IMPORT_FILE) {
            Uri[] result = null;
            if (resultCode == RESULT_OK && data != null) {
                Uri uri = data.getData();
                if (uri != null) {
                    result = new Uri[]{uri};
                }
            }
            if (fileChooserCallback != null) {
                fileChooserCallback.onReceiveValue(result);
                fileChooserCallback = null;
            }
            return;
        }
        if (requestCode == REQ_EXPORT_FILE) {
            String reqId = pendingExportReqId;
            String content = pendingExportContent;
            pendingExportReqId = null;
            pendingExportContent = null;
            if (reqId == null) {
                return;
            }
            String status = "canceled";
            if (resultCode == RESULT_OK && data != null && data.getData() != null && content != null) {
                try (OutputStream out = getContentResolver().openOutputStream(data.getData())) {
                    if (out != null) {
                        out.write(content.getBytes(StandardCharsets.UTF_8));
                        out.flush();
                        status = "saved";
                    }
                } catch (IOException ignored) {
                    status = "unsupported";
                }
            }
            notifyExportDone(reqId, status);
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    private void notifyExportDone(String reqId, String status) {
        if (webView == null || reqId == null) return;
        String safeId = reqId.replaceAll("[^A-Za-z0-9_]", "");
        String safeStatus = "saved".equals(status) ? "saved" : "canceled".equals(status) ? "canceled" : "unsupported";
        String js = "window.__uw2NativeExportDone && window.__uw2NativeExportDone('" + safeId + "', '" + safeStatus + "')";
        webView.post(() -> {
            if (webView != null) {
                webView.evaluateJavascript(js, null);
            }
        });
    }

    private void configureWebView(WebView view) {
        WebSettings ws = view.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setDomStorageEnabled(true);
        ws.setDatabaseEnabled(true);
        ws.setMediaPlaybackRequiresUserGesture(false);
        ws.setAllowFileAccess(false);
        ws.setAllowContentAccess(false);
        ws.setSupportZoom(false);
        ws.setBuiltInZoomControls(false);
        ws.setDisplayZoomControls(false);
        ws.setUseWideViewPort(true);
        ws.setLoadWithOverviewMode(true);
        ws.setCacheMode(WebSettings.LOAD_DEFAULT);

        view.addJavascriptInterface(new AndroidSaveBridge(), "uw2Storage");
        view.addJavascriptInterface(bgmController, "uw2Bgm");
        view.addJavascriptInterface(appBridge, "uw2App");
        view.setOnApplyWindowInsetsListener((v, insets) -> {
            updateSafeInsetsFromWindow(insets);
            return v.onApplyWindowInsets(insets);
        });
        view.setWebViewClient(
            Build.VERSION.SDK_INT >= 26
                ? new LocalAssetWebViewClientApi26()
                : new LocalAssetWebViewClient()
        );
        view.setWebChromeClient(new WebChromeClient() {
            @Override
            @SuppressWarnings("deprecation")
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (fileChooserCallback != null) {
                    fileChooserCallback.onReceiveValue(null);
                }
                fileChooserCallback = callback;
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("*/*");
                try {
                    startActivityForResult(Intent.createChooser(intent, "选择存档文件 (.json / .DAT)"), REQ_IMPORT_FILE);
                    return true;
                } catch (Exception e) {
                    fileChooserCallback = null;
                    return false;
                }
            }
        });
    }

    private void configureDisplayCutout() {
        if (Build.VERSION.SDK_INT >= 28) {
            try {
                Window window = getWindow();
                if (window != null) {
                    WindowManager.LayoutParams lp = window.getAttributes();
                    lp.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
                    window.setAttributes(lp);
                }
            } catch (Throwable t) {
                Log.w(TAG, "configureDisplayCutout ignored", t);
            }
        }
    }

    private void updateSafeInsetsFromWindow(WindowInsets insets) {
        if (insets == null) return;
        int top = 0;
        int right = 0;
        int bottom = 0;
        int left = 0;
        if (Build.VERSION.SDK_INT >= 30) {
            Insets cut = insets.getInsetsIgnoringVisibility(WindowInsets.Type.displayCutout());
            top = Math.max(0, cut.top);
            right = Math.max(0, cut.right);
            bottom = Math.max(0, cut.bottom);
            left = Math.max(0, cut.left);
        } else if (Build.VERSION.SDK_INT >= 28) {
            DisplayCutout dc = insets.getDisplayCutout();
            if (dc != null) {
                top = Math.max(0, dc.getSafeInsetTop());
                right = Math.max(0, dc.getSafeInsetRight());
                bottom = Math.max(0, dc.getSafeInsetBottom());
                left = Math.max(0, dc.getSafeInsetLeft());
            }
        }
        if (top == safeTopPx && right == safeRightPx && bottom == safeBottomPx && left == safeLeftPx) {
            return;
        }
        safeTopPx = top;
        safeRightPx = right;
        safeBottomPx = bottom;
        safeLeftPx = left;
        pushSafeInsetsToWebView();
    }

    private void pushSafeInsetsToWebView() {
        if (webView == null) return;
        float density = Math.max(0.5f, getResources().getDisplayMetrics().density);
        final String js = String.format(
            Locale.ROOT,
            "window.__uw2SetSafeInsets && window.__uw2SetSafeInsets(%d,%d,%d,%d,%.4f)",
            safeTopPx, safeRightPx, safeBottomPx, safeLeftPx, density
        );
        webView.post(() -> {
            if (webView != null) {
                webView.evaluateJavascript(js, null);
            }
        });
    }

    private void applyImmersiveModeSafe() {
        try {
            Window window = getWindow();
            if (window == null || window.peekDecorView() == null) return;
            if (Build.VERSION.SDK_INT >= 30) {
                Api30Immersive.apply(window);
            } else {
                applyLegacyImmersive(window);
            }
        } catch (Throwable t) {
            Log.w(TAG, "applyImmersiveModeSafe ignored", t);
        }
    }

    @SuppressWarnings("deprecation")
    private static void applyLegacyImmersive(Window window) {
        View decor = window.getDecorView();
        decor.setSystemUiVisibility(
            View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_FULLSCREEN
        );
    }

    private static final class Api30Immersive {
        static void apply(Window window) {
            window.setDecorFitsSystemWindows(false);
            WindowInsetsController ctrl = window.getInsetsController();
            if (ctrl != null) {
                ctrl.hide(WindowInsets.Type.statusBars() | WindowInsets.Type.navigationBars());
                ctrl.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            }
        }
    }

    private static final class Api33BackHelper {
        static Object register(Activity activity, Runnable onBack) {
            OnBackInvokedCallback cb = onBack::run;
            activity.getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                OnBackInvokedDispatcher.PRIORITY_DEFAULT,
                cb
            );
            return cb;
        }

        static void unregister(Activity activity, Object token) {
            if (token instanceof OnBackInvokedCallback) {
                activity.getOnBackInvokedDispatcher().unregisterOnBackInvokedCallback((OnBackInvokedCallback) token);
            }
        }
    }

    private File getSavesDir() {
        File dir = new File(getFilesDir(), "saves");
        if (!dir.exists()) {
            dir.mkdirs();
        }
        return dir;
    }

    private String readUtf8Safe(File file) {
        synchronized (fileLock) {
            if (!file.exists() || !file.isFile()) return null;
            try (InputStream in = new FileInputStream(file);
                 ByteArrayOutputStream out = new ByteArrayOutputStream()) {
                byte[] buf = new byte[8192];
                int n;
                while ((n = in.read(buf)) >= 0) {
                    out.write(buf, 0, n);
                }
                return out.toString(StandardCharsets.UTF_8.name());
            } catch (IOException ignored) {
                return null;
            }
        }
    }

    private boolean writeUtf8Atomic(File target, String content) {
        synchronized (fileLock) {
            File dir = target.getParentFile();
            if (dir != null && !dir.exists()) {
                dir.mkdirs();
            }
            File tmp = new File(dir, target.getName() + "." + System.nanoTime() + ".tmp");
            byte[] bytes = (content == null ? "{}" : content).getBytes(StandardCharsets.UTF_8);
            try (FileOutputStream fos = new FileOutputStream(tmp)) {
                fos.write(bytes);
                fos.flush();
                fos.getFD().sync();
            } catch (IOException ignored) {
                tmp.delete();
                return false;
            }
            if (tmp.renameTo(target)) {
                return true;
            }
            try (FileOutputStream fallback = new FileOutputStream(target, false)) {
                fallback.write(bytes);
                fallback.flush();
                fallback.getFD().sync();
                return true;
            } catch (IOException ignored) {
                return false;
            } finally {
                tmp.delete();
            }
        }
    }

    private final class AndroidSaveBridge {
        @JavascriptInterface
        public String getPlatform() {
            return "android";
        }

        @JavascriptInterface
        public String readPrefsSync() {
            return readUtf8Safe(new File(getSavesDir(), FILE_PREFS));
        }

        @JavascriptInterface
        public boolean writePrefs(String json) {
            return writeUtf8Atomic(new File(getSavesDir(), FILE_PREFS), json);
        }

        @JavascriptInterface
        public String readSaves() {
            return readUtf8Safe(new File(getSavesDir(), FILE_SAVES));
        }

        @JavascriptInterface
        public boolean writeSaves(String json) {
            return writeUtf8Atomic(new File(getSavesDir(), FILE_SAVES), json);
        }

        @JavascriptInterface
        public String getSaveDir() {
            return "应用持久存储 (" + getSavesDir().getAbsolutePath() + ")";
        }

        @JavascriptInterface
        public String getSafeInsets() {
            float density = Math.max(0.5f, getResources().getDisplayMetrics().density);
            return String.format(
                Locale.ROOT,
                "%d,%d,%d,%d,%.4f",
                safeTopPx, safeRightPx, safeBottomPx, safeLeftPx, density
            );
        }

        @JavascriptInterface
        public void exportFileAsync(String reqId, String filename, String content) {
            runOnUiThread(() -> {
                if (pendingExportReqId != null) {
                    notifyExportDone(pendingExportReqId, "canceled");
                }
                pendingExportReqId = reqId;
                pendingExportContent = content == null ? "" : content;
                Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("application/json");
                intent.putExtra(Intent.EXTRA_TITLE, filename == null || filename.isEmpty() ? "uw2-saves-v2.json" : filename);
                try {
                    startActivityForResult(intent, REQ_EXPORT_FILE);
                } catch (Exception e) {
                    String dropped = pendingExportReqId;
                    pendingExportReqId = null;
                    pendingExportContent = null;
                    notifyExportDone(dropped, "unsupported");
                }
            });
        }
    }

    private static final Set<String> ALLOWED_UPDATE_HOSTS = new HashSet<>(Arrays.asList(
        "github.com",
        "api.github.com",
        "objects.githubusercontent.com",
        "release-assets.githubusercontent.com"
    ));

    private static boolean isAllowedUpdateUrl(String rawUrl) {
        if (rawUrl == null || rawUrl.isEmpty()) return false;
        try {
            Uri uri = Uri.parse(rawUrl);
            String scheme = uri.getScheme();
            String host = uri.getHost();
            return "https".equalsIgnoreCase(scheme)
                && host != null
                && ALLOWED_UPDATE_HOSTS.contains(host.toLowerCase(Locale.ROOT));
        } catch (Throwable ignored) {
            return false;
        }
    }

    private final class AndroidAppBridge {
        private final ExecutorService executor = Executors.newSingleThreadExecutor(r -> {
            Thread t = new Thread(r, "uw2-app-net");
            t.setDaemon(true);
            return t;
        });

        @JavascriptInterface
        public String getRuntimeInfo() {
            String appVer = "0.1.0";
            try {
                PackageInfo pi = getPackageManager().getPackageInfo(getPackageName(), 0);
                if (pi != null && pi.versionName != null) {
                    appVer = pi.versionName;
                }
            } catch (Throwable ignored) {
            }
            String arch = "arm64";
            try {
                if (Build.SUPPORTED_ABIS != null && Build.SUPPORTED_ABIS.length > 0) {
                    arch = Build.SUPPORTED_ABIS[0];
                }
            } catch (Throwable ignored) {
            }
            try {
                JSONObject obj = new JSONObject();
                obj.put("platform", "android");
                obj.put("arch", arch);
                obj.put("appVersion", appVer);
                return obj.toString();
            } catch (Throwable t) {
                return "{\"platform\":\"android\"}";
            }
        }

        @JavascriptInterface
        public void openExternalUrl(String rawUrl) {
            if (!isAllowedUpdateUrl(rawUrl)) return;
            runOnUiThread(() -> {
                try {
                    Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(rawUrl));
                    startActivity(intent);
                } catch (Throwable t) {
                    Log.w(TAG, "openExternalUrl failed", t);
                }
            });
        }

        @JavascriptInterface
        public void fetchExternalTextAsync(String reqId, String rawUrl) {
            if (reqId == null || reqId.isEmpty()) return;
            if (!isAllowedUpdateUrl(rawUrl)) {
                notifyFetchDone(reqId, false, 403, "", "Disallowed URL");
                return;
            }
            executor.execute(() -> performFetch(reqId, rawUrl));
        }

        private void performFetch(String reqId, String initialUrl) {
            HttpURLConnection conn = null;
            String curUrl = initialUrl;
            try {
                for (int hop = 0; hop <= 5; hop++) {
                    if (!isAllowedUpdateUrl(curUrl)) {
                        notifyFetchDone(reqId, false, 403, "", "Disallowed redirect host");
                        return;
                    }
                    URI baseUri = URI.create(curUrl);
                    URL parsed = baseUri.toURL();
                    conn = (HttpURLConnection) parsed.openConnection();
                    conn.setInstanceFollowRedirects(false);
                    conn.setConnectTimeout(8000);
                    conn.setReadTimeout(8000);
                    conn.setRequestMethod("GET");
                    conn.setRequestProperty("Accept", "application/json");
                    conn.setRequestProperty("User-Agent", "uw2-remake-android-updater");
                    int code = conn.getResponseCode();
                    if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
                        String loc = conn.getHeaderField("Location");
                        conn.disconnect();
                        conn = null;
                        if (loc == null || loc.isEmpty()) {
                            notifyFetchDone(reqId, false, code, "", "Empty redirect location");
                            return;
                        }
                        curUrl = baseUri.resolve(loc).toString();
                        continue;
                    }
                    InputStream stream = (code >= 200 && code < 400) ? conn.getInputStream() : conn.getErrorStream();
                    String body = "";
                    if (stream != null) {
                        try (InputStream in = stream;
                             ByteArrayOutputStream out = new ByteArrayOutputStream()) {
                            byte[] buf = new byte[8192];
                            int total = 0;
                            int n;
                            while ((n = in.read(buf)) >= 0) {
                                total += n;
                                if (total > 2 * 1024 * 1024) {
                                    notifyFetchDone(reqId, false, 413, "", "Response too large");
                                    return;
                                }
                                out.write(buf, 0, n);
                            }
                            body = out.toString(StandardCharsets.UTF_8.name());
                        }
                    }
                    notifyFetchDone(reqId, code >= 200 && code < 300, code, body, code >= 200 && code < 300 ? "" : ("HTTP " + code));
                    return;
                }
                notifyFetchDone(reqId, false, 0, "", "Too many redirects");
            } catch (Throwable t) {
                notifyFetchDone(reqId, false, 0, "", t.getMessage() != null ? t.getMessage() : "Network error");
            } finally {
                if (conn != null) {
                    try { conn.disconnect(); } catch (Throwable ignored) {}
                }
            }
        }

        private void notifyFetchDone(String reqId, boolean ok, int status, String text, String error) {
            if (webView == null) return;
            String js = "window.__uw2NativeFetchDone && window.__uw2NativeFetchDone("
                + JSONObject.quote(reqId) + ","
                + (ok ? "true" : "false") + ","
                + status + ","
                + JSONObject.quote(text == null ? "" : text) + ","
                + JSONObject.quote(error == null ? "" : error) + ")";
            webView.post(() -> {
                if (webView != null) {
                    webView.evaluateJavascript(js, null);
                }
            });
        }

        void shutdown() {
            executor.shutdownNow();
        }
    }

    private final class AndroidBgmController {
        private final ExecutorService executor = Executors.newSingleThreadExecutor(r -> {
            Thread t = new Thread(r, "uw2-bgm");
            t.setDaemon(true);
            return t;
        });
        private final AtomicInteger playSeq = new AtomicInteger(0);
        private MediaPlayer player = null;
        private int activeGen = 0;
        private String activeRel = null;
        private boolean activeLoop = true;
        private float activeVolume = 0.8f;
        private boolean pausedByJs = false;
        private boolean pausedByLifecycle = false;
        private boolean activityPaused = false;
        private int recoveryAttempts = 0;

        private String sanitizeRel(String raw) {
            if (raw == null || raw.isEmpty()) return null;
            String clean = raw.startsWith("/") ? raw.substring(1) : raw;
            if (clean.isEmpty() || clean.contains("..") || clean.contains("\\") || clean.indexOf('\0') >= 0) {
                return null;
            }
            return clean;
        }

        private float clampVol(float v) {
            if (Float.isNaN(v)) return 0.8f;
            return Math.max(0f, Math.min(1f, v));
        }

        private void releaseMpSafe(MediaPlayer mp) {
            if (mp == null) return;
            try { mp.setOnCompletionListener(null); } catch (Throwable ignored) {}
            try { mp.setOnErrorListener(null); } catch (Throwable ignored) {}
            try {
                if (mp.isPlaying()) mp.stop();
            } catch (Throwable ignored) {}
            try { mp.reset(); } catch (Throwable ignored) {}
            try { mp.release(); } catch (Throwable ignored) {}
        }

        private void releaseCurrentPlayer() {
            releaseMpSafe(player);
            player = null;
            activeGen = 0;
            activeRel = null;
            pausedByLifecycle = false;
        }

        private void notifyEnded(int gen) {
            if (webView == null) return;
            final String js = "window.__uw2NativeBgmEnded && window.__uw2NativeBgmEnded(" + gen + ")";
            webView.post(() -> {
                if (webView != null) {
                    webView.evaluateJavascript(js, null);
                }
            });
        }

        private void setDataSourceFromBgmAsset(MediaPlayer mp, String rel) throws IOException {
            String assetPath = WWW_ROOT + "/bgm/" + rel;
            try (AssetFileDescriptor afd = getAssets().openFd(assetPath)) {
                if (afd.getLength() >= 0) {
                    mp.setDataSource(afd.getFileDescriptor(), afd.getStartOffset(), afd.getLength());
                    return;
                }
            } catch (FileNotFoundException e) {
                throw e;
            } catch (IOException compressedAsset) {
                // Fallback if an asset happens to be compressed inside APK
                File cache = new File(getCacheDir(), "bgm_" + Integer.toHexString(rel.hashCode()) + ".tmp");
                try (InputStream in = getAssets().open(assetPath);
                     FileOutputStream out = new FileOutputStream(cache)) {
                    byte[] buf = new byte[16384];
                    int n;
                    while ((n = in.read(buf)) >= 0) {
                        out.write(buf, 0, n);
                    }
                    out.flush();
                }
                mp.setDataSource(cache.getAbsolutePath());
                return;
            }
            throw new IOException("Invalid asset length: " + assetPath);
        }

        private void startInternal(String rel, boolean loop, float vol, int gen, int retryCount) {
            if (gen != playSeq.get()) return;
            releaseCurrentPlayer();
            pausedByJs = false;
            pausedByLifecycle = false;
            recoveryAttempts = retryCount;
            MediaPlayer mp = new MediaPlayer();
            try {
                mp.setAudioAttributes(
                    new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_MEDIA)
                        .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                        .build()
                );
                setDataSourceFromBgmAsset(mp, rel);
                mp.setLooping(loop);
                mp.setVolume(vol, vol);
                mp.setOnCompletionListener(finished -> executor.execute(() -> {
                    if (finished != player || gen != playSeq.get()) return;
                    if (activeLoop) {
                        try {
                            finished.seekTo(0);
                            if (!activityPaused && !pausedByJs) {
                                finished.start();
                            } else {
                                pausedByLifecycle = activityPaused;
                            }
                            return;
                        } catch (Throwable t) {
                            Log.w(TAG, "BGM loop restart fallback", t);
                            if (recoveryAttempts < 3) {
                                startInternal(rel, true, activeVolume, gen, recoveryAttempts + 1);
                                return;
                            }
                        }
                    }
                    releaseCurrentPlayer();
                    notifyEnded(gen);
                }));
                mp.setOnErrorListener((broken, what, extra) -> {
                    Log.w(TAG, "MediaPlayer error what=" + what + " extra=" + extra + " rel=" + rel);
                    executor.execute(() -> {
                        if (broken != player || gen != playSeq.get()) return;
                        if (activeLoop && recoveryAttempts < 3) {
                            startInternal(rel, true, activeVolume, gen, recoveryAttempts + 1);
                        } else {
                            releaseCurrentPlayer();
                            notifyEnded(gen);
                        }
                    });
                    return true;
                });
                mp.prepare();
                if (gen != playSeq.get()) {
                    releaseMpSafe(mp);
                    return;
                }
                player = mp;
                activeGen = gen;
                activeRel = rel;
                activeLoop = loop;
                activeVolume = vol;
                if (activityPaused) {
                    pausedByLifecycle = true;
                } else if (!pausedByJs) {
                    mp.start();
                }
            } catch (Throwable t) {
                Log.w(TAG, "Failed to start BGM asset " + rel, t);
                releaseMpSafe(mp);
                if (gen == playSeq.get()) {
                    releaseCurrentPlayer();
                    notifyEnded(gen);
                }
            }
        }

        @JavascriptInterface
        public int play(String relPath, boolean loop, float volume) {
            final String clean = sanitizeRel(relPath);
            final int gen = playSeq.incrementAndGet();
            final float clamped = clampVol(volume);
            if (clean == null) {
                notifyEnded(gen);
                return gen;
            }
            executor.execute(() -> startInternal(clean, loop, clamped, gen, 0));
            return gen;
        }

        @JavascriptInterface
        public void setVolume(int gen, float volume) {
            final float clamped = clampVol(volume);
            executor.execute(() -> {
                if (gen >= 0 && gen != activeGen) return;
                activeVolume = clamped;
                if (player != null) {
                    try {
                        player.setVolume(clamped, clamped);
                    } catch (Throwable ignored) {}
                }
            });
        }

        @JavascriptInterface
        public void setLoop(int gen, boolean loop) {
            executor.execute(() -> {
                if (gen >= 0 && gen != activeGen) return;
                activeLoop = loop;
                if (player != null) {
                    try {
                        player.setLooping(loop);
                    } catch (Throwable ignored) {}
                }
            });
        }

        @JavascriptInterface
        public void pause(int gen) {
            executor.execute(() -> {
                if (gen >= 0 && gen != activeGen) return;
                pausedByJs = true;
                pausedByLifecycle = false;
                if (player != null) {
                    try {
                        if (player.isPlaying()) player.pause();
                    } catch (Throwable ignored) {}
                }
            });
        }

        @JavascriptInterface
        public void resume(int gen) {
            executor.execute(() -> {
                if (gen >= 0 && gen != activeGen) return;
                pausedByJs = false;
                if (activityPaused) {
                    pausedByLifecycle = true;
                    return;
                }
                pausedByLifecycle = false;
                if (player != null) {
                    try {
                        if (!player.isPlaying()) player.start();
                    } catch (Throwable t) {
                        if (activeRel != null && activeGen > 0) {
                            startInternal(activeRel, activeLoop, activeVolume, activeGen, 0);
                        }
                    }
                }
            });
        }

        @JavascriptInterface
        public void stop(int gen) {
            if (gen < 0) {
                playSeq.incrementAndGet();
            } else {
                playSeq.compareAndSet(gen, gen + 1);
            }
            executor.execute(() -> {
                if (gen >= 0 && activeGen != 0 && gen != activeGen) return;
                releaseCurrentPlayer();
            });
        }

        void onActivityPause() {
            executor.execute(() -> {
                activityPaused = true;
                if (player != null) {
                    try {
                        if (player.isPlaying()) {
                            player.pause();
                            pausedByLifecycle = true;
                        }
                    } catch (Throwable ignored) {}
                }
            });
        }

        void onActivityResume() {
            executor.execute(() -> {
                activityPaused = false;
                if (pausedByLifecycle && !pausedByJs && player != null) {
                    pausedByLifecycle = false;
                    try {
                        if (!player.isPlaying()) player.start();
                    } catch (Throwable t) {
                        if (activeRel != null && activeGen > 0) {
                            startInternal(activeRel, activeLoop, activeVolume, activeGen, 0);
                        }
                    }
                }
            });
        }

        void shutdown() {
            playSeq.incrementAndGet();
            executor.execute(this::releaseCurrentPlayer);
            executor.shutdown();
        }
    }

    private class LocalAssetWebViewClient extends WebViewClient {
        @Override
        public void onPageFinished(WebView view, String url) {
            super.onPageFinished(view, url);
            pushSafeInsetsToWebView();
        }
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri url = request.getUrl();
            if (url != null && APP_HOST.equalsIgnoreCase(url.getHost())) {
                return false;
            }
            return true;
        }

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri url = request.getUrl();
            if (url == null || !"https".equalsIgnoreCase(url.getScheme()) || !APP_HOST.equalsIgnoreCase(url.getHost())) {
                return textResponse(403, "Forbidden", "Forbidden");
            }
            String rel = normalizeRelPath(url.getPath());
            if (rel == null) {
                return textResponse(404, "Not Found", "Invalid path");
            }
            String assetPath = WWW_ROOT + "/" + rel;
            String mime = mimeTypeFor(rel);
            String encoding = mimeEncodingFor(mime);
            AssetManager assets = getAssets();
            String rangeHeader = getHeaderIgnoreCase(request.getRequestHeaders(), "Range");

            try {
                AssetFileDescriptor afd = assets.openFd(assetPath);
                long totalLen = afd.getLength();
                if (totalLen >= 0) {
                    String etag = "\"uw2-" + Integer.toHexString(assetPath.hashCode()) + "-" + totalLen + "\"";
                    if (rangeHeader != null && rangeHeader.toLowerCase(Locale.ROOT).startsWith("bytes=")) {
                        long[] range = parseRangeHeader(rangeHeader, totalLen);
                        if (range == null) {
                            afd.close();
                            return textResponse(416, "Range Not Satisfiable", "");
                        }
                        long start = range[0];
                        long end = range[1];
                        long sliceLen = end - start + 1L;
                        InputStream raw;
                        try {
                            raw = afd.createInputStream();
                        } catch (IOException e) {
                            closeQuietly(afd);
                            throw e;
                        }
                        try {
                            skipFully(raw, start);
                        } catch (IOException e) {
                            closeQuietly(raw);
                            return textResponse(500, "Internal Server Error", "");
                        }
                        Map<String, String> headers = baseHeaders(mime, encoding, rel);
                        headers.put("Accept-Ranges", "bytes");
                        headers.put("Content-Length", Long.toString(sliceLen));
                        headers.put("Content-Range", "bytes " + start + "-" + end + "/" + totalLen);
                        headers.put("ETag", etag);
                        headers.put("Last-Modified", "Wed, 01 Jan 2025 00:00:00 GMT");
                        return new WebResourceResponse(mime, encoding, 206, "Partial Content", headers, new BoundedInputStream(raw, sliceLen));
                    }
                    InputStream fullRaw;
                    try {
                        fullRaw = afd.createInputStream();
                    } catch (IOException e) {
                        closeQuietly(afd);
                        throw e;
                    }
                    Map<String, String> headers = baseHeaders(mime, encoding, rel);
                    headers.put("Accept-Ranges", "bytes");
                    headers.put("Content-Length", Long.toString(totalLen));
                    headers.put("ETag", etag);
                    headers.put("Last-Modified", "Wed, 01 Jan 2025 00:00:00 GMT");
                    return new WebResourceResponse(mime, encoding, 200, "OK", headers, fullRaw);
                }
                afd.close();
            } catch (FileNotFoundException ignored) {
            } catch (IOException ignored) {
            }

            try {
                InputStream stream = assets.open(assetPath);
                Map<String, String> headers = baseHeaders(mime, encoding, rel);
                return new WebResourceResponse(mime, encoding, 200, "OK", headers, stream);
            } catch (IOException e) {
                return textResponse(404, "Not Found", "Not Found: " + rel);
            }
        }
    }

    private final class LocalAssetWebViewClientApi26 extends LocalAssetWebViewClient {
        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            boolean crashed = detail != null && detail.didCrash();
            runOnUiThread(() -> showFatalFallback(
                new RuntimeException("WebView 渲染进程退出 (didCrash=" + crashed + ")")
            ));
            return true;
        }
    }

    private static String normalizeRelPath(String rawPath) {
        String p = rawPath == null ? "/" : rawPath;
        if (p.equals("/") || p.isEmpty()) return "index.html";
        String clean = p.startsWith("/") ? p.substring(1) : p;
        if (clean.contains("..") || clean.contains("\\")) return null;
        return clean;
    }

    private static String getHeaderIgnoreCase(Map<String, String> headers, String key) {
        if (headers == null) return null;
        for (Map.Entry<String, String> e : headers.entrySet()) {
            if (key.equalsIgnoreCase(e.getKey())) return e.getValue();
        }
        return null;
    }

    private static long[] parseRangeHeader(String header, long totalLen) {
        String spec = header.substring("bytes=".length()).trim();
        int comma = spec.indexOf(',');
        if (comma >= 0) spec = spec.substring(0, comma).trim();
        int dash = spec.indexOf('-');
        if (dash < 0 || totalLen <= 0) return null;
        String left = spec.substring(0, dash).trim();
        String right = spec.substring(dash + 1).trim();
        try {
            long start;
            long end;
            if (left.isEmpty()) {
                long suffix = Long.parseLong(right);
                if (suffix <= 0) return null;
                start = Math.max(0L, totalLen - suffix);
                end = totalLen - 1L;
            } else {
                start = Long.parseLong(left);
                end = right.isEmpty() ? totalLen - 1L : Math.min(totalLen - 1L, Long.parseLong(right));
            }
            if (start < 0 || start > end || start >= totalLen) return null;
            return new long[]{start, end};
        } catch (NumberFormatException e) {
            return null;
        }
    }

    private static void skipFully(InputStream in, long bytes) throws IOException {
        long rem = bytes;
        byte[] scratch = null;
        while (rem > 0) {
            long skipped = in.skip(rem);
            if (skipped > 0) {
                rem -= skipped;
                continue;
            }
            if (scratch == null) scratch = new byte[4096];
            int n = in.read(scratch, 0, (int) Math.min(scratch.length, rem));
            if (n < 0) throw new IOException("Unexpected EOF skipping asset range");
            rem -= n;
        }
    }

    private static void closeQuietly(Closeable c) {
        if (c == null) return;
        try { c.close(); } catch (IOException ignored) {}
    }

    private static Map<String, String> baseHeaders(String mime, String encoding, String rel) {
        Map<String, String> headers = new HashMap<>();
        headers.put("Content-Type", encoding != null ? mime + "; charset=" + encoding : mime);
        boolean immutable = rel != null && (rel.startsWith("assets/") || rel.startsWith("bgm/"));
        headers.put("Cache-Control", immutable ? "public, max-age=86400" : "no-store");
        return headers;
    }

    private static WebResourceResponse textResponse(int code, String reason, String body) {
        byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
        return new WebResourceResponse(
            "text/plain",
            "utf-8",
            code,
            reason,
            baseHeaders("text/plain", "utf-8", null),
            new ByteArrayInputStream(bytes)
        );
    }

    private static String mimeTypeFor(String rel) {
        String lower = rel.toLowerCase(Locale.ROOT);
        if (lower.endsWith(".html") || lower.endsWith(".htm")) return "text/html";
        if (lower.endsWith(".js") || lower.endsWith(".mjs")) return "application/javascript";
        if (lower.endsWith(".css")) return "text/css";
        if (lower.endsWith(".json")) return "application/json";
        if (lower.endsWith(".png")) return "image/png";
        if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
        if (lower.endsWith(".webp")) return "image/webp";
        if (lower.endsWith(".svg")) return "image/svg+xml";
        if (lower.endsWith(".gif")) return "image/gif";
        if (lower.endsWith(".mp3")) return "audio/mpeg";
        if (lower.endsWith(".wav")) return "audio/wav";
        if (lower.endsWith(".ogg")) return "audio/ogg";
        if (lower.endsWith(".webm")) return "video/webm";
        if (lower.endsWith(".wasm")) return "application/wasm";
        if (lower.endsWith(".txt")) return "text/plain";
        return "application/octet-stream";
    }

    private static String mimeEncodingFor(String mime) {
        if (mime.startsWith("text/") || "application/javascript".equals(mime) || "application/json".equals(mime) || "image/svg+xml".equals(mime)) {
            return "utf-8";
        }
        return null;
    }

    private static final class BoundedInputStream extends FilterInputStream {
        private long remaining;

        BoundedInputStream(InputStream in, long remaining) {
            super(in);
            this.remaining = remaining;
        }

        @Override
        public int read() throws IOException {
            if (remaining <= 0) return -1;
            int b = super.read();
            if (b >= 0) remaining--;
            return b;
        }

        @Override
        public int read(byte[] b, int off, int len) throws IOException {
            if (remaining <= 0) return -1;
            int toRead = (int) Math.min(len, remaining);
            int n = super.read(b, off, toRead);
            if (n > 0) remaining -= n;
            return n;
        }

        @Override
        public long skip(long n) throws IOException {
            if (n <= 0 || remaining <= 0) return 0L;
            long toSkip = Math.min(n, remaining);
            long s = super.skip(toSkip);
            if (s > 0) remaining -= s;
            return s;
        }

        @Override
        public int available() throws IOException {
            return (int) Math.min(super.available(), Math.min(Integer.MAX_VALUE, remaining));
        }
    }
}
