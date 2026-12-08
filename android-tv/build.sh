#!/bin/sh
# Builds the unified Kino app (Android TV / Google TV + Android phones/tablets) inside Docker.
# Run from the repository root (see android-tv/README.md):
#   docker run --rm -v "${PWD}:/repo" -v kino-android-sdk:/sdk -v kino-android-home:/root/.android \
#     -v kino-gradle-cache:/home/gradle/.gradle -w /repo/android-tv gradle:8.10.2-jdk17 sh build.sh
# The SDK, the signing key and Gradle's cache live in Docker volumes and are reused by the next build.
# The signing key must stay the same so Android and Android TV accept in-app updates over the installed app.
set -eu

SDK=/sdk
TOOLS_ZIP=commandlinetools-linux-11076708_latest.zip
export ANDROID_HOME="$SDK"

if [ ! -x "$SDK/cmdline-tools/latest/bin/sdkmanager" ]; then
  echo "Kino: downloading the Android command-line tools (Google)…"
  command -v unzip >/dev/null 2>&1 || { apt-get update -qq && apt-get install -y -qq unzip >/dev/null; }
  mkdir -p "$SDK/cmdline-tools"
  curl -fsSL -o /tmp/tools.zip "https://dl.google.com/android/repository/$TOOLS_ZIP"
  unzip -q /tmp/tools.zip -d /tmp/tools
  rm -rf "$SDK/cmdline-tools/latest"
  mv /tmp/tools/cmdline-tools "$SDK/cmdline-tools/latest"
  rm -rf /tmp/tools /tmp/tools.zip
fi

SDKMANAGER="$SDK/cmdline-tools/latest/bin/sdkmanager"
if [ ! -d "$SDK/platforms/android-35" ] || [ ! -d "$SDK/build-tools/34.0.0" ]; then
  echo "Kino: installing the Android 15 platform and build tools…"
  yes | "$SDKMANAGER" --licenses >/dev/null
  "$SDKMANAGER" "platforms;android-35" "build-tools;34.0.0" "platform-tools" >/dev/null
fi

# Persistent release keystore: kept in /root/.android (Docker volume kino-android-home) or passed via KINO_KEYSTORE.
KEYSTORE="${KINO_KEYSTORE:-/root/.android/kino-release.jks}"
KEYSTORE_PASS="${KINO_KEYSTORE_PASSWORD:-kinokino}"
KEY_ALIAS="${KINO_KEY_ALIAS:-kino}"
if [ ! -f "$KEYSTORE" ]; then
  echo "Kino: creating a persistent release signing key at $KEYSTORE…"
  mkdir -p "$(dirname "$KEYSTORE")"
  keytool -genkeypair -v -keystore "$KEYSTORE" -storepass "$KEYSTORE_PASS" \
    -keypass "$KEYSTORE_PASS" -alias "$KEY_ALIAS" -keyalg RSA -keysize 2048 \
    -validity 10000 -dname "CN=Kino, O=Kino" >/dev/null 2>&1
fi
export KINO_KEYSTORE="$KEYSTORE"
export KINO_KEYSTORE_PASSWORD="$KEYSTORE_PASS"
export KINO_KEY_ALIAS="$KEY_ALIAS"

# Version: read from prototype/version.json when available, else default 2 / 2.0.
if [ -z "${KINO_APP_VERSION_NAME:-}" ] && [ -f ../prototype/version.json ]; then
  KINO_APP_VERSION_NAME=$(sed -n 's/.*"version"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' ../prototype/version.json | head -n 1)
  export KINO_APP_VERSION_NAME
fi
if [ -z "${KINO_APP_VERSION_CODE:-}" ] && [ -n "${KINO_APP_VERSION_NAME:-}" ]; then
  # Turn "2026.12.08.1" into a safe monotonic 32-bit integer: 6120801
  KINO_APP_VERSION_CODE=$(echo "$KINO_APP_VERSION_NAME" | awk -F. '{ printf "%d\n", (($1 - 2020) * 1000000) + ($2 * 10000) + ($3 * 100) + ($4 == "" ? 0 : $4) }')
  export KINO_APP_VERSION_CODE
fi
VERSION_CODE="${KINO_APP_VERSION_CODE:-2}"
VERSION_NAME="${KINO_APP_VERSION_NAME:-2.0}"

echo "Kino: building signed release APK (v$VERSION_NAME, code $VERSION_CODE)…"
gradle --no-daemon -q assembleRelease
cp app/build/outputs/apk/release/app-release.apk kino-tv.apk
if [ -d ../prototype ]; then
  mkdir -p ../prototype/tv
  cp kino-tv.apk ../prototype/tv/kino-tv.apk
  cp kino-tv.apk ../prototype/tv/kino-android.apk
  printf '{"versionCode":%s,"versionName":"%s","apk":"/tv/kino-tv.apk"}\n' "$VERSION_CODE" "$VERSION_NAME" > ../prototype/tv/version.json
  echo "Kino: done → prototype/tv/kino-tv.apk & kino-android.apk (v$VERSION_NAME)"
else
  echo "Kino: done → android-tv/kino-tv.apk (v$VERSION_NAME)"
fi
