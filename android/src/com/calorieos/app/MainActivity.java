package com.calorieos.app;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.DownloadManager;
import android.content.BroadcastReceiver;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.provider.Settings;
import android.util.Base64;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Iterator;

public class MainActivity extends Activity {

    private static final String HOST = "calorie.local";
    private static final String UPDATE_API = "https://api.github.com/repos/llyxc-zht/calorie-os/releases/latest";
    private static final String UPDATE_MANIFEST_GITEE = "https://gitee.com/zhanght0313/calorie-os/raw/master/latest.json";
    private static final String UPDATE_MANIFEST = "https://cdn.jsdelivr.net/gh/llyxc-zht/calorie-os@main/latest.json";
    private static final String UPDATE_MANIFEST_FASTLY = "https://fastly.jsdelivr.net/gh/llyxc-zht/calorie-os@main/latest.json";
    private static final int REQ_FILE = 1001;
    private static final int REQ_MEDIA_PERMISSION = 1002;
    private static final int REQ_NATIVE_PICK = 1003;
    private WebView webView;
    private ValueCallback<Uri[]> fileCallback;
    private ValueCallback<Uri[]> pendingFileCallback;
    private FrameLayout root;
    private TextView splash;
    private DownloadManager downloadManager;
    private long updateDownloadId = -1;
    private long pendingInstallId = -1;
    private BroadcastReceiver downloadReceiver;
    private volatile int updateStatus = 0;
    private volatile int updatePercent = 0;
    private volatile long updateBytes = 0;
    private volatile long updateTotal = -1;
    private volatile String updateError = "";
    private volatile File updateFile = null;
    private volatile boolean updateRunning = false;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        getWindow().setStatusBarColor(Color.parseColor("#0a0c0b"));
        getWindow().setNavigationBarColor(Color.parseColor("#0a0c0b"));
        if (Build.VERSION.SDK_INT >= 29) {
            getWindow().setStatusBarContrastEnforced(false);
            getWindow().setNavigationBarContrastEnforced(false);
        }

        root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#0a0c0b"));

        webView = new WebView(this);
        WebView.setWebContentsDebuggingEnabled(true);
        webView.setBackgroundColor(Color.parseColor("#0a0c0b"));
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        webView.setLongClickable(false);
        webView.setOnLongClickListener(v -> true);
        webView.setHapticFeedbackEnabled(false);

        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(true);
        s.setAllowContentAccess(true);
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(false);
        s.setTextZoom(100);
        s.setLoadsImagesAutomatically(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        s.setJavaScriptCanOpenWindowsAutomatically(false);
        s.setSupportMultipleWindows(false);

        webView.addJavascriptInterface(new NativeBridge(), "AndroidBridge");

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (uri != null && HOST.equals(uri.getHost())) {
                    return serveAsset(uri.getPath());
                }
                return null;
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (uri != null && HOST.equals(uri.getHost())) return false;
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, uri));
                } catch (Exception ignored) {
                }
                return true;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                if (splash != null && splash.getParent() != null) {
                    splash.animate().alpha(0f).setDuration(220).withEndAction(() -> {
                        try { root.removeView(splash); } catch (Exception ignored) { }
                    });
                }
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                             FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);

                boolean json = false;
                String[] accept = params.getAcceptTypes();
                if (accept != null) {
                    for (String a : accept) {
                        if (a != null && a.toLowerCase().contains("json")) json = true;
                    }
                }

                // 不阻塞选择器：系统选择器在未授权时也能临时选图。
                // 相册权限由「相册读取权限」入口或首次进入拍照页时单独申请。
                return launchFileChooser(callback, json);
            }
        });

        root.addView(webView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        splash = new TextView(this);
        splash.setText("热量管家");
        splash.setTextColor(Color.parseColor("#d7ff6a"));
        splash.setTextSize(22);
        splash.setGravity(Gravity.CENTER);
        splash.setBackgroundColor(Color.parseColor("#0a0c0b"));
        root.addView(splash, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        setContentView(root);
        initDownloadManager();

        if (Build.VERSION.SDK_INT < 29 &&
                checkSelfPermission(android.Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{android.Manifest.permission.WRITE_EXTERNAL_STORAGE}, 77);
        }

        webView.loadUrl("https://" + HOST + "/index.html");
    }

    private WebResourceResponse serveAsset(String path) {
        if (path == null || path.equals("/") || path.isEmpty()) path = "/index.html";
        String assetPath = "www" + path;
        try {
            InputStream is = getAssets().open(assetPath);
            return new WebResourceResponse(guessMime(path), "UTF-8", is);
        } catch (IOException e) {
            try {
                return new WebResourceResponse("text/plain", "UTF-8",
                        new ByteArrayInputStream("Not found".getBytes(StandardCharsets.UTF_8)));
            } catch (Exception ignored) {
                return null;
            }
        }
    }

    private String guessMime(String path) {
        String p = path.toLowerCase();
        if (p.endsWith(".html") || p.endsWith(".htm")) return "text/html";
        if (p.endsWith(".css")) return "text/css";
        if (p.endsWith(".js")) return "application/javascript";
        if (p.endsWith(".json") || p.endsWith(".webmanifest")) return "application/json";
        if (p.endsWith(".svg")) return "image/svg+xml";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".ico")) return "image/x-icon";
        if (p.endsWith(".woff2")) return "font/woff2";
        if (p.endsWith(".woff")) return "font/woff";
        return "application/octet-stream";
    }

    private boolean launchFileChooser(ValueCallback<Uri[]> callback, boolean json) {
        fileCallback = callback;
        Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType(json ? "application/json" : "image/*");
        try {
            startActivityForResult(Intent.createChooser(intent, json ? "选择备份文件" : "选择图片"), REQ_FILE);
            return true;
        } catch (Exception e) {
            fileCallback = null;
            try { callback.onReceiveValue(null); } catch (Exception ignored) { }
            Toast.makeText(this, "无法打开文件选择器", Toast.LENGTH_SHORT).show();
            return false;
        }
    }

    private boolean hasMediaPermission() {
        if (Build.VERSION.SDK_INT >= 33) {
            if (checkSelfPermission(Manifest.permission.READ_MEDIA_IMAGES) == PackageManager.PERMISSION_GRANTED) {
                return true;
            }
            return Build.VERSION.SDK_INT >= 34 &&
                    checkSelfPermission(Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED) == PackageManager.PERMISSION_GRANTED;
        }
        return checkSelfPermission(Manifest.permission.READ_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED;
    }

    private void requestMediaPermission() {
        String[] perms;
        if (Build.VERSION.SDK_INT >= 34) {
            perms = new String[]{
                    Manifest.permission.READ_MEDIA_IMAGES,
                    Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED
            };
        } else if (Build.VERSION.SDK_INT >= 33) {
            perms = new String[]{Manifest.permission.READ_MEDIA_IMAGES};
        } else {
            perms = new String[]{Manifest.permission.READ_EXTERNAL_STORAGE};
        }
        try {
            requestPermissions(perms, REQ_MEDIA_PERMISSION);
        } catch (Exception e) {
            launchPendingFileChooser();
        }
    }

    private void launchPendingFileChooser() {
        ValueCallback<Uri[]> cb = pendingFileCallback;
        pendingFileCallback = null;
        if (cb != null) launchFileChooser(cb, false);
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        if (requestCode == REQ_MEDIA_PERMISSION) {
            if (!hasMediaPermission()) {
                Toast.makeText(this, "未授予相册权限，仍可通过系统选择器选择图片", Toast.LENGTH_LONG).show();
            }
            launchPendingFileChooser();
            return;
        }
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
    }

    private void handleNativePick(Uri uri) {
        Toast.makeText(this, "正在读取图片…", Toast.LENGTH_SHORT).show();
        new Thread(() -> {
            try (InputStream is = getContentResolver().openInputStream(uri)) {
                Bitmap bitmap = BitmapFactory.decodeStream(is);
                if (bitmap == null) throw new Exception("无法解码图片");
                int max = 1200;
                int w = bitmap.getWidth(), h = bitmap.getHeight();
                float scale = Math.min(1f, (float) max / Math.max(w, h));
                Bitmap out = scale < 1f
                        ? Bitmap.createScaledBitmap(bitmap, Math.round(w * scale), Math.round(h * scale), true)
                        : bitmap;
                ByteArrayOutputStream baos = new ByteArrayOutputStream();
                out.compress(Bitmap.CompressFormat.JPEG, 82, baos);
                String b64 = Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP);
                String js = "window.__nativePickImage&&window.__nativePickImage('data:image/jpeg;base64," + b64 + "')";
                runOnUiThread(() -> {
                    if (webView != null) webView.evaluateJavascript(js, null);
                });
            } catch (Exception e) {
                runOnUiThread(() -> Toast.makeText(MainActivity.this,
                        "读取图片失败：" + e.getMessage(), Toast.LENGTH_LONG).show());
            }
        }).start();
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == REQ_NATIVE_PICK) {
            if (resultCode == RESULT_OK && data != null && data.getData() != null) {
                handleNativePick(data.getData());
            }
            return;
        }
        if (requestCode == REQ_FILE) {
            Uri[] results = null;
            if (resultCode == RESULT_OK && data != null) {
                if (data.getClipData() != null) {
                    int count = data.getClipData().getItemCount();
                    results = new Uri[count];
                    for (int i = 0; i < count; i++) {
                        results[i] = data.getClipData().getItemAt(i).getUri();
                    }
                } else if (data.getData() != null) {
                    results = new Uri[]{data.getData()};
                }
            }
            if (fileCallback != null) {
                fileCallback.onReceiveValue(results);
                fileCallback = null;
            }
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    @Override
    public void onBackPressed() {
        if (webView == null) {
            finish();
            return;
        }
        webView.evaluateJavascript(
                "(function(){try{" +
                        "if(window.App&&App.ui&&App.ui.sheet){App.closeSheet();return 'sheet';}" +
                        "if(window.App&&App.ui&&App.ui.tab!=='today'){App.setTab('today');return 'tab';}" +
                        "return 'exit';}catch(e){return 'exit';}})()",
                value -> {
                    if (value == null || value.contains("exit")) finish();
                });
    }

    private HttpURLConnection openDownloadConnection(String url) throws IOException {
        String current = url;
        for (int i = 0; i <= 8; i++) {
            HttpURLConnection c = (HttpURLConnection) new URL(current).openConnection();
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(20000);
            c.setReadTimeout(120000);
            c.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36 CalorieOS/1.0.10");
            c.setRequestProperty("Accept", "*/*");
            c.setRequestProperty("Accept-Encoding", "identity");
            c.setRequestProperty("Referer", "https://github.com/");
            int code = c.getResponseCode();
            if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
                String location = c.getHeaderField("Location");
                c.disconnect();
                if (location == null || location.isEmpty()) throw new IOException("HTTP " + code + " redirect without Location");
                current = new URL(new URL(current), location).toString();
                continue;
            }
            if (code >= 400) {
                String host = new URL(current).getHost();
                c.disconnect();
                throw new IOException("HTTP " + code + " @ " + host);
            }
            return c;
        }
        throw new IOException("too many redirects");
    }

    private void initDownloadManager() {
        downloadManager = (DownloadManager) getSystemService(DOWNLOAD_SERVICE);
        downloadReceiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                if (DownloadManager.ACTION_DOWNLOAD_COMPLETE.equals(intent.getAction())) {
                    long id = intent.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1);
                    if (id != -1 && id == updateDownloadId) {
                        updateDownloadId = -1;
                        installDownloadedApk(id);
                    }
                }
            }
        };
        IntentFilter filter = new IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE);
        try {
            if (Build.VERSION.SDK_INT >= 33) {
                registerReceiver(downloadReceiver, filter, Context.RECEIVER_EXPORTED);
            } else {
                registerReceiver(downloadReceiver, filter);
            }
        } catch (Exception ignored) {
        }
    }

    private boolean canInstallPackages() {
        return Build.VERSION.SDK_INT < 26 || getPackageManager().canRequestPackageInstalls();
    }

    private void installDownloadedApk(long id) {
        if (!canInstallPackages()) {
            pendingInstallId = id;
            Toast.makeText(this, "请允许「热量管家」安装未知应用，返回后会自动继续", Toast.LENGTH_LONG).show();
            try {
                startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + getPackageName())));
            } catch (Exception e) {
                Toast.makeText(this, "请到系统设置中允许安装未知应用", Toast.LENGTH_LONG).show();
            }
            return;
        }
        if (updateFile == null || !updateFile.exists()) {
            Toast.makeText(this, "更新包还没有准备好，请稍后再试", Toast.LENGTH_LONG).show();
            return;
        }
        Uri uri = Uri.parse("content://com.calorieos.app.update/update.apk");
        Intent install = new Intent(Intent.ACTION_VIEW);
        install.setDataAndType(uri, "application/vnd.android.package-archive");
        install.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            startActivity(install);
        } catch (Exception e) {
            Toast.makeText(this, "无法打开安装界面：" + e.getMessage(), Toast.LENGTH_LONG).show();
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (pendingInstallId != -1) {
            long id = pendingInstallId;
            pendingInstallId = -1;
            if (canInstallPackages()) {
                installDownloadedApk(id);
            } else {
                Toast.makeText(this, "仍未开启安装未知应用权限，更新包已下载，可稍后重试", Toast.LENGTH_LONG).show();
            }
        }
    }

    @Override
    protected void onDestroy() {
        try {
            if (downloadReceiver != null) unregisterReceiver(downloadReceiver);
        } catch (Exception ignored) {
        }
        try {
            if (webView != null) {
                webView.removeJavascriptInterface("AndroidBridge");
                webView.loadUrl("about:blank");
                webView.destroy();
            }
        } catch (Exception ignored) {
        }
        super.onDestroy();
    }

    public class NativeBridge {

        @JavascriptInterface
        public String request(String payload) {
            return doRequest(payload);
        }

        @JavascriptInterface
        public void requestAsync(String payload) {
            new Thread(() -> {
                String result = doRequest(payload);
                String id = "";
                try { id = new JSONObject(payload).optString("id", ""); } catch (Exception ignored) { }
                final String js = "window.__nativeHttpResult&&window.__nativeHttpResult(" +
                        JSONObject.quote(id) + "," + JSONObject.quote(result) + ")";
                runOnUiThread(() -> {
                    if (webView != null) webView.evaluateJavascript(js, null);
                });
            }).start();
        }

        private String doRequest(String payload) {
            HttpURLConnection conn = null;
            try {
                JSONObject o = new JSONObject(payload);
                String url = o.getString("url");
                String body = o.optString("body", "{}");
                JSONObject headers = o.optJSONObject("headers");

                conn = (HttpURLConnection) new URL(url).openConnection();
                conn.setRequestMethod("POST");
                conn.setConnectTimeout(30000);
                conn.setReadTimeout(120000);
                conn.setDoOutput(true);
                conn.setDoInput(true);
                conn.setRequestProperty("Content-Type", "application/json");
                conn.setRequestProperty("Accept", "application/json");
                if (headers != null) {
                    Iterator<String> it = headers.keys();
                    while (it.hasNext()) {
                        String k = it.next();
                        if (k == null) continue;
                        if (k.equalsIgnoreCase("Content-Length") || k.equalsIgnoreCase("Host")) continue;
                        try {
                            conn.setRequestProperty(k, headers.getString(k));
                        } catch (Exception ignored) {
                        }
                    }
                }

                try (OutputStream os = conn.getOutputStream()) {
                    os.write(body.getBytes(StandardCharsets.UTF_8));
                }

                int status = conn.getResponseCode();
                InputStream is = status >= 400 ? conn.getErrorStream() : conn.getInputStream();
                String text = readAll(is);

                JSONObject res = new JSONObject();
                res.put("status", status);
                res.put("body", text);
                return res.toString();
            } catch (Exception e) {
                try {
                    JSONObject res = new JSONObject();
                    res.put("status", 0);
                    res.put("body", "");
                    res.put("error", e.getMessage() == null ? e.toString() : e.getMessage());
                    return res.toString();
                } catch (Exception ignored) {
                    return "{\"status\":0,\"error\":\"request failed\"}";
                }
            } finally {
                if (conn != null) conn.disconnect();
            }
        }

        @JavascriptInterface
        public void pickImage() {
            runOnUiThread(() -> {
                Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("image/*");
                try {
                    startActivityForResult(Intent.createChooser(intent, "选择图片"), REQ_NATIVE_PICK);
                } catch (Exception e) {
                    Toast.makeText(MainActivity.this, "无法打开相册", Toast.LENGTH_SHORT).show();
                }
            });
        }

        @JavascriptInterface
        public String getClipboard() {
            try {
                ClipboardManager cm = (ClipboardManager) getSystemService(CLIPBOARD_SERVICE);
                if (cm == null || !cm.hasPrimaryClip()) return "";
                ClipData clip = cm.getPrimaryClip();
                if (clip == null || clip.getItemCount() == 0) return "";
                CharSequence text = clip.getItemAt(0).coerceToText(MainActivity.this);
                return text == null ? "" : text.toString();
            } catch (Exception e) {
                return "";
            }
        }

        @JavascriptInterface
        public boolean hasGalleryPermission() {
            return hasMediaPermission();
        }

        @JavascriptInterface
        public void requestGalleryPermission() {
            runOnUiThread(() -> requestMediaPermission());
        }

        @JavascriptInterface
        public String downloadUpdate(final String url, String filename) {
            try {
                if (updateRunning) {
                    JSONObject res = new JSONObject();
                    res.put("ok", false);
                    res.put("error", "正在下载，请稍候");
                    return res.toString();
                }
                updateRunning = true;
                updateStatus = 2;
                updatePercent = 0;
                updateBytes = 0;
                updateTotal = -1;
                updateError = "";
                new Thread(() -> {
                    HttpURLConnection conn = null;
                    try {
                        conn = openDownloadConnection(url);
                        int code = conn.getResponseCode();
                        if (code != 200 && code != 206) throw new IOException("HTTP " + code);
                        long total = conn.getContentLengthLong();
                        updateTotal = total;
                        File file = new File(getCacheDir(), "update.apk");
                        try (InputStream is = conn.getInputStream();
                             FileOutputStream fos = new FileOutputStream(file)) {
                            byte[] buf = new byte[8192];
                            long read = 0;
                            int n;
                            while ((n = is.read(buf)) > 0) {
                                fos.write(buf, 0, n);
                                read += n;
                                updateBytes = read;
                                updatePercent = total > 0 ? (int) Math.min(100, read * 100 / total) : 0;
                            }
                        }
                        updateFile = file;
                        updatePercent = 100;
                        updateStatus = 8;
                        runOnUiThread(() -> installDownloadedApk(1));
                    } catch (Exception e) {
                        updateStatus = 16;
                        String msg = e.getMessage() == null ? e.toString() : e.getMessage();
                        updateError = e.getClass().getSimpleName() + ": " + msg;
                    } finally {
                        updateRunning = false;
                        if (conn != null) conn.disconnect();
                    }
                }).start();
                JSONObject res = new JSONObject();
                res.put("ok", true);
                res.put("id", 1);
                return res.toString();
            } catch (Exception e) {
                updateRunning = false;
                try {
                    JSONObject res = new JSONObject();
                    res.put("ok", false);
                    res.put("error", e.getMessage() == null ? e.toString() : e.getMessage());
                    return res.toString();
                } catch (Exception ignored) {
                    return "{\"ok\":false,\"error\":\"download failed\"}";
                }
            }
        }

        @JavascriptInterface
        public String getDownloadStatus(long id) {
            try {
                JSONObject res = new JSONObject();
                res.put("ok", true);
                res.put("status", updateStatus);
                res.put("percent", updatePercent);
                res.put("bytes", updateBytes);
                res.put("total", updateTotal);
                res.put("reason", updateStatus == 16 ? 1 : 0);
                res.put("error", updateError);
                return res.toString();
            } catch (Exception e) {
                return "{\"ok\":false,\"error\":\"status failed\"}";
            }
        }

        @JavascriptInterface
        public String checkUpdate() {
            String[] mirrors = { UPDATE_MANIFEST_GITEE, UPDATE_MANIFEST, UPDATE_MANIFEST_FASTLY };
            for (int mi = 0; mi < mirrors.length; mi++) {
                String mirror = mirrors[mi];
                HttpURLConnection mc = null;
                try {
                    mc = (HttpURLConnection) new URL(mirror + "?ts=" + System.currentTimeMillis()).openConnection();
                    mc.setRequestMethod("GET");
                    mc.setConnectTimeout(8000);
                    mc.setReadTimeout(15000);
                    mc.setRequestProperty("User-Agent", "CalorieOS-Android");
                    mc.setRequestProperty("Accept", "application/json");
                    int mstatus = mc.getResponseCode();
                    if (mstatus >= 400) continue;
                    String mtext = readAll(mc.getInputStream()).replace("\uFEFF", "").trim();
                    JSONObject root = new JSONObject(mtext);
                    String version = root.optString("version", "");
                    if (version.isEmpty()) continue;
                    JSONObject res = new JSONObject();
                    res.put("ok", true);
                    res.put("version", version);
                    res.put("name", root.optString("name", "热量管家 " + version));
                    res.put("notes", root.optString("notes", ""));
                    res.put("pageUrl", root.optString("pageUrl", "https://github.com/llyxc-zht/calorie-os/releases/latest"));
                    String primaryApk = root.optString("apkUrl", "");
                    String mirrorApk = root.optString("mirrorApkUrl", "");
                    boolean fromGitee = mi == 0;
                    res.put("apkUrl", (!fromGitee && !mirrorApk.isEmpty()) ? mirrorApk : primaryApk);
                    res.put("mirrorApkUrl", fromGitee ? mirrorApk : primaryApk);
                    res.put("source", fromGitee ? "gitee" : "jsdelivr");
                    return res.toString();
                } catch (Exception ignored) {
                } finally {
                    if (mc != null) mc.disconnect();
                }
            }

            HttpURLConnection conn = null;
            try {
                conn = (HttpURLConnection) new URL(UPDATE_API).openConnection();
                conn.setRequestMethod("GET");
                conn.setConnectTimeout(20000);
                conn.setReadTimeout(40000);
                conn.setRequestProperty("Accept", "application/vnd.github+json");
                conn.setRequestProperty("User-Agent", "CalorieOS-Android");

                int status = conn.getResponseCode();
                InputStream is = status >= 400 ? conn.getErrorStream() : conn.getInputStream();
                String text = readAll(is);

                JSONObject res = new JSONObject();
                if (status >= 400) {
                    res.put("ok", false);
                    res.put("status", status);
                    res.put("error", "GitHub HTTP " + status);
                    return res.toString();
                }

                JSONObject root = new JSONObject(text);
                String tag = root.optString("tag_name", "");
                res.put("ok", true);
                res.put("version", tag);
                res.put("name", root.optString("name", tag));
                res.put("notes", root.optString("body", ""));
                res.put("pageUrl", root.optString("html_url", ""));
                res.put("publishedAt", root.optString("published_at", ""));

                String apkUrl = "";
                JSONArray assets = root.optJSONArray("assets");
                if (assets != null) {
                    for (int i = 0; i < assets.length(); i++) {
                        JSONObject asset = assets.optJSONObject(i);
                        if (asset == null) continue;
                        String assetName = asset.optString("name", "");
                        if (assetName.toLowerCase().endsWith(".apk")) {
                            apkUrl = asset.optString("browser_download_url", "");
                            break;
                        }
                    }
                }
                res.put("apkUrl", apkUrl);
                return res.toString();
            } catch (Exception e) {
                try {
                    JSONObject res = new JSONObject();
                    res.put("ok", false);
                    res.put("error", e.getMessage() == null ? e.toString() : e.getMessage());
                    return res.toString();
                } catch (Exception ignored) {
                    return "{\"ok\":false,\"error\":\"check update failed\"}";
                }
            } finally {
                if (conn != null) conn.disconnect();
            }
        }

        @JavascriptInterface
        public void openUrl(String url) {
            if (url == null) return;
            if (!url.startsWith("https://") && !url.startsWith("http://")) return;
            runOnUiThread(() -> {
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
                } catch (Exception e) {
                    Toast.makeText(MainActivity.this, "无法打开链接", Toast.LENGTH_SHORT).show();
                }
            });
        }

        @JavascriptInterface
        public boolean saveFile(String filename, String content) {
            try {
                if (Build.VERSION.SDK_INT >= 29) {
                    ContentValues cv = new ContentValues();
                    cv.put(MediaStore.MediaColumns.DISPLAY_NAME, filename);
                    cv.put(MediaStore.MediaColumns.MIME_TYPE, "application/json");
                    cv.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                    Uri uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv);
                    if (uri == null) return false;
                    try (OutputStream os = getContentResolver().openOutputStream(uri)) {
                        if (os != null) os.write(content.getBytes(StandardCharsets.UTF_8));
                    }
                } else {
                    File dir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
                    if (!dir.exists()) dir.mkdirs();
                    File f = new File(dir, filename);
                    try (FileOutputStream fos = new FileOutputStream(f)) {
                        fos.write(content.getBytes(StandardCharsets.UTF_8));
                    }
                }
                runOnUiThread(() -> Toast.makeText(MainActivity.this,
                        "已保存到下载目录", Toast.LENGTH_LONG).show());
                return true;
            } catch (Exception e) {
                runOnUiThread(() -> Toast.makeText(MainActivity.this,
                        "保存失败：" + e.getMessage(), Toast.LENGTH_LONG).show());
                return false;
            }
        }
    }

    private String readAll(InputStream is) throws IOException {
        if (is == null) return "";
        StringBuilder sb = new StringBuilder();
        try (BufferedReader br = new BufferedReader(new InputStreamReader(is, StandardCharsets.UTF_8))) {
            char[] buf = new char[4096];
            int n;
            while ((n = br.read(buf)) > 0) sb.append(buf, 0, n);
        }
        return sb.toString();
    }
}
