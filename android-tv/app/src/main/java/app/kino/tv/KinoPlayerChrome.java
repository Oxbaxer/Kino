package app.kino.tv;

import android.animation.ObjectAnimator;
import android.animation.ValueAnimator;
import android.app.Activity;
import android.content.res.ColorStateList;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.PorterDuff;
import android.graphics.PorterDuffXfermode;
import android.graphics.Typeface;
import android.graphics.drawable.ClipDrawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.LayerDrawable;
import android.graphics.drawable.StateListDrawable;
import android.os.Handler;
import android.os.Looper;
import android.text.TextUtils;
import android.util.TypedValue;
import android.view.GestureDetector;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.animation.LinearInterpolator;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.SeekBar;
import android.widget.TextView;

import androidx.core.graphics.Insets;

import java.util.Calendar;
import java.util.Locale;

/**
 * Custom Kino cinema chrome drawn over Media3 ExoPlayer (mirrors docs/design/player-visual.md):
 * - Always dark, tinted by the active Kino theme (accent + shade), ivory #f2ede4 typography.
 * - Top cinema title card (eyebrow, serif title, italic director byline) + Retour / Qualité / Pistes pills.
 * - Bottom eased scrim with accent seek bar, elapsed/remaining clocks, "Fin à HH h MM", and minimalist dock.
 * - Double-tap ±10 s seek ripple, 35 mm film reel loader, and matching dark Kino picker sheets
 *   (touch + Android TV D-pad friendly).
 */
final class KinoPlayerChrome {

    interface Actions {
        void onBack();
        void onTogglePlay();
        void onSeekBy(long deltaMs);
        void onSeekTo(long positionMs);
        void onOpenQuality();
        void onOpenTracks();
        void onOpenCast();
        /** « Réduire »: the film goes on in a small window (picture-in-picture, phones and tablets). */
        void onPictureInPicture();
        void onPrevEpisode();
        void onNextEpisode();
        void onChromeVisibilityChanged(boolean visible, int bottomLiftPx);
    }

    interface PickerCallback {
        void onSelect(int index);
        void onCancel();
    }

    private static final int IVORY = Color.rgb(242, 237, 228);          // #f2ede4
    private static final int IVORY_MUTED = Color.argb(185, 242, 237, 228);
    private static final int IVORY_DIM = Color.argb(56, 242, 237, 228);
    private static final int IVORY_BUF = Color.argb(105, 242, 237, 228);
    private static final long AUTO_HIDE_MS = 3_200L;
    private static final long RIPPLE_HOLD_MS = 700L;

    private final Activity activity;
    private final Actions actions;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final int accentColor;
    private final int shadeColor;
    private final boolean tvMode;

    private final FrameLayout root;
    private final View gestureSurface;
    private final FrameLayout chromeLayer;
    private final LinearLayout topScrim;
    private final LinearLayout bottomScrim;
    private final LinearLayout loaderBox;
    private final ReelView reelView;
    private final TextView rippleLeft;
    private final TextView rippleRight;

    private final SeekBar seekBar;
    private final TextView elapsedView;
    private final TextView remainingView;
    private final TextView endTimeView;
    private final Button playBtn;
    private Button qualityBtn;

    private FrameLayout sheetBackdrop;
    private PickerCallback sheetCancelCallback;

    private Insets safeInsets = Insets.NONE;
    private boolean chromeVisible = true;
    private boolean inPictureInPicture = false;
    private boolean playing = true;
    private boolean scrubbing;
    private boolean destroyed;
    private long durationMs;
    private long positionMs;
    private int rippleSide;
    private int rippleTotalSec;

    private final Runnable hideTask = () -> {
        if (!destroyed && playing && !scrubbing && !isSheetOpen()) setChromeVisible(false, true);
    };
    private final Runnable clearRippleTask = this::clearRipples;

    private void clearRipples() {
        rippleSide = 0;
        rippleTotalSec = 0;
        fadeOut(rippleLeft);
        fadeOut(rippleRight);
    }

    KinoPlayerChrome(
            Activity activity,
            Actions actions,
            String eyebrow,
            String title,
            String byline,
            String qualityShort,
            boolean showQuality,
            boolean showTracks,
            boolean hasPrev,
            boolean hasNext,
            int accentColor,
            int shadeColor,
            boolean tvMode
    ) {
        this.activity = activity;
        this.actions = actions;
        this.accentColor = accentColor;
        this.shadeColor = shadeColor;
        this.tvMode = tvMode;

        root = new FrameLayout(activity);

        // 1. Touch gesture surface (single tap toggles chrome; double-tap left/right seeks ±10s).
        gestureSurface = new View(activity);
        gestureSurface.setClickable(true);
        GestureDetector detector = new GestureDetector(activity, new GestureDetector.SimpleOnGestureListener() {
            @Override
            public boolean onSingleTapConfirmed(MotionEvent e) {
                if (isSheetOpen()) return true;
                setChromeVisible(!chromeVisible, true);
                return true;
            }

            @Override
            public boolean onDoubleTap(MotionEvent e) {
                if (isSheetOpen()) return true;
                int w = gestureSurface.getWidth();
                if (w <= 0) return true;
                boolean forward = e.getX() >= w * 0.5f;
                actions.onSeekBy(forward ? 10_000L : -10_000L);
                showSeekRipple(forward ? 1 : -1);
                return true;
            }
        });
        gestureSurface.setOnTouchListener((v, ev) -> {
            detector.onTouchEvent(ev);
            return true;
        });
        root.addView(gestureSurface, matchParent());

        // 2. Chrome layer (top + bottom eased scrims).
        chromeLayer = new FrameLayout(activity);
        root.addView(chromeLayer, matchParent());

        // ---- Top scrim & Cinema Title Card ----
        topScrim = new LinearLayout(activity);
        topScrim.setOrientation(LinearLayout.HORIZONTAL);
        topScrim.setGravity(Gravity.TOP);
        topScrim.setBackground(easedScrim(GradientDrawable.Orientation.TOP_BOTTOM, shadeColor, 215, 145, 55, 0));

        Button backBtn = kinoPill("‹ " + activity.getString(R.string.player_back), false);
        backBtn.setOnClickListener(v -> actions.onBack());
        topScrim.addView(backBtn);

        LinearLayout titleCard = new LinearLayout(activity);
        titleCard.setOrientation(LinearLayout.VERTICAL);
        LinearLayout.LayoutParams cardLp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        cardLp.leftMargin = dp(16);
        cardLp.rightMargin = dp(12);

        if (eyebrow != null && !eyebrow.isEmpty()) {
            TextView eye = new TextView(activity);
            eye.setText(eyebrow.toUpperCase(Locale.getDefault()));
            eye.setTextColor(accentColor);
            eye.setTextSize(TypedValue.COMPLEX_UNIT_SP, tvMode ? 13 : 11);
            eye.setTypeface(Typeface.DEFAULT_BOLD);
            eye.setLetterSpacing(0.14f);
            eye.setSingleLine(true);
            eye.setEllipsize(TextUtils.TruncateAt.END);
            titleCard.addView(eye);
        }

        TextView titleView = new TextView(activity);
        titleView.setText(title != null ? title : "");
        titleView.setTextColor(IVORY);
        titleView.setTypeface(Typeface.SERIF);
        titleView.setTextSize(TypedValue.COMPLEX_UNIT_SP, tvMode ? 28 : 21);
        titleView.setMaxLines(2);
        titleView.setEllipsize(TextUtils.TruncateAt.END);
        titleView.setShadowLayer(dp(4), 0, dp(1), Color.argb(160, 0, 0, 0));
        titleCard.addView(titleView);

        if (byline != null && !byline.isEmpty()) {
            TextView by = new TextView(activity);
            by.setText(byline);
            by.setTextColor(IVORY_MUTED);
            by.setTypeface(Typeface.SERIF, Typeface.ITALIC);
            by.setTextSize(TypedValue.COMPLEX_UNIT_SP, tvMode ? 15 : 13);
            by.setSingleLine(true);
            by.setEllipsize(TextUtils.TruncateAt.END);
            titleCard.addView(by);
        }
        topScrim.addView(titleCard, cardLp);

        LinearLayout rightPills = new LinearLayout(activity);
        rightPills.setOrientation(LinearLayout.HORIZONTAL);
        rightPills.setGravity(Gravity.CENTER_VERTICAL);
        if (PictureInPicture.supported(activity, tvMode)) {
            Button pipBtn = kinoPill("⧉ " + activity.getString(R.string.player_pip), false);
            pipBtn.setContentDescription(activity.getString(R.string.player_pip_description));
            pipBtn.setOnClickListener(v -> actions.onPictureInPicture());
            LinearLayout.LayoutParams lp = wrapContent();
            lp.rightMargin = dp(8);
            rightPills.addView(pipBtn, lp);
        }
        if (!tvMode) {
            Button castBtn = kinoPill(activity.getString(R.string.player_cast), false);
            castBtn.setOnClickListener(v -> actions.onOpenCast());
            LinearLayout.LayoutParams lp = wrapContent();
            lp.rightMargin = dp(8);
            rightPills.addView(castBtn, lp);
        }
        if (showQuality) {
            String qLabel = activity.getString(R.string.player_quality);
            if (qualityShort != null && !qualityShort.isEmpty()) qLabel = qLabel + " · " + qualityShort;
            qualityBtn = kinoPill(qLabel, false);
            qualityBtn.setOnClickListener(v -> actions.onOpenQuality());
            LinearLayout.LayoutParams lp = wrapContent();
            lp.rightMargin = dp(8);
            rightPills.addView(qualityBtn, lp);
        }
        if (showTracks) {
            Button tracksBtn = kinoPill(activity.getString(R.string.player_tracks), false);
            tracksBtn.setOnClickListener(v -> actions.onOpenTracks());
            rightPills.addView(tracksBtn);
        }
        topScrim.addView(rightPills);

        chromeLayer.addView(topScrim, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.TOP));

        // ---- Bottom scrim, Seek Bar & Minimalist Dock ----
        bottomScrim = new LinearLayout(activity);
        bottomScrim.setOrientation(LinearLayout.VERTICAL);
        bottomScrim.setBackground(easedScrim(GradientDrawable.Orientation.BOTTOM_TOP, shadeColor, 228, 165, 72, 0));

        // Seek row: [elapsed]  [────●────]  [−remaining]
        LinearLayout seekRow = new LinearLayout(activity);
        seekRow.setOrientation(LinearLayout.HORIZONTAL);
        seekRow.setGravity(Gravity.CENTER_VERTICAL);

        elapsedView = clockText("0:00", IVORY);
        seekRow.addView(elapsedView);

        seekBar = new SeekBar(activity);
        seekBar.setMax(1000);
        seekBar.setPadding(dp(12), dp(10), dp(12), dp(10));
        seekBar.setSplitTrack(false);
        styleSeekBar(seekBar);
        seekBar.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            @Override
            public void onProgressChanged(SeekBar bar, int progress, boolean fromUser) {
                if (fromUser && durationMs > 0) {
                    long target = (durationMs * progress) / 1000L;
                    paintTimes(target, durationMs);
                    scheduleAutoHide();
                }
            }

            @Override
            public void onStartTrackingTouch(SeekBar bar) {
                scrubbing = true;
                main.removeCallbacks(hideTask);
            }

            @Override
            public void onStopTrackingTouch(SeekBar bar) {
                scrubbing = false;
                if (durationMs > 0) {
                    long target = (durationMs * bar.getProgress()) / 1000L;
                    actions.onSeekTo(target);
                }
                scheduleAutoHide();
            }
        });
        LinearLayout.LayoutParams seekLp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        seekLp.leftMargin = dp(8);
        seekLp.rightMargin = dp(8);
        seekRow.addView(seekBar, seekLp);

        remainingView = clockText("−0:00", IVORY_MUTED);
        seekRow.addView(remainingView);
        bottomScrim.addView(seekRow);

        // Control dock: [⏮] [−10s] (▶/❚❚) [+10s] [Suivant ⏭]        [Fin à HH h MM]
        LinearLayout dock = new LinearLayout(activity);
        dock.setOrientation(LinearLayout.HORIZONTAL);
        dock.setGravity(Gravity.CENTER_VERTICAL);
        LinearLayout.LayoutParams dockLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        dockLp.topMargin = dp(6);

        LinearLayout transport = new LinearLayout(activity);
        transport.setOrientation(LinearLayout.HORIZONTAL);
        transport.setGravity(Gravity.CENTER_VERTICAL);

        if (hasPrev) {
            Button prev = roundButton("⏮\uFE0E", dp(46), false);
            prev.setContentDescription(activity.getString(R.string.player_prev_episode));
            prev.setOnClickListener(v -> { scheduleAutoHide(); actions.onPrevEpisode(); });
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(dp(46), dp(46));
            lp.rightMargin = dp(10);
            transport.addView(prev, lp);
        }

        Button rewBtn = roundButton("−10", dp(46), false);
        rewBtn.setContentDescription(activity.getString(R.string.player_back_10));
        rewBtn.setOnClickListener(v -> {
            scheduleAutoHide();
            actions.onSeekBy(-10_000L);
            showSeekRipple(-1);
        });
        LinearLayout.LayoutParams rewLp = new LinearLayout.LayoutParams(dp(46), dp(46));
        rewLp.rightMargin = dp(10);
        transport.addView(rewBtn, rewLp);

        playBtn = roundButton("❚❚", dp(56), true);
        playBtn.setContentDescription(activity.getString(R.string.player_play_pause));
        playBtn.setOnClickListener(v -> {
            scheduleAutoHide();
            actions.onTogglePlay();
        });
        LinearLayout.LayoutParams playLp = new LinearLayout.LayoutParams(dp(56), dp(56));
        playLp.rightMargin = dp(10);
        transport.addView(playBtn, playLp);

        Button fwdBtn = roundButton("+10", dp(46), false);
        fwdBtn.setContentDescription(activity.getString(R.string.player_forward_10));
        fwdBtn.setOnClickListener(v -> {
            scheduleAutoHide();
            actions.onSeekBy(10_000L);
            showSeekRipple(1);
        });
        transport.addView(fwdBtn, new LinearLayout.LayoutParams(dp(46), dp(46)));

        if (hasNext) {
            Button next = roundButton("⏭\uFE0E", dp(46), false);
            next.setContentDescription(activity.getString(R.string.player_next_episode));
            next.setOnClickListener(v -> { scheduleAutoHide(); actions.onNextEpisode(); });
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(dp(46), dp(46));
            lp.leftMargin = dp(10);
            transport.addView(next, lp);
        }

        dock.addView(transport, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

        endTimeView = new TextView(activity);
        endTimeView.setTextColor(IVORY_MUTED);
        endTimeView.setTextSize(TypedValue.COMPLEX_UNIT_SP, tvMode ? 14 : 12);
        endTimeView.setLetterSpacing(0.03f);
        dock.addView(endTimeView);

        bottomScrim.addView(dock, dockLp);

        chromeLayer.addView(bottomScrim, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM));

        // 3. Double-tap seek ripples (left / right).
        rippleLeft = rippleBadge();
        FrameLayout.LayoutParams rlLp = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.START | Gravity.CENTER_VERTICAL);
        rlLp.leftMargin = dp(36);
        root.addView(rippleLeft, rlLp);

        rippleRight = rippleBadge();
        FrameLayout.LayoutParams rrLp = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.END | Gravity.CENTER_VERTICAL);
        rrLp.rightMargin = dp(36);
        root.addView(rippleRight, rrLp);

        // 4. 35 mm film reel loading indicator.
        loaderBox = new LinearLayout(activity);
        loaderBox.setOrientation(LinearLayout.VERTICAL);
        loaderBox.setGravity(Gravity.CENTER);
        reelView = new ReelView(activity, IVORY);
        loaderBox.addView(reelView, new LinearLayout.LayoutParams(dp(44), dp(44)));
        TextView loadingLabel = new TextView(activity);
        loadingLabel.setText(R.string.player_loading);
        loadingLabel.setTextColor(IVORY_MUTED);
        loadingLabel.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        loadingLabel.setLetterSpacing(0.16f);
        loadingLabel.setPadding(0, dp(10), 0, 0);
        loaderBox.addView(loadingLabel);
        FrameLayout.LayoutParams loadLp = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER);
        root.addView(loaderBox, loadLp);
        setBuffering(true);

        applyInsets();
        scheduleAutoHide();
    }

    View getView() {
        return root;
    }

    boolean isChromeVisible() {
        return chromeVisible;
    }

    boolean isSheetOpen() {
        return sheetBackdrop != null;
    }

    void setSafeInsets(Insets insets) {
        safeInsets = insets != null ? insets : Insets.NONE;
        applyInsets();
    }

    private void applyInsets() {
        int left = Math.max(dp(20), safeInsets.left + dp(12));
        int right = Math.max(dp(20), safeInsets.right + dp(12));
        int top = Math.max(dp(16), safeInsets.top + dp(8));
        int bottom = Math.max(dp(16), safeInsets.bottom + dp(8));
        topScrim.setPadding(left, top, right, dp(36));
        bottomScrim.setPadding(left, dp(40), right, bottom);
        notifyLift();
    }

    void setPlaying(boolean isPlaying) {
        this.playing = isPlaying;
        playBtn.setText(isPlaying ? "❚❚" : "▶");
        if (isPlaying) {
            scheduleAutoHide();
        } else {
            main.removeCallbacks(hideTask);
            setChromeVisible(true, true);
        }
    }

    void setBuffering(boolean buffering) {
        loaderBox.setVisibility(buffering ? View.VISIBLE : View.GONE);
        reelView.setSpinning(buffering);
    }

    void updateProgress(long posMs, long durMs, long bufMs) {
        positionMs = Math.max(0L, posMs);
        durationMs = Math.max(0L, durMs);
        if (scrubbing) return;
        paintTimes(positionMs, durationMs);
        if (durationMs > 0) {
            int p = (int) Math.min(1000L, (positionMs * 1000L) / durationMs);
            int b = (int) Math.min(1000L, (Math.max(positionMs, bufMs) * 1000L) / durationMs);
            seekBar.setProgress(p);
            seekBar.setSecondaryProgress(b);
        } else {
            seekBar.setProgress(0);
            seekBar.setSecondaryProgress(0);
        }
    }

    /** In the small window only the picture shows: no controls, no open sheet. */
    void setInPictureInPicture(boolean inPip) {
        inPictureInPicture = inPip;
        if (inPip) {
            dismissSheet(true);
            setChromeVisible(false, false);
        } else {
            setChromeVisible(true, false);
        }
    }

    void showControls() {
        setChromeVisible(true, true);
        scheduleAutoHide();
    }

    void focusPrimaryControl() {
        if (chromeVisible) playBtn.requestFocus();
    }

    void showSeekRipple(int side) {
        if (rippleSide != side) {
            rippleSide = side;
            rippleTotalSec = 0;
        }
        rippleTotalSec += 10;
        TextView target = side < 0 ? rippleLeft : rippleRight;
        TextView other = side < 0 ? rippleRight : rippleLeft;
        other.setVisibility(View.GONE);
        target.setText((side < 0 ? "−" : "+") + rippleTotalSec + " s");
        target.animate().cancel();
        target.setAlpha(0f);
        target.setScaleX(0.92f);
        target.setScaleY(0.92f);
        target.setVisibility(View.VISIBLE);
        target.animate().alpha(1f).scaleX(1f).scaleY(1f).setDuration(110).start();
        main.removeCallbacks(clearRippleTask);
        main.postDelayed(clearRippleTask, RIPPLE_HOLD_MS);
    }

    void showPicker(String eyebrow, String title, String[] labels, int checkedIndex, PickerCallback callback) {
        dismissSheet(false);
        main.removeCallbacks(hideTask);
        sheetCancelCallback = callback;

        FrameLayout backdrop = new FrameLayout(activity);
        backdrop.setBackgroundColor(Color.argb(145, 0, 0, 0));
        backdrop.setClickable(true);
        backdrop.setFocusable(false);
        backdrop.setOnClickListener(v -> dismissSheet(true));

        LinearLayout panel = new LinearLayout(activity);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setClickable(true);
        GradientDrawable panelBg = new GradientDrawable();
        panelBg.setColor(withAlpha(shadeColor, 242));
        panelBg.setStroke(dp(1), Color.argb(46, 242, 237, 228));
        panelBg.setCornerRadius(dp(14));
        panel.setBackground(panelBg);
        panel.setPadding(dp(22), dp(20), dp(22), dp(18));

        if (eyebrow != null && !eyebrow.isEmpty()) {
            TextView eye = new TextView(activity);
            eye.setText(eyebrow.toUpperCase(Locale.getDefault()));
            eye.setTextColor(accentColor);
            eye.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
            eye.setTypeface(Typeface.DEFAULT_BOLD);
            eye.setLetterSpacing(0.16f);
            panel.addView(eye);
        }

        TextView head = new TextView(activity);
        head.setText(title);
        head.setTextColor(IVORY);
        head.setTypeface(Typeface.SERIF);
        head.setTextSize(TypedValue.COMPLEX_UNIT_SP, tvMode ? 26 : 22);
        head.setPadding(0, dp(2), 0, dp(14));
        panel.addView(head);

        ScrollView scroll = new ScrollView(activity);
        scroll.setVerticalScrollBarEnabled(false);
        LinearLayout list = new LinearLayout(activity);
        list.setOrientation(LinearLayout.VERTICAL);

        View firstFocus = null;
        for (int i = 0; i < labels.length; i++) {
            final int idx = i;
            boolean checked = i == checkedIndex;
            Button row = pickerRow(labels[i], checked);
            row.setOnClickListener(v -> {
                sheetCancelCallback = null;
                dismissSheet(false);
                callback.onSelect(idx);
            });
            LinearLayout.LayoutParams rlp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            rlp.bottomMargin = dp(6);
            list.addView(row, rlp);
            if (checked || firstFocus == null) firstFocus = row;
        }
        scroll.addView(list);
        LinearLayout.LayoutParams scrollLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f);
        panel.addView(scroll, scrollLp);

        Button cancelBtn = kinoPill(activity.getString(R.string.player_cancel), false);
        cancelBtn.setOnClickListener(v -> dismissSheet(true));
        LinearLayout.LayoutParams cancelLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        cancelLp.gravity = Gravity.END;
        cancelLp.topMargin = dp(12);
        panel.addView(cancelBtn, cancelLp);

        int maxW = Math.min(dp(440), (int) (activity.getResources().getDisplayMetrics().widthPixels * 0.86f));
        int maxH = (int) (activity.getResources().getDisplayMetrics().heightPixels * 0.82f);
        FrameLayout.LayoutParams panelLp = new FrameLayout.LayoutParams(maxW, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER);
        panel.setMinimumWidth(maxW);
        backdrop.addView(panel, panelLp);
        // Cap tall lists cleanly without squeezing short ones.
        panel.post(() -> {
            if (panel.getHeight() > maxH) {
                ViewGroup.LayoutParams lp = panel.getLayoutParams();
                lp.height = maxH;
                panel.setLayoutParams(lp);
            }
        });

        sheetBackdrop = backdrop;
        root.addView(backdrop, matchParent());
        backdrop.setAlpha(0f);
        backdrop.animate().alpha(1f).setDuration(160).start();
        if (firstFocus != null) firstFocus.requestFocus();
    }

    boolean dismissSheet(boolean notifyCancel) {
        if (sheetBackdrop == null) return false;
        View old = sheetBackdrop;
        PickerCallback cb = sheetCancelCallback;
        sheetBackdrop = null;
        sheetCancelCallback = null;
        root.removeView(old);
        if (notifyCancel && cb != null) cb.onCancel();
        scheduleAutoHide();
        return true;
    }

    void destroy() {
        destroyed = true;
        main.removeCallbacks(hideTask);
        main.removeCallbacks(clearRippleTask);
        reelView.setSpinning(false);
        dismissSheet(false);
    }

    // ---------- Internal helpers ----------

    private void setChromeVisible(boolean visible, boolean animate) {
        if (visible && inPictureInPicture) return;
        chromeVisible = visible;
        chromeLayer.animate().cancel();
        if (visible) {
            chromeLayer.setVisibility(View.VISIBLE);
            if (animate) {
                chromeLayer.animate().alpha(1f).setDuration(140).withEndAction(null).start();
            } else {
                chromeLayer.setAlpha(1f);
            }
            scheduleAutoHide();
        } else {
            main.removeCallbacks(hideTask);
            if (animate) {
                chromeLayer.animate().alpha(0f).setDuration(200)
                        .withEndAction(() -> { if (!chromeVisible) chromeLayer.setVisibility(View.INVISIBLE); })
                        .start();
            } else {
                chromeLayer.setAlpha(0f);
                chromeLayer.setVisibility(View.INVISIBLE);
            }
        }
        notifyLift();
    }

    private void notifyLift() {
        int lift = chromeVisible ? Math.max(dp(110), safeInsets.bottom + dp(104)) : Math.max(dp(24), safeInsets.bottom + dp(18));
        actions.onChromeVisibilityChanged(chromeVisible, lift);
    }

    private void scheduleAutoHide() {
        main.removeCallbacks(hideTask);
        if (playing && !scrubbing && !isSheetOpen() && !destroyed) {
            main.postDelayed(hideTask, AUTO_HIDE_MS);
        }
    }

    private void paintTimes(long posMs, long durMs) {
        long posSec = posMs / 1000L;
        long durSec = durMs / 1000L;
        long leftSec = Math.max(0L, durSec - posSec);
        elapsedView.setText(formatClock(posSec));
        remainingView.setText("−" + formatClock(leftSec));
        if (durSec > 0) {
            Calendar cal = Calendar.getInstance();
            cal.add(Calendar.SECOND, (int) Math.min(Integer.MAX_VALUE, leftSec));
            endTimeView.setText(activity.getString(R.string.player_ends_at,
                    cal.get(Calendar.HOUR_OF_DAY), cal.get(Calendar.MINUTE)));
            endTimeView.setVisibility(View.VISIBLE);
        } else {
            endTimeView.setVisibility(View.GONE);
        }
    }

    private static String formatClock(long totalSeconds) {
        long s = Math.max(0L, totalSeconds);
        long h = s / 3600L;
        long m = (s % 3600L) / 60L;
        long r = s % 60L;
        if (h > 0) return String.format(Locale.US, "%d:%02d:%02d", h, m, r);
        return String.format(Locale.US, "%d:%02d", m, r);
    }

    private TextView clockText(String initial, int color) {
        TextView tv = new TextView(activity);
        tv.setText(initial);
        tv.setTextColor(color);
        tv.setTextSize(TypedValue.COMPLEX_UNIT_SP, tvMode ? 14 : 12);
        tv.setTypeface(Typeface.MONOSPACE);
        return tv;
    }

    private Button kinoPill(String label, boolean primary) {
        Button b = new Button(activity);
        b.setText(label);
        b.setAllCaps(false);
        b.setTextColor(primary ? Color.rgb(20, 16, 8) : IVORY);
        b.setTextSize(TypedValue.COMPLEX_UNIT_SP, tvMode ? 14 : 13);
        b.setBackground(pillStateBg(primary));
        b.setPadding(dp(14), dp(6), dp(14), dp(6));
        b.setMinimumHeight(dp(40));
        b.setMinimumWidth(0);
        b.setFocusable(true);
        return b;
    }

    private Button roundButton(String label, int sizePx, boolean ringed) {
        Button b = new Button(activity);
        b.setText(label);
        b.setAllCaps(false);
        b.setTextColor(IVORY);
        b.setTextSize(TypedValue.COMPLEX_UNIT_SP, ringed ? 20 : 13);
        b.setGravity(Gravity.CENTER);
        b.setPadding(0, 0, 0, 0);
        b.setMinimumHeight(sizePx);
        b.setMinimumWidth(sizePx);
        b.setBackground(circleStateBg(ringed));
        b.setFocusable(true);
        return b;
    }

    private Button pickerRow(String label, boolean checked) {
        Button b = new Button(activity);
        b.setText((checked ? "✓   " : "      ") + label);
        b.setAllCaps(false);
        b.setGravity(Gravity.START | Gravity.CENTER_VERTICAL);
        b.setTextColor(checked ? accentColor : IVORY);
        b.setTextSize(TypedValue.COMPLEX_UNIT_SP, tvMode ? 16 : 14);
        b.setPadding(dp(14), dp(12), dp(14), dp(12));
        b.setMinimumHeight(dp(48));
        b.setFocusable(true);
        b.setBackground(rowStateBg(checked));
        return b;
    }

    private TextView rippleBadge() {
        TextView tv = new TextView(activity);
        tv.setTextColor(IVORY);
        tv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        tv.setTypeface(Typeface.DEFAULT_BOLD);
        tv.setPadding(dp(16), dp(10), dp(16), dp(10));
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(withAlpha(shadeColor, 200));
        bg.setStroke(dp(1), withAlpha(accentColor, 180));
        bg.setCornerRadius(dp(24));
        tv.setBackground(bg);
        tv.setVisibility(View.GONE);
        return tv;
    }

    private void fadeOut(View v) {
        if (v.getVisibility() != View.VISIBLE) return;
        v.animate().alpha(0f).setDuration(220)
                .withEndAction(() -> v.setVisibility(View.GONE)).start();
    }

    private void styleSeekBar(SeekBar bar) {
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(IVORY_DIM);
        bg.setCornerRadius(dp(2));
        bg.setSize(-1, dp(4));

        GradientDrawable sec = new GradientDrawable();
        sec.setColor(IVORY_BUF);
        sec.setCornerRadius(dp(2));
        sec.setSize(-1, dp(4));

        GradientDrawable prog = new GradientDrawable();
        prog.setColor(accentColor);
        prog.setCornerRadius(dp(2));
        prog.setSize(-1, dp(4));

        LayerDrawable layers = new LayerDrawable(new android.graphics.drawable.Drawable[]{
                bg,
                new ClipDrawable(sec, Gravity.START, ClipDrawable.HORIZONTAL),
                new ClipDrawable(prog, Gravity.START, ClipDrawable.HORIZONTAL),
        });
        layers.setId(0, android.R.id.background);
        layers.setId(1, android.R.id.secondaryProgress);
        layers.setId(2, android.R.id.progress);
        bar.setProgressDrawable(layers);

        GradientDrawable thumb = new GradientDrawable();
        thumb.setShape(GradientDrawable.OVAL);
        thumb.setColor(IVORY);
        thumb.setStroke(dp(2), accentColor);
        thumb.setSize(dp(14), dp(14));
        bar.setThumb(thumb);
        bar.setThumbTintList(null);
    }

    private StateListDrawable pillStateBg(boolean primary) {
        GradientDrawable normal = new GradientDrawable();
        normal.setColor(primary ? accentColor : withAlpha(shadeColor, 165));
        normal.setStroke(dp(1), primary ? accentColor : Color.argb(72, 242, 237, 228));
        normal.setCornerRadius(dp(22));

        GradientDrawable focused = new GradientDrawable();
        focused.setColor(primary ? accentColor : withAlpha(shadeColor, 220));
        focused.setStroke(dp(2), accentColor);
        focused.setCornerRadius(dp(22));

        StateListDrawable states = new StateListDrawable();
        states.addState(new int[]{android.R.attr.state_focused}, focused);
        states.addState(new int[]{android.R.attr.state_pressed}, focused);
        states.addState(new int[]{}, normal);
        return states;
    }

    private StateListDrawable circleStateBg(boolean ringed) {
        GradientDrawable normal = new GradientDrawable();
        normal.setShape(GradientDrawable.OVAL);
        normal.setColor(ringed ? withAlpha(shadeColor, 150) : Color.TRANSPARENT);
        normal.setStroke(ringed ? dp(1) : 0, ringed ? Color.argb(140, 242, 237, 228) : Color.TRANSPARENT);

        GradientDrawable focused = new GradientDrawable();
        focused.setShape(GradientDrawable.OVAL);
        focused.setColor(Color.argb(46, 242, 237, 228));
        focused.setStroke(dp(2), accentColor);

        StateListDrawable states = new StateListDrawable();
        states.addState(new int[]{android.R.attr.state_focused}, focused);
        states.addState(new int[]{android.R.attr.state_pressed}, focused);
        states.addState(new int[]{}, normal);
        return states;
    }

    private StateListDrawable rowStateBg(boolean checked) {
        GradientDrawable normal = new GradientDrawable();
        normal.setColor(checked ? withAlpha(accentColor, 28) : Color.argb(14, 242, 237, 228));
        normal.setStroke(dp(1), checked ? withAlpha(accentColor, 120) : Color.TRANSPARENT);
        normal.setCornerRadius(dp(8));

        GradientDrawable focused = new GradientDrawable();
        focused.setColor(withAlpha(accentColor, 55));
        focused.setStroke(dp(2), accentColor);
        focused.setCornerRadius(dp(8));

        StateListDrawable states = new StateListDrawable();
        states.addState(new int[]{android.R.attr.state_focused}, focused);
        states.addState(new int[]{android.R.attr.state_pressed}, focused);
        states.addState(new int[]{}, normal);
        return states;
    }

    private static GradientDrawable easedScrim(GradientDrawable.Orientation dir, int base, int a0, int a1, int a2, int a3) {
        return new GradientDrawable(dir, new int[]{
                withAlpha(base, a0), withAlpha(base, a1), withAlpha(base, a2), withAlpha(base, a3),
        });
    }

    static int parseColorOr(String hex, int fallback) {
        if (hex == null || hex.isEmpty()) return fallback;
        try { return Color.parseColor(hex); } catch (Exception ignored) { return fallback; }
    }

    private static int withAlpha(int color, int alpha) {
        return Color.argb(alpha, Color.red(color), Color.green(color), Color.blue(color));
    }

    private static FrameLayout.LayoutParams matchParent() {
        return new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT);
    }

    private static LinearLayout.LayoutParams wrapContent() {
        return new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
    }

    private int dp(int value) {
        return (int) TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP, value, activity.getResources().getDisplayMetrics());
    }

    /** 35 mm cinema reel silhouette rotating smoothly at 1 turn / 2.4 s (matches player-visual.md §3.5). */
    private static final class ReelView extends View {
        private final Paint discPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint holePaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private ObjectAnimator spin;

        ReelView(Activity activity, int color) {
            super(activity);
            setLayerType(LAYER_TYPE_SOFTWARE, null);
            discPaint.setColor(Color.argb(210, Color.red(color), Color.green(color), Color.blue(color)));
            holePaint.setXfermode(new PorterDuffXfermode(PorterDuff.Mode.CLEAR));
        }

        void setSpinning(boolean active) {
            if (active) {
                if (spin == null) {
                    spin = ObjectAnimator.ofFloat(this, View.ROTATION, 0f, 360f);
                    spin.setDuration(2_400L);
                    spin.setRepeatCount(ValueAnimator.INFINITE);
                    spin.setInterpolator(new LinearInterpolator());
                }
                if (!spin.isStarted()) spin.start();
            } else if (spin != null) {
                spin.cancel();
            }
        }

        @Override
        protected void onDraw(Canvas canvas) {
            float cx = getWidth() * 0.5f;
            float cy = getHeight() * 0.5f;
            float r = Math.min(cx, cy) * 0.92f;
            canvas.drawCircle(cx, cy, r, discPaint);
            float orbit = r * 0.54f;
            float holeR = r * 0.23f;
            for (int i = 0; i < 5; i++) {
                double angle = Math.toRadians(-90 + i * 72.0);
                canvas.drawCircle(
                        cx + (float) (Math.cos(angle) * orbit),
                        cy + (float) (Math.sin(angle) * orbit),
                        holeR,
                        holePaint);
            }
            canvas.drawCircle(cx, cy, r * 0.11f, holePaint);
        }
    }
}
