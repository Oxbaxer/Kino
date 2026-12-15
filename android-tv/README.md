# Kino for Android and Android TV / Google TV

One unified native app (`app/src/main/java/app/kino/tv/`) for **Android TV / Google TV** and **Android phones & tablets**:

- **Same Kino interface, always up to date:** hosts the web interface served by your Kino server inside a WebView locked to your server's origin. Adapts automatically to TV (landscape, D-pad remote, `KinoTV/1.0`) or phone/tablet (portrait/landscape, touch UI, `KinoAndroid/1.0`).
- **Native Media3 ExoPlayer with Kino Cinema Chrome (`NativePlayerController.java`, `KinoPlayerChrome.java`):** hardware-decoded playback of MKV, MP4, HEVC, AV1, VP9, AC-3, E-AC-3 (and, over HDMI passthrough when the TV or amplifier accepts them, Dolby Atmos, TrueHD, DTS and DTS-HD, see `DeviceCapabilities.passthrough`) and embedded/external SRT/ASS/PGS/WebVTT subtitles (with automatic HLS fallback if needed), Kino's custom dark-room overlay, chapter navigation, live subtitle style/position synced with `KinoSubtitleStyle` (with safe-area insets and exact forced vs full track selection), and seamless 24p frame-rate matching on Android 11+ TVs. Progress, resume points, watched status, next episode and the viewing journal stay 100% in sync with Kino.
- **Corner window and small window (phones and tablets, never on TV):** « Réduire » puts the player in a corner of the app (`CornerWindow.java`, placed by `MainActivity.applyPlayerLayout`) while the WebView underneath is browsed; a tap brings it back full size. Leaving the app while a film plays (`PictureInPicture.java`, Android 8+) keeps the film in a small window over other apps, with a play / pause button (private broadcast). The player's controls hide while it is small; closing the window pauses the film. Never on TV.
- **Unified Cast (`CastManager.java` + `cast-plus.js`):** supports both **Cast+** (direct original-quality 4K/HDR/MKV playback on Kino TV with remote control) and **classic Google Cast** (Chromecast on the local Wi-Fi network).
- **Films kept offline (`NativeDownloads.java` + `prototype/downloads-app.js`, phones and tablets):** « Télécharger » hands the film to Android's `DownloadManager` (goes on with the screen off or the app closed, progress in a notification; the session token travels in a header, not in the address). Files live in the app's own folder (`getExternalFilesDir("kino-downloads")/<id>/`, no permission, removed with the app); the page fetches subtitles and the poster and hands them over. Kept films play in ExoPlayer from `file://` (`DefaultDataSource`). The served transcode has no length, so a download cut by the network cannot resume: it fails and « Réessayer » starts it again.
- **One-click self-update (`UpdateManager.java`):** on startup (or from Réglages › Application Android & TV › « Vérifier la mise à jour »), checks `<server>/tv/version.json`. When a newer APK is published on the server (automatically fetched by `kino-updater` on « Mettre à jour maintenant », or built locally with `build.sh`), prompts « Mettre à jour », downloads it and launches Android's installer directly.

## Build (Docker, signed release APK)

From the repository root:

```powershell
docker run --rm -v "${PWD}:/repo" -v kino-android-sdk:/sdk -v kino-android-home:/root/.android -v kino-gradle-cache:/home/gradle/.gradle -w /repo/android-tv gradle:8.10.2-jdk17 sh build.sh
```

The signed release APK is written to `prototype/tv/kino-tv.apk` (and `kino-android.apk`) alongside `prototype/tv/version.json`, served by `kino-web` at `/tv/kino-tv.apk` and `/tv/version.json`.

A persistent release signing key is generated once inside the `kino-android-home` Docker volume (`/root/.android/kino-release.jks`). Keep that volume (or back up the keystore / add it to GitHub Actions secrets `KINO_ANDROID_KEYSTORE_B64`) so Android accepts every future update in place without uninstalling.
