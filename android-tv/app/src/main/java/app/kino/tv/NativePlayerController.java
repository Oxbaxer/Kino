package app.kino.tv;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.BroadcastReceiver;
import android.graphics.Color;
import android.graphics.Typeface;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;

import androidx.annotation.NonNull;
import androidx.core.graphics.Insets;
import androidx.media3.common.AudioAttributes;
import androidx.media3.common.C;
import androidx.media3.common.Format;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MimeTypes;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.common.TrackSelectionOverride;
import androidx.media3.common.TrackSelectionParameters;
import androidx.media3.common.Tracks;
import androidx.media3.datasource.DefaultDataSource;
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
 * Native Media3 ExoPlayer controller wrapped in Kino's custom cinema chrome (KinoPlayerChrome).
 * - Decodes MKV / MP4 / HLS with hardware acceleration and seamless 24p frame-rate matching.
 * - Detects undecodable audio tracks on the first frame (emitting "no-audio" so Kino automatically
 *   switches to an AAC audio stream instead of playing silent video).
 * - Renders Kino's dark-room cinema overlay and custom Qualité / Pistes sheets for touch & TV D-pad.
 */
@SuppressLint("UnsafeOptInUsageError")
final class NativePlayerController {

    interface Listener {
        void onEvent(JSONObject event);
        void onClosed(View closedOverlay);
        /** The player went to the corner of Kino (« Réduire ») or back to full size: MainActivity places it. */
        void onCornerChanged(boolean inCorner);
    }

    private static final long PROGRESS_EVERY_MS = 5_000L;
    private static final long UI_TICK_MS = 500L;
    private static final long SEEK_STEP_MS = 10_000L;
    private static final int DEFAULT_ACCENT = Color.rgb(201, 162, 74);  // Palais brass #c9a24a
    private static final int DEFAULT_SHADE = Color.rgb(16, 4, 8);       // Palais velvet #100408

    private final Activity activity;
    private final boolean tvMode;
    private final Listener listener;
    private final Handler main = new Handler(Looper.getMainLooper());

    private FrameLayout overlay;
    private PlayerView playerView;
    private KinoPlayerChrome chrome;
    private ExoPlayer player;
    private Player.Listener playerListener;
    private Insets safeInsets = Insets.NONE;
    private int currentBottomLiftPx = 0;
    private JSONObject subtitleStyleObj;
    private boolean open;
    private boolean inCorner;        // « Réduire »: the film plays in a corner while Kino is browsed
    private boolean inPip;           // the system's small window, over other apps
    private CornerWindow corner;
    private BroadcastReceiver pipReceiver; // the small window's play / pause button, while it is small
    private int sessionSeq;
    private boolean startedEmitted;
    private boolean endedEmitted;
    private boolean audioChecked;
    private long lastKnownPosMs;
    private long lastKnownDurMs;

    private JSONArray serverAudioTracks = new JSONArray();
    private JSONArray serverSubTracks = new JSONArray();
    private JSONArray serverQualities = new JSONArray();
    private JSONArray serverChapters = new JSONArray();
    private int selectedAudioIndex = -1;
    private int selectedSubIndex = -1;
    private boolean wantedSubForced = false;
    private boolean wantedSubDisabled = false;
    private String wantedSubLang = "";
    private boolean subTrackAligned = false;
    private double selectedQualityMbit = 0.0;
    private String selectedQualityShort;

    private final Runnable progressTick = new Runnable() {
        @Override
        public void run() {
            if (!open || player == null) return;
            updateSnapshot();
            emit("progress", null);
            main.postDelayed(this, PROGRESS_EVERY_MS);
        }
    };

    private final Runnable uiTick = new Runnable() {
        @Override
        public void run() {
            if (!open || player == null || chrome == null) return;
            updateSnapshot();
            long buf = Math.max(0L, player.getBufferedPosition());
            chrome.updateProgress(lastKnownPosMs, lastKnownDurMs, buf);
            main.postDelayed(this, UI_TICK_MS);
        }
    };

    NativePlayerController(Activity activity, boolean tvMode, Listener listener) {
        this.activity = activity;
        this.selectedQualityShort = activity.getString(R.string.player_auto);
        this.tvMode = tvMode;
        this.listener = listener;
    }

    boolean isOpen() {
        return open;
    }

    boolean isInCorner() {
        return open && inCorner;
    }

    View getView() {
        return overlay;
    }

    void setSafeInsets(Insets insets) {
        safeInsets = insets != null ? insets : Insets.NONE;
        if (chrome != null) chrome.setSafeInsets(safeInsets);
        applySubtitlePadding();
    }

    private void applySubtitlePadding() {
        if (playerView == null) return;
        SubtitleView sv = playerView.getSubtitleView();
        if (sv == null) return;
        int minH = Math.round(16f * activity.getResources().getDisplayMetrics().density);
        int padL = Math.max(minH, safeInsets.left);
        int padR = Math.max(minH, safeInsets.right);
        int padT = Math.max(0, safeInsets.top);
        int padB = Math.max(safeInsets.bottom, currentBottomLiftPx);
        sv.setPadding(padL, padT, padR, padB);
    }

    private void applySubtitleStyle(SubtitleView subView) {
        if (subView == null) return;
        JSONObject st = subtitleStyleObj;
        String colorKey = st != null ? st.optString("color", "white") : "white";
        String edgeKey = st != null ? st.optString("edge", "outline") : "outline";
        String bgKey = st != null ? st.optString("bg", "none") : "none";
        String sizeKey = st != null ? st.optString("size", "m") : "m";
        String fontKey = st != null ? st.optString("font", "standard") : "standard";
        String posKey = st != null ? st.optString("position", "bottom") : "bottom";

        int fg = "yellow".equals(colorKey) ? Color.rgb(255, 216, 74) : Color.WHITE;
        int bg = "strong".equals(bgKey) ? Color.argb(204, 0, 0, 0)
                : "light".equals(bgKey) ? Color.argb(115, 0, 0, 0)
                : Color.TRANSPARENT;
        int edgeType = "shadow".equals(edgeKey)
                ? CaptionStyleCompat.EDGE_TYPE_DROP_SHADOW
                : CaptionStyleCompat.EDGE_TYPE_OUTLINE;
        Typeface typeface = "serif".equals(fontKey) ? Typeface.SERIF : Typeface.SANS_SERIF;

        float scale = 1.0f;
        if ("s".equals(sizeKey)) scale = 0.8f;
        else if ("l".equals(sizeKey)) scale = 1.25f;
        else if ("xl".equals(sizeKey)) scale = 1.5f;

        float bottomFraction = 0.08f;
        if ("raised".equals(posKey)) bottomFraction = 0.18f;
        else if ("high".equals(posKey)) bottomFraction = 0.28f;

        subView.setStyle(new CaptionStyleCompat(fg, bg, Color.TRANSPARENT, edgeType, Color.argb(230, 0, 0, 0), typeface));
        subView.setFractionalTextSize(SubtitleView.DEFAULT_TEXT_SIZE_FRACTION * scale);
        subView.setBottomPaddingFraction(bottomFraction);
        // Ignore embedded ASS/VTT coordinates & sizes so subtitles respect Kino's settings and never render off-screen.
        subView.setApplyEmbeddedStyles(false);
        subView.setApplyEmbeddedFontSizes(false);
        applySubtitlePadding();
    }

    /** Closes an open Qualité/Pistes sheet first; otherwise exits playback cleanly. */
    boolean handleBack() {
        if (!open) return false;
        if (chrome != null && chrome.dismissSheet(true)) return true;
        close();
        return true;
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
        String eyebrow = payload.optString("eyebrow", payload.optString("subtitle", ""));
        String byline = payload.optString("byline", "");
        String audioLang = payload.optString("audioLang", "");
        String subLang = payload.optString("subLang", "");
        boolean subDisabled = payload.optBoolean("subDisabled", false);
        wantedSubForced = payload.optBoolean("subForced", false);
        wantedSubDisabled = subDisabled;
        wantedSubLang = subLang;
        subTrackAligned = false;
        boolean hasNext = payload.optBoolean("hasNext", false);
        boolean hasPrev = payload.optBoolean("hasPrev", false);
        boolean expectAudio = payload.optBoolean("expectAudio", true);

        JSONObject themeObj = payload.optJSONObject("theme");
        int accent = KinoPlayerChrome.parseColorOr(themeObj != null ? themeObj.optString("accent", "") : "", DEFAULT_ACCENT);
        int shade = KinoPlayerChrome.parseColorOr(themeObj != null ? themeObj.optString("shade", "") : "", DEFAULT_SHADE);
        subtitleStyleObj = payload.optJSONObject("subtitleStyle");
        currentBottomLiftPx = 0;

        serverAudioTracks = payload.optJSONArray("audioTracks") != null ? payload.optJSONArray("audioTracks") : new JSONArray();
        serverSubTracks = payload.optJSONArray("allSubtitles") != null ? payload.optJSONArray("allSubtitles") : new JSONArray();
        serverQualities = payload.optJSONArray("qualities") != null ? payload.optJSONArray("qualities") : new JSONArray();
        serverChapters = payload.optJSONArray("chapters") != null ? payload.optJSONArray("chapters") : new JSONArray();
        selectedAudioIndex = payload.optInt("selectedAudioIndex", -1);
        selectedSubIndex = payload.optInt("selectedSubIndex", -1);
        selectedQualityMbit = payload.optDouble("selectedQualityMbit", 0.0);
        selectedQualityShort = payload.optString("selectedQualityShort", activity.getString(R.string.player_auto));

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
                // DefaultDataSource reads the server (http) and the films kept on the phone (file://).
                .setMediaSourceFactory(new DefaultMediaSourceFactory(new DefaultDataSource.Factory(activity, httpFactory)))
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
                        .setLabel(s.optString("label", activity.getString(R.string.player_subtitles_title)));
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
                    audioChecked = true;
                    closeFromPlayerCallback("no-audio", null);
                } else if (hasSupportedAudio) {
                    audioChecked = true;
                }
                alignExactSubtitleTrack(tracks);
            }

            @Override
            public void onPlaybackStateChanged(int playbackState) {
                if (!open) return;
                updateSnapshot();
                if (chrome != null) {
                    chrome.setBuffering(playbackState == Player.STATE_BUFFERING || playbackState == Player.STATE_IDLE);
                }
                if (playbackState == Player.STATE_READY && !startedEmitted) {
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
                if (!open) return;
                if (chrome != null) chrome.setPlaying(isPlaying);
                if (corner != null) corner.setPlaying(isPlaying);
                refreshPictureInPicture();
                if (!startedEmitted) return;
                updateSnapshot();
                emit(isPlaying ? "playing" : "pause", null);
            }

            @Override
            public void onPlayerError(@NonNull PlaybackException error) {
                if (!open) return;
                JSONObject extra = new JSONObject();
                try {
                    extra.put("code", error.errorCode);
                    extra.put("message", error.getMessage() != null ? error.getMessage() : activity.getString(R.string.player_error));
                } catch (Exception ignored) { /* ignore */ }
                closeFromPlayerCallback("error", extra);
            }
        };
        player.addListener(playerListener);

        buildUi(eyebrow, title, byline, hasPrev, hasNext, accent, shade);
        // The episode after one that ended in the corner, or a retry of a film there, stays in the corner.
        if (payload.optBoolean("mini", false)) setInCorner(true);
        playerView.setPlayer(player);
        player.setMediaItem(itemBuilder.build(), lastKnownPosMs);
        player.prepare();
        player.setPlayWhenReady(true);
        main.removeCallbacks(uiTick);
        main.post(uiTick);
    }

    private void buildUi(String eyebrow, String title, String byline, boolean hasPrev, boolean hasNext, int accent, int shade) {
        overlay = new FrameLayout(activity);
        overlay.setBackgroundColor(Color.BLACK);
        overlay.setKeepScreenOn(true);

        playerView = new PlayerView(activity);
        playerView.setBackgroundColor(Color.BLACK);
        playerView.setUseController(false); // Custom Kino cinema chrome replaces default Android UI.
        playerView.setKeepScreenOn(true);

        SubtitleView subView = playerView.getSubtitleView();
        applySubtitleStyle(subView);

        overlay.addView(playerView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        boolean showQuality = serverQualities.length() > 1;
        boolean showTracks = serverAudioTracks.length() > 1 || serverSubTracks.length() > 0 || serverChapters.length() >= 2;

        chrome = new KinoPlayerChrome(
                activity,
                new KinoPlayerChrome.Actions() {
                    @Override
                    public void onBack() { close(); }

                    @Override
                    public void onTogglePlay() {
                        if (player == null) return;
                        if (player.isPlaying()) player.pause(); else player.play();
                    }

                    @Override
                    public void onSeekBy(long deltaMs) {
                        if (player == null) return;
                        long target = Math.max(0L, player.getCurrentPosition() + deltaMs);
                        if (lastKnownDurMs > 0) target = Math.min(target, lastKnownDurMs);
                        player.seekTo(target);
                        if (chrome != null) chrome.updateProgress(target, lastKnownDurMs, player.getBufferedPosition());
                    }

                    @Override
                    public void onSeekTo(long positionMs) {
                        if (player == null) return;
                        player.seekTo(Math.max(0L, positionMs));
                    }

                    @Override
                    public void onOpenQuality() { openQualityPicker(); }

                    @Override
                    public void onOpenTracks() { openTrackMenu(); }

                    @Override
                    public void onOpenCast() {
                        if (player != null) player.pause();
                        updateSnapshot();
                        emit("open-cast", null);
                    }

                    @Override
                    public void onShrink() { setInCorner(true); }

                    @Override
                    public void onPrevEpisode() { jumpEpisode("prev"); }

                    @Override
                    public void onNextEpisode() { jumpEpisode("next"); }

                    @Override
                    public void onChromeVisibilityChanged(boolean visible, int bottomLiftPx) {
                        currentBottomLiftPx = visible ? Math.max(0, bottomLiftPx) : 0;
                        applySubtitlePadding();
                    }
                },
                eyebrow,
                title,
                byline,
                selectedQualityShort,
                showQuality,
                showTracks,
                hasPrev,
                hasNext,
                accent,
                shade,
                tvMode
        );
        chrome.setSafeInsets(safeInsets);
        overlay.addView(chrome.getView(), new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        corner = new CornerWindow(activity, overlay, new CornerWindow.Actions() {
            @Override
            public void onExpand() { setInCorner(false); }

            @Override
            public void onTogglePlay() {
                if (player == null) return;
                if (player.isPlaying()) player.pause(); else player.play();
            }

            @Override
            public void onStop() { close(); }
        });
    }

    // ---------- Corner window (« Réduire », CornerWindow.java) ----------

    /** The film goes to a corner of Kino (the catalogue is browsed underneath) or back to full size. */
    void setInCorner(boolean wanted) {
        if (!open || tvMode || inCorner == wanted) return;
        inCorner = wanted;
        paintCorner();
        updateSnapshot();
        emit(wanted ? "shrink" : "expand", null);
        listener.onCornerChanged(wanted);
    }

    /** Controls hide in the corner and in the system's small window; the corner's own buttons show only in the corner. */
    private void paintCorner() {
        if (chrome != null) chrome.setInPictureInPicture(inCorner || inPip);
        if (corner != null) {
            corner.show(inCorner && !inPip);
            corner.setPlaying(player != null && player.isPlaying());
        }
    }

    /** Shows the unified Cast+ (Kino TV) & Cast classique (Chromecast) picker sheet. */
    void showCastChoices(JSONArray choices) {
        if (!open || chrome == null || choices == null || choices.length() == 0) {
            if (player != null) player.play();
            return;
        }
        int n = choices.length();
        String[] labels = new String[n];
        for (int i = 0; i < n; i++) {
            JSONObject c = choices.optJSONObject(i);
            labels[i] = c != null ? c.optString("label", "") : "";
        }
        chrome.showPicker(activity.getString(R.string.player_cast_eyebrow), activity.getString(R.string.player_cast_title), labels, -1,
                new KinoPlayerChrome.PickerCallback() {
                    @Override
                    public void onSelect(int which) {
                        JSONObject picked = choices.optJSONObject(which);
                        String kind = picked != null ? picked.optString("kind", "") : "";
                        if (!"cast-plus".equals(kind) && !"cast-classic".equals(kind)) {
                            if (player != null) player.play();
                            return;
                        }
                        updateSnapshot();
                        JSONObject extra = new JSONObject();
                        try {
                            extra.put("id", picked.optString("id", ""));
                            extra.put("name", picked.optString("name", ""));
                        } catch (Exception ignored) { /* ignore */ }
                        emit(kind, extra);
                    }

                    @Override
                    public void onCancel() {
                        if (player != null) player.play();
                    }
                });
    }

    /** Applies a remote Cast+ command received on Kino TV (Pause, Unpause, PlayPause, Seek, Stop). */
    void control(String command, long seekMs) {
        if (!open || player == null || command == null) return;
        if ("Pause".equalsIgnoreCase(command)) {
            player.pause();
        } else if ("Unpause".equalsIgnoreCase(command) || "Play".equalsIgnoreCase(command)) {
            player.play();
        } else if ("PlayPause".equalsIgnoreCase(command)) {
            if (player.isPlaying()) player.pause(); else player.play();
        } else if ("Seek".equalsIgnoreCase(command)) {
            player.seekTo(Math.max(0L, seekMs));
        } else if ("Stop".equalsIgnoreCase(command)) {
            close();
        }
    }

    private void openQualityPicker() {
        int n = serverQualities.length();
        if (n <= 1 || chrome == null) return;
        if (player != null) player.pause();
        String[] labels = new String[n];
        double[] mbits = new double[n];
        int checked = 0;
        for (int i = 0; i < n; i++) {
            JSONObject q = serverQualities.optJSONObject(i);
            labels[i] = q != null ? q.optString("label", activity.getString(R.string.player_auto)) : activity.getString(R.string.player_auto);
            mbits[i] = q != null ? q.optDouble("mbit", 0.0) : 0.0;
            if (Math.abs(mbits[i] - selectedQualityMbit) < 0.01) checked = i;
        }
        chrome.showPicker("Kino", activity.getString(R.string.player_quality_title), labels, checked,
                new KinoPlayerChrome.PickerCallback() {
                    @Override
                    public void onSelect(int which) {
                        double picked = mbits[which];
                        if (Math.abs(picked - selectedQualityMbit) >= 0.01) {
                            selectedQualityMbit = picked;
                            requestQualityReload();
                        } else if (player != null) {
                            player.play();
                        }
                    }

                    @Override
                    public void onCancel() {
                        if (player != null) player.play();
                    }
                });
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

    /** Ensures full vs forced French/same-language subtitle tracks are matched accurately in ExoPlayer. */
    private void alignExactSubtitleTrack(Tracks tracks) {
        if (subTrackAligned || wantedSubDisabled || player == null || tracks == null) return;
        Tracks.Group bestGroup = null;
        int bestTrackIdx = -1;
        for (Tracks.Group g : tracks.getGroups()) {
            if (g.getType() != C.TRACK_TYPE_TEXT) continue;
            for (int i = 0; i < g.length; i++) {
                if (!g.isTrackSupported(i)) continue;
                Format f = g.getTrackFormat(i);
                String lang = f.language != null ? f.language.toLowerCase(java.util.Locale.ROOT) : "";
                String wanted = wantedSubLang.toLowerCase(java.util.Locale.ROOT);
                boolean langOk = wanted.isEmpty() || lang.equals(wanted)
                        || (wanted.startsWith("fr") && lang.startsWith("fr"));
                if (!langOk) continue;
                boolean isForced = (f.selectionFlags & C.SELECTION_FLAG_FORCED) != 0
                        || (f.label != null && f.label.toLowerCase(java.util.Locale.ROOT).contains("forc"));
                if (isForced == wantedSubForced) {
                    bestGroup = g;
                    bestTrackIdx = i;
                    break;
                }
            }
            if (bestGroup != null) break;
        }
        if (bestGroup != null) {
            subTrackAligned = true;
            player.setTrackSelectionParameters(
                    player.getTrackSelectionParameters().buildUpon()
                            .clearOverridesOfType(C.TRACK_TYPE_TEXT)
                            .addOverride(new TrackSelectionOverride(bestGroup.getMediaTrackGroup(), bestTrackIdx))
                            .build());
        }
    }

    private void openTrackMenu() {
        if (chrome == null) return;
        if (player != null) player.pause();
        List<String> labels = new ArrayList<>();
        List<String> ids = new ArrayList<>();
        if (serverAudioTracks.length() > 1) {
            labels.add(activity.getString(R.string.player_audio_title));
            ids.add("audio");
        }
        if (serverSubTracks.length() > 0) {
            labels.add(activity.getString(R.string.player_subtitles_title));
            ids.add("subs");
            labels.add(activity.getString(R.string.player_subtitle_position));
            ids.add("sub-pos");
        }
        if (serverChapters.length() >= 2) {
            labels.add(activity.getString(R.string.player_chapters_count, serverChapters.length()));
            ids.add("chapters");
        }
        if (ids.isEmpty()) {
            if (player != null) player.play();
            return;
        }
        if (ids.size() == 1) {
            dispatchTrackMenu(ids.get(0));
            return;
        }
        chrome.showPicker("Kino", activity.getString(R.string.player_tracks), labels.toArray(new String[0]), -1,
                new KinoPlayerChrome.PickerCallback() {
                    @Override
                    public void onSelect(int which) {
                        if (which >= 0 && which < ids.size()) dispatchTrackMenu(ids.get(which));
                        else if (player != null) player.play();
                    }

                    @Override
                    public void onCancel() {
                        if (player != null) player.play();
                    }
                });
    }

    private void dispatchTrackMenu(String id) {
        if ("audio".equals(id)) openAudioPicker();
        else if ("subs".equals(id)) openSubtitlePicker();
        else if ("sub-pos".equals(id)) openSubtitlePositionPicker();
        else if ("chapters".equals(id)) openChaptersPicker();
        else if (player != null) player.play();
    }

    private void openSubtitlePositionPicker() {
        if (chrome == null) return;
        String[] keys = new String[]{"bottom", "raised", "high"};
        String[] labels = new String[]{
                activity.getString(R.string.player_pos_bottom),
                activity.getString(R.string.player_pos_raised),
                activity.getString(R.string.player_pos_high)};
        String cur = subtitleStyleObj != null ? subtitleStyleObj.optString("position", "bottom") : "bottom";
        int checked = 0;
        for (int i = 0; i < keys.length; i++) if (keys[i].equals(cur)) checked = i;
        chrome.showPicker(activity.getString(R.string.player_subtitles_title), activity.getString(R.string.player_subtitle_position), labels, checked,
                new KinoPlayerChrome.PickerCallback() {
                    @Override
                    public void onSelect(int which) {
                        if (which >= 0 && which < keys.length) {
                            try {
                                if (subtitleStyleObj == null) subtitleStyleObj = new JSONObject();
                                subtitleStyleObj.put("position", keys[which]);
                            } catch (Exception ignored) { /* ignore */ }
                            if (playerView != null) applySubtitleStyle(playerView.getSubtitleView());
                            JSONObject extra = new JSONObject();
                            try { extra.put("position", keys[which]); } catch (Exception ignored) { /* ignore */ }
                            emit("subtitle-pos", extra);
                        }
                        if (player != null) player.play();
                    }

                    @Override
                    public void onCancel() {
                        if (player != null) player.play();
                    }
                });
    }

    private void openChaptersPicker() {
        if (chrome == null || serverChapters.length() < 2) {
            if (player != null) player.play();
            return;
        }
        int n = serverChapters.length();
        String[] labels = new String[n];
        long[] starts = new long[n];
        long pos = player != null ? Math.max(0L, player.getCurrentPosition()) : lastKnownPosMs;
        int active = 0;
        for (int i = 0; i < n; i++) {
            JSONObject c = serverChapters.optJSONObject(i);
            String name = c != null ? c.optString("name", activity.getString(R.string.player_chapter_n, i + 1)) : activity.getString(R.string.player_chapter_n, i + 1);
            long ms = c != null ? Math.max(0L, c.optLong("startMs", 0L)) : 0L;
            starts[i] = ms;
            if (ms <= pos + 1_000L) active = i;
            labels[i] = name + "  ·  " + formatChapterClock(ms);
        }
        chrome.showPicker(activity.getString(R.string.player_navigation), activity.getString(R.string.player_chapters_title), labels, active,
                new KinoPlayerChrome.PickerCallback() {
                    @Override
                    public void onSelect(int which) {
                        if (player != null && which >= 0 && which < starts.length) {
                            player.seekTo(starts[which]);
                            player.play();
                        }
                    }

                    @Override
                    public void onCancel() {
                        if (player != null) player.play();
                    }
                });
    }

    private static String formatChapterClock(long ms) {
        long sec = Math.max(0L, ms / 1000L);
        long h = sec / 3600L;
        long m = (sec % 3600L) / 60L;
        long s = sec % 60L;
        if (h > 0) return String.format(java.util.Locale.ROOT, "%d:%02d:%02d", h, m, s);
        return String.format(java.util.Locale.ROOT, "%d:%02d", m, s);
    }

    private void openAudioPicker() {
        int n = serverAudioTracks.length();
        if (n == 0 || chrome == null) { if (player != null) player.play(); return; }
        String[] labels = new String[n];
        int[] indices = new int[n];
        int checked = 0;
        for (int i = 0; i < n; i++) {
            JSONObject t = serverAudioTracks.optJSONObject(i);
            labels[i] = t != null ? t.optString("label", activity.getString(R.string.player_track_n, i + 1)) : activity.getString(R.string.player_track_n, i + 1);
            indices[i] = t != null ? t.optInt("index", -1) : -1;
            if (indices[i] == selectedAudioIndex) checked = i;
        }
        chrome.showPicker("Audio", activity.getString(R.string.player_audio_title), labels, checked,
                new KinoPlayerChrome.PickerCallback() {
                    @Override
                    public void onSelect(int which) {
                        int picked = indices[which];
                        if (picked != selectedAudioIndex && picked >= 0) {
                            selectedAudioIndex = picked;
                            requestTrackReload();
                        } else if (player != null) {
                            player.play();
                        }
                    }

                    @Override
                    public void onCancel() {
                        if (player != null) player.play();
                    }
                });
    }

    private void openSubtitlePicker() {
        if (chrome == null) return;
        int n = serverSubTracks.length();
        String[] labels = new String[n + 1];
        int[] indices = new int[n + 1];
        labels[0] = activity.getString(R.string.player_subtitles_off);
        indices[0] = -1;
        int checked = 0;
        for (int i = 0; i < n; i++) {
            JSONObject t = serverSubTracks.optJSONObject(i);
            labels[i + 1] = t != null ? t.optString("label", activity.getString(R.string.player_subtitle_n, i + 1)) : activity.getString(R.string.player_subtitle_n, i + 1);
            indices[i + 1] = t != null ? t.optInt("index", -1) : -1;
            if (indices[i + 1] == selectedSubIndex) checked = i + 1;
        }
        chrome.showPicker(activity.getString(R.string.player_subtitles_title), activity.getString(R.string.player_subtitles_title), labels, checked,
                new KinoPlayerChrome.PickerCallback() {
                    @Override
                    public void onSelect(int which) {
                        int picked = indices[which];
                        if (picked != selectedSubIndex) {
                            selectedSubIndex = picked;
                            requestTrackReload();
                        } else if (player != null) {
                            player.play();
                        }
                    }

                    @Override
                    public void onCancel() {
                        if (player != null) player.play();
                    }
                });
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

    private void jumpEpisode(String direction) {
        updateSnapshot();
        emit(direction, null);
    }

    // ---------- Small window (picture-in-picture, PictureInPicture.java) ----------

    /** « Réduire », or leaving the app while the film plays: the film goes on in a small window. */
    boolean enterPictureInPicture() {
        if (!open || player == null || !PictureInPicture.supported(activity, tvMode)) return false;
        androidx.media3.common.VideoSize size = player.getVideoSize();
        return PictureInPicture.enter(activity, Math.round(size.width * size.pixelWidthHeightRatio), size.height, player.isPlaying());
    }

    /** Leaving the app while a film plays (not paused) goes to the small window. */
    boolean wantsPictureInPictureOnLeave() {
        return open && player != null && player.isPlaying() && PictureInPicture.supported(activity, tvMode);
    }

    /** Called by the activity when the window becomes small or full again. */
    void onPictureInPictureChanged(boolean inPip) {
        this.inPip = inPip;
        paintCorner();
        PictureInPicture.stop(activity, pipReceiver);
        pipReceiver = null;
        if (inPip && open) {
            pipReceiver = PictureInPicture.listen(activity, () -> {
                if (player == null) return;
                if (player.isPlaying()) player.pause(); else player.play();
            });
        }
    }

    private void refreshPictureInPicture() {
        if (player == null) return;
        androidx.media3.common.VideoSize size = player.getVideoSize();
        PictureInPicture.update(activity, Math.round(size.width * size.pixelWidthHeightRatio), size.height, player.isPlaying());
    }

    void pause() {
        if (player != null) player.pause();
    }

    boolean handleKeyEvent(KeyEvent event) {
        if (!open || player == null || chrome == null) return false;
        int code = event.getKeyCode();
        if (code == KeyEvent.KEYCODE_BACK) return false;
        if (chrome.isSheetOpen()) return false; // Let normal D-pad focus navigate the picker sheet.

        boolean up = event.getAction() == KeyEvent.ACTION_UP;
        if (code == KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE) {
            if (up) {
                if (player.isPlaying()) player.pause(); else player.play();
                chrome.showControls();
            }
            return true;
        }
        if (code == KeyEvent.KEYCODE_MEDIA_PLAY) {
            if (up) { player.play(); chrome.showControls(); }
            return true;
        }
        if (code == KeyEvent.KEYCODE_MEDIA_PAUSE) {
            if (up) { player.pause(); chrome.showControls(); }
            return true;
        }
        if (code == KeyEvent.KEYCODE_MEDIA_FAST_FORWARD) {
            if (up) { player.seekForward(); chrome.showSeekRipple(1); }
            return true;
        }
        if (code == KeyEvent.KEYCODE_MEDIA_REWIND) {
            if (up) { player.seekBack(); chrome.showSeekRipple(-1); }
            return true;
        }
        // When controls are hidden on TV, left/right seek 10 s directly with ripple, OK/up/down wake chrome.
        if (!chrome.isChromeVisible()) {
            if (code == KeyEvent.KEYCODE_DPAD_RIGHT) {
                if (up) { player.seekForward(); chrome.showSeekRipple(1); }
                return true;
            }
            if (code == KeyEvent.KEYCODE_DPAD_LEFT) {
                if (up) { player.seekBack(); chrome.showSeekRipple(-1); }
                return true;
            }
            if (code == KeyEvent.KEYCODE_DPAD_CENTER || code == KeyEvent.KEYCODE_ENTER
                    || code == KeyEvent.KEYCODE_DPAD_UP || code == KeyEvent.KEYCODE_DPAD_DOWN) {
                if (up) {
                    chrome.showControls();
                    chrome.focusPrimaryControl();
                }
                return true;
            }
        } else if (up) {
            chrome.showControls(); // Reset auto-hide timer on any remote interaction.
        }
        return false;
    }

    private void closeFromPlayerCallback(String eventType, JSONObject extra) {
        if (!open) return;
        final int seq = sessionSeq;
        updateSnapshot();
        main.removeCallbacks(progressTick);
        main.removeCallbacks(uiTick);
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
        main.post(() -> listener.onClosed(oldOverlay));
    }

    private View closeInternal(boolean emitClosed) {
        main.removeCallbacks(progressTick);
        main.removeCallbacks(uiTick);
        PictureInPicture.stop(activity, pipReceiver);
        pipReceiver = null;
        boolean wasOpen = open;
        open = false;
        inPip = false;
        corner = null;

        if (player != null) {
            try { updateSnapshot(); } catch (Exception ignored) { /* ignore */ }
            if (emitClosed && wasOpen) emit("closed", null);
        }
        inCorner = false;

        KinoPlayerChrome oldChrome = chrome;
        chrome = null;
        if (oldChrome != null) {
            try { oldChrome.destroy(); } catch (Exception ignored) { /* ignore */ }
        }

        PlayerView pv = playerView;
        playerView = null;
        if (pv != null) {
            try { pv.setPlayer(null); } catch (Exception ignored) { /* ignore */ }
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
            ev.put("mini", inCorner);
        } catch (Exception ignored) { /* ignore */ }
        listener.onEvent(ev);
    }
}
