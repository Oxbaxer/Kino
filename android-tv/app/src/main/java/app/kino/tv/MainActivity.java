package app.kino.tv;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.text.InputType;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.view.inputmethod.EditorInfo;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;

/**
 * Kino on the TV: the interface of the user's own Kino server, full screen, driven with the remote.
 * The first time (or when the server cannot be reached, or with the remote's Menu button) it asks
 * for the server's address, the one used in a browser, and remembers it.
 */
public class MainActivity extends Activity {

    private static final String PREFS = "kino";
    private static final String KEY_URL = "server_url";
    /** Lets the interface know it runs on the TV (bigger focus rings, no cast button). */
    private static final String USER_AGENT_MARK = " KinoTV/1.0";
    /** Asks the page to handle Back (close what is open, go back a page); "true" when it did. */
    private static final String JS_BACK = "(window.KinoSpatial ? window.KinoSpatial.back() : false)";
    private static final String JS_PAUSE = "document.querySelectorAll('video').forEach(function (v) { v.pause(); })";

    private SharedPreferences prefs;
    private WebView web;
    private boolean onSetup;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        // Kino has its own screensaver; the TV must not dim in the middle of a film.
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        prefs = getSharedPreferences(PREFS, MODE_PRIVATE);
        String url = prefs.getString(KEY_URL, null);
        if (url == null) showSetup(null, null);
        else showWeb(url);
    }

    // ---------- The server's address ----------

    /**
     * Turns what was typed into an address: "192.168.1.20:8080" becomes "http://192.168.1.20:8080".
     * @return the address, or null when it is not one
     */
    static String normalize(String typed) {
        if (typed == null) return null;
        String text = typed.trim();
        if (text.isEmpty()) return null;
        if (!text.matches("(?i)^https?://.*")) text = "http://" + text;
        while (text.endsWith("/")) text = text.substring(0, text.length() - 1);
        Uri uri = Uri.parse(text);
        String host = uri.getHost();
        if (host == null || host.isEmpty() || host.contains(" ")) return null;
        return text;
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

    /** The address screen. message: why it is shown again (server unreachable), or null. */
    private void showSetup(String message, String current) {
        onSetup = true;
        int brass = getColor(R.color.brass);
        int ivory = getColor(R.color.ivory);

        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        box.setBackgroundColor(getColor(R.color.velvet));
        box.setPadding(dp(96), dp(48), dp(96), dp(48));

        TextView title = text(getString(R.string.setup_title), 34, brass);
        TextView help = text(getString(R.string.setup_help), 18, ivory);
        help.setPadding(0, dp(12), 0, dp(24));

        EditText field = new EditText(this);
        field.setSingleLine(true);
        field.setHint(R.string.setup_hint);
        field.setHintTextColor(Color.argb(140, 242, 230, 208));
        field.setTextColor(ivory);
        field.setTextSize(TypedValue.COMPLEX_UNIT_SP, 22);
        field.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        field.setImeOptions(EditorInfo.IME_ACTION_GO);
        if (current != null) field.setText(current);

        Button go = new Button(this);
        go.setText(R.string.setup_go);
        go.setTextSize(TypedValue.COMPLEX_UNIT_SP, 20);

        TextView error = text(message == null ? "" : message, 18, Color.rgb(240, 160, 150));
        error.setPadding(0, dp(16), 0, 0);

        Runnable submit = () -> {
            String url = normalize(field.getText().toString());
            if (url == null) { error.setText(R.string.setup_empty); field.requestFocus(); return; }
            prefs.edit().putString(KEY_URL, url).apply();
            showWeb(url);
        };
        go.setOnClickListener(v -> submit.run());
        field.setOnEditorActionListener((v, actionId, event) -> { submit.run(); return true; });

        int wide = dp(560);
        box.addView(title);
        box.addView(help);
        box.addView(field, new LinearLayout.LayoutParams(wide, ViewGroup.LayoutParams.WRAP_CONTENT));
        LinearLayout.LayoutParams goParams = new LinearLayout.LayoutParams(wide, ViewGroup.LayoutParams.WRAP_CONTENT);
        goParams.topMargin = dp(16);
        box.addView(go, goParams);
        box.addView(error);
        setContentView(box);
        (current == null ? field : go).requestFocus();
    }

    // ---------- The interface ----------

    @SuppressLint("SetJavaScriptEnabled")
    private void showWeb(String url) {
        onSetup = false;
        if (web == null) {
            web = new WebView(this);
            web.setBackgroundColor(getColor(R.color.velvet));
            WebSettings settings = web.getSettings();
            settings.setJavaScriptEnabled(true);
            settings.setDomStorageEnabled(true);          // the sign-in and the preferences are kept there
            settings.setMediaPlaybackRequiresUserGesture(false);
            settings.setUserAgentString(settings.getUserAgentString() + USER_AGENT_MARK);
            web.setWebViewClient(new WebViewClient() {
                @Override
                public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                    return false;   // everything opens here: a TV often has no browser
                }

                @Override
                public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                    if (!request.isForMainFrame()) return;
                    String saved = prefs.getString(KEY_URL, "");
                    showSetup(getString(R.string.setup_failed, saved), saved);
                }
            });
        }
        if (web.getParent() == null) setContentView(web);
        web.loadUrl(url + "/");
        web.requestFocus();
    }

    // ---------- The remote ----------

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        int code = event.getKeyCode();
        boolean up = event.getAction() == KeyEvent.ACTION_UP;
        if (code == KeyEvent.KEYCODE_MENU || code == KeyEvent.KEYCODE_SETTINGS) {
            // Change server: the remote's Menu (or Settings) button.
            if (up && !onSetup) showSetup(null, prefs.getString(KEY_URL, null));
            return true;
        }
        if (code == KeyEvent.KEYCODE_BACK && !onSetup && web != null) {
            // Back belongs to the page first (close the player, a menu, go back a page); on a first
            // page it leaves Kino, like every TV app.
            if (up) web.evaluateJavascript(JS_BACK, result -> { if (!"true".equals(result)) finish(); });
            return true;
        }
        return super.dispatchKeyEvent(event);
    }

    // ---------- Life ----------

    @Override
    protected void onPause() {
        if (web != null) { web.evaluateJavascript(JS_PAUSE, null); web.onPause(); }
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (web != null) web.onResume();
    }

    @Override
    protected void onDestroy() {
        if (web != null) { web.destroy(); web = null; }
        super.onDestroy();
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        // Back on the address screen: return to the interface when one is set, else leave.
        String saved = prefs.getString(KEY_URL, null);
        if (onSetup && saved != null && web != null) { showWeb(saved); return; }
        super.onBackPressed();
    }

    /** Keeps the system bars away on devices that have them (phones, some TVs). */
    @Override
    @SuppressWarnings("deprecation")
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
        }
    }
}
