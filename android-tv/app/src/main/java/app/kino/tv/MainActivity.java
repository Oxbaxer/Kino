package app.kino.tv;

import android.annotation.SuppressLint;
import android.app.UiModeManager;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Color;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Bundle;
import android.text.InputType;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.view.inputmethod.EditorInfo;
import android.webkit.JavascriptInterface;
import android.webkit.SslErrorHandler;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

import androidx.appcompat.app.AppCompatActivity;

import org.json.JSONObject;

/**
 * Kino for Android TV / Google TV and Android phones/tablets.
 * Hosts the Kino web interface in a WebView (so every UI update on the server appears immediately),
 * hands video playback to Media3 ExoPlayer (hardware decoding, MKV/HEVC/HDR/PGS, 24p frame pacing),
 * and checks `<server>/tv/version.json` for one-click in-app APK updates.
 */
public class MainActivity extends AppCompatActivity {

    private static final String PREFS = "kino";
    private static final String KEY_URL = "server_url";
    private static final String UA_TV = " KinoTV/1.0";
    private static final String UA_MOBILE = " KinoAndroid/1.0";
    /** Asks the page to handle Back (close what is open, go back a page); "true" when it did. */
    private static final String JS_BACK = "(window.KinoSpatial ? window.KinoSpatial.back() : false)";
    private static final String JS_PAUSE = "document.querySelectorAll('video').forEach(function (v) { v.pause(); })";

    private SharedPreferences prefs;
    private FrameLayout rootContainer;
    private WebView web;
    private NativePlayerController nativePlayer;
    private UpdateManager updater;
    private boolean tvMode;
    private boolean onSetup;
    private boolean setupFromError;
    private boolean updateCheckedOnBoot;
    private String effectiveUserAgent = "";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        tvMode = detectTelevision();
        if (tvMode) {
            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE);
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        }

        prefs = getSharedPreferences(PREFS, MODE_PRIVATE);
        updater = new UpdateManager(this);
        rootContainer = new FrameLayout(this);
        rootContainer.setBackgroundColor(getColor(R.color.velvet));
        setContentView(rootContainer);

        nativePlayer = new NativePlayerController(this, new NativePlayerController.Listener() {
            @Override
            public void onEvent(JSONObject event) {
                dispatchNativeEvent(event);
            }

            @Override
            public void onClosed() {
                runOnUiThread(() -> detachNativePlayer());
            }
        });

        String url = prefs.getString(KEY_URL, null);
        if (url == null) showSetup(null, null);
        else showWeb(url);
    }

    private boolean detectTelevision() {
        UiModeManager uiMode = (UiModeManager) getSystemService(UI_MODE_SERVICE);
        if (uiMode != null && uiMode.getCurrentModeType() == Configuration.UI_MODE_TYPE_TELEVISION) return true;
        return getPackageManager().hasSystemFeature(PackageManager.FEATURE_LEANBACK);
    }

    // ---------- The server's address ----------

    static String normalize(String typed) {
        if (typed == null) return null;
        String text = typed.trim();
        if (text.isEmpty()) return null;
        if (text.matches("(?i)^[a-z][a-z0-9+.-]*:.*") && !text.matches("(?i)^https?://.*")) return null;
        if (!text.matches("(?i)^https?://.*")) text = "http://" + text;
        while (text.endsWith("/")) text = text.substring(0, text.length() - 1);
        Uri uri = Uri.parse(text);
        String host = uri.getHost();
        if (host == null || host.isEmpty() || host.contains(" ")) return null;
        return text;
    }

    private static boolean sameOrigin(Uri a, Uri b) {
        if (a == null || b == null) return false;
        String sa = a.getScheme();
        String sb = b.getScheme();
        String ha = a.getHost();
        String hb = b.getHost();
        if (sa == null || ha == null || !sa.equalsIgnoreCase(sb) || !ha.equalsIgnoreCase(hb)) return false;
        int pa = a.getPort() != -1 ? a.getPort() : ("https".equalsIgnoreCase(sa) ? 443 : 80);
        int pb = b.getPort() != -1 ? b.getPort() : ("https".equalsIgnoreCase(sb) ? 443 : 80);
        return pa == pb;
    }

    private int dp(int value) {
        return (int) TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, value, getResources().getDisplayMetrics());
    }

    private TextView text(String value, int sp, int color) {
        TextView view = new TextView(this);
        view.setText(value);
        view.setTextSize(TypedValue.COMPLEX_UNIT_SP, sp);
        view.setTextColor(color);
        view.setGravity(Gravity.CENTER);
        return view;
    }

    private void showSetup(String message, String current) {
        onSetup = true;
        setupFromError = message != null;
        int brass = getColor(R.color.brass);
        int ivory = getColor(R.color.ivory);

        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        box.setBackgroundColor(getColor(R.color.velvet));
        int padH = dp(tvMode ? 96 : 28);
        box.setPadding(padH, dp(40), padH, dp(40));

        TextView title = text(getString(R.string.setup_title), tvMode ? 34 : 26, brass);
        TextView help = text(getString(R.string.setup_help), tvMode ? 18 : 15, ivory);
        help.setPadding(0, dp(12), 0, dp(24));

        EditText field = new EditText(this);
        field.setSingleLine(true);
        field.setHint(R.string.setup_hint);
        field.setHintTextColor(Color.argb(140, 242, 230, 208));
        field.setTextColor(ivory);
        field.setTextSize(TypedValue.COMPLEX_UNIT_SP, tvMode ? 22 : 18);
        field.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        field.setImeOptions(EditorInfo.IME_ACTION_GO);
        if (current != null) field.setText(current);

        Button go = new Button(this);
        go.setText(R.string.setup_go);
        go.setTextSize(TypedValue.COMPLEX_UNIT_SP, tvMode ? 20 : 17);

        TextView error = text(message == null ? "" : message, tvMode ? 18 : 15, Color.rgb(240, 160, 150));
        error.setPadding(0, dp(16), 0, 0);

        Runnable submit = () -> {
            String url = normalize(field.getText().toString());
            if (url == null) { error.setText(R.string.setup_empty); field.requestFocus(); return; }
            prefs.edit().putString(KEY_URL, url).apply();
            updateCheckedOnBoot = false;
            showWeb(url);
        };
        go.setOnClickListener(v -> submit.run());
        field.setOnEditorActionListener((v, actionId, event) -> {
            if (event != null && event.getAction() != KeyEvent.ACTION_UP) return true;
            submit.run();
            return true;
        });

        int fieldWidth = tvMode ? dp(560) : ViewGroup.LayoutParams.MATCH_PARENT;
        box.addView(title);
        box.addView(help);
        box.addView(field, new LinearLayout.LayoutParams(fieldWidth, ViewGroup.LayoutParams.WRAP_CONTENT));
        LinearLayout.LayoutParams goParams = new LinearLayout.LayoutParams(fieldWidth, ViewGroup.LayoutParams.WRAP_CONTENT);
        goParams.topMargin = dp(16);
        box.addView(go, goParams);
        box.addView(error);

        rootContainer.removeAllViews();
        rootContainer.addView(box, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        (current == null ? field : go).requestFocus();
    }

    // ---------- The web interface ----------

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    private void showWeb(String url) {
        onSetup = false;
        setupFromError = false;
        if (web == null) {
            web = new WebView(this);
            web.setBackgroundColor(getColor(R.color.velvet));
            WebSettings settings = web.getSettings();
            settings.setJavaScriptEnabled(true);
            settings.setDomStorageEnabled(true);
            settings.setAllowFileAccess(false);
            settings.setAllowContentAccess(false);
            settings.setMediaPlaybackRequiresUserGesture(false);
            effectiveUserAgent = settings.getUserAgentString() + (tvMode ? UA_TV : UA_MOBILE);
            settings.setUserAgentString(effectiveUserAgent);
            web.addJavascriptInterface(new NativeBridge(), "KinoNative");
            web.setWebViewClient(new WebViewClient() {
                @Override
                public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                    Uri target = request.getUrl();
                    String saved = prefs.getString(KEY_URL, null);
                    if (saved != null && sameOrigin(target, Uri.parse(saved))) return false;
                    String scheme = target != null ? target.getScheme() : null;
                    if ("http".equalsIgnoreCase(scheme) || "https".equalsIgnoreCase(scheme)) {
                        try { startActivity(new Intent(Intent.ACTION_VIEW, target)); } catch (ActivityNotFoundException ignored) { /* TV without a browser */ }
                    }
                    return true;
                }

                @Override
                public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                    if (!request.isForMainFrame()) return;
                    String saved = prefs.getString(KEY_URL, "");
                    showSetup(getString(R.string.setup_failed, saved), saved);
                }

                @Override
                public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) {
                    handler.cancel();
                    String saved = prefs.getString(KEY_URL, "");
                    showSetup(getString(R.string.setup_ssl_failed, saved), saved);
                }
            });
        }
        rootContainer.removeAllViews();
        rootContainer.addView(web, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        String target = (url.contains("?") || url.contains("#")) ? url : (url + "/");
        web.loadUrl(target);
        web.requestFocus();

        if (!updateCheckedOnBoot) {
            updateCheckedOnBoot = true;
            updater.check(url, false);
        }
    }

    // ---------- Native ExoPlayer bridge ----------

    private final class NativeBridge {
        @JavascriptInterface
        public boolean isNativePlayerAvailable() { return true; }

        @JavascriptInterface
        public boolean isTv() { return tvMode; }

        @JavascriptInterface
        public String getAppVersion() { return BuildConfig.VERSION_NAME; }

        @JavascriptInterface
        public int getAppVersionCode() { return BuildConfig.VERSION_CODE; }

        @JavascriptInterface
        public void play(String jsonPayload) {
            runOnUiThread(() -> {
                try {
                    JSONObject payload = new JSONObject(jsonPayload);
                    attachNativePlayer(payload);
                } catch (Exception e) {
                    JSONObject err = new JSONObject();
                    try {
                        err.put("type", "error");
                        err.put("message", "Impossible d'ouvrir le lecteur vidéo.");
                    } catch (Exception ignored) { /* ignore */ }
                    dispatchNativeEvent(err);
                }
            });
        }

        @JavascriptInterface
        public void stop() {
            runOnUiThread(() -> {
                if (nativePlayer.isOpen()) nativePlayer.close();
            });
        }

        @JavascriptInterface
        public void checkUpdate() {
            runOnUiThread(() -> updater.check(prefs.getString(KEY_URL, null), true));
        }

        @JavascriptInterface
        public void openServerSetup() {
            runOnUiThread(() -> {
                if (nativePlayer.isOpen()) nativePlayer.close();
                showSetup(null, prefs.getString(KEY_URL, null));
            });
        }
    }

    private void attachNativePlayer(JSONObject payload) {
        if (!tvMode) {
            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        }
        applyImmersive(true);
        if (nativePlayer.getView() != null) rootContainer.removeView(nativePlayer.getView());
        nativePlayer.open(payload, effectiveUserAgent);
        View playerOverlay = nativePlayer.getView();
        if (playerOverlay != null) {
            rootContainer.addView(playerOverlay, new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
            playerOverlay.requestFocus();
        }
    }

    private void detachNativePlayer() {
        for (int i = rootContainer.getChildCount() - 1; i >= 0; i--) {
            View child = rootContainer.getChildAt(i);
            if (child != web) rootContainer.removeViewAt(i);
        }
        if (!tvMode) {
            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
            getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            applyImmersive(false);
        }
        if (web != null) web.requestFocus();
    }

    private void dispatchNativeEvent(JSONObject event) {
        String js = "if (window.__kinoNativeEvent) window.__kinoNativeEvent(" + event.toString() + ");";
        runOnUiThread(() -> {
            if (web != null) web.evaluateJavascript(js, null);
        });
    }

    // ---------- Remote and keys ----------

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        if (nativePlayer != null && nativePlayer.isOpen()) {
            if (nativePlayer.handleKeyEvent(event)) return true;
        }
        int code = event.getKeyCode();
        boolean up = event.getAction() == KeyEvent.ACTION_UP;
        if (code == KeyEvent.KEYCODE_MENU || code == KeyEvent.KEYCODE_SETTINGS) {
            if (up && !onSetup) showSetup(null, prefs.getString(KEY_URL, null));
            return true;
        }
        if (code == KeyEvent.KEYCODE_BACK && !onSetup && web != null) {
            if (up) web.evaluateJavascript(JS_BACK, result -> { if (!"true".equals(result)) finish(); });
            return true;
        }
        return super.dispatchKeyEvent(event);
    }

    // ---------- Lifecycle ----------

    @Override
    protected void onPause() {
        if (nativePlayer != null && nativePlayer.isOpen()) nativePlayer.pause();
        if (web != null) { web.evaluateJavascript(JS_PAUSE, null); web.onPause(); }
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (web != null) web.onResume();
        if (updater != null) updater.onResume();
    }

    @Override
    protected void onDestroy() {
        if (nativePlayer != null && nativePlayer.isOpen()) nativePlayer.close();
        if (web != null) { web.destroy(); web = null; }
        super.onDestroy();
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (nativePlayer != null && nativePlayer.isOpen()) { nativePlayer.close(); return; }
        String saved = prefs.getString(KEY_URL, null);
        if (onSetup && !setupFromError && saved != null && web != null) { showWeb(saved); return; }
        super.onBackPressed();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) applyImmersive(tvMode || (nativePlayer != null && nativePlayer.isOpen()));
    }

    @SuppressWarnings("deprecation")
    private void applyImmersive(boolean fullscreen) {
        View decor = getWindow().getDecorView();
        if (fullscreen) {
            decor.setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                    | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                    | View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                    | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
        } else {
            decor.setSystemUiVisibility(View.SYSTEM_UI_FLAG_VISIBLE);
        }
    }
}
