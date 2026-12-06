# Kino for Android TV / Google TV

A small native shell (`app/src/main/java/app/kino/tv/MainActivity.java`) around the Kino web interface,
so Kino has an icon on the TV's home screen and is driven entirely with the remote.

- **First launch:** asks for the server address (the one used in a browser, e.g. `192.168.1.20:8080` or the
  https address), stored in SharedPreferences `kino` › `server_url`. Shown again when the server cannot be
  reached, and with the remote's **Menu** / **Settings** button.
- **The interface:** a full-screen WebView on `<address>/`. The user agent ends with ` KinoTV/1.0`, which the
  interface reads to draw bigger focus rings and hide the cast button (`prototype/spatial-nav.js`,
  `prototype/player-cast.js`).
- **Remote:** arrows move focus spatially (`prototype/spatial-nav.js`, also active in every browser), OK
  activates, media keys reach the player. **Back** calls `KinoSpatial.back()`: it closes what is open or goes back
  a page, and on a first page (home, sign-in, profiles) the app finishes.
- Cleartext http is allowed (home servers on `http://192.168.x.x:8080`). No dependencies beyond the Android SDK.

## Build

Everything runs in Docker (official `gradle:8.10.2-jdk17` image; the Android command-line tools come from
`dl.google.com`, and `build.sh` accepts the Android SDK licence). From the repository root:

```powershell
docker run --rm -v "${PWD}:/repo" -v kino-android-sdk:/sdk -v kino-android-home:/root/.android -v kino-gradle-cache:/home/gradle/.gradle -w /repo/android-tv gradle:8.10.2-jdk17 sh build.sh
```

The APK is written to `android-tv/kino-tv.apk` and copied to `prototype/tv/kino-tv.apk`, so kino-web serves it
at `http://<server>:8080/tv/kino-tv.apk` for the TV's **Downloader** app (both paths are git-ignored).

It is a debug-signed build. The key lives in the `kino-android-home` volume: keep that volume, or the TV refuses
the next version over the installed one (uninstall first in that case). To remove the build tools:
`docker volume rm kino-android-sdk kino-android-home kino-gradle-cache` and `docker image rm gradle:8.10.2-jdk17`.

The pictures come from Kino's logos in the repository's `art/` folder: the home-screen banner
(`res/drawable-xhdpi/banner.png` 320×180, `drawable-xxxhdpi` 640×360) from `art/logo-kino.jpg` on its own
background (#2a0b10), the launcher icons (`res/mipmap-*`) and the web app's icons (`prototype/icons/`) from
`art/logo-k.png` on #260a0d.
