package com.pandachinese.app;

import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.AssetFileDescriptor;
import android.graphics.Color;
import android.media.MediaPlayer;
import android.media.MediaRecorder;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.Build;
import android.content.Context;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.provider.Settings;
import android.view.KeyEvent;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.window.OnBackInvokedCallback;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.security.MessageDigest;
import java.util.HashMap;
import java.util.Map;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * PandaChinese Android shell (M1.4).
 *
 * A thin WebView wrapper around the bundled frontend (assets/www,
 * served under the virtual https://pandachinese.local origin so
 * IndexedDB / fetch / hash routing behave exactly like the Web PWA).
 * No remote JS is ever loaded: any non-local request is refused, and
 * external links go through the allowlisted openUrl bridge.
 *
 * Bridge contract: src/platform/bridge.ts. Every async callback
 * carries the caller's requestId so stale callbacks can be ignored.
 * The bridge never accepts arbitrary paths or URLs: playClip only
 * serves audio/<name>.mp3 from bundled assets, openUrl only opens
 * allowlisted https hosts, backup share/pick only move JSON text.
 *
 * Deliberately NOT carried over from the Little Panda shell:
 * PdfBox, ML Kit OCR, picture-book import.
 */
public class MainActivity extends Activity {
    private static final String LOCAL_HOST = "pandachinese.local";
    private static final int REQ_MIC = 42;
    private static final int REQ_PICK_BACKUP = 43;
    // Mirrors MAX_BACKUP_BYTES in src/data/backup.ts (review5 #2):
    // one cap for export and import so an exported backup always
    // re-imports. The file is read fully into memory; 64 MiB bounds
    // that while covering years of review log.
    private static final long MAX_BACKUP_BYTES = 64L * 1024 * 1024;

    /** Hosts openUrl may hand to the system browser (credits links). */
    private static final Set<String> OPEN_URL_HOSTS = new HashSet<>(Arrays.asList(
            "github.com", "gitee.com", "www.mdbg.net",
            "www.microsoft.com", "learn.microsoft.com"));

    /**
     * Dual-source update check endpoints (GitHub + Gitee raw version.json,
     * same shape as the project-root version.json). Both empty until the
     * release repositories exist: checkUpdate then honestly reports
     * "not-configured" instead of pointing at fabricated links. When the
     * repos are created, fill these in and rebuild; no JS change needed.
     */
    private static final String UPDATE_URL_GITHUB = "";
    private static final String UPDATE_URL_GITEE = "";
    private static final Set<String> UPDATE_HOSTS = new HashSet<>(Arrays.asList(
            "raw.githubusercontent.com", "github.com", "gitee.com"));

    private WebView webView;
    // Latest system-bar insets in CSS px (dp), injected into the page
    // as --native-inset-top/bottom. Stored because the insets callback
    // can fire before the page (and its CSS) exists.
    private volatile float insetTopDp = 0f;
    private volatile float insetBottomDp = 0f;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private MediaPlayer player;
    private MediaRecorder recorder;
    private volatile boolean recording = false;
    private volatile long recStartedAt = 0;
    private volatile int audioGen = 0;
    // RequestId of the clip currently loaded in `player`, so live
    // rate changes and lifecycle stops can be routed to exactly the
    // frontend generation that owns it (review5 #4/#8).
    private volatile String currentClipRequestId = null;
    // Rate bookkeeping for the current clip (review6 #4): the rate
    // actually applied, plus a pending rate requested while the
    // player was still preparing (applied in onPrepared). Both are
    // bound to currentClipRequestId and reset by stopPlayer().
    private volatile float currentClipRate = 1f;
    private volatile Float pendingClipRate = null;
    private volatile boolean clipPrepared = false;
    private volatile String pendingPickRequestId = null;
    // Recording lifecycle (review M4-M6): pending permission request,
    // and the per-sentence recording currently being written (M5).
    private volatile String pendingRecRequestId = null;
    private volatile String pendingRecId = null;
    private volatile String currentRecId = null;
    private volatile File currentRecFile = null;
    // Second-review M4-M6: generation invalidates queued start tasks;
    // awaitingPermission distinguishes the system permission dialog
    // (which itself triggers onPause) from truly backgrounding;
    // currentRecRequestId is the unique native recording owner.
    private volatile int recGen = 0;
    private volatile boolean foreground = true;
    private volatile boolean awaitingPermission = false;
    private volatile String currentRecRequestId = null;

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        webView = new WebView(this);
        webView.setBackgroundColor(Color.rgb(247, 245, 240));
        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true); // IndexedDB lives here
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setTextZoom(100);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        webView.setWebChromeClient(new WebChromeClient() {
            @Override public void onPermissionRequest(PermissionRequest req) {
                // Recording goes through the native bridge, never getUserMedia.
                req.deny();
            }
        });
        webView.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(
                    WebView v, WebResourceRequest req) {
                Uri u = req.getUrl();
                if (u != null && LOCAL_HOST.equals(u.getHost())) {
                    String path = u.getPath();
                    if (path == null || "/".equals(path)) path = "/index.html";
                    // No service worker inside the APK (see src/main.tsx):
                    // a cached shell could pin stale UI across updates.
                    if ("/sw.js".equals(path)) return notFound();
                    try {
                        // Assets ship inside the APK; never let the
                        // WebView HTTP cache pin a previous build's
                        // shell/manifest across an overwrite install.
                        Map<String, String> headers = new HashMap<>();
                        headers.put("Cache-Control", "no-store");
                        return new WebResourceResponse(mime(path), "utf-8",
                                200, "OK", headers,
                                getAssets().open("www" + path));
                    } catch (Exception e) {
                        return notFound();
                    }
                }
                // Offline-first: nothing remote is ever loaded into the app.
                return new WebResourceResponse("text/plain", "utf-8", 403, "Forbidden",
                        null, new ByteArrayInputStream(new byte[0]));
            }

            @Override public void onPageFinished(WebView v, String url) {
                // Insets may have arrived before the page existed.
                injectInsets();
            }

            @Override public boolean shouldOverrideUrlLoading(
                    WebView v, WebResourceRequest req) {
                Uri u = req.getUrl();
                if (u != null && LOCAL_HOST.equals(u.getHost())) return false;
                if (u != null) openExternal(u.toString());
                return true; // never navigate the WebView away from local assets
            }
        });
        webView.addJavascriptInterface(new Bridge(), "AndroidBridge");
        // Edge-to-edge: targetSdk 35+ enforces it, and some OEM builds
        // (seen on Realme GT6 with the direct targetSdk-34 APK) draw
        // under the system bars regardless. The old fix gated the
        // insets listener on targetSdk>=35 and padded the WebView, so
        // the direct build got no avoidance at all and the fixed tab
        // bar slid under the 3-button navigation bar (env() safe-area
        // is 0 inside Android WebView). Now: always listen, read the
        // modern systemBars insets, and hand them to the page as CSS
        // variables --native-inset-top/bottom (app.css takes the max
        // with env()). Where the decor still fits system windows the
        // delivered insets are 0, so nothing double-pads.
        webView.setOnApplyWindowInsetsListener((v, insets) -> {
            int top, bottom;
            if (Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets bars =
                        insets.getInsets(WindowInsets.Type.systemBars());
                top = bars.top;
                bottom = bars.bottom;
            } else {
                top = insets.getSystemWindowInsetTop();
                bottom = insets.getSystemWindowInsetBottom();
            }
            float density = getResources().getDisplayMetrics().density;
            insetTopDp = top / density;
            insetBottomDp = bottom / density;
            injectInsets();
            return insets;
        });
        // Predictive back (default on targetSdk 36): KEYCODE_BACK /
        // onBackPressed are no longer the delivery path, so register an
        // OnBackInvokedCallback (API 33+) that drives the same JS __back
        // logic. When registered, the key event is not also delivered.
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT,
                    (OnBackInvokedCallback) () ->
                            webView.evaluateJavascript(
                                    "window.__back && window.__back()", null));
        }
        setContentView(webView);
        webView.loadUrl("https://" + LOCAL_HOST + "/index.html");
    }

    /** Push system-bar insets (CSS px) into the page; see app.css. */
    private void injectInsets() {
        if (webView == null) return;
        String script = "document.documentElement.style.setProperty("
                + "'--native-inset-top','" + insetTopDp + "px');"
                + "document.documentElement.style.setProperty("
                + "'--native-inset-bottom','" + insetBottomDp + "px');";
        ui.post(() -> webView.evaluateJavascript(script, null));
    }

    private WebResourceResponse notFound() {
        return new WebResourceResponse("text/plain", "utf-8", 404, "Not found",
                null, new ByteArrayInputStream(new byte[0]));
    }

    private String mime(String p) {
        if (p.endsWith(".html")) return "text/html";
        if (p.endsWith(".js")) return "text/javascript";
        if (p.endsWith(".css")) return "text/css";
        if (p.endsWith(".mp3")) return "audio/mpeg";
        if (p.endsWith(".svg")) return "image/svg+xml";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".json")) return "application/json";
        if (p.endsWith(".webmanifest")) return "application/manifest+json";
        if (p.endsWith(".txt") || p.endsWith(".TXT")) return "text/plain";
        return "application/octet-stream";
    }

    @Override public boolean onKeyDown(int code, KeyEvent e) {
        if (code == KeyEvent.KEYCODE_BACK) {
            // JS decides: lesson -> list, tab -> Today, Today -> exitApp.
            webView.evaluateJavascript("window.__back && window.__back()", null);
            return true;
        }
        return super.onKeyDown(code, e);
    }

    @Override protected void onResume() {
        super.onResume();
        foreground = true;
    }

    @Override protected void onPause() {
        super.onPause();
        foreground = false;
        stopPlayer();
        // Second-review M6: the mic permission dialog itself pauses
        // the activity. While awaiting its result, do NOT cancel the
        // pending request or the grant would be discarded on return.
        // Only a real backgrounding (no dialog up) cancels (M4).
        if (!awaitingPermission) cancelRecording("paused");
    }

    @Override protected void onStop() {
        super.onStop();
        // Fully backgrounded (permission dialog only pauses, never
        // stops): cancel everything including a pending request.
        awaitingPermission = false;
        cancelRecording("stopped");
        stopPlayer();
    }

    @Override protected void onDestroy() {
        stopPlayer();
        stopRecorderQuietly();
        super.onDestroy();
    }

    /** Stop an active/pending recording, release the mic, tell JS
     *  (routed by requestId to the owning Recorder, second-review M5).
     *  Bumping recGen abandons any queued start task (M4). */
    private void cancelRecording(String reason) {
        cancelRecording(reason, null);
    }

    /** Bound cancel (third-review fix): when requestId is given,
     *  only that request may be cancelled -- a stale cancel task
     *  must not bump recGen and kill a newer legitimate start.
     *  UI thread only: all recGen/ownership mutation is funnelled
     *  here and into ui.post(...) bridge entry points. */
    private void cancelRecording(String reason, String boundRequestId) {
        if (boundRequestId != null
                && !boundRequestId.equals(currentRecRequestId)
                && !boundRequestId.equals(pendingRecRequestId)) {
            return;
        }
        recGen++;
        String requestId = currentRecRequestId != null
                ? currentRecRequestId : pendingRecRequestId;
        boolean wasActive = recording || pendingRecRequestId != null;
        pendingRecRequestId = null;
        pendingRecId = null;
        currentRecRequestId = null;
        stopRecorderQuietly();
        if (wasActive) {
            js("window.__recStopped && window.__recStopped(" + q(reason)
                    + "," + q(requestId) + ")");
        }
    }

    @Override public void onRequestPermissionsResult(
            int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode != REQ_MIC) return;
        awaitingPermission = false;
        // The dialog is gone and the activity is returning to the
        // foreground (onResume follows); the queued start below must
        // pass its foreground check.
        foreground = true;
        final String requestId = pendingRecRequestId;
        final String recId = pendingRecId;
        final int gen = recGen;
        if (requestId == null) return; // superseded/cancelled meanwhile
        boolean granted = grantResults.length > 0
                && grantResults[0] == PackageManager.PERMISSION_GRANTED;
        if (granted) {
            // Keep the pending identity while the start task is
            // queued (fourth-review fix): a bound cancel arriving
            // before startRecordingNow runs must still find this
            // request, bump recGen and stop the mic from opening.
            // startRecordingNow clears it on takeover/abandon.
            ui.post(() -> startRecordingNow(requestId, recId, gen));
        } else {
            pendingRecRequestId = null;
            pendingRecId = null;
            // M6: distinguish soft denial from permanent ("don't ask
            // again" / policy) so JS can guide to system settings.
            boolean permanent = !shouldShowRequestPermissionRationale(
                    android.Manifest.permission.RECORD_AUDIO);
            js("window.__recError && window.__recError(" + q(requestId) + ","
                    + q(permanent ? "permission-denied-permanent" : "permission-denied") + ")");
        }
    }

    /** Per-sentence recording file (M5 isolation), app-private. */
    private File recordingFile(String recordingId) {
        String safe = (recordingId == null || recordingId.isEmpty())
                ? "default" : recordingId.replaceAll("[^A-Za-z0-9._-]", "_");
        if (safe.length() > 120) safe = safe.substring(0, 120);
        File dir = new File(getFilesDir(), "recordings");
        //noinspection ResultOfMethodCallIgnored
        dir.mkdirs();
        return new File(dir, "rec-" + safe + ".m4a");
    }

    private void startRecordingNow(
            final String requestId, final String recordingId, final int gen) {
        // Second-review M4: a queued start abandons if its generation
        // was superseded/cancelled or the page is no longer foreground
        // -- never open the mic for a stale request.
        if (gen != recGen || !foreground) {
            // Abandoned queued start: drop OUR pending identity
            // (only if it is still ours -- a newer request's
            // identity must survive).
            if (requestId != null && requestId.equals(pendingRecRequestId)) {
                pendingRecRequestId = null;
                pendingRecId = null;
            }
            js("window.__recStopped && window.__recStopped("
                    + q(gen != recGen ? "superseded" : "paused") + ","
                    + q(requestId) + ")");
            return;
        }
        try {
            stopPlayer();
            stopRecorderQuietly();
            File f = recordingFile(recordingId);
            recorder = new MediaRecorder();
            recorder.setAudioSource(MediaRecorder.AudioSource.MIC);
            recorder.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4);
            recorder.setAudioEncoder(MediaRecorder.AudioEncoder.AAC);
            recorder.setAudioSamplingRate(44100);
            recorder.setAudioEncodingBitRate(96000);
            recorder.setOutputFile(f.getAbsolutePath());
            recorder.prepare();
            recorder.start();
            recording = true;
            recStartedAt = System.currentTimeMillis();
            currentRecId = recordingId;
            currentRecFile = f;
            currentRecRequestId = requestId;
            // Successful takeover: identity moves pending -> current.
            if (requestId != null && requestId.equals(pendingRecRequestId)) {
                pendingRecRequestId = null;
                pendingRecId = null;
            }
            // M6: explicit success callback.
            js("window.__recStarted && window.__recStarted(" + q(requestId) + ")");
        } catch (Exception e) {
            stopRecorderQuietly();
            if (requestId != null && requestId.equals(pendingRecRequestId)) {
                pendingRecRequestId = null;
                pendingRecId = null;
            }
            js("window.__recError && window.__recError(" + q(requestId) + ",'start-failed')");
        }
    }

    private void js(final String script) {
        ui.post(() -> { if (webView != null) webView.evaluateJavascript(script, null); });
    }
    private static String q(String s) { return JSONObject.quote(s == null ? "" : s); }

    private synchronized void stopPlayer() {
        audioGen++;
        if (player != null) {
            try { player.stop(); } catch (Exception ignored) {}
            try { player.release(); } catch (Exception ignored) {}
            player = null;
            // Tell JS this exact clip stopped (review5 #8): without
            // it, backgrounding left the frontend showing "playing"
            // and the first tap back only cleared stale state. The
            // requestId routes it to the owning generation; a newer
            // clip's generation simply ignores it. Permission/share
            // dialogs also pause us -- stopping + notifying is the
            // correct state there too.
            String stoppedId = currentClipRequestId;
            currentClipRequestId = null;
            pendingClipRate = null;
            clipPrepared = false;
            currentClipRate = 1f;
            if (stoppedId != null) {
                js("window.__clipDone && window.__clipDone(false," + q(stoppedId) + ")");
            }
        } else {
            currentClipRequestId = null;
            pendingClipRate = null;
            clipPrepared = false;
            currentClipRate = 1f;
        }
    }

    /** Report a retune outcome to JS: ok + rate actually playing,
     *  so a failure rolls the UI back (review6 #4). */
    private void reportClipRate(boolean ok, String requestId, float actual) {
        js("window.__clipRateResult && window.__clipRateResult("
                + ok + "," + q(requestId) + "," + actual + ")");
    }

    /** Play a prepared MediaPlayer at rate (pitch preserved), report via __clipDone. */
    private void startPlayer(final float rate, final String requestId) {
        currentClipRequestId = requestId;
        currentClipRate = rate;
        pendingClipRate = null;
        clipPrepared = false;
        final int gen = audioGen;
        player.setOnPreparedListener(mp -> {
            // Stale prepared (review8 audit): this clip was stopped
            // or superseded while preparing. It must not start, and
            // must not stamp clipPrepared/pending-rate state that
            // now belongs to a newer clip.
            if (gen != audioGen || mp != player) return;
            clipPrepared = true;
            // A setClipRate that arrived during prepare wins over
            // the dispatch rate (review6 #4).
            boolean hadPending = pendingClipRate != null;
            float target = hadPending ? pendingClipRate : rate;
            pendingClipRate = null;
            if (target != 1f) {
                try {
                    mp.setPlaybackParams(mp.getPlaybackParams().setSpeed(target));
                    currentClipRate = target;
                    if (hadPending && gen == audioGen) {
                        reportClipRate(true, requestId, target);
                    }
                } catch (Exception e) {
                    currentClipRate = 1f;
                    if (gen == audioGen) reportClipRate(false, requestId, 1f);
                }
            } else {
                currentClipRate = 1f;
                if (hadPending && gen == audioGen) {
                    reportClipRate(true, requestId, 1f);
                }
            }
            mp.start();
            if (gen == audioGen) js("window.__clipStarted && window.__clipStarted(" + q(requestId) + ")");
        });
        player.setOnCompletionListener(mp -> {
            if (gen != audioGen || mp != player) return;
            // This clip is over: drop its identity so a later
            // stopPlayer/setClipRate cannot act on it again.
            currentClipRequestId = null;
            pendingClipRate = null;
            clipPrepared = false;
            js("window.__clipDone && window.__clipDone(true," + q(requestId) + ")");
        });
        player.setOnErrorListener((mp, w, x) -> {
            if (gen == audioGen && mp == player) {
                currentClipRequestId = null;
                pendingClipRate = null;
                clipPrepared = false;
                js("window.__clipDone && window.__clipDone(false," + q(requestId) + ")");
            }
            return true;
        });
        player.prepareAsync();
    }

    private void playAssetClip(final String path, final float rate, final String requestId) {
        stopPlayer();
        try {
            player = new MediaPlayer();
            try (AssetFileDescriptor afd = getAssets().openFd("www/" + path)) {
                player.setDataSource(afd.getFileDescriptor(), afd.getStartOffset(), afd.getLength());
            } catch (Exception compressed) {
                // Asset stored compressed (openFd refuses): extract to
                // cache. The cache file is CONTENT-ADDRESSED (SHA-256
                // of the asset bytes in the name): the cache dir
                // survives overwrite installs, so a name-only cache
                // kept serving the previous build's clip after an
                // audio correction shipped under the same filename
                // (and same versionCode, for test builds). Hashing a
                // ~10KB clip per play is trivial; a changed clip
                // simply lands under a new name.
                byte[] bytes;
                try (InputStream in = getAssets().open("www/" + path);
                     ByteArrayOutputStream bos = new ByteArrayOutputStream()) {
                    byte[] buf = new byte[8192]; int n;
                    while ((n = in.read(buf)) > 0) bos.write(buf, 0, n);
                    bytes = bos.toByteArray();
                }
                StringBuilder hex = new StringBuilder();
                for (byte b : MessageDigest.getInstance("SHA-256").digest(bytes)) {
                    hex.append(String.format("%02x", b));
                }
                File f = new File(getCacheDir(),
                        "clip-" + hex.substring(0, 16) + "-" + path.replace('/', '_'));
                if (!f.isFile() || f.length() != bytes.length) {
                    try (FileOutputStream out = new FileOutputStream(f)) {
                        out.write(bytes);
                    }
                }
                player.setDataSource(f.getAbsolutePath());
            }
            startPlayer(rate, requestId);
        } catch (Exception e) {
            js("window.__clipDone && window.__clipDone(false," + q(requestId) + ")");
        }
    }

    private void playFile(File f, float rate, String requestId) {
        stopPlayer();
        try {
            player = new MediaPlayer();
            player.setDataSource(f.getAbsolutePath());
            startPlayer(rate, requestId);
        } catch (Exception e) {
            js("window.__clipDone && window.__clipDone(false," + q(requestId) + ")");
        }
    }

    /** Returns false when MediaRecorder.stop() itself failed (e.g.
     *  stopped too soon after start): the file may be unusable and
     *  the caller must not report a successful take (review5 #9). */
    private boolean stopRecorderQuietly() {
        boolean ok = true;
        if (recorder != null) {
            try { recorder.stop(); } catch (Exception e) { ok = false; }
            try { recorder.release(); } catch (Exception ignored) {}
            recorder = null;
        }
        recording = false;
        return ok;
    }

    private boolean openExternal(String url) {
        try {
            Uri u = Uri.parse(url);
            if (!"https".equals(u.getScheme()) || !OPEN_URL_HOSTS.contains(u.getHost())) {
                return false;
            }
            startActivity(new Intent(Intent.ACTION_VIEW, u));
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    @Override protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != REQ_PICK_BACKUP) return;
        final String requestId = pendingPickRequestId;
        pendingPickRequestId = null;
        if (requestId == null) return;
        if (resultCode != RESULT_OK || data == null || data.getData() == null) {
            js("window.__backupPicked && window.__backupPicked(false," + q(requestId) + ",'cancelled')");
            return;
        }
        final Uri uri = data.getData();
        io.execute(() -> {
            try (InputStream in = getContentResolver().openInputStream(uri)) {
                if (in == null) throw new Exception("unreadable");
                ByteArrayOutputStream bos = new ByteArrayOutputStream();
                byte[] buf = new byte[8192]; int n; long total = 0;
                while ((n = in.read(buf)) > 0) {
                    total += n;
                    if (total > MAX_BACKUP_BYTES) throw new Exception("too-large");
                    bos.write(buf, 0, n);
                }
                String text = new String(bos.toByteArray(), StandardCharsets.UTF_8);
                js("window.__backupPicked && window.__backupPicked(true," + q(requestId) + "," + q(text) + ")");
            } catch (Exception e) {
                js("window.__backupPicked && window.__backupPicked(false," + q(requestId) + ","
                        + q(String.valueOf(e.getMessage())) + ")");
            }
        });
    }

    public class Bridge {
        @JavascriptInterface public boolean isNative() { return true; }

        @JavascriptInterface public String version() {
            try {
                return getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
            } catch (Exception e) { return ""; }
        }

        @JavascriptInterface public String getCapabilities() {
            boolean play = "play".equals(BuildConfig.CHANNEL);
            return "{\"asr\":false,\"recorder\":true,\"nativeAudio\":true,\"vibrate\":true,"
                    + "\"filePicker\":true,\"share\":true,"
                    + "\"updateCheck\":" + (!play) + ","
                    + "\"channel\":\"" + BuildConfig.CHANNEL + "\","
                    + "\"platform\":\"android\"}";
        }

        /** Bundled clip only: audio/<ascii-name>.mp3 under assets/www. */
        @JavascriptInterface public void playClip(String path, float rate, String requestId) {
            if (path == null || !path.matches("audio/[A-Za-z0-9._-]+\\.mp3")
                    || path.contains("..")) {
                js("window.__clipDone && window.__clipDone(false," + q(requestId) + ")");
                return;
            }
            final float r = Math.min(1.5f, Math.max(0.5f, rate));
            ui.post(() -> playAssetClip(path, r, requestId));
        }

        @JavascriptInterface public void stopAudio() { ui.post(MainActivity.this::stopPlayer); }

        /** Live speed change for the playing clip (review5 #4,
         *  review6 #4). Bound to the clip's requestId; minSdk 24 so
         *  setPlaybackParams (API 23+) is always available. During
         *  prepare the rate is stored as pending for THIS requestId
         *  and applied in onPrepared; the outcome is always
         *  reported via __clipRateResult so JS never shows a speed
         *  that is not actually playing. */
        @JavascriptInterface public void setClipRate(
                final float rate, final String requestId) {
            final float r = Math.min(1.5f, Math.max(0.5f, rate));
            ui.post(() -> {
                if (player == null || requestId == null
                        || !requestId.equals(currentClipRequestId)) {
                    return; // stale owner: not our clip to retune
                }
                if (!clipPrepared) {
                    pendingClipRate = r;
                    return; // applied + reported in onPrepared
                }
                try {
                    player.setPlaybackParams(
                            player.getPlaybackParams().setSpeed(r));
                    currentClipRate = r;
                    reportClipRate(true, requestId, r);
                } catch (Exception e) {
                    reportClipRate(false, requestId, currentClipRate);
                }
            });
        }

        @JavascriptInterface public void startRecord(
                final String requestId, final String recordingId) {
            // Bridge methods run on the JS bridge thread; ALL
            // recording ownership / recGen mutation is funnelled
            // onto the UI thread (third-review fix) so it cannot
            // race onPause/onStop/permission callbacks.
            ui.post(() -> startRecordOnUi(requestId, recordingId));
        }

        private void startRecordOnUi(
                final String requestId, final String recordingId) {
            // Unique native owner (second-review M5): a new request
            // explicitly ends any previous pending/active recording
            // and resets its frontend state via __recStopped(requestId).
            final int gen = ++recGen;
            String previous = currentRecRequestId != null
                    ? currentRecRequestId : pendingRecRequestId;
            if (previous != null && !previous.equals(requestId)) {
                stopRecorderQuietly();
                js("window.__recStopped && window.__recStopped('superseded',"
                        + q(previous) + ")");
            }
            currentRecRequestId = null;
            // Retain THIS request's identity from queueing until
            // startRecordingNow takes over or it is explicitly
            // cancelled (fourth-review fix): clearing it here left
            // a window where a bound cancel found no identity,
            // returned early, and the queued task still opened
            // the mic after the page had moved on.
            pendingRecRequestId = requestId;
            pendingRecId = recordingId;
            if (checkSelfPermission(android.Manifest.permission.RECORD_AUDIO)
                    != PackageManager.PERMISSION_GRANTED) {
                // M6: wait for the permission result callback instead
                // of erroring immediately. awaitingPermission keeps
                // onPause (triggered by the dialog itself) from
                // discarding this pending request (second-review M6).
                pendingRecRequestId = requestId;
                pendingRecId = recordingId;
                awaitingPermission = true;
                requestPermissions(
                        new String[]{android.Manifest.permission.RECORD_AUDIO}, REQ_MIC);
                return;
            }
            ui.post(() -> startRecordingNow(requestId, recordingId, gen));
        }

        @JavascriptInterface public void stopRecord(final String requestId) {
            ui.post(() -> {
                // Only the owning request may stop the mic; a stale
                // stop from a superseded recorder is a no-op reply.
                boolean owner = requestId != null
                        && requestId.equals(currentRecRequestId);
                long duration = owner && recording
                        ? System.currentTimeMillis() - recStartedAt : 0;
                boolean wasRecording = owner && recording;
                boolean stopOk = true;
                if (owner) {
                    stopOk = stopRecorderQuietly();
                    currentRecRequestId = null;
                }
                wasRecording = wasRecording && stopOk;
                js("window.__recDone && window.__recDone(" + wasRecording + ","
                        + q(requestId) + "," + duration + ")");
            });
        }

        @JavascriptInterface public void cancelRecord(final String requestId) {
            // Bound to the caller's requestId (third-review fix):
            // an old cancel queued on the UI thread no-ops if a
            // newer request has since taken ownership.
            ui.post(() -> cancelRecording("cancelled", requestId));
        }

        @JavascriptInterface public void playRecording(
                float rate, String requestId, String recordingId) {
            // M5: play exactly the requested sentence's file.
            File f = recordingId != null ? recordingFile(recordingId) : currentRecFile;
            final float r = Math.min(1.5f, Math.max(0.5f, rate));
            if (f != null && f.isFile()) ui.post(() -> playFile(f, r, requestId));
            else js("window.__clipDone && window.__clipDone(false," + q(requestId) + ")");
        }

        /** Very light haptic tap (M2 spec); ms clamped, low amplitude. */
        @JavascriptInterface public void vibrate(int ms) {
            try {
                Vibrator v = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
                if (v == null || !v.hasVibrator()) return;
                long dur = Math.min(50, Math.max(1, ms));
                if (Build.VERSION.SDK_INT >= 26) {
                    v.vibrate(VibrationEffect.createOneShot(dur, 40));
                } else {
                    v.vibrate(dur);
                }
            } catch (Exception ignored) {}
        }

        /** System app-settings page (mic permission guide, M6). */
        @JavascriptInterface public void openAppSettings() {
            ui.post(() -> {
                try {
                    Intent i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                            Uri.parse("package:" + getPackageName()));
                    startActivity(i);
                } catch (Exception ignored) {}
            });
        }

        /** Reserved ASR: V1 has no recognizer; UI degrades to self-rating. */
        @JavascriptInterface public void recognizeSpeech(String requestId, String lang, int timeoutMs) {
            js("window.__asrError && window.__asrError(" + q(requestId) + ",'unavailable')");
        }

        @JavascriptInterface public void openUrl(String url) {
            ui.post(() -> openExternal(url));
        }

        @JavascriptInterface public void exitApp() { ui.post(MainActivity.this::finish); }

        /** Write backup JSON to cache and open the system share
         *  sheet. Result via __backupShared(ok, requestId, message)
         *  (review5 #3): ok only means the sheet opened. */
        @JavascriptInterface public void shareBackup(
                final String json, final String filename, final String requestId) {
            io.execute(() -> {
                try {
                    String safe = (filename == null ? "panda-chinese-backup.json" : filename)
                            .replaceAll("[^A-Za-z0-9._-]", "_");
                    if (!safe.endsWith(".json")) safe += ".json";
                    File dir = new File(getCacheDir(), "backups");
                    //noinspection ResultOfMethodCallIgnored
                    dir.mkdirs();
                    File f = new File(dir, safe);
                    try (FileOutputStream out = new FileOutputStream(f)) {
                        out.write(json.getBytes(StandardCharsets.UTF_8));
                    }
                    Uri uri = new Uri.Builder()
                            .scheme("content")
                            .authority(BackupProvider.AUTHORITY)
                            .appendPath(safe)
                            .build();
                    Intent send = new Intent(Intent.ACTION_SEND);
                    send.setType("application/json");
                    send.putExtra(Intent.EXTRA_STREAM, uri);
                    send.putExtra(Intent.EXTRA_SUBJECT, "PandaDuo backup");
                    send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    ui.post(() -> {
                        try {
                            startActivity(Intent.createChooser(send, "Save backup"));
                            js("window.__backupShared && window.__backupShared(true,"
                                    + q(requestId) + ",'')");
                        } catch (Exception e) {
                            js("window.__backupShared && window.__backupShared(false,"
                                    + q(requestId) + ",'no share target available')");
                        }
                    });
                } catch (Exception e) {
                    js("window.__backupShared && window.__backupShared(false,"
                            + q(requestId) + ","
                            + q("could not prepare the backup file ("
                                + String.valueOf(e.getMessage()) + ")") + ")");
                }
            });
        }

        @JavascriptInterface public void pickBackupFile(final String requestId) {
            pendingPickRequestId = requestId;
            Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
            i.addCategory(Intent.CATEGORY_OPENABLE);
            i.setType("application/json");
            i.putExtra(Intent.EXTRA_MIME_TYPES,
                    new String[]{"application/json", "text/plain", "*/*"});
            try {
                startActivityForResult(i, REQ_PICK_BACKUP);
            } catch (Exception e) {
                pendingPickRequestId = null;
                js("window.__backupPicked && window.__backupPicked(false," + q(requestId) + ",'no-picker')");
            }
        }

        /**
         * Dual-source update check: fetch version.json from GitHub, fall
         * back to Gitee, compare versionCode. Dormant (not-configured)
         * until the release repositories exist.
         */
        @JavascriptInterface public void checkUpdate(final String requestId) {
            // Play channel: no in-app self-update at all (Play policy);
            // updates are delivered by the Play Store. The frontend also
            // hides the entry point, this is defence in depth.
            if ("play".equals(BuildConfig.CHANNEL)) {
                js("window.__updateResult && window.__updateResult(" + q(requestId)
                        + ",'{\"status\":\"play-store\"}')");
                return;
            }
            if (UPDATE_URL_GITHUB.isEmpty() && UPDATE_URL_GITEE.isEmpty()) {
                js("window.__updateResult && window.__updateResult(" + q(requestId)
                        + ",'{\"status\":\"not-configured\"}')");
                return;
            }
            io.execute(() -> {
                String[] urls = {UPDATE_URL_GITHUB, UPDATE_URL_GITEE};
                for (String url : urls) {
                    if (url == null || url.isEmpty()) continue;
                    try {
                        JSONObject remote = fetchVersionJson(url);
                        int remoteCode = remote.optInt("versionCode", -1);
                        int localCode = getPackageManager()
                                .getPackageInfo(getPackageName(), 0).versionCode;
                        JSONObject result = new JSONObject();
                        result.put("status", remoteCode > localCode
                                ? "update-available" : "up-to-date");
                        result.put("versionName", remote.optString("versionName", ""));
                        result.put("versionCode", remoteCode);
                        js("window.__updateResult && window.__updateResult(" + q(requestId)
                                + "," + q(result.toString()) + ")");
                        return;
                    } catch (Exception ignored) {
                        // try the next source
                    }
                }
                js("window.__updateResult && window.__updateResult(" + q(requestId)
                        + ",'{\"status\":\"error\",\"message\":\"unreachable\"}')");
            });
        }

        private JSONObject fetchVersionJson(String url) throws Exception {
            Uri u = Uri.parse(url);
            if (!"https".equals(u.getScheme()) || !UPDATE_HOSTS.contains(u.getHost())) {
                throw new Exception("host not allowlisted");
            }
            HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
            c.setConnectTimeout(8000);
            c.setReadTimeout(8000);
            c.setInstanceFollowRedirects(false); // redirects re-checked manually if ever needed
            try (InputStream in = c.getInputStream()) {
                ByteArrayOutputStream bos = new ByteArrayOutputStream();
                byte[] buf = new byte[4096]; int n;
                while ((n = in.read(buf)) > 0) bos.write(buf, 0, n);
                return new JSONObject(new String(bos.toByteArray(), StandardCharsets.UTF_8));
            } finally {
                c.disconnect();
            }
        }
    }
}
