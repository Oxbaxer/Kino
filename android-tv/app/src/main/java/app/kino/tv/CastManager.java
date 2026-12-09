package app.kino.tv;

import android.app.Activity;
import android.net.Uri;

import androidx.annotation.NonNull;
import androidx.mediarouter.media.MediaControlIntent;
import androidx.mediarouter.media.MediaRouteSelector;
import androidx.mediarouter.media.MediaRouter;

import com.google.android.gms.cast.CastMediaControlIntent;
import com.google.android.gms.cast.MediaInfo;
import com.google.android.gms.cast.MediaLoadRequestData;
import com.google.android.gms.cast.MediaMetadata;
import com.google.android.gms.cast.framework.CastContext;
import com.google.android.gms.cast.framework.CastSession;
import com.google.android.gms.cast.framework.SessionManager;
import com.google.android.gms.cast.framework.SessionManagerListener;
import com.google.android.gms.cast.framework.media.RemoteMediaClient;
import com.google.android.gms.common.images.WebImage;

import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Native Google Cast ("Cast classique") manager for Android phones/tablets.
 * Discovers Chromecast receivers on the local Wi-Fi via MediaRouter and loads Jellyfin's
 * Chromecast-compatible stream onto the selected device. Gracefully inactive on TVs or devices
 * without Google Play Services.
 */
final class CastManager {

    private final Activity activity;
    private CastContext castContext;
    private MediaRouter mediaRouter;
    private MediaRouteSelector selector;
    private boolean available;
    private JSONObject pendingMedia;

    private final MediaRouter.Callback routerCallback = new MediaRouter.Callback() {};

    private final SessionManagerListener<CastSession> sessionListener = new SessionManagerListener<CastSession>() {
        @Override public void onSessionStarting(@NonNull CastSession s) {}
        @Override public void onSessionStarted(@NonNull CastSession s, @NonNull String id) { loadPending(s); }
        @Override public void onSessionStartFailed(@NonNull CastSession s, int err) { pendingMedia = null; }
        @Override public void onSessionEnding(@NonNull CastSession s) {}
        @Override public void onSessionEnded(@NonNull CastSession s, int err) { pendingMedia = null; }
        @Override public void onSessionResuming(@NonNull CastSession s, @NonNull String id) {}
        @Override public void onSessionResumed(@NonNull CastSession s, boolean wasSuspended) { loadPending(s); }
        @Override public void onSessionResumeFailed(@NonNull CastSession s, int err) { pendingMedia = null; }
        @Override public void onSessionSuspended(@NonNull CastSession s, int reason) {}
    };

    CastManager(Activity activity, boolean tvMode) {
        this.activity = activity;
        if (tvMode) return;
        try {
            castContext = CastContext.getSharedInstance(activity);
            mediaRouter = MediaRouter.getInstance(activity);
            selector = new MediaRouteSelector.Builder()
                    .addControlCategory(CastMediaControlIntent.categoryForCast(
                            CastMediaControlIntent.DEFAULT_MEDIA_RECEIVER_APPLICATION_ID))
                    .build();
            available = true;
        } catch (Throwable ignored) {
            // Device without Google Play Services: Cast classique stays safely off, Cast+ still works.
            available = false;
        }
    }

    boolean isAvailable() {
        return available;
    }

    void onResume() {
        if (!available) return;
        try {
            castContext.getSessionManager().addSessionManagerListener(sessionListener, CastSession.class);
            mediaRouter.addCallback(selector, routerCallback, MediaRouter.CALLBACK_FLAG_PERFORM_ACTIVE_SCAN);
        } catch (Throwable ignored) { /* ignore */ }
    }

    void onPause() {
        if (!available) return;
        try {
            mediaRouter.removeCallback(routerCallback);
            castContext.getSessionManager().removeSessionManagerListener(sessionListener, CastSession.class);
        } catch (Throwable ignored) { /* ignore */ }
    }

    String getDevicesJson() {
        JSONArray arr = new JSONArray();
        if (!available || mediaRouter == null || selector == null) return arr.toString();
        try {
            for (MediaRouter.RouteInfo route : mediaRouter.getRoutes()) {
                if (route.isDefault() || route.isBluetooth()) continue;
                if (!route.matchesSelector(selector)) continue;
                if (route.supportsControlCategory(MediaControlIntent.CATEGORY_LIVE_AUDIO)
                        && !route.supportsControlCategory(CastMediaControlIntent.categoryForCast(
                                CastMediaControlIntent.DEFAULT_MEDIA_RECEIVER_APPLICATION_ID))) continue;
                JSONObject o = new JSONObject();
                o.put("id", route.getId());
                o.put("name", route.getName());
                arr.put(o);
            }
        } catch (Throwable ignored) { /* ignore */ }
        return arr.toString();
    }

    void startCast(JSONObject media) {
        if (!available || mediaRouter == null || castContext == null || media == null) return;
        String routeId = media.optString("routeId", "");
        if (routeId.isEmpty()) return;
        pendingMedia = media;
        try {
            MediaRouter.RouteInfo target = null;
            for (MediaRouter.RouteInfo r : mediaRouter.getRoutes()) {
                if (routeId.equals(r.getId())) { target = r; break; }
            }
            if (target == null) return;
            CastSession current = castContext.getSessionManager().getCurrentCastSession();
            if (current != null && current.isConnected() && target.isSelected()) {
                loadPending(current);
            } else {
                mediaRouter.selectRoute(target);
            }
        } catch (Throwable ignored) { /* ignore */ }
    }

    void control(String command) {
        if (!available || castContext == null) return;
        try {
            SessionManager sm = castContext.getSessionManager();
            CastSession session = sm.getCurrentCastSession();
            if (session == null) return;
            RemoteMediaClient rmc = session.getRemoteMediaClient();
            if ("pause".equalsIgnoreCase(command) && rmc != null) {
                rmc.pause();
            } else if ("play".equalsIgnoreCase(command) && rmc != null) {
                rmc.play();
            } else if ("stop".equalsIgnoreCase(command)) {
                if (rmc != null) rmc.stop();
                sm.endCurrentSession(true);
            }
        } catch (Throwable ignored) { /* ignore */ }
    }

    private void loadPending(CastSession session) {
        JSONObject media = pendingMedia;
        if (media == null || session == null) return;
        RemoteMediaClient rmc = session.getRemoteMediaClient();
        if (rmc == null) return;
        pendingMedia = null;
        try {
            String url = media.optString("url", "");
            if (url.isEmpty()) return;
            String mimeType = media.optString("mimeType", "video/mp4");
            String title = media.optString("title", "Kino");
            String subtitle = media.optString("subtitle", "");
            String image = media.optString("image", "");
            long startMs = Math.max(0L, media.optLong("startMs", 0L));

            MediaMetadata meta = new MediaMetadata(MediaMetadata.MEDIA_TYPE_MOVIE);
            meta.putString(MediaMetadata.KEY_TITLE, title);
            if (!subtitle.isEmpty()) meta.putString(MediaMetadata.KEY_SUBTITLE, subtitle);
            if (!image.isEmpty() && image.startsWith("http")) {
                meta.addImage(new WebImage(Uri.parse(image)));
            }
            MediaInfo info = new MediaInfo.Builder(url)
                    .setStreamType(MediaInfo.STREAM_TYPE_BUFFERED)
                    .setContentType(mimeType)
                    .setMetadata(meta)
                    .build();
            MediaLoadRequestData req = new MediaLoadRequestData.Builder()
                    .setMediaInfo(info)
                    .setAutoplay(true)
                    .setCurrentTime(startMs)
                    .build();
            rmc.load(req);
        } catch (Throwable ignored) { /* ignore */ }
    }
}
