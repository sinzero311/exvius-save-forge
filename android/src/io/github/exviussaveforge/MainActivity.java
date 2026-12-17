package io.github.exviussaveforge;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.DocumentsContract;
import android.util.Base64;
import android.view.Window;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.HashMap;
import java.util.Map;

/** Exvius Save Forge for Android: the web edition in a WebView, with the system file picker (SAF) for saves. */
public class MainActivity extends Activity {
    static final String HOST = "appassets.androidplatform.net";
    static final String START = "https://" + HOST + "/site/index.html";
    static final int REQ_OPEN = 41, REQ_SAVE = 42;
    WebView web;
    ValueCallback<Uri[]> pending;
    byte[] toSave;

    static Uri savesFolder() {
        return DocumentsContract.buildDocumentUri("com.android.externalstorage.documents", "primary:Download/Exvius Saves");
    }

    static String mime(String path) {
        String p = path.toLowerCase();
        if (p.endsWith(".html")) return "text/html";
        if (p.endsWith(".js") || p.endsWith(".mjs")) return "application/javascript";
        if (p.endsWith(".css")) return "text/css";
        if (p.endsWith(".json") || p.endsWith(".webmanifest")) return "application/json";
        if (p.endsWith(".wasm")) return "application/wasm";
        if (p.endsWith(".svg")) return "image/svg+xml";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".ttf")) return "font/ttf";
        if (p.endsWith(".zip")) return "application/zip";
        if (p.endsWith(".py") || p.endsWith(".txt")) return "text/plain";
        return "application/octet-stream";
    }

    static boolean texty(String m) { return m.startsWith("text") || m.contains("javascript") || m.contains("json") || m.contains("svg"); }

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        requestWindowFeature(Window.FEATURE_NO_TITLE);
        web = new WebView(this);
        setContentView(web);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setTextZoom(100); // ignore system font scale; layout is fluid and tested at 130-150%
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(true);
        web.addJavascriptInterface(new Bridge(), "ForgeAndroid");
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest req) {
                Uri u = req.getUrl();
                if (!HOST.equals(u.getHost())) return null;
                String path = u.getPath();
                if (path == null || path.equals("/")) path = "/site/index.html";
                String m = mime(path);
                try {
                    InputStream in = getAssets().open(path.substring(1));
                    WebResourceResponse r = new WebResourceResponse(m, texty(m) ? "utf-8" : null, in);
                    Map<String, String> h = new HashMap<>();
                    h.put("Access-Control-Allow-Origin", "*");
                    r.setResponseHeaders(h);
                    return r;
                } catch (Exception e) {
                    return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", null, null);
                }
            }

            @Override
            public boolean onRenderProcessGone(WebView v, android.webkit.RenderProcessGoneDetail d) {
                // the page's renderer was killed (low memory): restart cleanly instead of closing the app
                try { ((android.view.ViewGroup) v.getParent()).removeView(v); v.destroy(); } catch (Exception ignored) { }
                web = null;
                finish();
                startActivity(new Intent(MainActivity.this, MainActivity.class));
                return true;
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest req) {
                Uri u = req.getUrl();
                if (HOST.equals(u.getHost())) return false;
                try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception ignored) { }
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
                if (pending != null) pending.onReceiveValue(null);
                pending = cb;
                Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType("*/*");
                i.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"application/zip", "application/json", "application/octet-stream", "application/x-zip-compressed", "text/plain"});
                i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, p.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
                if (Build.VERSION.SDK_INT >= 26) i.putExtra(DocumentsContract.EXTRA_INITIAL_URI, savesFolder());
                try { startActivityForResult(i, REQ_OPEN); } catch (Exception e) { pending = null; return false; }
                return true;
            }
        });
        if (b != null) web.restoreState(b); else web.loadUrl(START);
    }


    static final String ACTION_INSTALL = "io.github.exviussaveforge.INSTALL_STATUS";

    void progress(int pct, String msg) {
        runOnUiThread(() -> { if (web != null) web.evaluateJavascript("window.forgeUpdateProgress&&forgeUpdateProgress(" + pct + "," + (msg == null ? "null" : org.json.JSONObject.quote(msg)) + ")", null); });
    }

    @Override
    protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        if (!ACTION_INSTALL.equals(i.getAction())) return;
        int st = i.getIntExtra(android.content.pm.PackageInstaller.EXTRA_STATUS, -999);
        if (st == android.content.pm.PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Intent confirm = i.getParcelableExtra(Intent.EXTRA_INTENT);
            if (confirm != null) { confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK); startActivity(confirm); }
        } else if (st != android.content.pm.PackageInstaller.STATUS_SUCCESS) {
            String m = i.getStringExtra(android.content.pm.PackageInstaller.EXTRA_STATUS_MESSAGE);
            progress(-1, "Update not installed" + (m != null ? ": " + m : "."));
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle out) { super.onSaveInstanceState(out); if (web != null) web.saveState(out); }

    @Override
    public void onBackPressed() {
        if (web == null) { super.onBackPressed(); return; }
        web.evaluateJavascript("(function(){try{return closeTopModal()}catch(e){return false}})()", r -> {
            if (!"true".equals(r)) MainActivity.super.onBackPressed();
        });
    }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        super.onActivityResult(req, res, data);
        if (req == REQ_OPEN) {
            Uri[] out = null;
            if (res == RESULT_OK && data != null) {
                if (data.getClipData() != null) {
                    out = new Uri[data.getClipData().getItemCount()];
                    for (int k = 0; k < out.length; k++) out[k] = data.getClipData().getItemAt(k).getUri();
                } else if (data.getData() != null) out = new Uri[]{data.getData()};
            }
            if (pending != null) pending.onReceiveValue(out);
            pending = null;
        } else if (req == REQ_SAVE) {
            String msg;
            boolean ok = false;
            if (res == RESULT_OK && data != null && data.getData() != null && toSave != null) {
                try (OutputStream os = getContentResolver().openOutputStream(data.getData(), "wt")) {
                    os.write(toSave);
                    ok = true;
                    msg = "Saved. Import it in Exvius Offline: Manage saves > Import save.";
                } catch (Exception e) {
                    msg = "Couldn't write the file: " + e.getMessage();
                }
            } else msg = "Save cancelled. Nothing was written.";
            toSave = null;
            web.evaluateJavascript("toast(" + org.json.JSONObject.quote(msg) + ", " + (ok ? "'ok'" : "'warn'") + ")", null);
        }
    }

    class Bridge {
        @JavascriptInterface
        public void saveFile(String name, String b64) {
            toSave = Base64.decode(b64, Base64.DEFAULT);
            runOnUiThread(() -> {
                Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType(name.toLowerCase().endsWith(".json") ? "application/json" : "application/zip");
                i.putExtra(Intent.EXTRA_TITLE, name);
                if (Build.VERSION.SDK_INT >= 26) i.putExtra(DocumentsContract.EXTRA_INITIAL_URI, savesFolder());
                startActivityForResult(i, REQ_SAVE);
            });
        }

        @JavascriptInterface
        public String version() {
            try { return getPackageManager().getPackageInfo(getPackageName(), 0).versionName; } catch (Exception e) { return "?"; }
        }

        @JavascriptInterface
        public String versionCode() {
            try { android.content.pm.PackageInfo p = getPackageManager().getPackageInfo(getPackageName(), 0); return String.valueOf(Build.VERSION.SDK_INT >= 28 ? p.getLongVersionCode() : p.versionCode); } catch (Exception e) { return "0"; }
        }

        @JavascriptInterface
        public boolean canInstall() { return Build.VERSION.SDK_INT < 26 || getPackageManager().canRequestPackageInstalls(); }

        @JavascriptInterface
        public void openInstallSettings() {
            runOnUiThread(() -> { try { startActivity(new Intent(android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getPackageName()))); } catch (Exception ignored) { } });
        }

        @JavascriptInterface
        public void installUpdate(String url, String sha) {
            if (url == null || !url.startsWith("https://exvius-save-forge.pages.dev/")) { progress(-1, "That update link isn't from the official site, so it was ignored."); return; }
            new Thread(() -> {
                try {
                    java.io.File f = new java.io.File(getCacheDir(), "update.apk");
                    java.net.HttpURLConnection c = (java.net.HttpURLConnection) new java.net.URL(url).openConnection();
                    c.setConnectTimeout(20000); c.setReadTimeout(30000);
                    long total = c.getContentLengthLong(), got = 0; int last = -1;
                    java.security.MessageDigest md = java.security.MessageDigest.getInstance("SHA-256");
                    try (InputStream in = c.getInputStream(); OutputStream out = new java.io.FileOutputStream(f)) {
                        byte[] buf = new byte[65536]; int n;
                        while ((n = in.read(buf)) > 0) { out.write(buf, 0, n); md.update(buf, 0, n); got += n;
                            int pct = total > 0 ? (int) (got * 100 / total) : 0; if (pct != last) { last = pct; progress(pct, null); } }
                    }
                    StringBuilder hex = new StringBuilder(); for (byte x : md.digest()) hex.append(String.format("%02x", x));
                    if (sha != null && !sha.isEmpty() && !sha.equalsIgnoreCase(hex.toString())) { f.delete(); progress(-1, "The download didn't match the expected file, so it wasn't installed. Try again later."); return; }
                    progress(100, "Downloaded. Android will now ask you to confirm the update.");
                    android.content.pm.PackageInstaller pi = getPackageManager().getPackageInstaller();
                    android.content.pm.PackageInstaller.SessionParams sp = new android.content.pm.PackageInstaller.SessionParams(android.content.pm.PackageInstaller.SessionParams.MODE_FULL_INSTALL);
                    sp.setAppPackageName(getPackageName());
                    int id = pi.createSession(sp);
                    try (android.content.pm.PackageInstaller.Session s = pi.openSession(id)) {
                        try (OutputStream o = s.openWrite("base.apk", 0, f.length()); InputStream in = new java.io.FileInputStream(f)) {
                            byte[] buf = new byte[65536]; int n; while ((n = in.read(buf)) > 0) o.write(buf, 0, n); s.fsync(o);
                        }
                        Intent cb = new Intent(MainActivity.this, MainActivity.class).setAction(ACTION_INSTALL);
                        int fl = android.app.PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? android.app.PendingIntent.FLAG_MUTABLE : 0);
                        s.commit(android.app.PendingIntent.getActivity(MainActivity.this, 7, cb, fl).getIntentSender());
                    }
                } catch (Exception e) { progress(-1, "The update couldn't be downloaded: " + e.getMessage()); }
            }).start();
        }

    }
}
