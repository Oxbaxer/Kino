package app.kino.tv;

import android.app.Activity;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;

/**
 * The buttons of the corner window (« Réduire », phones and tablets): the film goes on in a corner of Kino while
 * the viewer browses the catalogue. A tap on the picture brings the full player back; the small bar has play /
 * pause, back to full size and stop. NativePlayerController adds it over the picture and shows it only while the
 * player is in the corner (MainActivity sizes and places the window).
 */
final class CornerWindow {
    interface Actions {
        void onExpand();
        void onTogglePlay();
        void onStop();
    }

    private final Activity activity;
    private final View expandLayer;
    private final LinearLayout bar;
    private final Button toggle;

    CornerWindow(Activity activity, FrameLayout overlay, Actions actions) {
        this.activity = activity;

        expandLayer = new View(activity);
        expandLayer.setContentDescription(activity.getString(R.string.player_corner_expand));
        expandLayer.setOnClickListener(v -> actions.onExpand());
        overlay.addView(expandLayer, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));

        bar = new LinearLayout(activity);
        bar.setOrientation(LinearLayout.HORIZONTAL);
        bar.setPadding(dp(6), dp(6), dp(6), dp(6));
        toggle = button("❚❚", activity.getString(R.string.player_pip_pause), v -> actions.onTogglePlay());
        bar.addView(toggle);
        bar.addView(button("⤢", activity.getString(R.string.player_corner_expand), v -> actions.onExpand()));
        bar.addView(button("✕", activity.getString(R.string.player_corner_stop), v -> actions.onStop()));
        overlay.addView(bar, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.WRAP_CONTENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM | Gravity.END));

        show(false);
    }

    void show(boolean visible) {
        int v = visible ? View.VISIBLE : View.GONE;
        expandLayer.setVisibility(v);
        bar.setVisibility(v);
        if (visible) bar.bringToFront();
    }

    void setPlaying(boolean playing) {
        toggle.setText(playing ? "❚❚" : "▶︎");
        toggle.setContentDescription(activity.getString(playing ? R.string.player_pip_pause : R.string.player_pip_play));
    }

    private Button button(String glyph, String description, View.OnClickListener click) {
        Button b = new Button(activity);
        b.setText(glyph);
        b.setContentDescription(description);
        b.setAllCaps(false);
        b.setTextColor(Color.WHITE);
        b.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        b.setPadding(0, 0, 0, 0);
        b.setMinWidth(0);
        b.setMinHeight(0);
        b.setMinimumWidth(0);
        b.setMinimumHeight(0);
        GradientDrawable bg = new GradientDrawable();
        bg.setShape(GradientDrawable.OVAL);
        bg.setColor(Color.argb(170, 12, 8, 8));
        b.setBackground(bg);
        b.setOnClickListener(click);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(dp(40), dp(40));
        lp.leftMargin = dp(6);
        b.setLayoutParams(lp);
        return b;
    }

    private int dp(int value) {
        return Math.round(value * activity.getResources().getDisplayMetrics().density);
    }
}
