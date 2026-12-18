# Roadmap

Phases are ordered by priority. Each phase must leave Kino usable. The golden rule stays: Kino must remain usable
and intuitive for the greatest number.

Last reviewed: 2026-12-14 (v2026.12.14.2). What exists today in detail: [FONCTIONNALITES.md](FONCTIONNALITES.md)
and [TECHNICAL.md](TECHNICAL.md).

## Next

Not done yet, most useful first.

- Nothing planned: see « Later ».

## Later

- **Blu-ray collection playback** (set aside by the owner on 2026-12-15), once a first disc is ripped (MakeMKV): a short guide to rip and name the
  files, Dolby Vision profile 7 of 4K discs (not played as is by a Chromecast), very large files, ISO / BDMV
  folders if used. Done: audio the TV or amplifier accepts over HDMI (Atmos, TrueHD, DTS-HD, 7.1) is sent
  untouched by the Android / TV app (v2026.12.14.3).
- LG webOS and Samsung Tizen TVs, Apple platforms (iPhone, iPad, Apple TV).

## Done

- **English everywhere** (v2026.12.15): Administration translated too (v2026.12.14.7 for the rest).

### Foundations

- [x] Main repository and license. The stack runs the upstream Jellyfin server, pinned by Kino, with Kino's
      features beside it (see [DECISIONS.md](DECISIONS.md) 006); every Jellyfin app keeps working.
- [x] One-command Docker setup: server, Kino web client served by nginx, NVIDIA transcoding, small Node services
      (`docker/`, `services/`).
- [x] Releases: every version bump is tagged and published by GitHub Actions, with the Android APK.
- [x] Tests on every change: GitHub Actions runs `node --test prototype/tests/ services/` on every push and pull
      request (`.github/workflows/tests.yml`).
- [x] One-click updates of Kino, of all programs, or of one program at a time with rollback (Administration ›
      Mise à jour, Programmes); a newer version is checked every 12 h.
- [x] Guided first setup, keys set from Kino, server health, backups, cleanup of abandoned conversions.

### Kino Web

- [x] Sign-in, profiles and avatars; home screen, library (shelf and grid, quick filters, sorting), film and series
      pages, web player (quality, tracks, subtitles style and position, chapters, shortcuts).
- [x] Four cinema themes, light mode for modest devices, installable app, remote-control navigation, screensaver.

### Cinephile interface

- [x] Editions and versions of one film (4K / 1080p, Director's Cut, extended…): one title, the version chosen on
      the film page before playing, remembered per device (`versions.js`); how to name the files in README.md.
- [x] Director and actor pages with filmographies (owned and missing films), sagas, map of links between films.
- [x] Filters by decade, country, genre and format; search; ratings (IMDb, Rotten Tomatoes…); journal; « Ce soir ».

### Sharing

- [x] Profiles with presets (Invité…), parental controls, maximum playback quality set by the owner.
- [x] Easy and secure remote access (HTTPS with Caddy and DuckDNS).
- [x] Invitations: a link the owner sends; the person picks their own name and password and gets the limits chosen
      (once, for 7 days, never an administrator).
- [x] Watch together; Cast (Google Cast) and Cast+ (to the Kino TV app).
- [x] Wishes and download requests with approval, automatic downloads through a VPN, categories, download sources
      and downloads managed from Kino.

### Android / Google TV

- [x] One app for phones, tablets and Android TV / Google TV, with a native ExoPlayer player in Kino's style,
      Cast+ receiver and one-click self-update.
- [x] Offline downloads in the Android app: Android's download service fetches the film (screen off, app closed),
      the app's player reads it.
