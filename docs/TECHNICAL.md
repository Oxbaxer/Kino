# Kino technical guide

For developers, system administrators and curious users who want to know how Kino is built, how its parts talk to
each other, and how to run, extend or audit it. The French [README](../README.md) is the step-by-step install guide
for everyone else; [FONCTIONNALITES.md](FONCTIONNALITES.md) lists what Kino does.

- [1. Overview](#1-overview)
- [2. Containers and network](#2-containers-and-network)
- [3. The web client](#3-the-web-client)
- [4. Kino's services](#4-kinos-services)
- [5. Where data lives](#5-where-data-lives)
- [6. Security model](#6-security-model)
- [7. Playback](#7-playback)
- [8. Requests and downloads](#8-requests-and-downloads)
- [9. Updates, versions and releases](#9-updates-versions-and-releases)
- [10. Remote access](#10-remote-access)
- [11. Android TV app](#11-android-tv-app)
- [12. Development](#12-development)
- [13. Design documents](#13-design-documents)

## 1. Overview

Kino is a home cinema built on [Jellyfin](https://jellyfin.org). It is three things:

1. **The server**: the upstream Jellyfin image, pinned to a release (`KINO_SERVER_VERSION`). It owns the library,
   the users, playback, transcoding (FFmpeg), backups and the API. Kino never modifies it: its own features run
   beside it ([DECISIONS.md](DECISIONS.md) 006). Every Jellyfin app keeps working.
2. **The web client** (`prototype/`): a new interface written from scratch in plain HTML, CSS and JavaScript, with
   no framework and no build step, served by nginx straight from the repository.
3. **Small Kino services** (`services/`): zero-dependency Node.js 24 programs for what the server does not do
   (ratings, keys, automatic backups, cleanup, download requests, one-click updates). Each one runs in the stock
   `node:24-alpine` image with its code bind-mounted read-only, so a `git pull` and a restart update it.

```
                          browser / PWA / Android TV app
                                       │ :8080 (home)   https://<name>.duckdns.org (outside, optional)
                                       ▼
                    ┌─────────────── kino-web (nginx) ───────────────┐   kino-caddy (HTTPS, optional)
                    │ /             prototype/ (the client)          │◀── kino-duckdns (dynamic DNS)
                    │ /server/      kino:8096 (Jellyfin API, video)  │
                    │ /ratings/     ratings.json (kino-ratings)      │
                    │ /keys-api/    kino-keys:8091                   │
                    │ /backup-api/  kino-backup:8092                 │
                    │ /cleanup-api/ kino-cleanup:8093                │
                    │ /update-api/  kino-updater:8094                │
                    │ /requests-api/ kino-requests:8090 (optional)   │
                    └────────────────────────────────────────────────┘
   kino-requests ──▶ TMDb · Radarr · Sonarr ──▶ Prowlarr ──▶ qBittorrent ── gluetun (WireGuard VPN)
```

## 2. Containers and network

All containers belong to one Compose project (`name: kino`). Files in `docker/`, combined through `COMPOSE_FILE`
in `docker/.env`:

| File | Containers | Purpose |
|---|---|---|
| `compose.yaml` | `kino`, `kino-web`, `kino-ratings`, `kino-keys`, `kino-backup`, `kino-cleanup`, `kino-updater` | The base install |
| `compose.nvidia.yaml` | (adds the GPU to `kino`) | NVENC / NVDEC transcoding and HDR tone mapping |
| `compose.downloads.yaml` | `kino-vpn` (gluetun), `kino-qbittorrent`, `kino-prowlarr`, `kino-radarr`, `kino-sonarr`, `kino-requests` | Requests and automatic downloads |
| `compose.remote.yaml` | `kino-caddy`, `kino-duckdns` | HTTPS access from outside |

- **Published ports**: `KINO_PORT` (8096, the server for Jellyfin apps), `KINO_WEB_PORT` (8080, the interface),
  80/443 with remote access. Kino's own services publish nothing: they are only reached through `kino-web`.
- **Volumes**: Docker named volumes for every state (`kino-config`, `kino-cache`, `kino-keys`, `kino-backup`,
  `kino-ratings`, `kino-requests`, and one per download program). SQLite lives in a named volume on every OS.
- **Media**: `KINO_MEDIA` is mounted read-only in the server. Only Radarr, Sonarr and qBittorrent write to it
  (`Telechargements`, `Film`, `serie`, category folders), when the downloads module is installed.
- **Nginx** (`docker/kino-web.conf`) resolves each upstream at request time (`resolver 127.0.0.11`), so the
  interface starts even when an optional service is missing; a missing service answers 502 and the page says so.
- **Settings** live in `docker/.env` (never committed; see `docker/.env.example`). Keys can also be saved from the
  interface (section 4, `kino-keys`), in which case `.env` is not needed for them.

More operational detail: [docker/README.md](../docker/README.md).

## 3. The web client

`prototype/` is the whole client: `index.html` loads every script in order, each one an IIFE that publishes one
global (`window.KinoStore`, `window.KinoServer`, `window.KinoPlayback`…). There is no bundler, transpiler or
package manager; any static server can host it.

| Area | Files |
|---|---|
| Shell, router, state | `app.js` (hash router `#/…`), `store.js` (state, preferences, themes), `ui.js` (top bar, search, overlays) |
| Server access | `jellyfin.js` (sign-in, library, item mapping), `playback.js` (PlaybackInfo, device profiles, reports) |
| Pages | `pages*.js`: home and shelves (`shelf.js`, a 3D shelf of spines), library, film, series, person, sagas, map of links, « Ce soir », journal, requests, downloads |
| Player | `player.js` (controller), `player-view.js` (markup), `player-input.js` (keyboard, remote, touch), `player-tracks.js` (audio, subtitles, quality), `player-cast.js` and `player-mini.js` (Google Cast), `together.js` (SyncPlay) |
| Offline | `downloads.js`, `download-worker.js` (writes to the Origin Private File System), `downloads-app.js` (inside the Android app: Android's download service, `NativeDownloads.java`), `sw.js` (service worker), `offline.html` |
| TV | `spatial-nav.js` (D-pad focus), `light-mode.js` (lighter rendering), `screensaver.js` |
| Admin | `admin/*.js`: one file per section, registered with `KinoAdmin.register({ id, group, label, order, render })`, built with the UI kit in `admin/admin-ui.js` ([admin-contract.md](design/admin-contract.md)) |
| Owner switches | `features.js`: features on or off for everyone, and server-wide options |

Conventions:

- **Pure parts are testable without a browser**: each module that holds logic exposes its pure functions on its
  global, and `prototype/tests/*.test.mjs` imports the file under Node with a minimal `window`.
- **Text**: the interface is written in French (informal « tu ») and translated into English: `i18n.js` (`KinoI18n`,
  `t('French sentence {value}', vars)`, `n(count, singular, plural)`, `locale`) and one dictionary per area in
  `i18n/en-*.js`; the French sentence is the key, so an untranslated sentence shows in French. The language follows the
  device or the choice in Settings (`localStorage kino.lang`); the Android app follows the phone (`res/values-en`).
  `tests/i18n.test.mjs` fails when a sentence marked `t()` / `n()` has no English, and when one French sentence has two different
  English versions. A key may end with a context (`'Lecture|réglages'`): French shows the word alone, English can differ.
  Administration is translated too (`i18n/en-admin-*.js`); its menu groups stay French identifiers, shown through
  `admin.js groupLabel`. Messages from the services and from Radarr / Sonarr are not translated.
  Code, comments and technical docs are English.
- **Themes**: four looks (`themes/palais.css`, `console.css`, `cabine.css`, `programme.css`), switched by a class on
  `<html>`, plus a light mode for weak devices.
- **Accessibility**: keyboard and remote first (every control focusable, visible focus, `aria-*` on custom
  controls), reduced motion respected, lists behind every drawing (map of links).

## 4. Kino's services

Each service is one folder with `server.mjs` (HTTP), `lib.mjs` (pure, tested) and `*.test.mjs`. They answer JSON
in an envelope: `{ "ok": true, "data": … }` or `{ "ok": false, "error": "French sentence" }`.

| Service | Port | Routes (behind `kino-web`) | What it does |
|---|---|---|---|
| `kino-ratings` (`services/ratings`) | none | writes `ratings.json`, served at `/ratings/` | Collects IMDb and Rotten Tomatoes ratings from OMDb and MDBList in rotation (daily budgets, 30-day refresh) |
| `kino-keys` (`services/keys`) | 8091 | `/keys-api/` | Saves, tests and creates the services' keys from the interface; never sends a key back. Also holds the shared admin gate (`auth.mjs`) |
| `kino-backup` (`services/backup`) | 8092 | `/backup-api/` | Asks the server for a backup every day, week or month at night and keeps only the newest ones it made |
| `kino-cleanup` (`services/cleanup`) | 8093 | `/cleanup-api/` | Removes abandoned transcoding segments after 2 hours idle; reports the folder's size |
| `kino-updater` (`services/updater`) | 8094 | `/update-api/` | One-click update, older versions, program updates (section 9) |
| `kino-requests` (`services/requests`) | 8090 | `/requests-api/` | Requests, approval, sources, downloads, quality, categories (section 8) |

## 5. Where data lives

| Data | Where |
|---|---|
| Library, users, watch state, server settings | Jellyfin's database and config, volume `kino-config` |
| Viewing journal, old wishlist | Per user, in the server's display preferences (`kino-journal`, `kino-wishlist`, client `kino`), so they follow the user on every device |
| Owner switches and server-wide Kino options | A comment at the end of the server's custom CSS (`/* kino-features:{…} */`, branding configuration): readable by every signed-in user, written by an administrator, no extra service |
| Ratings | `ratings.json` in volume `kino-ratings` |
| Keys saved from the interface | Volume `kino-keys` (they win over `.env`) |
| Invitations | `invites.json` in volume `kino-keys` (used or expired ones forgotten after 30 days) |
| Requests, request settings, categories | JSON files in volume `kino-requests` |
| Automatic backup schedule | Volume `kino-backup`; the backups themselves are the server's own (`/config/data/backups`) |
| Device-only preferences | `localStorage` (player choices, theme, light mode, screensaver, offline list) |
| Films kept offline | The browser's Origin Private File System, folder `kino-downloads`; in the Android app, the app's own folder `kino-downloads/<id>/` |

## 6. Security model

- **Identity comes from the server.** The browser signs in to Jellyfin and holds its access token. Kino's services
  receive that token in `X-Kino-Token` and ask the server who it belongs to (`GET /Users/Me`); administrator-only
  routes check `Policy.IsAdministrator` (`services/keys/auth.mjs createAdminGate`: unknown tokens rate-limited per
  address, known users cached 30 s).
- **Invitations** (`services/keys/invites.mjs`, `accounts.mjs`): an administrator creates a link holding a
  192-bit random code; `GET` / `POST /keys-api/invitation/:code` are the only public routes of a Kino service
  (10 calls a minute per address). Using a link creates the account with the server key, then applies the policy
  the administrator chose, filtered to a whitelist of fields: never `IsAdministrator`, deletion or the sign-in
  provider. If the policy cannot be applied the new account is deleted. One use per link (uses are serialised),
  valid 7 days, at most 20 open.
- **Secrets never reach the browser.** API keys live in `.env` or the `kino-keys` volume and are read by the
  services that need them; the interface only learns where a key comes from and whether it works. Radarr, Sonarr
  and Prowlarr keys are read from their own config files. Logs record a status or an error code, never a body that
  may repeat a key.
- **Input is validated at each boundary**: identifiers by strict patterns, bodies size-limited, values whitelisted;
  Servarr and qBittorrent actions only touch Kino's own downloads (categories `radarr` / `sonarr`).
- **Downloads go through the VPN only**: qBittorrent shares gluetun's network namespace; without the tunnel it has
  no network at all. Radarr, Sonarr and Prowlarr accept only Kino's host names (`*__SERVER__ALLOWEDHOSTS`).
- **The updater holds the Docker socket**, which is root-equivalent. It publishes no port, is admin-only, takes no
  command from the page (only « latest », a published version tag, or « programs ») and starts one fixed script in a
  short-lived container. See section 9.
- **Remote access** goes through Caddy (HTTPS, HSTS), and the server is told which visitors are outside so the
  outside bit-rate limits apply (section 10).
- **Nothing is sent to third parties** beyond what each feature needs: TMDb (search), OMDb / MDBList (ratings),
  GitHub (version check, at most every 6 hours, and updates), DuckDNS (remote access), jsDelivr (hls.js, only in
  browsers that cannot play HLS themselves).

## 7. Playback

- `playback.js` posts a **device profile** built from what the browser decodes (`MediaSource.isTypeSupported`:
  HEVC, AV1, VP9, AC-3, E-AC-3, HDR display). The server answers with direct play (MP4 / WebM the browser reads),
  or an HLS stream (fMP4 with HEVC when supported, else MPEG-TS with H.264), played natively or through `hls.js`
  (pinned version, Subresource Integrity).
- **Versions of one film** (`versions.js`): files side by side in the film's folder (« Titre (Année) - 4K.mkv »)
  are one item with several `MediaSources`. The film page reads them (`/Items/{id}?Fields=MediaSources`), labels
  them (usual edition names in French, else the picture) and keeps the choice per device (`localStorage`
  `kino.versions`). `getPlaybackInfo` asks for that `MediaSourceId` unless the caller names one; a version the server
  no longer has is forgotten and the default plays.
- **Android / TV app** (`nativeProfile`): the app reports the decoders of the box (`DeviceCapabilities.java`) and,
  at each playback, what the TV or amplifier accepts untouched over HDMI (`passthrough`, Media3 `AudioCapabilities`:
  AC-3, E-AC-3 / Atmos, TrueHD, DTS, DTS-HD, channel count). Those codecs are direct-played and ExoPlayer sends them
  as they are; others are converted to AC-3 / E-AC-3 up to the accepted channel count (8 at most), else AAC. When
  only plain DTS is accepted, a `VideoAudio` condition keeps DTS-HD / DTS:X tracks for conversion. The « no sound »
  rescue (`native-aac`) still falls back to AAC stereo.
- **Quality**: « Auto » asks for no limit (the original picture at home; the server's outside limit away); fixed
  choices send `MaxStreamingBitrate` (10, 4, 1.5 Mbit/s). The owner's « Qualité maximale de lecture »
  (`features.js` option `playMaxQuality`) adds a `Width` condition to every video codec profile, so the server
  scales wider films down. The menu shows what Auto gives for each film (« Auto · 4K »).
- **Transcoding**: hardware (NVENC with `compose.nvidia.yaml`), HDR and Dolby Vision tone mapping for SDR screens,
  throttling, segment deletion; new servers keep about one minute ahead and one behind (~80 MB per viewer), and
  `kino-cleanup` removes what a sleeping device left behind.
- **Subtitles**: text subtitles are converted to WebVTT and drawn by the browser (style set per device); image
  subtitles (PGS, VobSub) are burned in by the server only when chosen.
- **Progress** is reported to the server (start, every few seconds, stop), so resume points and « watched » stay in
  sync with every Jellyfin app.
- **Google Cast** uses the Default Media Receiver with an H.264 / AAC profile; **watching together** uses Jellyfin
  SyncPlay over the server's WebSocket.

## 8. Requests and downloads

Optional module (`compose.downloads.yaml`), designed in [requests-contract.md](design/requests-contract.md).

1. A user searches outside the library (TMDb), or browses « Catalogues » (`#/wishlist`, the first tab of Souhaits; « Mes demandes » is `#/wishlist/demandes`) (`GET /discover?list=` with a
   fixed set of lists, `lib.mjs discoverQuery`; « Animés » = Japanese animated series, `list=anime`, one page of ~20 a call up to `DISCOVER_MAX_PAGES` = 15, each page
   kept 6 h in memory; `GET /discover/genres`; `list=platform` with a platform key from the fixed `lib.mjs PLATFORMS`
   (TMDb watch providers, French catalogue, American for Hulu and Peacock), `GET /discover/platforms` (tiles: name, TMDb logo, size of the catalogue, kept 6 h); page `#/wishlist/explorer/<key>` (`sort` popular|newest|oldest|rated, `genre`); a row asks for its next page within a screen of its end), and asks for a title;
   an administrator approves it.
2. `kino-requests` adds the title to Radarr (films) or Sonarr (series) in the right category folder, unmonitored,
   lists the releases, ranks them (wanted resolution, French or MULTI audio, seeders, size; `sources.mjs`) and grabs
   the approved one. Quality profiles follow the owner's choice (720p, 1080p, or « 4K, sinon 1080p »).
3. qBittorrent downloads through the VPN into `Telechargements`; Radarr / Sonarr hardlink the file into the library
   (one copy on disk) and notify the server, which refreshes the library. The server can still miss a title (seen with
   the first series filed in a category folder that was empty when it started): for two days after a request becomes
   available, the service checks the server shows it (TMDb, IMDb or TVDB id) and otherwise asks a full library scan,
   at most once per library every 30 min (`library.mjs`).
4. The service follows each request (every 30 s) and publishes news (« Nouveau » banner, menu badges).
5. Finished files keep seeding for the time the owner chose (`seedingDays`, qBittorrent's seeding limit).

A series whose requested seasons are already all on disk (Sonarr's episode file counts, `lib.mjs allOnDisk`) is not
searched: `GET /requests/:id/sources` answers `allOnDisk` (unless `force=1`, « Retélécharger quand même ») and the
administrator closes it with `POST /requests/:id/close` (available, nothing grabbed; Sonarr is checked again). On
the user side, a finished series (TMDb not in production) whose library holds every episode TMDb counts
(`series.js hasAllEpisodes`) shows « Tu as déjà tous les épisodes » instead of « Demander d'autres épisodes ».

At each start, `link.mjs` wires everything together idempotently: download client, Prowlarr applications (full
sync), library folders, server notifications, quality profiles, seeding limit. Download sources (Prowlarr indexers)
are managed from Administration › Sources (`indexers.mjs`); downloads from Administration › Téléchargements
(`downloads.mjs`, pause, resume, remove, sharing statistics).

## 9. Updates, versions and releases

- **Version**: `prototype/version.json` (`YYYY.MM.DD[.N]`, newest first, French notes). The update page compares it
  with the copy on GitHub's `main`.
- **Releases**: on every push to `main` that changes the version, `.github/workflows/release.yml` tags the commit
  `v<version>` and publishes a GitHub release with its notes.
- **One-click update** (`services/updater`): `POST /update` starts a container `kino-update-run` (image
  `docker:cli`) with the Kino folder and the Docker socket mounted. Its script:
  1. gets the new files: `git fetch` + fast-forward on `main` for a git checkout (refused when tracked files were
     changed by hand), or GitHub's archive copied over the folder (`.env` and volumes are never touched);
  2. `docker compose pull`, `docker compose up -d`, then restarts Kino's own services (their code is bind-mounted).

  The project name and compose files come from the Compose labels of the updater's own container; on Docker
  Desktop for Windows, host paths are reached through `/run/desktop/mnt/host/<drive>/…`. Progress is read back from
  the run container's log (`KINO_STEP …`, `KINO_FAIL <reason>`, `KINO_DONE`), so it survives the updater restarting.
- **Going back**: `GET /versions` lists the release tags (GitHub API, cached one hour); `POST /update {version}`
  installs one (archive of the tag, or a detached checkout for git). « Mettre à jour maintenant » returns to `main`.
- **Programs only**: `POST /update {programs: true}` skips step 1: newer images within each tag (`latest` for the
  linuxserver images, `2` for Caddy, `v3` for gluetun…). The server image stays pinned.
- **One program at a time** (`services/updater/programs.mjs`, Administration › Programmes): `GET /programs` lists
  each program from Kino's containers (version from the image's OCI label or its `*_VERSION` env, packager suffixes
  dropped) with the versions kept aside. `POST /programs/:key/update` pulls that program's image only;
  `POST /programs/:key/rollback {to}` goes back to a kept version. `key` is one of a fixed list and `to` a
  `YYYYMMDD-HHMMSS` stamp the service checks against what is kept. The server (`jellyfin`) is never updated alone.
- **Newer versions**: a minute after start and then every 12 hours, the updater asks each registry for the digest of
  each program's tag (Docker's `GET /distribution/{ref}/json`, nothing downloaded). `GET /programs` reports
  `newer: true` when that digest is not among the installed image's `RepoDigests` (`null` when unknown). For each
  newer one, `registry.mjs remoteVersion` reads its number from the registry API (anonymous token, the tag's
  manifest, then the image config blob of a few KB with its version label or `*_VERSION` env): `newVersion`.
- **Kept aside**: before any program changes (its own update, « Mettre à jour les programmes », a Kino update that
  brings a newer image, or a rollback), its image is tagged `kino-rollback/<key>:<stamp>` and, program stopped, its
  settings volume is copied to `kino-rollback-<key>-<stamp>` (label `kino.rollback`). A rollback copies that volume
  back, retags the image to the compose reference and runs `up -d --pull never`. The last 3 per program are kept.

## 10. Remote access

`compose.remote.yaml` adds Caddy (automatic Let's Encrypt certificate for `<name>.duckdns.org`, HSTS, compression)
and DuckDNS (keeps the name pointing at the home's public address). Caddy forwards to `kino-web`; visitors whose
address Docker Desktop hides behind a private one are tagged with a documentation-range address, so the server,
which trusts `X-Forwarded-For` only from `kino-web` (KnownProxies), treats them as outside and applies the outside
bit-rate limit (global, and per user). The HTTPS address is also what lets browsers install Kino as an app and keep
films offline.

## 11. Android TV app

`android-tv/` is a small Java app (WebView) that opens the Kino interface full screen on Android TV / Google TV,
with the remote mapped to the interface's spatial navigation and Back. It is built in Docker (`android-tv/build.sh`)
and offered by `kino-web` at `/tv/kino-tv.apk` once built. See [android-tv/README.md](../android-tv/README.md).

## 12. Development

```sh
git clone https://github.com/Oxbaxer/Kino.git && cd Kino/docker
cp .env.example .env          # set KINO_MEDIA at least
docker compose up -d          # http://localhost:8080
```

- The interface and the services' code are bind-mounted: edit a file under `prototype/` and reload the page; edit a
  service and `docker restart <container>`.
- **Tests**: `node --test prototype/tests/ services/` (Node 24, no dependencies). Every pure module has its tests;
  new behaviour comes with a test. GitHub runs them on every push and pull request (`.github/workflows/tests.yml`).
- **Checks before a change**: no key in Git (`.env` is ignored), French interface text in « tu », English code and
  docs, files kept small and focused, errors handled and shown to the user in plain French.
- **Golden rule**: Kino must stay usable and intuitive for the greatest number. A feature that makes life harder for
  a non-technical user does not go in.
- **Commits**: Conventional Commits (`feat:`, `fix:`, `docs:`…). Bump `prototype/version.json` with a French note
  for every change users should know about; the release follows by itself.

## 13. Design documents

| Document | Topic |
|---|---|
| [DECISIONS.md](DECISIONS.md) | Architecture decisions |
| [ROADMAP.md](ROADMAP.md) | What comes next |
| [design/admin-contract.md](design/admin-contract.md) | Administration: sections, UI kit, what each file owns |
| [design/player-ux.md](design/player-ux.md), [design/player-visual.md](design/player-visual.md) | The player: behaviour, look and motion |
| [design/requests-contract.md](design/requests-contract.md) | Requests and automatic downloads |
| [design/ratings-contract.md](design/ratings-contract.md) | Ratings collection and display |
| [design/themes-contract.md](design/themes-contract.md), [design/themes-direction.md](design/themes-direction.md) | Themes |
| [docker/README.md](../docker/README.md) | Running the Docker stack |
| [prototype/README.md](../prototype/README.md) | The web client |
