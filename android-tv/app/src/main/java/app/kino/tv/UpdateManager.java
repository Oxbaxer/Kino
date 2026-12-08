package app.kino.tv;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.widget.ProgressBar;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import androidx.appcompat.app.AlertDialog;
import androidx.core.content.FileProvider;

import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/**
 * Checks `<server>/tv/version.json` for a newer APK build and installs it in one click through
 * Android's package installer (FileProvider), working identically on Android TV and phones.
 */
final class UpdateManager {

    private static final int TIMEOUT_MS = 10_000;
    private static final int DOWNLOAD_TIMEOUT_MS = 120_000;

    private final Activity activity;
    private final Handler main = new Handler(Looper.getMainLooper());
    private boolean checking;
    private boolean downloading;
    private String pendingApkUrl;

    UpdateManager(Activity activity) {
        this.activity = activity;
    }

    /** If the user just granted "Install unknown apps", resume the pending download automatically. */
    void onResume() {
        if (pendingApkUrl != null && canInstallPackages()) {
            String url = pendingApkUrl;
            pendingApkUrl = null;
            downloadAndInstall(url);
        }
    }

    /**
     * Checks the server for a newer APK.
     * @param serverBase saved server URL (e.g. "http://192.168.1.20:8080")
     * @param manual true when the user explicitly clicked "Vérifier la mise à jour"
     */
    void check(String serverBase, boolean manual) {
        if (serverBase == null || serverBase.isEmpty() || checking || downloading) return;
        checking = true;
        new Thread(() -> {
            try {
                String cleanBase = serverBase.replaceAll("/+$", "");
                JSONObject info = fetchJson(cleanBase + "/tv/version.json");
                int remoteCode = info.optInt("versionCode", 0);
                String remoteName = info.optString("versionName", String.valueOf(remoteCode));
                String apkPath = info.optString("apk", "/tv/kino-tv.apk");
                if (!apkPath.startsWith("/tv/") || apkPath.contains("..")) apkPath = "/tv/kino-tv.apk";
                String apkUrl = cleanBase + apkPath;
                main.post(() -> {
                    checking = false;
                    if (activity.isFinishing() || activity.isDestroyed()) return;
                    if (remoteCode > BuildConfig.VERSION_CODE) {
                        promptUpdate(remoteName, apkUrl);
                    } else {
                        cleanupOldApk();
                        if (manual) {
                            Toast.makeText(activity,
                                    activity.getString(R.string.update_up_to_date, BuildConfig.VERSION_NAME),
                                    Toast.LENGTH_LONG).show();
                        }
                    }
                });
            } catch (Exception e) {
                main.post(() -> {
                    checking = false;
                    if (manual && !activity.isFinishing() && !activity.isDestroyed()) {
                        Toast.makeText(activity, R.string.update_unavailable, Toast.LENGTH_LONG).show();
                    }
                });
            }
        }, "kino-update-check").start();
    }

    private void promptUpdate(String remoteName, String apkUrl) {
        new AlertDialog.Builder(activity)
                .setTitle(R.string.update_title)
                .setMessage(activity.getString(R.string.update_message, remoteName))
                .setPositiveButton(R.string.update_now, (d, w) -> startUpdate(apkUrl))
                .setNegativeButton(R.string.update_later, null)
                .show();
    }

    private boolean canInstallPackages() {
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.O
                || activity.getPackageManager().canRequestPackageInstalls();
    }

    private void startUpdate(String apkUrl) {
        if (!canInstallPackages()) {
            pendingApkUrl = apkUrl;
            new AlertDialog.Builder(activity)
                    .setTitle(R.string.update_permission_title)
                    .setMessage(R.string.update_permission_text)
                    .setPositiveButton(R.string.update_permission_open, (d, w) -> {
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                            Intent intent = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                                    Uri.parse("package:" + activity.getPackageName()));
                            activity.startActivity(intent);
                        }
                    })
                    .setNegativeButton(R.string.update_later, (d, w) -> pendingApkUrl = null)
                    .show();
            return;
        }
        downloadAndInstall(apkUrl);
    }

    private void downloadAndInstall(String apkUrl) {
        if (downloading) return;
        downloading = true;

        LinearLayout box = new LinearLayout(activity);
        box.setOrientation(LinearLayout.VERTICAL);
        int pad = Math.round(24 * activity.getResources().getDisplayMetrics().density);
        box.setPadding(pad, pad, pad, pad);

        TextView label = new TextView(activity);
        label.setText(R.string.update_downloading_indeterminate);
        box.addView(label);

        ProgressBar bar = new ProgressBar(activity, null, android.R.attr.progressBarStyleHorizontal);
        bar.setIndeterminate(true);
        bar.setMax(100);
        box.addView(bar);

        AlertDialog dialog = new AlertDialog.Builder(activity)
                .setTitle(R.string.update_title)
                .setView(box)
                .setCancelable(false)
                .create();
        dialog.show();

        new Thread(() -> {
            HttpURLConnection conn = null;
            try {
                File dir = new File(activity.getCacheDir(), "updates");
                if (!dir.exists()) dir.mkdirs();
                File apkFile = new File(dir, "kino-update.apk");
                File tmpFile = new File(dir, "kino-update.apk.tmp");

                conn = (HttpURLConnection) new URL(apkUrl).openConnection();
                conn.setConnectTimeout(TIMEOUT_MS);
                conn.setReadTimeout(DOWNLOAD_TIMEOUT_MS);
                conn.setInstanceFollowRedirects(true);
                int status = conn.getResponseCode();
                if (status != 200) throw new Exception("HTTP " + status);

                long total = conn.getContentLengthLong();
                try (InputStream in = new BufferedInputStream(conn.getInputStream());
                     FileOutputStream out = new FileOutputStream(tmpFile)) {
                    byte[] buf = new byte[16_384];
                    long done = 0;
                    int lastPct = -1;
                    int n;
                    while ((n = in.read(buf)) != -1) {
                        out.write(buf, 0, n);
                        done += n;
                        if (total > 0) {
                            int pct = (int) Math.min(100, (done * 100) / total);
                            if (pct != lastPct) {
                                lastPct = pct;
                                int shown = pct;
                                main.post(() -> {
                                    bar.setIndeterminate(false);
                                    bar.setProgress(shown);
                                    label.setText(activity.getString(R.string.update_downloading, shown));
                                });
                            }
                        }
                    }
                }
                if (apkFile.exists()) apkFile.delete();
                if (!tmpFile.renameTo(apkFile)) throw new Exception("rename failed");

                main.post(() -> {
                    downloading = false;
                    if (dialog.isShowing()) dialog.dismiss();
                    launchInstaller(apkFile);
                });
            } catch (Exception e) {
                main.post(() -> {
                    downloading = false;
                    if (dialog.isShowing()) dialog.dismiss();
                    if (!activity.isFinishing() && !activity.isDestroyed()) {
                        Toast.makeText(activity, R.string.update_failed, Toast.LENGTH_LONG).show();
                    }
                });
            } finally {
                if (conn != null) conn.disconnect();
            }
        }, "kino-update-download").start();
    }

    private void cleanupOldApk() {
        try {
            File f = new File(new File(activity.getCacheDir(), "updates"), "kino-update.apk");
            if (f.exists()) f.delete();
        } catch (Exception ignored) { /* ignore */ }
    }

    private void launchInstaller(File apkFile) {
        Uri uri = FileProvider.getUriForFile(activity, "app.kino.tv.fileprovider", apkFile);
        Intent intent = new Intent(Intent.ACTION_VIEW);
        intent.setDataAndType(uri, "application/vnd.android.package-archive");
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
        activity.startActivity(intent);
    }

    private static JSONObject fetchJson(String urlString) throws Exception {
        HttpURLConnection conn = (HttpURLConnection) new URL(urlString).openConnection();
        try {
            conn.setConnectTimeout(TIMEOUT_MS);
            conn.setReadTimeout(TIMEOUT_MS);
            conn.setRequestProperty("Cache-Control", "no-cache");
            if (conn.getResponseCode() != 200) throw new Exception("HTTP " + conn.getResponseCode());
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            try (InputStream in = conn.getInputStream()) {
                byte[] buf = new byte[4096];
                int n;
                while ((n = in.read(buf)) != -1) out.write(buf, 0, n);
            }
            return new JSONObject(out.toString(StandardCharsets.UTF_8.name()));
        } finally {
            conn.disconnect();
        }
    }
}
