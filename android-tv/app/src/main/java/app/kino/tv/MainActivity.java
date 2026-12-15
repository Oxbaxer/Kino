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
import android.os.SystemClock;
import android.text.InputType;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.view.inputmethod.EditorInfo;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.SslErrorHandler;
import android.webkit.WebChromeClient;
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

import androidx.activity.OnBackPressedCallback;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Kino for Android TV / Google TV and Android phones/tablets.
 * - Handles Android 15 edge-to-edge system bar & display cutout insets so mobile menus never
 *   collide with the status bar or gesture bar.
 * - Uses OnBackPressedDispatcher (works identically for phone swipe-back gestures, 3-button nav,
 *   and TV remote Back) so Back navigates inside Kino instead of closing the app.
 * - Probes real MediaCodec capabilities (DeviceCapabilities) and hands video playback to Media3
 *   ExoPlayer (NativePlayerController) with 1-click self-updates (UpdateManager).
 */
public class MainActivity extends AppCompatActivity {

    private static final String PREFS = "kino";
    private static final String KEY_URL = "server_url";
    private static final String UA_TV = " KinoTV/1.0";
    private static final String UA_MOBILE = " KinoAndroid/1.0";
    /** Asks the page to handle Back (close what is open, go back a page); "true" when it did. */
    private static final String JS_BACK = "(function(){try{return window.KinoSpatial ? Boolean(window.KinoSpatial.back()) : false;}catch(e){return true;}})()";
    private static final String JS_PAUSE = "document.querySelectorAll('video').forEach(function (v) { v.pause(); })";
    private static final long BACK_GUARD_AFTER_PLAYER_MS = 700L;
    // Width of the corner window (« Réduire »), as a share of the screen's width.
    private static final float CORNER_SHARE_PORTRAIT = 0.62f;
    private static final float CORNER_SHARE_LANDSCAPE = 0.36f;

    private SharedPreferences prefs;
    private FrameLayout rootContainer;
    private WebView web;
    private NativePlayerController nativePlayer;
    private CastManager castManager;
    private UpdateManager updater;
    private NativeDownloads downloads;
    private JSONObject deviceCaps;
    private Insets currentInsets = Insets.NONE;
    private boolean tvMode;
    private boolean onSetup;
    private boolean setupFromError;
    private boolean updateCheckedOnBoot;
    private long lastPlayerClosedAtMs;
    private boolean pipPending; // entering the system's small window: the player takes the whole window first
    private String effectiveUserAgent = "";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        tvMode = detectTelevision();
        deviceCaps = DeviceCapabilities.probe(this, tvMode);
        if (tvMode) {
            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE);
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        }

        // Light status/nav bar icons on Kino's dark velvet background.
        WindowInsetsControllerCompat insetsCtrl = new WindowInsetsControllerCompat(getWindow(), getWindow().getDecorView());
        insetsCtrl.setAppearanceLightStatusBars(false);
        insetsCtrl.setAppearanceLightNavigationBars(false);

        prefs = getSharedPreferences(PREFS, MODE_PRIVATE);
        updater = new UpdateManager(this);
        downloads = new NativeDownloads(this);
        castManager = new CastManager(this, tvMode);
        rootContainer = new FrameLayout(this);
        rootContainer.setBackgroundColor(getColor(R.color.velvet));
        setContentView(rootContainer);

        // Apply system bar & camera cutout insets cleanly on Android 15 edge-to-edge phones.
        ViewCompat.setOnApplyWindowInsetsListener(rootContainer, (v, windowInsets) -> {
            currentInsets = windowInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            applyContainerPadding();
            if (nativePlayer != null) nativePlayer.setSafeInsets(currentInsets);
            return windowInsets;
        });

        // Unified Back handler: covers Android 13-15 swipe-back gestures, 3-button nav, and TV remote Back.
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                handleBackNavigation();
            }
        });

        nativePlayer = new NativePlayerController(this, tvMode, new NativePlayerController.Listener() {
            @Override
            public void onEvent(JSONObject event) {
                dispatchNativeEvent(event);
            }

            @Override
            public void onClosed(View closedOverlay) {
                runOnUiThread(() -> detachNativePlayer(closedOverlay));
            }

            @Override
            public void onCornerChanged(boolean inCorner) {
                runOnUiThread(() -> applyPlayerLayout());
            }
        });

        String url = prefs.getString(KEY_URL, null);
        if (url == null) showSetup(null, null);
        else showWeb(url);
    }

    private void applyContainerPadding() {
        if (rootContainer == null) return;
        if (tvMode || playerFullscreen()) {
            rootContainer.setPadding(0, 0, 0, 0);
        } else {
            rootContainer.setPadding(currentInsets.left, currentInsets.top, currentInsets.right, currentInsets.bottom);
        }
    }

    /** The player covers the screen: open and not in the corner (or in the system's small window, which shows only it). */
    private boolean playerFullscreen() {
        if (nativePlayer == null || !nativePlayer.isOpen()) return false;
        return !nativePlayer.isInCorner() || pipPending || inPictureInPicture();
    }

    /**
     * Places the player: the whole screen (landscape, no system bars), or a corner of Kino (« Réduire ») with the
     * page usable underneath, the phone in whatever direction it is held.
     */
    private void applyPlayerLayout() {
        if (nativePlayer == null || !nativePlayer.isOpen() || rootContainer == null) return;
        View overlay = nativePlayer.getView();
        if (overlay == null) return;
        boolean full = playerFullscreen();
        // Full screen turns the phone to landscape; not for the system's small window (it fits any direction).
        if (!tvMode && !pipPending && !inPictureInPicture()) {
            try {
                setRequestedOrientation(full ? ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE : ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
            } catch (Exception ignored) { /* ignore */ }
        }
        applyImmersive(full || tvMode);
        applyContainerPadding();
        FrameLayout.LayoutParams lp;
        if (full) {
            lp = new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT);
            overlay.setElevation(0);
        } else {
            int screenW = getResources().getDisplayMetrics().widthPixels;
            int screenH = getResources().getDisplayMetrics().heightPixels;
            int w = Math.round(screenW * (screenW < screenH ? CORNER_SHARE_PORTRAIT : CORNER_SHARE_LANDSCAPE));
            lp = new FrameLayout.LayoutParams(w, Math.round(w * 9f / 16f), Gravity.BOTTOM | Gravity.END);
            lp.setMargins(dp(12), dp(12), dp(12), dp(12));
            overlay.setElevation(dp(10));
        }
        overlay.setLayoutParams(lp);
        if (full) overlay.requestFocus();
        else if (web != null) web.requestFocus();
    }

    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        // The phone turned while the film is in the corner: the corner window follows the new width.
        if (nativePlayer != null && nativePlayer.isInCorner()) rootContainer.post(this::applyPlayerLayout);
    }

    private void handleBackNavigation() {
        if (nativePlayer != null && nativePlayer.isOpen() && !nativePlayer.isInCorner()) {
            nativePlayer.handleBack();
            return;
        }
        if (SystemClock.uptimeMillis() - lastPlayerClosedAtMs < BACK_GUARD_AFTER_PLAYER_MS) return;
        String saved = prefs.getString(KEY_URL, null);
        if (onSetup) {
            if (!setupFromError && saved != null && web != null) {
                showWeb(saved);
            } else {
                finish();
            }
            return;
        }
        if (web != null) {
            web.evaluateJavascript(JS_BACK, result -> {
                if ("true".equals(result)) return;
                if (web != null && web.canGoBack()) {
                    web.goBack();
                } else if ("false".equals(result)) {
                    // Back on the first page while a film plays in the corner: the film comes back full size
                    // rather than the app closing on it.
                    if (nativePlayer != null && nativePlayer.isInCorner()) nativePlayer.setInCorner(false);
                    else finish();
                }
            });
            return;
        }
        finish();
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
        applyContainerPadding();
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
        ViewCompat.requestApplyInsets(rootContainer);
        (current == null ? field : go).requestFocus();
    }

    // ---------- The web interface ----------

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    private void showWeb(String url) {
        onSetup = false;
        setupFromError = false;
        applyContainerPadding();
        if (web == null) {
            web = new WebView(this);
            web.setBackgroundColor(getColor(R.color.velvet));
            CookieManager.getInstance().setAcceptCookie(true);
            WebSettings settings = web.getSettings();
            settings.setJavaScriptEnabled(true);
            settings.setDomStorageEnabled(true);
            settings.setAllowFileAccess(false);
            settings.setAllowContentAccess(false);
            settings.setMediaPlaybackRequiresUserGesture(false);
            effectiveUserAgent = settings.getUserAgentString() + (tvMode ? UA_TV : UA_MOBILE);
            settings.setUserAgentString(effectiveUserAgent);
            web.addJavascriptInterface(new NativeBridge(), "KinoNative");
            web.setWebChromeClient(new WebChromeClient());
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
                    if (error.getErrorCode() == WebViewClient.ERROR_UNKNOWN) return;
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
        ViewCompat.requestApplyInsets(rootContainer);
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
        public String getCapabilities() {
            if (deviceCaps == null) return "{}";
            try {
                // Asked again at each playback: the TV or amplifier may have changed since the app started.
                deviceCaps.put("passthrough", DeviceCapabilities.passthrough(MainActivity.this));
            } catch (Exception ignored) { /* keep the last answer */ }
            return deviceCaps.toString();
        }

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
                        err.put("message", MainActivity.this.getString(R.string.player_open_failed));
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

        // ---------- Films kept on the phone (NativeDownloads, prototype/downloads-app.js) ----------

        /** Phones and tablets only: a TV stays at home, next to the server. */
        @JavascriptInterface
        public boolean downloadsAvailable() { return !tvMode && downloads != null && downloads.available(); }

        @JavascriptInterface
        public String downloadStart(String id, String url, String token, String title) {
            return downloads == null ? MainActivity.this.getString(R.string.download_unavailable) : downloads.start(id, url, token, title);
        }

        @JavascriptInterface
        public boolean downloadSaveText(String id, String name, String text) { return downloads != null && downloads.saveText(id, name, text); }

        @JavascriptInterface
        public boolean downloadSaveBase64(String id, String name, String base64) { return downloads != null && downloads.saveBase64(id, name, base64); }

        @JavascriptInterface
        public String downloadState(String id) { return downloads == null ? "{\"state\":\"none\"}" : downloads.state(id); }

        @JavascriptInterface
        public void downloadRemove(String id) { if (downloads != null) downloads.remove(id); }

        @JavascriptInterface
        public double downloadFreeBytes() { return downloads == null ? -1 : downloads.freeBytes(); }

        @JavascriptInterface
        public String downloadFileUrl(String id, String name) { return downloads == null ? "" : downloads.fileUrl(id, name); }

        @JavascriptInterface
        public String downloadDataUrl(String id, String name) { return downloads == null ? "" : downloads.dataUrl(id, name); }

        @JavascriptInterface
        public boolean isClassicCastAvailable() {
            return castManager != null && castManager.isAvailable();
        }

        @JavascriptInterface
        public String getCastDevices() {
            return castManager != null ? castManager.getDevicesJson() : "[]";
        }

        @JavascriptInterface
        public void showCastChoices(String jsonArray) {
            runOnUiThread(() -> {
                try {
                    if (nativePlayer != null && nativePlayer.isOpen()) {
                        nativePlayer.showCastChoices(new JSONArray(jsonArray));
                    }
                } catch (Exception ignored) { /* ignore */ }
            });
        }

        @JavascriptInterface
        public void startClassicCast(String jsonMedia) {
            runOnUiThread(() -> {
                try {
                    if (castManager != null) castManager.startCast(new JSONObject(jsonMedia));
                } catch (Exception ignored) { /* ignore */ }
            });
        }

        @JavascriptInterface
        public void controlClassicCast(String command) {
            runOnUiThread(() -> {
                if (castManager != null) castManager.control(command);
            });
        }

        @JavascriptInterface
        public void controlPlayer(String command, long seekMs) {
            runOnUiThread(() -> {
                if (nativePlayer != null && nativePlayer.isOpen()) nativePlayer.control(command, seekMs);
            });
        }
    }

    private void attachNativePlayer(JSONObject payload) {
        if (!tvMode) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        View previous = nativePlayer.getView();
        if (previous != null) rootContainer.removeView(previous);
        nativePlayer.setSafeInsets(currentInsets);
        nativePlayer.open(payload, effectiveUserAgent);
        View playerOverlay = nativePlayer.getView();
        if (playerOverlay != null) {
            rootContainer.addView(playerOverlay, new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        }
        applyPlayerLayout(); // full screen, or the corner for an episode that follows one watched there
    }

    private void detachNativePlayer(View closedOverlay) {
        if (isFinishing() || isDestroyed() || rootContainer == null) return;
        lastPlayerClosedAtMs = SystemClock.uptimeMillis();
        if (closedOverlay != null) {
            rootContainer.removeView(closedOverlay);
        }
        if (nativePlayer != null && nativePlayer.isOpen()) return;
        for (int i = rootContainer.getChildCount() - 1; i >= 0; i--) {
            View child = rootContainer.getChildAt(i);
            if (child != web) rootContainer.removeViewAt(i);
        }
        if (!tvMode) {
            try {
                setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
            } catch (Exception ignored) { /* ignore */ }
            getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            applyImmersive(false);
        }
        applyContainerPadding();
        ViewCompat.requestApplyInsets(rootContainer);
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
        if (nativePlayer != null && nativePlayer.isOpen() && !nativePlayer.isInCorner()) {
            if (nativePlayer.handleKeyEvent(event)) return true;
        }
        int code = event.getKeyCode();
        boolean up = event.getAction() == KeyEvent.ACTION_UP;
        if (code == KeyEvent.KEYCODE_MENU || code == KeyEvent.KEYCODE_SETTINGS) {
            if (up && !onSetup) showSetup(null, prefs.getString(KEY_URL, null));
            return true;
        }
        return super.dispatchKeyEvent(event);
    }

    // ---------- Lifecycle ----------

    @Override
    protected void onPause() {
        // In the small window (picture-in-picture) the film goes on.
        if (nativePlayer != null && nativePlayer.isOpen() && !inPictureInPicture()) nativePlayer.pause();
        if (castManager != null) castManager.onPause();
        if (web != null) { web.evaluateJavascript(JS_PAUSE, null); web.onPause(); }
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        // The system accepted the small window but never showed it: the corner comes back as it was.
        if (pipPending && !inPictureInPicture()) {
            pipPending = false;
            applyPlayerLayout();
        }
        if (web != null) web.onResume();
        if (castManager != null) castManager.onResume();
        if (updater != null) updater.onResume();
    }

    @Override
    protected void onStop() {
        // The small window was closed (or the app left without it): the film stops where it is.
        if (nativePlayer != null && nativePlayer.isOpen()) nativePlayer.pause();
        super.onStop();
    }

    /** Leaving the app (home button, another app) while a film plays: it goes on in a small window. */
    @Override
    protected void onUserLeaveHint() {
        super.onUserLeaveHint();
        if (nativePlayer == null || !nativePlayer.wantsPictureInPictureOnLeave()) return;
        // From the corner too: the player takes the whole window first, so the small window shows only the film.
        pipPending = true;
        applyPlayerLayout();
        if (!nativePlayer.enterPictureInPicture()) {
            pipPending = false;
            applyPlayerLayout();
        }
    }

    @Override
    public void onPictureInPictureModeChanged(boolean inPip, Configuration newConfig) {
        super.onPictureInPictureModeChanged(inPip, newConfig);
        pipPending = false;
        if (nativePlayer != null) nativePlayer.onPictureInPictureChanged(inPip);
        applyPlayerLayout(); // back from the small window: full screen, or the corner it was in
    }

    private boolean inPictureInPicture() {
        return android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.N && isInPictureInPictureMode();
    }

    @Override
    protected void onDestroy() {
        if (nativePlayer != null && nativePlayer.isOpen()) nativePlayer.close();
        if (web != null) { web.destroy(); web = null; }
        super.onDestroy();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) applyImmersive(tvMode || playerFullscreen());
    }

    private void applyImmersive(boolean fullscreen) {
        WindowInsetsControllerCompat controller = new WindowInsetsControllerCompat(getWindow(), getWindow().getDecorView());
        if (fullscreen) {
            controller.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            controller.hide(WindowInsetsCompat.Type.systemBars());
        } else {
            controller.show(WindowInsetsCompat.Type.systemBars());
        }
    }
}
