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
import androidx.media3.common.AudioAttributes;
import androidx.media3.common.C;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MimeTypes;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.common.TrackSelectionParameters;
import androidx.media3.datasource.DefaultHttpDataSource;
import androidx.media3.exoplayer.DefaultLoadControl;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;
import androidx.media3.ui.PlayerView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Map;

/**
 * Native Media3 ExoPlayer overlay for both Android TV (D-pad remote) and Android phones/tablets (touch).
 * Decodes MKV / MP4 / HLS with hardware acceleration and seamless 24p frame-rate matching, while
 * reporting progress back to the Kino web client so resume points and watched status stay in sync.
 */
@SuppressLint("UnsafeOptInUsageError")
final class NativePlayerController {

    interface Listener {
        void onEvent(JSONObject event);
        void onClosed();
    }

    private static final long PROGRESS_EVERY_MS = 5_000L;
    private static final long SEEK_STEP_MS = 10_000L;

    private final Activity activity;
    private final Listener listener;
    private final Handler main = new Handler(Looper.getMainLooper());

    private FrameLayout overlay;
    private PlayerView playerView;
    private ExoPlayer player;
    private LinearLayout topBar;
    private boolean open;
    private boolean startedEmitted;
    private boolean endedEmitted;
    private long lastKnownPosMs;
    private long lastKnownDurMs;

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

    void open(JSONObject payload, String userAgent) {
        closeInternal(false);
        open = true;
        startedEmitted = false;
        endedEmitted = false;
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

        player.addListener(new Player.Listener() {
            @Override
            public void onPlaybackStateChanged(int playbackState) {
                updateSnapshot();
                if (playbackState == Player.STATE_READY && !startedEmitted) {
                    startedEmitted = true;
                    emit("start", null);
                    main.removeCallbacks(progressTick);
                    main.postDelayed(progressTick, PROGRESS_EVERY_MS);
                } else if (playbackState == Player.STATE_ENDED && !endedEmitted) {
                    endedEmitted = true;
                    main.removeCallbacks(progressTick);
                    emit("ended", null);
                    closeInternal(false);
                    listener.onClosed();
                }
            }

            @Override
            public void onIsPlayingChanged(boolean isPlaying) {
                if (!startedEmitted) return;
                updateSnapshot();
                emit(isPlaying ? "playing" : "pause", null);
            }

            @Override
            public void onPlayerError(@NonNull PlaybackException error) {
                updateSnapshot();
                main.removeCallbacks(progressTick);
                JSONObject extra = new JSONObject();
                try {
                    extra.put("code", error.errorCode);
                    extra.put("message", error.getMessage() != null ? error.getMessage() : "Erreur de lecture");
                } catch (Exception ignored) { /* ignore */ }
                emit("error", extra);
                closeInternal(false);
                listener.onClosed();
            }
        });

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
        overlay.addView(playerView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        // Top overlay bar (Back button, title, optional episode buttons) synced with Media3 controls.
        topBar = new LinearLayout(activity);
        topBar.setOrientation(LinearLayout.HORIZONTAL);
        topBar.setGravity(Gravity.CENTER_VERTICAL);
        int padH = dp(20);
        int padV = dp(14);
        topBar.setPadding(padH, padV, padH, padV + dp(12));
        topBar.setBackground(new GradientDrawable(
                GradientDrawable.Orientation.TOP_BOTTOM,
                new int[]{Color.argb(210, 0, 0, 0), Color.TRANSPARENT}));

        Button backBtn = pillButton("‹ " + activity.getString(R.string.player_back));
        backBtn.setOnClickListener(v -> close());
        topBar.addView(backBtn);

        LinearLayout titles = new LinearLayout(activity);
        titles.setOrientation(LinearLayout.VERTICAL);
        LinearLayout.LayoutParams titleParams = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        titleParams.leftMargin = dp(14);
        titleParams.rightMargin = dp(14);

        TextView titleView = new TextView(activity);
        titleView.setText(title);
        titleView.setTextColor(Color.WHITE);
        titleView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 18);
        titleView.setSingleLine(true);
        titleView.setEllipsize(TextUtils.TruncateAt.END);
        titles.addView(titleView);

        if (!subtitle.isEmpty()) {
            TextView subView = new TextView(activity);
            subView.setText(subtitle);
            subView.setTextColor(Color.argb(190, 242, 237, 228));
            subView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
            subView.setSingleLine(true);
            subView.setEllipsize(TextUtils.TruncateAt.END);
            titles.addView(subView);
        }
        topBar.addView(titles, titleParams);

        if (hasPrev) {
            Button prevBtn = pillButton("⏮ Précédent");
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

        playerView.setControllerVisibilityListener(
                (PlayerView.ControllerVisibilityListener) visibility -> topBar.setVisibility(visibility));
    }

    private Button pillButton(String label) {
        Button b = new Button(activity);
        b.setText(label);
        b.setAllCaps(false);
        b.setTextColor(Color.WHITE);
        b.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(Color.argb(140, 28, 8, 12));
        bg.setStroke(dp(1), Color.argb(140, 201, 162, 74));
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
        boolean up = event.getAction() == KeyEvent.ACTION_UP;
        if (code == KeyEvent.KEYCODE_BACK) {
            if (up) close();
            return true;
        }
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
        // When controls are hidden on TV, left/right seek 10s directly and OK wakes/toggles playback.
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

    void close() {
        if (!open) return;
        updateSnapshot();
        closeInternal(true);
        listener.onClosed();
    }

    private void closeInternal(boolean emitClosed) {
        main.removeCallbacks(progressTick);
        boolean wasOpen = open;
        open = false;
        if (player != null) {
            updateSnapshot();
            if (emitClosed && wasOpen) emit("closed", null);
            player.release();
            player = null;
        }
        if (playerView != null) {
            playerView.setPlayer(null);
            playerView = null;
        }
        overlay = null;
        topBar = null;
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
