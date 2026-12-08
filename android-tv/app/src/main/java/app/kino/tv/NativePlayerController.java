package app.kino.tv;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.text.TextUtils;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

import androidx.annotation.NonNull;
import androidx.appcompat.app.AlertDialog;
import androidx.core.graphics.Insets;
import androidx.media3.common.AudioAttributes;
import androidx.media3.common.C;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MimeTypes;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.common.TrackSelectionParameters;
import androidx.media3.common.Tracks;
import androidx.media3.datasource.DefaultHttpDataSource;
import androidx.media3.exoplayer.DefaultLoadControl;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;
import androidx.media3.ui.CaptionStyleCompat;
import androidx.media3.ui.PlayerView;
import androidx.media3.ui.SubtitleView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Map;

/**
 * Native Media3 ExoPlayer overlay for both Android TV (D-pad remote) and Android phones/tablets (touch).
 * - Decodes MKV / MP4 / HLS with hardware acceleration and seamless 24p frame-rate matching.
 * - Detects undecodable audio tracks on the first frame (emitting "no-audio" so Kino automatically
 *   switches to an AAC audio stream instead of playing silent video).
 * - Offers a clean French "Pistes" picker for all Jellyfin audio & subtitle tracks (both Direct Play
 *   and server-remuxed HLS streams).
 */
@SuppressLint("UnsafeOptInUsageError")
final class NativePlayerController {

    interface Listener {
        void onEvent(JSONObject event);
        void onClosed(View closedOverlay);
    }

    private static final long PROGRESS_EVERY_MS = 5_000L;
    private static final long SEEK_STEP_MS = 10_000L;

    private final Activity activity;
    private final Listener listener;
    private final Handler main = new Handler(Looper.getMainLooper());

    private FrameLayout overlay;
    private PlayerView playerView;
    private ExoPlayer player;
    private Player.Listener playerListener;
    private LinearLayout topBar;
    private AlertDialog activeDialog;
    private Insets safeInsets = Insets.NONE;
    private boolean open;
    private int sessionSeq;
    private boolean startedEmitted;
    private boolean endedEmitted;
    private boolean audioChecked;
    private long lastKnownPosMs;
    private long lastKnownDurMs;

    // Server track & quality lists passed by player.js for the "Qualité" and "Pistes" switchers.
    private JSONArray serverAudioTracks = new JSONArray();
    private JSONArray serverSubTracks = new JSONArray();
    private JSONArray serverQualities = new JSONArray();
    private int selectedAudioIndex = -1;
    private int selectedSubIndex = -1;
    private double selectedQualityMbit = 0.0;
    private String selectedQualityShort = "Auto";

    private final Runnable progressTick = new Runnable() {
        @Override
        public void run() {
            if (!open || player == null) return;
            updateSnapshot();
            emit("progress", null);
            main.postDelayed(this, PROGRESS_EVERY_MS);
        }
    };

    NativePlayerController(Activity activity, Listener listener) {
        this.activity = activity;
        this.listener = listener;
    }

    boolean isOpen() {
        return open;
    }

    View getView() {
        return overlay;
    }

    void setSafeInsets(Insets insets) {
        safeInsets = insets != null ? insets : Insets.NONE;
        applyTopBarPadding();
    }

    void open(JSONObject payload, String userAgent) {
        closeInternal(false);
        sessionSeq++;
        open = true;
        startedEmitted = false;
        endedEmitted = false;
        audioChecked = false;
        lastKnownPosMs = Math.max(0L, payload.optLong("startMs", 0L));
        lastKnownDurMs = 0L;

        String url = payload.optString("url", "");
        String mimeType = payload.optString("mimeType", "");
        String title = payload.optString("title", "");
        String subtitle = payload.optString("subtitle", "");
        String audioLang = payload.optString("audioLang", "");
        String subLang = payload.optString("subLang", "");
        boolean subDisabled = payload.optBoolean("subDisabled", false);
        boolean hasNext = payload.optBoolean("hasNext", false);
        boolean hasPrev = payload.optBoolean("hasPrev", false);
        boolean expectAudio = payload.optBoolean("expectAudio", true);

        serverAudioTracks = payload.optJSONArray("audioTracks") != null ? payload.optJSONArray("audioTracks") : new JSONArray();
        serverSubTracks = payload.optJSONArray("allSubtitles") != null ? payload.optJSONArray("allSubtitles") : new JSONArray();
        serverQualities = payload.optJSONArray("qualities") != null ? payload.optJSONArray("qualities") : new JSONArray();
        selectedAudioIndex = payload.optInt("selectedAudioIndex", -1);
        selectedSubIndex = payload.optInt("selectedSubIndex", -1);
        selectedQualityMbit = payload.optDouble("selectedQualityMbit", 0.0);
        selectedQualityShort = payload.optString("selectedQualityShort", "Auto");

        Map<String, String> headers = new HashMap<>();
        JSONObject headersObj = payload.optJSONObject("headers");
        if (headersObj != null) {
            Iterator<String> keys = headersObj.keys();
            while (keys.hasNext()) {
                String k = keys.next();
                String v = headersObj.optString(k, "");
                if (!v.isEmpty()) headers.put(k, v);
            }
        }

        DefaultHttpDataSource.Factory httpFactory = new DefaultHttpDataSource.Factory()
                .setUserAgent(userAgent)
                .setConnectTimeoutMs(15_000)
                .setReadTimeoutMs(30_000)
                .setAllowCrossProtocolRedirects(true);
        if (!headers.isEmpty()) httpFactory.setDefaultRequestProperties(headers);

        DefaultLoadControl loadControl = new DefaultLoadControl.Builder()
                .setBufferDurationsMs(15_000, 50_000, 2_500, 5_000)
                .build();

        player = new ExoPlayer.Builder(activity)
                .setMediaSourceFactory(new DefaultMediaSourceFactory(httpFactory))
                .setLoadControl(loadControl)
                .setSeekBackIncrementMs(SEEK_STEP_MS)
                .setSeekForwardIncrementMs(SEEK_STEP_MS)
                .setHandleAudioBecomingNoisy(true)
                .build();

        player.setAudioAttributes(
                new AudioAttributes.Builder()
                        .setUsage(C.USAGE_MEDIA)
                        .setContentType(C.AUDIO_CONTENT_TYPE_MOVIE)
                        .build(),
                true
        );
        player.setVideoChangeFrameRateStrategy(C.VIDEO_CHANGE_FRAME_RATE_STRATEGY_ONLY_IF_SEAMLESS);

        TrackSelectionParameters.Builder trackParams = player.getTrackSelectionParameters().buildUpon();
        if (!audioLang.isEmpty()) trackParams.setPreferredAudioLanguage(audioLang);
        if (subDisabled) {
            trackParams.setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true);
        } else {
            trackParams.setTrackTypeDisabled(C.TRACK_TYPE_TEXT, false);
            if (!subLang.isEmpty()) trackParams.setPreferredTextLanguage(subLang);
        }
        player.setTrackSelectionParameters(trackParams.build());

        List<MediaItem.SubtitleConfiguration> subConfigs = new ArrayList<>();
        JSONArray subs = payload.optJSONArray("subtitles");
        if (subs != null) {
            for (int i = 0; i < subs.length(); i++) {
                JSONObject s = subs.optJSONObject(i);
                if (s == null) continue;
                String sUrl = s.optString("url", "");
                if (sUrl.isEmpty()) continue;
                MediaItem.SubtitleConfiguration.Builder sb = new MediaItem.SubtitleConfiguration.Builder(Uri.parse(sUrl))
                        .setMimeType(MimeTypes.TEXT_VTT)
                        .setLabel(s.optString("label", "Sous-titres"));
                String lang = s.optString("lang", "");
                if (!lang.isEmpty()) sb.setLanguage(lang);
                if (s.optBoolean("selected", false)) sb.setSelectionFlags(C.SELECTION_FLAG_DEFAULT);
                subConfigs.add(sb.build());
            }
        }

        MediaItem.Builder itemBuilder = new MediaItem.Builder().setUri(Uri.parse(url));
        if ("application/x-mpegURL".equalsIgnoreCase(mimeType) || url.contains(".m3u8")) {
            itemBuilder.setMimeType(MimeTypes.APPLICATION_M3U8);
        } else if (!mimeType.isEmpty()) {
            itemBuilder.setMimeType(mimeType);
        }
        if (!subConfigs.isEmpty()) itemBuilder.setSubtitleConfigurations(subConfigs);

        playerListener = new Player.Listener() {
            @Override
            public void onTracksChanged(@NonNull Tracks tracks) {
                if (!expectAudio || audioChecked || !open) return;
                boolean hasAnyAudio = tracks.containsType(C.TRACK_TYPE_AUDIO);
                boolean hasSupportedAudio = tracks.isTypeSupported(C.TRACK_TYPE_AUDIO);
                if (hasAnyAudio && !hasSupportedAudio) {
                    // The file carries audio (e.g. EAC3/AC3/DTS/TrueHD) that this device cannot decode:
                    // ask Kino to switch immediately to an AAC audio stream instead of playing silent video.
                    audioChecked = true;
                    closeFromPlayerCallback("no-audio", null);
                } else if (hasSupportedAudio) {
                    audioChecked = true;
                }
            }

            @Override
            public void onPlaybackStateChanged(int playbackState) {
                if (!open) return;
                updateSnapshot();
                if (playbackState == Player.STATE_READY && !startedEmitted) {
                    // Double-check audio tracks once media metadata is ready.
                    if (expectAudio && !audioChecked && player != null) {
                        Tracks t = player.getCurrentTracks();
                        if (t.containsType(C.TRACK_TYPE_AUDIO) && !t.isTypeSupported(C.TRACK_TYPE_AUDIO)) {
                            audioChecked = true;
                            closeFromPlayerCallback("no-audio", null);
                            return;
                        }
                    }
                    startedEmitted = true;
                    emit("start", null);
                    main.removeCallbacks(progressTick);
                    main.postDelayed(progressTick, PROGRESS_EVERY_MS);
                } else if (playbackState == Player.STATE_ENDED && !endedEmitted) {
                    endedEmitted = true;
                    closeFromPlayerCallback("ended", null);
                }
            }

            @Override
            public void onIsPlayingChanged(boolean isPlaying) {
                if (!open || !startedEmitted) return;
                updateSnapshot();
                emit(isPlaying ? "playing" : "pause", null);
            }

            @Override
            public void onPlayerError(@NonNull PlaybackException error) {
                if (!open) return;
                JSONObject extra = new JSONObject();
                try {
                    extra.put("code", error.errorCode);
                    extra.put("message", error.getMessage() != null ? error.getMessage() : "Erreur de lecture");
                } catch (Exception ignored) { /* ignore */ }
                closeFromPlayerCallback("error", extra);
            }
        };
        player.addListener(playerListener);

        buildUi(title, subtitle, hasPrev, hasNext);
        playerView.setPlayer(player);
        player.setMediaItem(itemBuilder.build(), lastKnownPosMs);
        player.prepare();
        player.setPlayWhenReady(true);
    }

    private void buildUi(String title, String subtitle, boolean hasPrev, boolean hasNext) {
        overlay = new FrameLayout(activity);
        overlay.setBackgroundColor(Color.BLACK);
        overlay.setKeepScreenOn(true);

        playerView = new PlayerView(activity);
        playerView.setBackgroundColor(Color.BLACK);
        playerView.setUseController(true);
        playerView.setControllerShowTimeoutMs(3500);
        playerView.setControllerHideOnTouch(true);
        playerView.setShowSubtitleButton(true);
        playerView.setKeepScreenOn(true);

        SubtitleView subView = playerView.getSubtitleView();
        if (subView != null) {
            subView.setStyle(new CaptionStyleCompat(
                    Color.WHITE,
                    Color.TRANSPARENT,
                    Color.TRANSPARENT,
                    CaptionStyleCompat.EDGE_TYPE_DROP_SHADOW,
                    Color.argb(220, 0, 0, 0),
                    null));
            subView.setApplyEmbeddedStyles(true);
        }

        overlay.addView(playerView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        // Top overlay bar (Back button, title, Tracks switcher, optional episode buttons) synced with controls.
        topBar = new LinearLayout(activity);
        topBar.setOrientation(LinearLayout.HORIZONTAL);
        topBar.setGravity(Gravity.CENTER_VERTICAL);
        applyTopBarPadding();
        topBar.setBackground(new GradientDrawable(
                GradientDrawable.Orientation.TOP_BOTTOM,
                new int[]{Color.argb(220, 0, 0, 0), Color.TRANSPARENT}));

        Button backBtn = pillButton("‹ " + activity.getString(R.string.player_back));
        backBtn.setOnClickListener(v -> close());
        topBar.addView(backBtn);

        LinearLayout titles = new LinearLayout(activity);
        titles.setOrientation(LinearLayout.VERTICAL);
        LinearLayout.LayoutParams titleParams = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        titleParams.leftMargin = dp(12);
        titleParams.rightMargin = dp(12);

        TextView titleView = new TextView(activity);
        titleView.setText(title);
        titleView.setTextColor(Color.WHITE);
        titleView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 17);
        titleView.setSingleLine(true);
        titleView.setEllipsize(TextUtils.TruncateAt.END);
        titles.addView(titleView);

        if (!subtitle.isEmpty()) {
            TextView subTitleView = new TextView(activity);
            subTitleView.setText(subtitle);
            subTitleView.setTextColor(Color.argb(190, 242, 237, 228));
            subTitleView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
            subTitleView.setSingleLine(true);
            subTitleView.setEllipsize(TextUtils.TruncateAt.END);
            titles.addView(subTitleView);
        }
        topBar.addView(titles, titleParams);

        if (serverQualities.length() > 1) {
            String qText = activity.getString(R.string.player_quality);
            if (!selectedQualityShort.isEmpty()) qText = qText + " · " + selectedQualityShort;
            Button qualityBtn = pillButton(qText);
            qualityBtn.setOnClickListener(v -> openQualityPicker());
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            lp.rightMargin = dp(8);
            topBar.addView(qualityBtn, lp);
        }

        if (serverAudioTracks.length() > 1 || serverSubTracks.length() > 0) {
            Button tracksBtn = pillButton(activity.getString(R.string.player_tracks));
            tracksBtn.setOnClickListener(v -> openTrackMenu());
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            lp.rightMargin = dp(8);
            topBar.addView(tracksBtn, lp);
        }

        if (hasPrev) {
            Button prevBtn = pillButton("⏮");
            prevBtn.setContentDescription("Épisode précédent");
            prevBtn.setOnClickListener(v -> jumpEpisode("prev"));
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            lp.rightMargin = dp(8);
            topBar.addView(prevBtn, lp);
        }
        if (hasNext) {
            Button nextBtn = pillButton("Suivant ⏭");
            nextBtn.setOnClickListener(v -> jumpEpisode("next"));
            topBar.addView(nextBtn);
        }

        overlay.addView(topBar, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.TOP));

        final LinearLayout bar = topBar;
        playerView.setControllerVisibilityListener(
                (PlayerView.ControllerVisibilityListener) visibility -> {
                    if (open && bar != null) bar.setVisibility(visibility);
                });
    }

    private void applyTopBarPadding() {
        if (topBar == null) return;
        int left = Math.max(dp(16), safeInsets.left + dp(8));
        int right = Math.max(dp(16), safeInsets.right + dp(8));
        int top = Math.max(dp(12), safeInsets.top + dp(6));
        topBar.setPadding(left, top, right, dp(22));
    }

    private void openQualityPicker() {
        int n = serverQualities.length();
        if (n <= 1) return;
        if (player != null) player.pause();
        String[] labels = new String[n];
        double[] mbits = new double[n];
        int checked = 0;
        for (int i = 0; i < n; i++) {
            JSONObject q = serverQualities.optJSONObject(i);
            labels[i] = q != null ? q.optString("label", "Auto") : "Auto";
            mbits[i] = q != null ? q.optDouble("mbit", 0.0) : 0.0;
            if (Math.abs(mbits[i] - selectedQualityMbit) < 0.01) checked = i;
        }
        dismissActiveDialog();
        activeDialog = new AlertDialog.Builder(activity)
                .setTitle(R.string.player_quality_title)
                .setSingleChoiceItems(labels, checked, (dialog, which) -> {
                    dialog.dismiss();
                    double picked = mbits[which];
                    if (Math.abs(picked - selectedQualityMbit) >= 0.01) {
                        selectedQualityMbit = picked;
                        requestQualityReload();
                    } else if (player != null) {
                        player.play();
                    }
                })
                .setNegativeButton(R.string.player_cancel, (d, w) -> { if (player != null) player.play(); })
                .setOnCancelListener(d -> { if (player != null) player.play(); })
                .show();
    }

    private void requestQualityReload() {
        updateSnapshot();
        main.removeCallbacks(progressTick);
        JSONObject extra = new JSONObject();
        try {
            extra.put("qualityMbit", selectedQualityMbit);
        } catch (Exception ignored) { /* ignore */ }
        emit("switch-quality", extra);
    }

    private void openTrackMenu() {
        if (player != null) player.pause();
        String[] choices = new String[]{
                activity.getString(R.string.player_audio_title),
                activity.getString(R.string.player_subtitles_title)
        };
        if (serverSubTracks.length() == 0) { openAudioPicker(); return; }
        if (serverAudioTracks.length() <= 1) { openSubtitlePicker(); return; }
        dismissActiveDialog();
        activeDialog = new AlertDialog.Builder(activity)
                .setTitle(R.string.player_tracks)
                .setItems(choices, (d, which) -> {
                    if (which == 0) openAudioPicker();
                    else openSubtitlePicker();
                })
                .setOnCancelListener(d -> { if (player != null) player.play(); })
                .show();
    }

    private void openAudioPicker() {
        int n = serverAudioTracks.length();
        if (n == 0) { if (player != null) player.play(); return; }
        String[] labels = new String[n];
        int[] indices = new int[n];
        int checked = 0;
        for (int i = 0; i < n; i++) {
            JSONObject t = serverAudioTracks.optJSONObject(i);
            labels[i] = t != null ? t.optString("label", "Piste " + (i + 1)) : ("Piste " + (i + 1));
            indices[i] = t != null ? t.optInt("index", -1) : -1;
            if (indices[i] == selectedAudioIndex) checked = i;
        }
        dismissActiveDialog();
        activeDialog = new AlertDialog.Builder(activity)
                .setTitle(R.string.player_audio_title)
                .setSingleChoiceItems(labels, checked, (dialog, which) -> {
                    dialog.dismiss();
                    int picked = indices[which];
                    if (picked != selectedAudioIndex && picked >= 0) {
                        selectedAudioIndex = picked;
                        requestTrackReload();
                    } else if (player != null) {
                        player.play();
                    }
                })
                .setNegativeButton(R.string.player_cancel, (d, w) -> { if (player != null) player.play(); })
                .setOnCancelListener(d -> { if (player != null) player.play(); })
                .show();
    }

    private void openSubtitlePicker() {
        int n = serverSubTracks.length();
        String[] labels = new String[n + 1];
        int[] indices = new int[n + 1];
        labels[0] = activity.getString(R.string.player_subtitles_off);
        indices[0] = -1;
        int checked = 0;
        for (int i = 0; i < n; i++) {
            JSONObject t = serverSubTracks.optJSONObject(i);
            labels[i + 1] = t != null ? t.optString("label", "Sous-titres " + (i + 1)) : ("Sous-titres " + (i + 1));
            indices[i + 1] = t != null ? t.optInt("index", -1) : -1;
            if (indices[i + 1] == selectedSubIndex) checked = i + 1;
        }
        dismissActiveDialog();
        activeDialog = new AlertDialog.Builder(activity)
                .setTitle(R.string.player_subtitles_title)
                .setSingleChoiceItems(labels, checked, (dialog, which) -> {
                    dialog.dismiss();
                    int picked = indices[which];
                    if (picked != selectedSubIndex) {
                        selectedSubIndex = picked;
                        requestTrackReload();
                    } else if (player != null) {
                        player.play();
                    }
                })
                .setNegativeButton(R.string.player_cancel, (d, w) -> { if (player != null) player.play(); })
                .setOnCancelListener(d -> { if (player != null) player.play(); })
                .show();
    }

    private void dismissActiveDialog() {
        if (activeDialog != null) {
            try { activeDialog.dismiss(); } catch (Exception ignored) { /* ignore */ }
            activeDialog = null;
        }
    }

    private void requestTrackReload() {
        updateSnapshot();
        main.removeCallbacks(progressTick);
        JSONObject extra = new JSONObject();
        try {
            extra.put("audioIndex", selectedAudioIndex);
            extra.put("subIndex", selectedSubIndex);
        } catch (Exception ignored) { /* ignore */ }
        emit("switch-tracks", extra);
    }

    private Button pillButton(String label) {
        Button b = new Button(activity);
        b.setText(label);
        b.setAllCaps(false);
        b.setTextColor(Color.WHITE);
        b.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(Color.argb(160, 28, 8, 12));
        bg.setStroke(dp(1), Color.argb(160, 201, 162, 74));
        bg.setCornerRadius(dp(20));
        b.setBackground(bg);
        int h = dp(14);
        int v = dp(6);
        b.setPadding(h, v, h, v);
        b.setMinimumHeight(dp(40));
        b.setMinimumWidth(0);
        return b;
    }

    private void jumpEpisode(String direction) {
        updateSnapshot();
        emit(direction, null);
    }

    void pause() {
        if (player != null) player.pause();
    }

    boolean handleKeyEvent(KeyEvent event) {
        if (!open || player == null || playerView == null) return false;
        int code = event.getKeyCode();
        // Back is handled centrally by MainActivity's OnBackPressedCallback (covers gesture + button + TV remote).
        if (code == KeyEvent.KEYCODE_BACK) return false;
        boolean up = event.getAction() == KeyEvent.ACTION_UP;
        if (code == KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE) {
            if (up) {
                if (player.isPlaying()) player.pause(); else player.play();
                playerView.showController();
            }
            return true;
        }
        if (code == KeyEvent.KEYCODE_MEDIA_PLAY) {
            if (up) { player.play(); playerView.showController(); }
            return true;
        }
        if (code == KeyEvent.KEYCODE_MEDIA_PAUSE) {
            if (up) { player.pause(); playerView.showController(); }
            return true;
        }
        if (code == KeyEvent.KEYCODE_MEDIA_FAST_FORWARD) {
            if (up) { player.seekForward(); playerView.showController(); }
            return true;
        }
        if (code == KeyEvent.KEYCODE_MEDIA_REWIND) {
            if (up) { player.seekBack(); playerView.showController(); }
            return true;
        }
        // When controls are hidden on TV, left/right seek 10s directly and OK wakes controls.
        if (!playerView.isControllerFullyVisible()) {
            if (code == KeyEvent.KEYCODE_DPAD_RIGHT) {
                if (up) { player.seekForward(); playerView.showController(); }
                return true;
            }
            if (code == KeyEvent.KEYCODE_DPAD_LEFT) {
                if (up) { player.seekBack(); playerView.showController(); }
                return true;
            }
            if (code == KeyEvent.KEYCODE_DPAD_CENTER || code == KeyEvent.KEYCODE_ENTER) {
                if (up) playerView.showController();
                return true;
            }
        }
        return playerView.dispatchKeyEvent(event);
    }

    /** Tears down asynchronously when triggered from inside ExoPlayer's own callback. */
    private void closeFromPlayerCallback(String eventType, JSONObject extra) {
        if (!open) return;
        final int seq = sessionSeq;
        updateSnapshot();
        main.removeCallbacks(progressTick);
        open = false;
        emit(eventType, extra);
        main.post(() -> {
            if (seq != sessionSeq) return;
            View oldOverlay = closeInternal(false);
            listener.onClosed(oldOverlay);
        });
    }

    void close() {
        if (!open) return;
        updateSnapshot();
        View oldOverlay = closeInternal(true);
        // Post view removal so we never detach views synchronously inside backBtn's onClick dispatch.
        main.post(() -> listener.onClosed(oldOverlay));
    }

    private View closeInternal(boolean emitClosed) {
        main.removeCallbacks(progressTick);
        boolean wasOpen = open;
        open = false;
        dismissActiveDialog();

        if (player != null) {
            try { updateSnapshot(); } catch (Exception ignored) { /* ignore */ }
            if (emitClosed && wasOpen) emit("closed", null);
        }

        // Clear ControllerVisibilityListener and detach PlayerView BEFORE releasing ExoPlayer
        // and BEFORE the overlay is removed from the window (onDetachedFromWindow hides controls).
        PlayerView pv = playerView;
        playerView = null;
        if (pv != null) {
            try {
                pv.setControllerVisibilityListener((PlayerView.ControllerVisibilityListener) null);
                pv.setPlayer(null);
            } catch (Exception ignored) { /* ignore */ }
        }

        ExoPlayer exo = player;
        Player.Listener pl = playerListener;
        player = null;
        playerListener = null;
        if (exo != null) {
            try {
                if (pl != null) exo.removeListener(pl);
                exo.stop();
                exo.release();
            } catch (Exception ignored) { /* ignore */ }
        }

        View oldOverlay = overlay;
        overlay = null;
        topBar = null;
        return oldOverlay;
    }

    private void updateSnapshot() {
        if (player == null) return;
        long pos = player.getCurrentPosition();
        if (pos >= 0) lastKnownPosMs = pos;
        long dur = player.getDuration();
        if (dur > 0 && dur != C.TIME_UNSET) lastKnownDurMs = dur;
    }

    private void emit(String type, JSONObject extra) {
        JSONObject ev = extra != null ? extra : new JSONObject();
        try {
            ev.put("type", type);
            ev.put("positionMs", lastKnownPosMs);
            ev.put("durationMs", lastKnownDurMs);
            ev.put("paused", player == null || !player.isPlaying());
        } catch (Exception ignored) { /* ignore */ }
        listener.onEvent(ev);
    }

    private int dp(int value) {
        return (int) TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP, value, activity.getResources().getDisplayMetrics());
    }
}
