#!/bin/sh
# Builds the Kino TV app inside Docker, so nothing has to be installed on the computer.
# Run from the repository root (see android-tv/README.md):
#   docker run --rm -v "${PWD}:/repo" -v kino-android-sdk:/sdk -v kino-android-home:/root/.android \
#     -v kino-gradle-cache:/home/gradle/.gradle -w /repo/android-tv gradle:8.10.2-jdk17 sh build.sh
# The SDK, the signing key and Gradle's cache live in Docker volumes and are reused by the next build.
# The signing key must stay the same for the TV to accept an update over the installed app.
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
# The build tools are the version the Android Gradle plugin asks for (8.7: 34.0.0).
if [ ! -d "$SDK/platforms/android-35" ] || [ ! -d "$SDK/build-tools/34.0.0" ]; then
  echo "Kino: installing the Android 15 platform and build tools…"
  yes | "$SDKMANAGER" --licenses >/dev/null
  "$SDKMANAGER" "platforms;android-35" "build-tools;34.0.0" "platform-tools" >/dev/null
fi

echo "Kino: building the app…"
gradle --no-daemon -q assembleDebug
cp app/build/outputs/apk/debug/app-debug.apk kino-tv.apk
# Served by kino-web at http://<server>:8080/tv/kino-tv.apk, for the TV's Downloader app.
if [ -d ../prototype ]; then
  mkdir -p ../prototype/tv
  cp kino-tv.apk ../prototype/tv/kino-tv.apk
  echo "Kino: done → android-tv/kino-tv.apk, offered at http://<server>:8080/tv/kino-tv.apk"
else
  echo "Kino: done → android-tv/kino-tv.apk"
fi
