package app.kino.tv;

import android.app.Activity;
import android.app.PendingIntent;
import android.app.PictureInPictureParams;
import android.app.RemoteAction;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.graphics.drawable.Icon;
import android.os.Build;
import android.util.Rational;

import androidx.core.content.ContextCompat;

import java.util.Collections;

/**
 * « Réduire »: the film goes on in a small window over other apps (Android 8+, phones and tablets; never on a TV).
 * The window shows one play / pause button (a RemoteAction sent back to the app as a private broadcast). Used by
 * KinoPlayerChrome (the button), NativePlayerController (entering, the button's state) and MainActivity (leaving the
 * app while a film plays enters the small window too; the player's controls hide while it is small).
 */
final class PictureInPicture {
    private static final String ACTION_TOGGLE = "app.kino.tv.PIP_TOGGLE";
    // Android refuses ratios outside 1:2.39 … 2.39:1.
    private static final double MAX_RATIO = 2.39;

    private PictureInPicture() {}

    static boolean supported(Context context, boolean tvMode) {
        return !tvMode
                && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                && context.getPackageManager().hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE);
    }

    /** The window's shape follows the film (16:9 when not known yet), kept inside what Android accepts. */
    static Rational ratio(int width, int height) {
        if (width <= 0 || height <= 0) return new Rational(16, 9);
        double r = (double) width / height;
        if (r > MAX_RATIO) return new Rational(239, 100);
        if (r < 1 / MAX_RATIO) return new Rational(100, 239);
        return new Rational(width, height);
    }

    /** Enters the small window; returns false when Android refuses (setting turned off for Kino, for instance). */
    static boolean enter(Activity activity, int width, int height, boolean playing) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return false;
        try {
            return activity.enterPictureInPictureMode(params(activity, width, height, playing));
        } catch (IllegalStateException | IllegalArgumentException e) {
            return false;
        }
    }

    /** Refreshes the shape and the play / pause button while the window is small. */
    static void update(Activity activity, int width, int height, boolean playing) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || !activity.isInPictureInPictureMode()) return;
        try {
            activity.setPictureInPictureParams(params(activity, width, height, playing));
        } catch (IllegalStateException | IllegalArgumentException ignored) {
            // The window is closing: nothing to refresh.
        }
    }

    private static PictureInPictureParams params(Activity activity, int width, int height, boolean playing) {
        Intent intent = new Intent(ACTION_TOGGLE).setPackage(activity.getPackageName());
        PendingIntent pending = PendingIntent.getBroadcast(activity, 0, intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        String label = activity.getString(playing ? R.string.player_pip_pause : R.string.player_pip_play);
        Icon icon = Icon.createWithResource(activity, playing ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play);
        RemoteAction toggle = new RemoteAction(icon, label, label, pending);
        return new PictureInPictureParams.Builder()
                .setAspectRatio(ratio(width, height))
                .setActions(Collections.singletonList(toggle))
                .build();
    }

    /** Listens to the small window's play / pause button; returns the receiver to give back to {@link #stop}. */
    static BroadcastReceiver listen(Context context, Runnable onToggle) {
        BroadcastReceiver receiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context c, Intent intent) {
                if (ACTION_TOGGLE.equals(intent.getAction())) onToggle.run();
            }
        };
        ContextCompat.registerReceiver(context, receiver, new IntentFilter(ACTION_TOGGLE), ContextCompat.RECEIVER_NOT_EXPORTED);
        return receiver;
    }

    static void stop(Context context, BroadcastReceiver receiver) {
        if (receiver == null) return;
        try {
            context.unregisterReceiver(receiver);
        } catch (IllegalArgumentException ignored) {
            // Already gone.
        }
    }
}
