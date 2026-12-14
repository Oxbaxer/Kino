package app.kino.tv;

import android.app.DownloadManager;
import android.content.Context;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.net.Uri;
import android.util.Base64;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.regex.Pattern;

/**
 * Films kept on the phone to watch without a connection (prototype/downloads-app.js). Android's DownloadManager
 * fetches the film: it goes on with the screen off or the app closed, shows its progress in a notification and
 * retries after a short cut. Files live in the app's own folder (no permission needed, removed with the app):
 * kino-downloads/<film id>/<film id>.mp4, its .vtt subtitles and its poster. The session token travels in a
 * header, never in the address Android keeps in its list.
 */
final class NativeDownloads {
    private static final String FOLDER = "kino-downloads";
    private static final String IDS = "kino-downloads";   // film id -> DownloadManager id
    private static final Pattern ID = Pattern.compile("^[\\w-]{1,64}$");
    private static final Pattern NAME = Pattern.compile("^[\\w.-]{1,120}$");
    private static final int POSTER_MAX_BYTES = 3 * 1024 * 1024;

    private final Context context;
    private final DownloadManager manager;
    private final SharedPreferences ids;

    NativeDownloads(Context context) {
        this.context = context.getApplicationContext();
        this.manager = (DownloadManager) this.context.getSystemService(Context.DOWNLOAD_SERVICE);
        this.ids = this.context.getSharedPreferences(IDS, Context.MODE_PRIVATE);
    }

    boolean available() {
        return manager != null && context.getExternalFilesDir(FOLDER) != null;
    }

    private File dirOf(String id) {
        File base = context.getExternalFilesDir(FOLDER);
        return base == null ? null : new File(base, id);
    }

    private File fileOf(String id, String name) {
        if (!ID.matcher(id == null ? "" : id).matches() || !NAME.matcher(name == null ? "" : name).matches()) return null;
        File dir = dirOf(id);
        return dir == null ? null : new File(dir, name);
    }

    /** Starts the film's download; returns "" or what went wrong, in the phone's language. */
    String start(String id, String url, String token, String title) {
        File target = fileOf(id, id + ".mp4");
        Uri uri = url == null ? null : Uri.parse(url);
        if (target == null || uri == null || !("https".equals(uri.getScheme()) || "http".equals(uri.getScheme()))) {
            return context.getString(R.string.download_cannot);
        }
        if (!available()) return context.getString(R.string.download_no_storage);
        forget(id, false);
        File dir = target.getParentFile();
        if (dir != null && !dir.isDirectory() && !dir.mkdirs()) return context.getString(R.string.download_no_folder);
        try {
            DownloadManager.Request request = new DownloadManager.Request(uri)
                    .setTitle(title == null || title.isEmpty() ? "Kino" : title)
                    .setDescription(context.getString(R.string.download_description))
                    .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                    .setAllowedOverMetered(true)
                    .setDestinationInExternalFilesDir(context, FOLDER, id + "/" + id + ".mp4");
            if (token != null && !token.isEmpty()) request.addRequestHeader("Authorization", "MediaBrowser Token=\"" + token + "\"");
            ids.edit().putLong(id, manager.enqueue(request)).apply();
            return "";
        } catch (RuntimeException e) {
            return context.getString(R.string.download_refused);
        }
    }

    /** A small file (subtitles) written as is. */
    boolean saveText(String id, String name, String text) {
        return write(fileOf(id, name), text == null ? new byte[0] : text.getBytes(StandardCharsets.UTF_8));
    }

    /** A small picture (the poster), sent by the page in base64. */
    boolean saveBase64(String id, String name, String base64) {
        try {
            byte[] bytes = Base64.decode(base64 == null ? "" : base64, Base64.DEFAULT);
            return bytes.length <= POSTER_MAX_BYTES && write(fileOf(id, name), bytes);
        } catch (IllegalArgumentException e) {
            return false;
        }
    }

    private static boolean write(File file, byte[] bytes) {
        if (file == null) return false;
        File dir = file.getParentFile();
        if (dir != null && !dir.isDirectory() && !dir.mkdirs()) return false;
        try (FileOutputStream out = new FileOutputStream(file)) {
            out.write(bytes);
            return true;
        } catch (IOException e) {
            return false;
        }
    }

    /** { state: pending|running|paused|done|failed|none, bytes, total, reason } as JSON. */
    String state(String id) {
        JSONObject out = new JSONObject();
        try {
            long downloadId = ID.matcher(id == null ? "" : id).matches() ? ids.getLong(id, -1) : -1;
            File film = fileOf(id, id + ".mp4");
            if (downloadId < 0 || manager == null) return put(out, "none", 0, 0, 0);
            try (Cursor c = manager.query(new DownloadManager.Query().setFilterById(downloadId))) {
                if (c == null || !c.moveToFirst()) {
                    // Android forgot it (its list was cleared): the file says whether it arrived.
                    return film != null && film.isFile() ? put(out, "done", film.length(), film.length(), 0) : put(out, "none", 0, 0, 0);
                }
                int status = c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
                long bytes = c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR));
                long total = c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES));
                int reason = c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_REASON));
                switch (status) {
                    case DownloadManager.STATUS_PENDING: return put(out, "pending", bytes, total, reason);
                    case DownloadManager.STATUS_RUNNING: return put(out, "running", bytes, total, reason);
                    case DownloadManager.STATUS_PAUSED: return put(out, "paused", bytes, total, reason);
                    case DownloadManager.STATUS_SUCCESSFUL:
                        return put(out, "done", film != null && film.isFile() ? film.length() : bytes, total, 0);
                    default: return put(out, "failed", bytes, total, reason);
                }
            }
        } catch (RuntimeException | JSONException e) {
            return "{\"state\":\"failed\",\"reason\":0}";
        }
    }

    private static String put(JSONObject out, String state, long bytes, long total, int reason) throws JSONException {
        return out.put("state", state).put("bytes", bytes).put("total", total).put("reason", reason).toString();
    }

    /** Stops the download if it runs and removes every file of the film. */
    void remove(String id) {
        if (!ID.matcher(id == null ? "" : id).matches()) return;
        forget(id, true);
    }

    private void forget(String id, boolean files) {
        long downloadId = ids.getLong(id, -1);
        if (downloadId >= 0 && manager != null) {
            try { manager.remove(downloadId); } catch (RuntimeException ignored) { /* already gone */ }
        }
        ids.edit().remove(id).apply();
        if (!files) return;
        File dir = dirOf(id);
        File[] list = dir == null ? null : dir.listFiles();
        if (list != null) {
            for (File f : list) {
                //noinspection ResultOfMethodCallIgnored
                f.delete();
            }
        }
        if (dir != null) {
            //noinspection ResultOfMethodCallIgnored
            dir.delete();
        }
    }

    /** Room left on the phone for films, in bytes (-1 when unknown). */
    long freeBytes() {
        File base = context.getExternalFilesDir(FOLDER);
        return base == null ? -1 : base.getUsableSpace();
    }

    /** The file's address for the player ("" when it is not there). */
    String fileUrl(String id, String name) {
        File file = fileOf(id, name);
        return file != null && file.isFile() ? Uri.fromFile(file).toString() : "";
    }

    /** The poster as a data: address the page can show without a connection ("" when it is not there). */
    String dataUrl(String id, String name) {
        File file = fileOf(id, name);
        if (file == null || !file.isFile() || file.length() > POSTER_MAX_BYTES) return "";
        byte[] bytes = new byte[(int) file.length()];
        try (FileInputStream in = new FileInputStream(file)) {
            int read = 0;
            while (read < bytes.length) {
                int n = in.read(bytes, read, bytes.length - read);
                if (n < 0) break;
                read += n;
            }
        } catch (IOException e) {
            return "";
        }
        return "data:image/jpeg;base64," + Base64.encodeToString(bytes, Base64.NO_WRAP);
    }
}
