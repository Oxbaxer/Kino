# Kino: shared instructions and handover for AI agents

Two agents work on this repository for the same owner: **Claude Code** and **Antigravity**. This file is
the single source of truth between them: the rules, the current state, the logic behind past choices,
and a log of every action. **Read it fully before any work. Update it after every action** (see §4).

- [1. The project in short](#1-the-project-in-short)
- [2. The owner and how to talk to them](#2-the-owner-and-how-to-talk-to-them)
- [3. Rules that never bend](#3-rules-that-never-bend)
- [4. Working together](#4-working-together)
- [5. Current state](#5-current-state)
- [6. Map of the code](#6-map-of-the-code)
- [7. Decisions and the logic behind them](#7-decisions-and-the-logic-behind-them)
- [8. Open items and known issues](#8-open-items-and-known-issues)
- [9. Log](#9-log)

## 1. The project in short

Kino is a cinephile home cinema built on Jellyfin: the upstream server (pinned), a new web client written
from scratch in plain JavaScript (`prototype/`, no build step), small zero-dependency Node 24 services
(`services/`), a Docker Compose stack (`docker/`), and an Android TV WebView app (`android-tv/`).
Repository: `Oxbaxer/Kino` (public), branch `main`.

**Golden rule:** Kino must always stay **usable and intuitive for the greatest number**. A feature that
makes life harder for a non-technical user does not go in.

Full technical guide: [docs/TECHNICAL.md](docs/TECHNICAL.md). Feature list: [docs/FONCTIONNALITES.md](docs/FONCTIONNALITES.md).
Design contracts: `docs/design/*.md`. Install guide for the owner: [README.md](README.md) (French).

## 2. The owner and how to talk to them

- Not a developer; a cinephile with a Blu-ray collection in every format. Explain plainly, no jargon.
- **Always answer in French, with « tu ».** Code, comments, commit messages and technical docs: English.
  README.md and docs/FONCTIONNALITES.md: French, « vous » style. Interface text: French, « tu », written in `t('…')` with its English in
  `prototype/i18n/en-*.js` (a test fails when one is missing; Administration too, in `i18n/en-admin-*.js`).
- End each turn with what was done, what was verified, what was not, and **one** clear question when the
  next step is theirs (commit? push? restart?). Never repeat a question they passed over.

## 3. Rules that never bend

**Secrets and privacy**
- API keys are never in Git. **Never read, print or edit `docker/.env`** (`docker/.env.example` is fine).
  To validate Compose files, pass an empty env file with `--env-file`.
- Never ask the owner to paste a key or password in the chat; never type passwords or log in for them.
- Keep the owner's email, real name, personal domain and family members' names out of commits, docs and
  this file.
- Never publish `Inspiration/` or any third-party material.

**Git**
- Commit **only when the owner asks** (« commit », « Oui, enregistre », « Commitez… »).
  Push **only on « Oui, envoie »** / « push »; since 2026-12-14 the owner wants every commit they ask for pushed
  right away (« fait le toujours ! »), no need to ask again. Never force-push, never rewrite history.
- Never commit `.claude/`, `.env`, or `art/avatar-github.png` (stays untracked).
- Conventional Commits (`feat:`, `fix:`, `docs:`…), English, a body explaining *why*.
  Claude's commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`; Antigravity uses
  its own trailer if any.
- Every change users should notice bumps `prototype/version.json` (`YYYY.MM.DD[.N]`, newest first, French
  notes in « tu »). Pushing it makes `.github/workflows/release.yml` tag `v<version>` and publish a
  GitHub release. If the run shows `startup_failure`, start it again with `gh workflow run release.yml`.

**The owner's real server (Windows, Docker Desktop, project `kino`)**
- Restarting an existing container (`docker restart <container>`) is pre-approved by the owner whenever
  needed (2026-12-09). Still ask before recreating or creating containers, and before changing any
  setting of the server, Radarr, Sonarr, Prowlarr or qBittorrent. Reading logs and read-only API calls
  are fine.
- Kino's services are bind-mounted: a code change in `services/` takes effect after
  `docker restart <container>` (do it automatically when needed). `prototype/` changes are live after a
  page reload.
- Buttons that write to the real server are clicked by the owner, not by an agent.

**Quality**
- Tests: `node --test prototype/tests/ services/` must pass (359 tests as of 2026-12-20); GitHub runs
  them on every push (`.github/workflows/tests.yml`), check the run is green after a push. New behaviour
  comes with a test written first. Pure logic lives in `lib.mjs` / pure functions so it can be tested.
- Test UI changes in a **separate browser tab** (the static prototype or stubs), never in the owner's tab.
  Say plainly what could not be checked (pages that need a signed-in server, for instance).
- Small focused files, no new dependencies, errors shown to the user in plain French.
- Use the cheapest model that does the job for sub-agents.

## 4. Working together

**Before starting**
1. `git pull` (or check `git status` / `git log -5`), then read §5, §8 and the top of §9.
2. Claim the task: add a line under **In progress** below with your name, the task and the files or
   area you will touch. Do not start on files another agent has claimed; pick something else or ask the
   owner.

**While working**
- Stay inside the files you claimed. If you must touch another area, update your claim first.
- Never leave the tree broken: tests green before handing over.

**After every action** (a fix, a feature, a commit, a push, a restart, an investigation that found
something)
1. Add an entry at the top of §9 (format below).
2. Update §5 (state) and §8 (open items) if they changed.
3. Remove or update your line under **In progress**.

**Log entry format**
```
### YYYY-MM-DD · <agent> · <short title>
- What: what changed (files, behaviour) or what was found.
- Why: the owner's request or the reason.
- Verified: tests, real server checks, what was NOT verified.
- State: uncommitted / committed <sha> / pushed, released <version>; restart needed or done.
- Next: what is left, for whom.
```

**Splitting the work (a suggestion; the owner decides)**
- One agent per area at a time: client pages (`prototype/`), admin (`prototype/admin/`), services
  (`services/<name>/`), Docker (`docker/`), docs.
- Use each agent's strengths: one implements, the other reviews the diff before the owner commits; or
  one builds a feature while the other verifies it in a browser.
- If the two agents disagree on a design choice, write both options in §8 and let the owner choose.

### In progress

_Nothing claimed._

## 5. Current state

As of **2026-12-09**:
- Latest version: **v2026.12.20** (a delivered title the server missed gets a library scan; `16a252a`). Before it, **v2026.12.19** (Souhaits opens on « Catalogues »; `271ff44`). Before it, **v2026.12.18.1** (« Explorer le catalogue »: streaming platforms, trending, genres; `bd0f174`). Before it, **v2026.12.18** (Administration in English, plain refusal reasons). Before it, **v2026.12.14.10** (some seasons of a series; with v2026.12.14.9, the film in a corner). Before it, **v2026.12.14.8** (English interface and small window on phones). Before it, **v2026.12.14.6** (offline downloads in the Android app; `aacc536`). Before it, **v2026.12.14.5** (invitations; `cfa32b3`). Before it, **v2026.12.14.4** (versions of one film: choice on the film page; `4214d97`).
  Before it, **v2026.12.14.3** (Android/TV app: audio the TV accepts over HDMI sent untouched; `f2c475b`).
  Before it, **v2026.12.14.2** (a series already complete is not offered for download again; `e117bcb`).
  Before it, **v2026.12.14.1** (Administration › Programmes: versions, update and rollback per program;
  `957d10d`, pushed and released). Before it, **v2026.12.14** (« Demander d'autres épisodes »; `ca33086`), and **v2026.12.12** (off-screen shelves not drawn) and
  **v2026.12.09.15**:
  Includes mobile layout fixes, custom Kino cinema overlay on ExoPlayer (`KinoPlayerChrome`), unified top-right Profile button + 12 centered cinema avatars + interactive metadata-stripped cropper, unified Cast menu (**Cast+** vers Kino TV & **Cast classique** Google Cast), episode eyebrow fix, 3D carousel smoothness/momentum optimization, redesigned Administration › Téléchargements, multi-season series picker with 429 rate-limit protection, intelligent multi-season/Intégrale packs, ongoing-season Auto default + « Choisir épisode par épisode » mode, web + Android/TV subtitle positioning/sync fixes, chapter navigation, live subtitle position, zero-lag CSS fullscreen exit, player shortcuts, library quick filters/sorting, and updated GitHub docs (`README.md`, `docs/FONCTIONNALITES.md`, `android-tv/README.md`).
- The owner's server runs Docker 29, Compose v5, project `kino` with four compose files (base, NVIDIA,
  downloads, remote access). An NVIDIA GPU transcodes (HEVC, HDR tone mapping). VPN: NordVPN
  WireGuard through gluetun (no port forwarding).
- `kino-requests` is running with the `2026.12.09.13` code (restarted cleanly); `kino-web`, `kino-backup`, `kino-ratings`, `kino-cleanup`, `kino-updater` and
  `kino-keys` are running with the `2026.12.08` services code; `prototype/` (`v2026.12.09.15`) and `prototype/tv/`
  (`kino-tv.apk`, `kino-android.apk`, `version.json` at `v2026.12.09.15`, code `6120915`) are live on `/tv/`.
- Requests on the server (checked 2026-12-14): 22 available, 11 refused, nothing pending or downloading.
  **9-1-1** and **Bluey Book Reads** were refused on 2026-12-07 (no longer « incomplète »).

## 6. Map of the code

| Area | Where | Notes |
|---|---|---|
| Web client | `prototype/` | `index.html` loads IIFE scripts, each publishing one global (`KinoStore`, `KinoServer`, `KinoPlayback`…). Hash router in `app.js`; shell and top bar in `ui.js` |
| Admin | `prototype/admin/*.js` | `KinoAdmin.register({ id, group, label, order, icon, render })`, UI kit `admin-ui.js` (`card`, `button`, `badge` tones neutral/good/warn/bad, `toast` good/bad, `confirm`); contract in `docs/design/admin-contract.md` |
| Owner switches | `prototype/features.js` | Stored in the server's branding CSS comment `/* kino-features:{…} */` |
| Player | `prototype/player*.js`, `playback.js` | Device profile, quality menu, max quality (`playMaxQuality`) |
| Services | `services/<name>/server.mjs` + `lib.mjs` + tests | Envelope `{ ok, data }` / `{ ok:false, error }`; admin gate `services/keys/auth.mjs createAdminGate` (`X-Kino-Token`) |
| Requests | `services/requests/` | TMDb search, approval, Radarr/Sonarr (`arr.mjs`), downloads page (`downloads.mjs`), stack wiring at start (`link.mjs`), follow-up (`lib.mjs followRequest`) |
| Updater | `services/updater/` | One-click update through a short-lived `docker:cli` container; versions, programs update; one program at a time and rollback (`programs.mjs`, page `prototype/admin/programs.js`); newer versions and their numbers (`registry.mjs`) |
| Docker | `docker/` | `compose*.yaml`, `kino-web.conf` (nginx routes), `Caddyfile`, `.env.example` |
| Release | `.github/workflows/release.yml` | Tags and publishes each `version.json` bump |
| Tests | `.github/workflows/tests.yml` | Runs all the tests on every push and pull request (Node 24) |

Ports and routes, data locations and the security model: [docs/TECHNICAL.md](docs/TECHNICAL.md).

## 7. Decisions and the logic behind them

- **Upstream Jellyfin server, new client.** Every Jellyfin app keeps working; Kino's value is the interface
  and the owner-friendly tooling (docs/DECISIONS.md 006: the official image, pinned and never modified; the
  `Oxbaxer/Kino-Server` fork is kept but unused).
- **No framework, no build, no npm dependencies.** Anyone can read and run it; a `git pull` and a reload
  update the client. Services use only Node's standard library.
- **Settings for everyone without a new database**: owner switches live in the server's branding CSS;
  per-user data (journal, wishes) in the server's display preferences.
- **Requests flow**: a title is added to Radarr/Sonarr *unmonitored* when the admin first looks at its
  sources, so nothing downloads before « Valider »; « Valider » monitors it, grabs the chosen source and
  lets Radarr/Sonarr search the rest.
- **« Retirer » means stop for good** (2026-12-07): unmonitor the title or its episodes first, then
  remove the queue entry with `blocklist=true&skipRedownload=true`, then qBittorrent deletes the torrent
  with its files; the request goes back to pending. Before, Radarr re-grabbed another source a second
  later.
- **Request states**: pending → approved → downloading → available, plus refused, and **incomplete**
  (nothing queued, something missing, or nothing found 30 min after approval). Asking again for an
  incomplete title or an available series reopens the *same* request as pending (`reaskRequest`);
  importing old wishes never reopens.
- **Files deleted by hand**: Radarr/Sonarr only rescan every 12 h, so Kino asks for a rescan before each
  approval and every 3 h for titles with something missing; the « Kino serveur » connection also fires
  on deletions so the server drops them. Radarr/Sonarr return API keys masked (`********`) and keep the
  stored value on save, so updating a connection is safe.
- **Top bar layout** (2026-12-07): `ui.js fitTopbar()` measures whether the menu fits beside the logo
  and buttons (themes have different fonts) and stacks it otherwise; sticky side menus use
  `--topbar-h`. Do not go back to a fixed width breakpoint.
- **Off-screen shelves are not drawn** (2026-12-12): every 3D box is its own compositor layer even
  off-screen, so the home page's ~300 boxes made each frame of the moving shelf cost 50–100 ms on a fast
  PC. `shelf.js markOffscreen` (IntersectionObserver, half a screen of margin) marks far shelves
  `is-offscreen` and `styles.css` gives their stage `content-visibility: hidden` (measured better than
  `display: none` when they come back, and than `visibility: hidden`, which keeps the layers).
  Rewriting in another language (Rust/WebAssembly) would not help: the cost is the browser's rendering.
- **Updates**: the updater mounts the Docker socket, takes no command from the page (only « latest », a
  published tag, or « programs ») and runs one fixed script; the server image stays pinned.
- **Rollback per program** (2026-12-14): before any program's image changes, its image is tagged
  `kino-rollback/<key>:<stamp>` and its settings volume copied (program stopped) to `kino-rollback-<key>-<stamp>`;
  the last 3 are kept. Settings are rolled back with the image because newer Radarr/Sonarr/Jellyfin migrate their
  database and the old version cannot read it. Program keys come from a fixed list, stamps are checked against
  what is kept, so the page still sends no command. Jellyfin is never updated alone (pinned with Kino).

## 8. Open items and known issues

Not verified yet (need the owner's signed-in server or a click):
- The corner window (« Réduire ») in the Android app on a real phone: rotation, small window from the corner, next
  episode in the corner (v2026.12.14.9). The small window when leaving the app works (owner, v2026.12.14.8).
- The English interface on the real server (pages that need a server: player, requests, downloads, invitations) and
  the Android app in English (phone set to English). Checked on the demo in a separate tab, and by tests.
- Invitations on the real server: creating a link (Administration › Utilisateurs › « Inviter quelqu'un ») and a
  real person using it (verified end to end on a fake server with the real keys service, 2026-12-14).
- Administration › Programmes on the real signed-in server: the page, a real update of one program and a real
  rollback (verified 2026-12-14 on stubs, on the real Docker listing read-only, and end to end in a throwaway
  Docker project). Kept versions take disk space (an image of ~0.1–0.4 GB each, plus Jellyfin's ~0.7 GB settings
  when the server image changes), at most 3 per program.
- The new request buttons (« Redemander », « Demander d'autres épisodes ») and Administration at 4:3
  (`1024×768`, `800×600`) were visually verified on a simulated server (2026-12-08). « Demander d'autres
  épisodes » verified for real on PULSE (2026-12-14); « Redemander » on an incomplete title not yet.
- « Retirer » after the fix has not been clicked on a real download yet.
- A real one-click update of Kino end to end (« Mettre à jour les programmes » verified 2026-12-14).
  Note: the Kino update refuses to start (`fail modified`) while tracked files have uncommitted
  changes, so commit AGENTS.md notes before testing it.

Known issues and ideas:
- **9-1-1 in `/media/serie/9-1-1`**: verified on 2026-12-09 that `/media/serie/9-1-1/Saison 10` holds 6 readable `.mkv` episodes (`S10E01`–`S10E06`), Jellyfin's `Séries` library points to `/media/serie`, and Sonarr's `Kino serveur` refresh hook is active (5 other series folders are also present). If `9-1-1` still needs a refresh on Windows Docker bind mounts, triggering « Analyser la bibliothèque » picks it up.
- Security hardening (2026-12-10 audit, nothing exploitable): restrict the redirect followed in
  `arr.mjs grabMultiSeasonPack` to http(s) public hosts; see the audit entry in §9 for the other ideas.
- Low upload ratio: NordVPN offers no port forwarding (owner said « pas maintenant » to changing VPN).
- GitHub once failed to start the release workflow (`startup_failure`); a manual dispatch worked.

Code review follow-ups remaining (optional / lower priority; Lots 1 & 2 high/medium items + Android/ExoPlayer/auto-update implemented uncommitted):
- **Android / Android TV APK**: signed release APK compiled cleanly via `android-tv/build.sh` (`prototype/tv/kino-tv.apk`, `kino-android.apk`, `version.json`, persistent keystore in Docker volume `kino-android-home`). Ready to test on real Chromecast Google TV + Android phone after restarting `kino-web`. Optionally add `KINO_ANDROID_KEYSTORE_B64` to GitHub repo secrets so `.github/workflows/release.yml` publishes signed APKs automatically on every release.
- **`docker/kino-web.conf`**: `set_real_ip_from 172.16.0.0/12` is broad for Docker Desktop; `$remote_addr` is now forwarded cleanly to `/server/`, and tightening `set_real_ip_from` further requires a fixed Caddy subnet/IP.
- **Minor**: `prototype/player.js` size (~1,600 lines) and expanding pure-module unit test coverage (`map-graph.js`, `jellyfin.js`).

## 9. Log

Newest first. Earlier history is summarised from the git log; each entry from now on follows §4.

### 2026-12-20 · Claude · Kino v2 mockup: the series page
- What: in Kino-v2, new `web/js/series.js` (seasons and episodes of the demo series, where the viewer is, saved in
  `localStorage kino2.series`) and `web/css/series.css`: the title page of a series shows « Reprendre · S2 É4 », a
  season lens, a strip of 16:9 episode stills (seen dimmed with a check, « À suivre » ringed in the series' colour,
  « Il reste 11 min »), sliding when the season changes. Player: episode title, « Épisode suivant » button, a countdown
  card in the last 20 s, next episode chained; leaving saves the position and the page follows. Player's own
  listeners now bound once (they piled up on each opening).
- Why: the owner: « c'est top, continue sur la page des séries ».
- Verified: in a separate tab: The Bear S2 É4, season change, countdown card, chain to É5, page updated
  (« Reprendre · S2 É5 », « 4 sur 10 vus »), phone width with no sideways overflow, no console error.
- State: committed `9374e8e` in Kino-v2, pushed.
- Next: the owner looks at it.

### 2026-12-20 · Claude · Kino v2: new repository and interactive mockup
- What: new private repository `Oxbaxer/Kino-v2` (folder `C:\Claude\Projets\Kino-v2`), first commit `28028e3`: a
  mockup in plain HTML/CSS/JS (`web/`: glass in three tiers intense / léger / opaque, the room tinted by the film,
  View Transitions poster → title page, CSS springs from `spring.js`, glass player, search Ctrl K, remote navigation,
  generated posters, 20 demo titles), `docs/DESIGN.md`, `docs/ARCHITECTURE.md` (Rust: one `kino-core` binary to replace
  the Node services step by step; not for the interface). Kino v1 is unchanged.
- Why: the owner: « proposer une maquette pouvant inscrire ce soft dans l'air du temps… Réalise sous github un nouveau
  Repo : "Kino v2" ».
- Verified: in a separate tab (port 4620, `kino-v2` in `.claude/launch.json`): home, title page, filters, search,
  player, Ambiance settings, intense glass with refraction, phone width; no console error. A sonnet sub-agent reviewed
  it; listener leaks, focus scope, contrast, player semantics and TV costs fixed. Not verified: Safari, Firefox, a real
  TV box, a phone.
- State: Kino-v2 committed and pushed (private). The Nia Liston fix above is still uncommitted in this repository.
- Next: the owner looks at the mockup and says what to keep.

### 2026-12-20 · Claude · A delivered title the server missed gets a library scan (v2026.12.20, uncommitted)
- What: new `services/requests/library.mjs` (`ownedKeys`: what the server shows by TMDb / IMDb / TVDB id; `scansDue`:
  requests available in the last 2 days the server does not show, mapped to the library holding their category folder,
  each library at most every 30 min) + `library.test.mjs`. `server.mjs checkLibrary` (every 2 min, only while such a
  title is recent, from `watch`, also when nothing is followed) reads `/Items` and `/Library/VirtualFolders` with the
  server key and asks `POST /Library/Refresh`. A refresh of only that library (`/Items/<id>/Refresh`) was tried first
  on the real server and did nothing: the server had never linked the folder to the library; the full scan did.
- Why: « Nia Liston » (entry below); the owner: « Oui, corrige ».
- Verified: 359/359 tests (6 new, failing first). `kino-requests` restarted twice; with the full scan the log says
  « a delivered title is missing … scanning » and « Manga — Séries » now holds the series and its 11 episodes. Not verified:
  the owner seeing it in Kino.
- State: committed `16a252a`, pushed; tests run `50687716093` and release run `50687716070` green, release `v2026.12.20` published; kino-requests restarted.
- Next: the owner opens Nia Liston in Kino.

### 2026-12-20 · Claude · « Nia Liston » downloaded but not in Kino (investigation, read-only)
- What: the request (TMDb 312850, category « Manga ») is « available », 11/11 episodes imported by Sonarr at 17:04–17:09
  into `/media/Manga/Series/Nia Liston - The Merciless Maiden/Saison 01`. Jellyfin has a « Manga — Séries » library on
  that folder (real-time monitoring on) but it holds 0 items: at its 13:02 start Jellyfin watched `/media/Manga/Films`,
  `/media/Film` and `/media/serie`, not `/media/Manga/Series` (empty until then, Sonarr warned « root folder is
  empty »), and Sonarr's « Kino serveur » notice on each import (onDownload, updateLibrary) did not make it appear.
  It is the first series ever filed in « Manga ».
- Why: the owner: « je viens de télécharger une série d'animation… mais impossible de la retrouver ».
- Verified: requests.json, categories.json, files on disk, Jellyfin library options and log, Sonarr notification settings
  (read-only). Nothing changed.
- State: nothing changed on the server.
- Next: fixed in the entry above.

### 2026-12-19 · Claude · « Catalogues » committed, pushed and released (v2026.12.19)
- What: committed `271ff44` and pushed. The first push got 403: the active `gh` account had become another one again;
  with the owner's OK (« Oui, envoie »), `gh auth switch --user Oxbaxer`, then pushed.
- Why: the owner: « Commitez les modifications… », then « Oui, envoie ».
- Verified: tests run `50476399898` and release run `50476400037` green, release `v2026.12.19` published.
- State: pushed and released.
- Next: the owner tries it; if a push gets 403 again, check `gh auth status` first.

### 2026-12-19 · Claude · Souhaits opens on « Catalogues » (v2026.12.19, uncommitted)
- What: `pages-requests.js`: `#/wishlist` now shows the catalogue, renamed « Catalogues » (was « Explorer le catalogue »),
  first tab; « Mes demandes » moved to `#/wishlist/demandes` (`viewOf`, `tabsHTML`; `#/wishlist/explorer[/<platform>]`
  still work) and shows the count of what arrived (`paintTabNews`), since the nav badge no longer lands on that list.
  Links that meant the requests list point to it (request form note, `requests-news.js`); the retry button reloads the
  list, not the catalogue. New `tests/pages-requests.test.mjs`. English « Catalogues ».
- Why: the owner: « Quand on clique sur Souhaits on arrive d'abord sur la liste mes demandes, je préfère que Explorer le
  catalogue arrive en premier; de plus, renomme explorer le catalogue par Catalogues ».
- Verified: 354/354 tests (2 new, failing first). In a separate tab: Souhaits in the menu opens Catalogues (active tab),
  « Mes demandes » with its count, then its list at its own address, Back to Catalogues, a platform page and its link back.
  Not verified: on the owner's signed-in server.
- State: committed `271ff44`, pushed, released v2026.12.19; page live after a reload.
- Next: the owner tries it.

### 2026-12-18 · Claude · Catalogue committed, pushed and released (v2026.12.18.1)
- What: committed `bd0f174` (all the « Explorer le catalogue » entries below) and pushed.
- Why: the owner: « Oui, envoie ».
- Verified: tests run `50385494419` and release run `50385494470` green, release `v2026.12.18.1` published.
- State: pushed and released; kino-requests already runs this code.
- Next: the owner uses the catalogue on their server.

### 2026-12-18 · Claude · Catalogue: platforms first; three rows removed (v2026.12.18.1, uncommitted)
- What: « Explorer le catalogue » now shows « Plateformes de streaming », then « Tendances de la semaine », then « Par
  genre » (`requests-discover.js ROWS` = trending only; their English removed). The service still knows the lists
  `movies`, `series` and `animefilms` (unused by the page now; can be removed later).
- Why: the owner: « met les plateformes de streaming en haut, laisse Tendances de la semaine et la recherche par Genre,
  retire Films d’animation japonais, Séries de la semaine, Films populaires ».
- Verified: 352/352 tests. In a separate tab: the three sections in that order, only the trending list asked. Not verified:
  on the owner's signed-in server.
- State: committed `bd0f174`, pushed, released v2026.12.18.1; page live after a reload (no restart needed).
- Next: the owner tries it.

### 2026-12-18 · Claude · A platform's catalogue sorted and filtered by genre (v2026.12.18.1, uncommitted)
- What: service `lib.mjs`: `PLATFORM_SORTS` (popular, newest, oldest, rated) and `platformSort` (release date of a film or
  first episode of a series; « newest » stops at today, « oldest » leaves out undated titles, « rated » asks 200+ votes);
  `discoverQuery` platform list takes `sort` and one `genre` (digits only); `server.mjs` passes `sort`. Page:
  `requests-discover.js platformFiltersHTML` (« Afficher » Films | Séries, « Trier par », « Genre » Tous + the kind's genres),
  `genreFor` (a genre both kinds have stays, else « Tous »). CSS, English.
- Why: the owner: « maintenant j'aimerais des filtres pour les trier (date de sortie par exemple) ».
- Verified: 352/352 tests. `kino-requests` restarted; real TMDb on Netflix: newest films from 2026, oldest from 1913, best
  rated (Le Voyage de Chihiro…), Disney+ dramas best rated (Your Name., Le Cercle des poètes disparus…). In a separate tab
  (service answers faked, real page code): choices pressed, the right query sent, Action → Séries gives « Tous » (found
  and fixed: it gave the first genre). Not verified: on the owner's signed-in server.
- State: committed `bd0f174`, pushed, released v2026.12.18.1; kino-requests restarted; page live after a reload.
- Next: the owner tries it.

### 2026-12-18 · Claude · Platforms: they did not open; now tiles with logos and a page each (v2026.12.18.1, uncommitted)
- What: bug: `requests.js platforms` was written but left out of `window.KinoRequests`, so « Par plateforme » never drew
  (the separate-tab check had stubbed `KinoRequests` and missed it). New `tests/requests-api.test.mjs`: every function the
  header announces is published (fails without the fix). Service: `lib.mjs platformCards` (TMDb logo of the first provider,
  films + series count), `server.mjs discoverPlatforms` (`/watch/providers/movie` per country, one count per platform,
  kept 6 h only when complete). Page: « Plateformes de streaming » tiles (logo, name, « 8 078 films et séries »), each opens
  `#/wishlist/explorer/<key>` (`requests-discover.js mountPlatform`: Films | Séries, a grid that keeps filling as the page
  scrolls, `fillGrid`; unknown key says so); router passes `parts[2]`. CSS, English.
- Why: the owner, with a screenshot of tiles from another app: « ça ne marche pas, de plus je souhaiterais que les plateformes
  apparaissent avec leur logos; en cliquant dessus j'arrive sur une liste qui ne contient que les sélections des plateformes ».
- Verified: 349/349 tests. `kino-requests` restarted; real TMDb: 12 logos and counts (Netflix 8,078, Prime Video 6,571…
  Arte 142). In a separate tab with only the service's answers faked (real requests.js): 12 tiles, Disney+ page, 60 titles
  after scrolling, Séries, back link, unknown platform. Not verified: on the owner's signed-in server.
- State: committed `bd0f174`, pushed, released v2026.12.18.1; kino-requests restarted; page live after a reload.
- Next: the owner tries it.

### 2026-12-18 · Claude · Catalogue platforms: ADN and Arte (v2026.12.18.1, uncommitted)
- What: `lib.mjs PLATFORMS`: ADN (TMDb has it only as its Amazon channel, 2173: same catalogue), Arte (234, free: a
  platform may name its `offers`, here free|ads|flatrate instead of subscription only), Crunchyroll also through its
  Amazon channel (283|1968). Crunchyroll was already there.
- Why: the owner: « ajoute aussi Arte et ADN et crunchyroll ».
- Verified: 347/347 tests (Arte and ADN asserted in the platform test). `kino-requests` restarted; real TMDb: ADN 85 films /
  349 series (Akira, The End of Evangelion; Hunter x Hunter…), Arte 107 / 35 (Le Nom de la rose; Twin Peaks…), Crunchyroll
  123 / 1,170. Not verified: on the owner's server.
- State: committed `bd0f174`, pushed, released v2026.12.18.1; kino-requests restarted; page live after a reload.
- Next: the owner tries it.

### 2026-12-18 · Claude · Catalogue: platforms, Japanese animated films; two rows removed (v2026.12.18.1, uncommitted)
- What: service: `lib.mjs PLATFORMS` (fixed list: key, name, TMDb provider ids, country: Netflix 8, Prime Video 119,
  Disney+ 337, Apple TV+ 350, Max 1899, Paramount+ 531|2303, Canal+ 381|345, Crunchyroll 283 in France; Hulu 15 and Peacock
  386 in the US, where they only exist), `discoverQuery` lists `platform` (subscription catalogue, 10+ votes, the page sends
  a key, never an id) and `animefilms`; `upcoming` and `newseries` removed; `GET /discover/platforms`. Page:
  « Films d’animation japonais » row, « Par plateforme » section (buttons; choosing one shows « Films sur … » and
  « Séries sur … »), « Bientôt au cinéma » and « Nouvelles séries » gone. English in en-requests.js.
- Why: the owner: « oui ajoute un rayon films d'animation japonais mais retire les sections Nouvelles séries, Bientôt au
  cinéma. J'aimerais aussi pouvoir faire des recherches sur les catalogues des plateformes (Disney, Paramount, hulu,
  Netflix, amazon, etc) ». Provider ids read from TMDb's FR and US lists (read-only).
- Verified: 347/347 tests. `kino-requests` restarted; real TMDb: Japanese animated films 463 (Le Voyage de Chihiro, Your
  Name.…); every platform returns films and series (Netflix 5,557 / 2,521, Apple TV+ 107 / 178, Crunchyroll 85 / 1,143…).
  In a separate tab: rows in order, platform buttons, Netflix shows its two rows. Not verified: on the owner's server.
- State: committed `bd0f174`, pushed, released v2026.12.18.1; kino-requests restarted; page live after a reload.
- Next: the owner tries it.

### 2026-12-18 · Claude · « Animés » beside Films and Séries in the catalogue (v2026.12.18.1, uncommitted)
- What: service list `anime` (`lib.mjs discoverQuery`): `/discover/tv`, Japanese original language, animation genre, AND one
  more genre when chosen, 50+ votes. Client (`requests-discover.js withAnime`, `genreQuery`): a third button « Animés »
  in « Par genre », its genres are « Tous » then the series genres that fit anime (not Animation, Kids, News, Reality,
  Soap, Talk, War & Politics); choosing it shows all anime at once; switching keeps a shared genre (Drame → Drame).
  Anime films are not in it (TMDb lists films and series apart; films › Animation has them). English in en-requests.js.
- Why: the owner: « Il faudrait rajouter une catégorie à Films et Série. Rajoute manga animé ».
- Verified: 345/345 tests (1 service, 2 client). `kino-requests` restarted; real TMDb: all anime 1,080 titles (Doraemon,
  Pokémon, Bleach…), Drame 375 (Les Carnets de l'apothicaire, Frieren…), Comédie 492. In a separate tab: buttons, « Tous »
  first, Drame, links open the series page. Not verified: on the owner's signed-in server.
- State: committed `bd0f174`, pushed, released v2026.12.18.1; kino-requests restarted; page live after a reload.
- Next: the owner tries it.

### 2026-12-18 · Claude · Changing genre no longer scrolls the page up (v2026.12.18.1, uncommitted)
- What: the genre row sits at the bottom of the page; refilling it with « Chargement… » made the page shorter, so the
  browser scrolled a reader at the bottom back up. `requests-discover.js fill` keeps the row's height while it loads, and
  only the latest genre fills it (two quick clicks); switching Films / Séries keeps the genre shown when the other kind
  has it (`sameGenre`, else its first genre) instead of emptying the row. The ‹ › handler now sits on each row's own
  wrapper (a refilled row no longer adds handlers to its slot).
- Why: the owner: « quand je clic en bas sur le genre, et que je veux changer de genre, la page remonte vers le haut ».
- Verified: 342/342 tests (1 new). In a separate tab, scrolled to the bottom: changing genre, then Films → Séries, left
  the page where it was (no scroll at all); two quick clicks showed only the last genre. Not verified: on the owner's
  signed-in server.
- State: committed `bd0f174`, pushed, released v2026.12.18.1; page live after a reload.
- Next: the owner tries it.

### 2026-12-18 · Claude · Catalogue rows dragged with the mouse (v2026.12.18.1, uncommitted)
- What: `requests-discover.js dragToScroll`: mouse button held and moved (6 px or more, `isDrag`) drags the row, like the
  home page's shelves, with a glide on a quick release (`glideDistance`: speed × 320 ms, at most 1,600 px); the click
  after a drag is swallowed so no title opens; no ghost image. Mouse only (fingers already swipe); ‹ › stay. CSS: grab /
  grabbing cursor, no snapping while dragging.
- Why: the owner: « pourquoi on peut pas mettre en place le même principe de slide avec la souris que sur la page
  accueil… maintien du clic enfoncé et glisser vers la gauche, ou vers la droite ».
- Verified: 341/341 tests (2 new). In a separate tab with a real mouse: a drag across a poster moved the row (with glide)
  and opened nothing; a plain click then opened the title. Not verified: with the owner's mouse on their signed-in server.
- State: committed `bd0f174`, pushed, released v2026.12.18.1; page live after a reload.
- Next: the owner tries it.

### 2026-12-18 · Claude · Catalogue rows: ‹ › buttons for the mouse (v2026.12.18.1, uncommitted)
- What: each row of « Explorer le catalogue » has ‹ › buttons on its sides (`requests-discover.js rowHTML`, `navState`:
  ‹ hidden at the start, › hidden at the end of the last page) that move it by 90 % of its width; the next page still
  loads near the end. With a fine pointer the scrollbar is hidden; on touch screens the buttons are hidden (swipe). The
  buttons are out of the Tab order and skipped by `spatial-nav.js` (SKIP), so the remote moves through the titles.
- Why: the owner: « c'est vraiment pas utilisable avec une souris, la barre de slide n'est pas la bonne solution ».
- Verified: 339/339 tests (2 new). In a separate tab: real mouse click on › moves the row, ‹ appears, the next page loads,
  › disappears at the end (40 of 40 titles); phone size (touch emulated): no buttons, no scrollbar. Not verified: on the
  owner's signed-in server and with their mouse.
- State: committed `bd0f174`, pushed, released v2026.12.18.1; page live after a reload.
- Next: the owner tries the catalogue with the mouse.

### 2026-12-18 · Claude · Endless rows in « Explorer le catalogue » (v2026.12.18.1, uncommitted)
- What: `GET /discover` takes `page` and answers `{ results, more }` (`lib.mjs discoverPage`, `discoverHasMore`, at most
  `DISCOVER_MAX_PAGES` = 15 pages of 20, each page kept 6 h). `requests-discover.js fill`: when a row is scrolled within
  one screen of its end (`nearEnd`; also by the arrows, which scroll it) it adds the next page, drops titles already shown
  (`onlyNew`: TMDb's trending pages repeat some), shows « Chargement… » at the end, and « Réessayer » there if a page fails.
- Why: the owner, looking at the catalogue: « Il faudrait mettre en place du "end-less scroll" sur les catégories ».
- Verified: 337/337 tests (1 in lib.test.mjs, 2 in requests-discover.test.mjs). `kino-requests` restarted; paging the real
  TMDb: trending 263 titles (33 repeats dropped), popular films 300, series of the week 239, soon in cinemas 120 (6 pages),
  new series 73, a genre 300. In a separate tab with stubbed pages: only page 1 at first, more on scrolling, stops at the
  last page, a failed page is asked again, no title twice. Not verified: on the owner's signed-in server.
- State: committed `bd0f174`, pushed, released v2026.12.18.1; kino-requests restarted; page live after a reload.
- Next: the owner looks at the catalogue again.

### 2026-12-18 · Claude · « Explorer le catalogue » in Souhaits (v2026.12.18.1, uncommitted)
- What: the owner asked how close Kino is to Seerr; the catalogue to browse was the main gap. Service: `lib.mjs
  discoverQuery` (a fixed set of lists: trending (week), popular films (`/discover/movie`, 300+ votes), series of the
  week (`/trending/tv/week`: TMDb's « popular » series are endless shows), soon in French cinemas (60 days), new series
  (began in the last 90 days), a genre; no news, reality or talk shows) and `discoverResults`; `server.mjs`
  `GET /discover`, `GET /discover/genres` (signed-in users, rate-limited, kept 6 h). Client: new
  `prototype/requests-discover.js` (rows that scroll sideways, genre buttons, badges « Dans ta bibliothèque » / request
  state), tabs « Mes demandes » | « Explorer le catalogue » on Souhaits (`#/wishlist/explorer`, app.js passes the tab),
  the search's results reuse `cardHTML`; requests.css, en-requests.js, FONCTIONNALITES, TECHNICAL §8.
- Why: the owner: « oui on commence par les catalogue ».
- Verified: 334/334 tests (2 in lib.test.mjs, 7 in requests-discover.test.mjs). `kino-requests` restarted; inside it every
  list returns 19–20 French titles from the real TMDb. Page on the fake-server harness in a separate tab with real TMDb
  data stubbed in: rows, posters, badges, links, a failing row says why, genres (films / series), arrows move along a row,
  phone width with no sideways overflow, English. Not verified: the page on the owner's signed-in server (real
  `/requests-api/discover` calls through nginx).
- State: committed `bd0f174`, pushed, released v2026.12.18.1; kino-requests restarted; page live after a reload.
- Next: the owner opens Souhaits › Explorer le catalogue. Then, from the Seerr comparison: auto-approval for trusted
  members, « Signaler un problème ».

### 2026-12-18 · Claude · Plain reasons when Radarr / Sonarr refuse a source (v2026.12.18)
- What: `lib.mjs refusalMessage(service, body)` turns their error answer into French (« ne correspond à aucun épisode…
  sans doute un film », « ne correspond pas à ce film »; else their own words, cut at 160 characters) and
  `notAiredYet(series)` gives a series' first-episode date when it is not out yet. `arr.mjs ask` uses the first for 4xx
  answers (no more « Regarde son journal », which the owner cannot reach) and says « ne répond pas » otherwise;
  `notAiredOf(arr)` + `server.mjs sourcesOf` send `notAired`. `admin/requests.js`: a « pas encore sortie : premier
  épisode le … » note at the top of the panel advising « Laisser Sonarr chercher automatiquement », and a failed
  « Valider » keeps its message in the panel (`approveError`) besides the toast. English in en-admin-requests.js.
- Why: the owner, after the Harry Potter investigation below: « Oui, corrige ».
- Verified: 325/325 tests (2 new in lib.test.mjs). `kino-requests` restarted (`link: done`); inside it `notAiredOf` gives
  2026-12-25 for Harry Potter, null for an aired series and a film. Panel on the fake-server harness in a separate tab with
  stubbed sources: note with the date, refusal kept in the panel. Not verified: a real refusal on screen.
- State: committed `6af1d14`, pushed; tests run `50376063219` and release run `50376063013` green, release `v2026.12.18` published; kino-requests restarted. The push first got 403 (active `gh` account was another one); with the owner's OK, `gh auth switch --user Oxbaxer`.
- Owner check (2026-12-18): « Ça marche, je vois l'avertissement ».
- Next: nothing.

### 2026-12-18 · Claude · « Harry Potter » will not download (investigation, read-only)
- What: the pending request is the TV series « Harry Potter » (TMDb 224377, Sonarr id 20): Sonarr says « upcoming »,
  first episode on 2026-12-25, 0 of 8 episodes aired. Every source chosen was refused by Sonarr `POST /release` with
  404 « Unable to find matching series and episodes » (the releases found are the films, not episodes). Kino showed only
  `arr.mjs ask`'s generic « Sonarr a refusé l’opération. Regarde son journal (Système › Événements) », and Sonarr's UI
  is bound to 127.0.0.1, so the owner could not find why. « Harry Potter et la Coupe de feu » (film) is available since
  2026-12-09. The « fetch failed » lines in kino-requests are from Sonarr / Radarr restarts, not this.
- Why: the owner: « j'essaye de télécharger harry potter, mais j'y arrive pas, je trouve pas les message d'erreur ».
- Verified: requests.json, kino-requests and kino-sonarr logs, Sonarr `/series/20` (read-only). Nothing changed.
- State: nothing changed on the server.
- Next: possible fix: say the reason plainly when Sonarr / Radarr refuse a source, and warn when a series has no aired
  episode yet. The films are asked one by one (each film is its own request).

### 2026-12-15 · Claude · Administration in English (released with v2026.12.18)
- What: the 25 `prototype/admin/*.js` files use `t()` / `n()` (3 sonnet sub-agents on separate files); new
  dictionaries `i18n/en-admin-requests.js`, `en-admin-users.js`, `en-admin-system.js` (~1,400 sentences) loaded in
  index.html; dates and numbers use `KinoI18n.locale`. Menu groups stay French identifiers (`group: 'Serveur'`…)
  shown through `admin.js groupLabel` (a sub-agent had wrapped them in t(), which would have put every section under
  « Advanced » in English: reverted). `i18n.js`: a key may end with a context (`'Lecture|réglages'`), French shows the word
  alone; used where the admin needed another English (Lecture → Playback, Désactivé|compte → Disabled, À regarder|santé,
  Installer|programme). New test: one French sentence has one English in every dictionary (« Lecture » = Playback would
  have replaced the player's « Play » everywhere). Not translated: messages from the services, Radarr/Sonarr, Jellyfin
  data, data written to the server (« Épisodes spéciaux », library names made for a category). Docs: FONCTIONNALITES,
  TECHNICAL, README.en, ROADMAP (Next is empty, Blu-ray in Later).
- Why: roadmap; the owner: « Administration en anglais ».
- Verified: 323/323 tests. On the fake server harness in a separate tab, English: all 23 sections drawn with no script error
  and no French left (pages with missing endpoints given empty lists); menu groups right; French unchanged.
- State: committed `6af1d14` with v2026.12.18, pushed and released; live after a page reload.
- Next: the owner looks at the Administration with Kino in English.

### 2026-12-15 · Claude · Blu-ray playback set aside (docs only)
- What: docs/ROADMAP.md: « Blu-ray collection playback » moved from « Next » to « Later ».
- Why: the owner: « on met de coté les Blu-ray ».
- Verified: nothing to verify (docs).
- State: uncommitted.
- Next: the owner picks between Administration in English and the real-world checks of §8.

### 2026-12-15 · Claude · Asking for some seasons of a series (v2026.12.14.10, uncommitted)
- What: the request form (`pages-requests.js`) hid the season boxes until « Certaines saisons » was chosen, and with
  « Toute la série » still selected it sent `'all'` whatever was ticked, so the admin got every season to validate or
  ignore. Now the boxes are always shown, ticking one selects « Certaines saisons », « Toute la série » unticks them,
  and pure `series.js seasonsAsked(scope, picked)` sends the ticked seasons (test in `series.test.mjs`). The server
  already limits the admin panel to the asked seasons (`arr.mjs seasonDetailsOf` → `seasonsWanted`). Admin panel
  (`admin/requests.js skipAllBtns`): « Tout ignorer » / « Tout inclure » beside the seasons (3 or more), to keep a few
  seasons of a request for the whole series. FONCTIONNALITES.
- Why: the owner: « je demande des saisons particulière (par exemple saison 4 et saison 5)… je me retrouve avec
  l'ensemble des saisons à valider ou ignorer ». Every series request on the server is stored as `'all'` (read-only
  check), which matches the form bug.
- Verified: 321/321 tests; on the static prototype in a separate tab with a stubbed 6-season series: boxes shown,
  ticking 4 and 5 sends [4, 5], « Toute la série » unticks them and sends 'all'. Not verified: the admin buttons on
  screen (need a signed-in admin with a pending series).
- State: committed `c173d5d` (with v2026.12.14.9), pushed; tests run `49624013160` and release run `49624013248` green, release `v2026.12.14.10` published. Live after a page reload.
- Owner check: « Ça marche ».
- Next: nothing.

### 2026-12-14 · Claude · « Réduire »: the film in a corner of Kino while browsing (v2026.12.14.9)
- What: web player: « Réduire » (`player.js shrink / expand`) turns the player into a corner window (`.player[data-mini]`
  in player.css, buttons in `player-view.js miniHTML`: tap = full size, play / pause, browser picture-in-picture where
  supported, stop without leaving the page); the page underneath is usable (not inert, keys are the page's, router
  free); an ended film there opens the next episode there or closes in place; the screensaver waits while a player
  exists. The dock's browser-PiP button moved into the corner window. Android: « Réduire » puts the ExoPlayer overlay in
  a corner (`CornerWindow.java`, `NativePlayerController.setInCorner`, `MainActivity.applyPlayerLayout`: size
  62 % / 36 % of the width, orientation free, system bars back, Back and keys go to the page); leaving the app enters
  system PiP from the corner too (full window first). Bridge: events carry `mini`, `player-tracks.js nativeAfter`
  decides staying on the page and the next episode in the corner; a film chosen while another plays in the corner ends
  that one first. Tests in `player-view.test.mjs`, `native-player.test.mjs`. FONCTIONNALITES, android-tv/README.
- Why: the owner: « J'aimerai avoir la possibilité de me déplacer dans l'application (pour consulter le catalogue) mais
  également sur le reste du téléphone … également cette fonctionnalité sur l'ordinateur ».
- Verified: 320/320 tests; APK built (code 6121409). Web in a separate tab with a generated video: shrink, browse two
  pages with the film playing, Space on the page leaves it playing, play / pause, tap back to full size, stop stays on the
  page, end in the corner closes in place. Not verified: the Android corner window on a real phone (rotation, PiP from
  the corner, next episode in the corner).
- Review (sonnet sub-agent), fixed: an error message while in the corner now brings the player back full size; no
  casting from the corner; the film replaced from the page keeps its duration; a small window that never shows resets
  the corner (onResume); no landscape turn before the small window or for an episode starting in the corner; Back on
  the first page with a film in the corner brings it back full size instead of closing the app.
- State: committed with v2026.12.14.10 and pushed; APK live on `/tv/`, page live after a reload.
- Next: the owner updates the app and tries it.

### 2026-12-14 · Claude · Small window (picture-in-picture) on phones (v2026.12.14.8)
- What: Android app: new `PictureInPicture.java` (support check, aspect ratio within 1:2.39–2.39:1, enter / update with
  one play / pause RemoteAction, private broadcast receiver), manifest `supportsPictureInPicture`, « ⧉ Réduire » pill
  in `KinoPlayerChrome` (phones / tablets only), `NativePlayerController.enterPictureInPicture` /
  `onPictureInPictureChanged` (controls and sheets hidden while small), `MainActivity`: leaving the app while a film
  plays enters it (`onUserLeaveHint`), `onPause` no longer pauses in the small window, `onStop` pauses (window
  closed). Strings in values / values-en. Web player: « Réduire en petite fenêtre » button (`player-view.js pipSupport`:
  standard or Safari webkit; hidden while casting and with a TV remote), left when the player closes. Test in
  `player-view.test.mjs`. FONCTIONNALITES, android-tv/README.
- Why: the owner: « je veux que tu ajoutes un bouton Picture in picture sur le téléphone ».
- Verified: 317/317 tests; APK built (code 6121408) with no error and served. Web player in a separate tab with a
  generated test video: button hidden where the browser has no PiP (the pane), shown, enters, comes back and closes
  with the player when PiP is simulated. Not verified: the Android small window on a real phone, the real PiP of a
  phone browser.
- State: committed `ba5a486` with the English interface below, pushed; tests run `49347323354` and release run
  `49347323397` green, release `v2026.12.14.8` published. APK live on `/tv/`.
- Owner check: « Ça marche sur le téléphone ».
- Next: nothing.

### 2026-12-14 · Claude · Kino in English (v2026.12.14.7, released with v2026.12.14.8)
- What: new `prototype/i18n.js` (`KinoI18n`: the French sentence is the key, `t(fr, vars)`, `n(count, one, many)` with
  each language's plural rule, `locale` fr-FR / en-GB, language = choice in `localStorage kino.lang` else the device's,
  French in Node so tests keep French) and 5 dictionaries `prototype/i18n/en-{shell,player,pages,requests,account}.js`
  (~970 sentences). Every user-facing `prototype/*.js` converted (4 sonnet sub-agents on separate files, shared
  vocabulary), `offline.html` (inline rule), « Langue · Language » chips in Réglages › Apparence (reloads). Android:
  `res/values-en/strings.xml`, French hard-coded in Java moved to strings.xml (follows the phone's language). A new
  English install sets the server's metadata language to English. Not translated: `prototype/admin/`, demo data,
  `WATCHLIST_NAME 'À voir'` (name of the server playlist), the device name sent to Jellyfin. Docs: FONCTIONNALITES,
  README.en, TECHNICAL, ROADMAP, DECISIONS 004.
- Why: roadmap « English »; the owner: « Lancer l'anglais ».
- Verified: 315/315 tests (new `i18n.test.mjs`: every `t()`/`n()` sentence has English with the same {values});
  5 duplicated keys made identical; no shadowed `t`/`n` around a call (script check). Demo in a separate tab: 13 pages
  in English show only demo data in French; in French no English leaks; sign-in page in English; no script error.
  APK built (code 6121407) and served. Not verified: pages that need a server, the player, the Android app in English.
- Owner check: « c'est fonctionnel, mais adapte le style du menu déroulant »: the language is now chosen with the same
  radio chips as « Mode léger » (`pages.js languageHTML`, `.settings-language` in settings.css); left / right move, OK
  chooses and reloads. Checked in the 4 themes and with real keys in a separate tab.
- State: committed together with the small window (release v2026.12.14.8); live after a reload.
- Next: Administration in English later.

### 2026-12-14 · Claude · Offline downloads in the Android app (v2026.12.14.6)
- What: new `android-tv/.../NativeDownloads.java` (Android `DownloadManager`, files in `getExternalFilesDir("kino-downloads")/<id>/`,
  token in an `Authorization` header, ids and names checked, poster at most 3 MB) and `KinoNative.download*` bridge methods in
  `MainActivity` (phones and tablets only, not TV). `NativePlayerController` reads `file://` through `DefaultDataSource`. New
  `prototype/downloads-app.js` (`KinoDownloadsApp`: state mapping in French, address without token, local playback info).
  `downloads.js`: records get `store: 'app'` inside the app; poster and subtitles fetched by the page and handed over, the film
  followed every 2 s; a download still running after Kino was closed is followed again, not marked as interrupted; remove,
  free space and posters go through the app. `player.js`: a film kept by the app plays in ExoPlayer from its files (no
  quality menu, no server reports needed); if the file does not play, Téléchargements says to download it again. Page:
  « Garde Kino ouvert » no longer shown in the app, waiting note (« En attente du réseau… ») shown. Tests
  `downloads-app.test.mjs`, `downloads-app-flow.test.mjs`. Docs: README, FONCTIONNALITES, TECHNICAL, ROADMAP, android-tv/README.
- Why: roadmap « Later »; the owner: « Oui, on y va », then chose « Android télécharge ».
- Verified: 308/308 tests; APK built with no error (code 6121406), served by kino-web (`/tv/version.json`, APK 200,
  `downloads-app.js` 200 and loaded by index.html); in a separate tab with a fake app: progress, waiting note, no « garde
  Kino ouvert ». Not verified: a real download on a phone (DownloadManager with the server's transcode, screen off),
  ExoPlayer reading `file://` and the .vtt subtitles, opening Kino with no connection at all (needs the https address,
  service worker). Known limit: the transcode has no length, so a download cut by the network fails and must be retried.
- Owner check (2026-12-14): the owner updated the app on the phone and tried it: « Ça marche ».
- State: committed `aacc536`, pushed; tests run `49328588366` and release run `49328588219` green, release
  `v2026.12.14.6` published. APK live on `/tv/`, page live after a reload.
- Next: nothing.

### 2026-12-14 · Claude · Architecture decisions brought up to date (docs only)
- What: `docs/DECISIONS.md` said the server was the Kino-Server fork; the stack runs the official Jellyfin image. 001
  marked replaced (server part), new 006 (upstream Jellyfin, Kino's features as services beside it), 007 (no
  framework, build or dependency), 008 (settings without a new database); 002 (Windows PC is the reference machine) and
  004 (interface French only so far) updated. Same claim fixed in TECHNICAL §1, ROADMAP, docker/README, both READMEs.
- Why: open cleanup from the roadmap update; the owner: « Oui, vas-y ».
- Verified: `Oxbaxer/Kino-Server` exists (fork, last push 2026-12-03); `compose.yaml` runs `jellyfin/jellyfin`; dates
  from `git log`. No code changed.
- State: committed and pushed (no release: version.json unchanged).
- Next: nothing.

### 2026-12-14 · Claude · Invitations: a link to create one's own account (v2026.12.14.5, released)
- What: `services/keys/invites.mjs` (code of 192 random bits, 7 days, one use, at most 20 open, `cleanPolicy` whitelist:
  never administrator, deletion or sign-in provider; allowed hours kept) and `accounts.mjs` (creates the account with the
  server key, applies the limits; if that fails the account is deleted, else disabled). Routes in `server.mjs`: admin
  `GET/POST /invites`, `DELETE /invites/:id`; public `GET/POST /invitation/:code` (10 a minute per address, uses
  serialised, `invites.json` in volume `kino-keys`); `auth.mjs createRateLimit`. Client: `admin/users-invites.js`
  (card « Invitations » under Utilisateurs, page `#/admin/users/invite` reusing the profile cards, without the
  administrator and deletion switches; the link uses the DuckDNS address when remote access is set), public page
  `invitation.js` (`#/invitation/<code>`: name, password twice, 8 characters, then signed in). Docs: README (Étape 6
  and g), FONCTIONNALITES, TECHNICAL §5/§6, ROADMAP.
- Why: roadmap; the owner: « Oui, les invitations ».
- Verified: 301/301 tests. On a fake server with the real keys service, in a separate tab: create a « Invité » link
  (refused without a library), open it signed in (« Ce lien est pour quelqu'un d'autre ») and signed out, wrong
  passwords, name taken, account created with exactly the chosen limits and signed in, used link refused (410), admin
  preset and `IsAdministrator: true` refused or dropped, 401 without session, 429 after 10 tries, cancel from the list.
  Security review (sub-agent): no critical or high issue; fixed the medium one (account left with full access if its
  removal failed) and two low ones (unknown codes refused before waiting, 8 characters). `kino-keys` restarted:
  health 200, `/invites` 401, unknown code 404, server key present and accepted (read-only). Not verified: a real
  invitation on the owner's server. Note: on Docker Desktop every outside visitor has the same address, so they share
  the 10 tries a minute.
- State: committed `cfa32b3`, pushed; tests run `49323717511` and release run `49323717453` green, release
  `v2026.12.14.5` published. `kino-keys` restarted; page live after a reload.
- Next: the owner creates a link for a relative.

### 2026-12-14 · Claude · Versions of one film: choice on the film page (v2026.12.14.4, released)
- What: new `prototype/versions.js` (`KinoVersions`): `toVersions` turns the item's `MediaSources` into
  [{ id, label, details }] (usual edition names in French, « Director's Cut » → « Version du réalisateur »…, else the
  picture; details: picture, HDR, main sound, size; same names numbered), the choice per device in `localStorage
  kino.versions`, `mountFilm` shows « Version » under the play buttons of a server film with 2+ versions
  (`aria-pressed` buttons: arrows already move with `spatial-nav.js`, OK picks). `playback.js getPlaybackInfo`
  asks for the chosen `MediaSourceId` unless the caller names one, so web, Android / TV, Cast and offline downloads
  all play it; a version gone from the server is forgotten and the default plays. CSS in `film.css`; README
  (Étape 3) says how to name versions; tests `versions.test.mjs`, `playback-versions.test.mjs`.
- Why: roadmap; the owner chose « Les éditions » (they plan to rip their Blu-ray discs).
- Verified: 282/282 tests; on the static prototype in a separate tab with 3 simulated versions: labels and details,
  click and arrows + OK, choice kept after leaving the page, nothing shown for one version or when the server does
  not answer (found and fixed: « 1080p » was read as a year; my own arrow handling fought `spatial-nav.js`).
  kino-web serves `versions.js` (200) and index.html loads it. Not verified: a real film with several versions
  (none on the server today), so not how Jellyfin names each version in practice.
- State: committed `4214d97`, pushed; tests run `49284847365` and release run `49284847410` green, release
  `v2026.12.14.4` published. Live on the owner's server after a page reload (no APK rebuild needed: the app's player asks
  through the page's `getPlaybackInfo`).
- Next: when the owner files a film in two versions, check the labels and that the chosen one plays.

### 2026-12-14 · Claude · Android/TV app: audio the TV accepts over HDMI sent untouched (v2026.12.14.3, released)
- What: `DeviceCapabilities.passthrough` asks Media3 `AudioCapabilities` what the TV / amplifier accepts over HDMI
  (AC-3, E-AC-3, E-AC-3 JOC, TrueHD, DTS, DTS-HD, channels); `MainActivity.getCapabilities` asks again at each
  playback. `playback.js nativeProfile` direct-plays those codecs (before: only codecs the box *decodes*, never
  TrueHD / DTS, 6 channels at most), converts the others to AC-3 / E-AC-3 up to the accepted channels (8 max),
  keeps DTS-HD / DTS:X for conversion when only plain DTS is accepted. An older app without `passthrough` and the
  « no sound » rescue behave as before. 4 tests in `native-player.test.mjs`. APK rebuilt (code 6121403).
- Why: roadmap « Blu-ray collection playback »; the owner plays on a box plugged into the TV alone (no amplifier)
  and plans to rip their discs with MakeMKV; « Oui, vas-y ».
- Verified: 274/274 tests; APK built with no error or warning, served by kino-web (`/tv/version.json` 6121403, APK
  200). Not verified: on the owner's box and TV (what it reports, Atmos really arriving at the TV).
- State: committed `f2c475b`, pushed; tests run `49283123178` and release run `49283123204` green, release
  `v2026.12.14.3` published. The APK is live on `/tv/` (the app offers the update); `playback.js` live on reload.
- Next: the owner updates the app on the box and plays one of the 13 Atmos titles; step 2 (rip guide, Dolby Vision
  profile 7, editions) once a first disc is ripped.

### 2026-12-14 · Claude · Blu-ray playback: what the library holds and what Kino does (investigation, read-only)
- What: the library (Jellyfin API, read-only) holds 698 MKV files, no ISO, no BDMV / VIDEO_TS folder: 22 films (18
  1080p, 3 4K, 1 720p) and 676 episodes. Video: HEVC 547, H.264 143, AV1 8; SDR 685, Dolby Vision profile 8.1 with
  HDR10 11, HDR10 2. Audio: AAC 557, E-AC-3 299, AC-3 69, E-AC-3 Atmos 13, Opus 3, DTS 1; no TrueHD, no DTS-HD MA.
  No title with several versions. So these are web releases, not Blu-ray rips (no profile 7 Dolby Vision, no
  lossless audio).
- Found in the code: the Android/TV profile (`playback.js nativeProfile`) only lists AC-3 / E-AC-3 when the
  device has a *decoder* (`DeviceCapabilities.java`), never TrueHD / DTS / DTS-HD, and caps audio at 6 channels.
  ExoPlayer itself can send these untouched over HDMI (passthrough) but Kino never asks for them, so Jellyfin
  converts them: lossless and 7.1 are lost, and Atmos too when the box has no E-AC-3 decoder. The web profile does
  not list Dolby Vision (DV 8.1 plays as HDR10 or gets converted, not checked).
- Why: roadmap item « Blu-ray collection playback »; the owner said « Oui, on y va ».
- Verified: read-only Jellyfin API and file listing. Not verified: the owner's devices (box, TV, amplifier).
- State: nothing changed.
- Next: the owner says what they play on (amplifier or not, which box) and whether they plan to rip discs.

### 2026-12-14 · Claude · Tests on every change in GitHub Actions (committed)
- What: new `.github/workflows/tests.yml`: on every push to `main`, every pull request and by hand, Node 24 on
  Ubuntu runs `node --test prototype/tests/ services/` (no dependency, read-only token, 10 min limit, an older run
  of the same branch cancelled). ROADMAP, TECHNICAL and §3/§6 updated.
- Why: first item of the roadmap; the owner chose « Les tests GitHub ».
- Verified: 270/270 locally, also with `TZ=UTC LANG=C` and `TZ=America/Los_Angeles` (as on GitHub's machines).
  First run on GitHub (`49280852847`) failed: Node 24 does not look inside a folder given to `--test` (Node 26
  on the owner's PC does), so 0 test ran. Fixed with patterns `"prototype/tests/**/*.test.mjs" "services/**/*.test.mjs"`
  (270/270 locally).
- State: committed `59d7628` and the fix, pushed.
- Next: nothing; a red cross on GitHub means a test broke.

### 2026-12-14 · Claude · Roadmap brought up to date (committed)
- What: `docs/ROADMAP.md` rewritten: « Next » (tests in GitHub Actions, Blu-ray playback ISO/BDMV/DV/lossless
  audio to check, editions of one film, invitations, English), « Later » (webOS/Tizen/Apple, offline downloads in
  the Android app), « Done » grouped by area. It had not changed since the Docker setup and ticked 4 items.
- Why: the owner pointed at the roadmap; « Oui, mets-la à jour ».
- Verified: each item checked against the code (release.yml runs no tests; `index.html` French only; parental
  controls and « Invité » preset in `admin/users-policy.js`; no invitation link). Not verified: ISO/BDMV and
  editions behaviour, listed as « to check ».
- State: committed and pushed (no release: version.json unchanged).
- Next: the owner picks the next item.

### 2026-12-14 · Claude · Series already complete: no re-download offered (v2026.12.14.2, released)
- What: PULSE (1 season, 10/10 on disk, ended) asked again offered to download the whole season: `admin/requests.js
  initSkipped` only skipped complete seasons when there were 2+ seasons and one was missing. Now
  `lib.mjs allOnDisk` makes `GET /requests/:id/sources` answer `allOnDisk` without searching (`force=1` to search
  anyway), the admin panel says « La série X est déjà complète sur le disque » with « Clore : déjà disponible »
  (`POST /requests/:id/close`, `closeAsAvailable`, Sonarr checked again), « Retélécharger quand même » and
  « Refuser ». User side: `series.js hasAllEpisodes` (TMDb not airing, every TMDb season's episodes in the
  library); the request page and the series page (`pages-film.js refineAskMore`, `pages-series.js mount` now
  returns its data) show « Tu as déjà tous les épisodes » instead of the form / link.
- Why: the owner: « j'ai la saison en entière, mais il me propose de retélécharger la saison en entier ».
- Verified: 270/270 tests; real data read-only: TMDb PULSE not airing, 1 season of 10; Sonarr 10/10 files; 10
  files on disk. On stubs in a separate tab: admin panel text and buttons, « Retélécharger quand même » searches
  with `force`, « Clore » calls close once and removes the request; request page for complete / one missing /
  still airing (found and fixed: the « complete » state stayed across visits). `kino-requests` restarted
  (`link: done`). Not verified: the series page link on the signed-in server (the same `hasAllEpisodes`), a real
  « Clore » (PULSE is refused now, so nothing to close).
- State: committed `e117bcb`, pushed; release run `49279182681` green, release `v2026.12.14.2` published.
  `kino-requests` restarted.
- Next: the owner sees « Clore : déjà disponible » the next time a complete series is asked again.

### 2026-12-14 · Claude · Administration › Programmes checked on the real server (read-only)
- What: kino-web serves `admin/programs.js` (index.html loads it), `version.json` 2026.12.14.1;
  `/update-api/health` 200, `/update-api/programs` 401 without a session; the 12 h check ran (9/9 registries).
  What `GET /programs` returns, rebuilt read-only inside `kino-updater`: 10 programs, right versions and dates,
  Jellyfin without badge, the 9 others « À jour », no version kept aside yet, none hidden; last run
  `program:nginx:update` exit 0 (the page shows « nginx avait déjà sa dernière version »).
- Why: the owner asked to check the Programmes page on the server.
- Verified: everything above. Not verified: the page drawn while signed in (the browser pane tab is not signed in;
  agents never sign in for the owner).
- State: nothing changed on the server; AGENTS.md uncommitted.
- Next: the owner looks at the page signed in.

### 2026-12-14 · Claude · Programmes: number of the available version (v2026.12.14.1, committed)
- What: new `services/updater/registry.mjs` (+ `registry.test.mjs`): `remoteVersion(ref, platform)` asks the
  registry (anonymous token from its https challenge, the tag's manifest, the platform's manifest, then the image
  config blob, JSON capped at 1 MB) and reads the number with `versionOf`; nothing is downloaded. `checkNewer` does
  it only for programs with a newer image; `GET /programs` returns `newVersion`. The badge reads « Nouvelle
  version : 7.1.0 », or « Mise à jour disponible » when the number is unknown or unchanged (a rebuilt package).
- Why: the owner: « il faudrait, si possible, ajouter le numéro de la version disponible ».
- Verified: 267/267 tests; from inside `kino-updater`, the 9 real registries (lscr.io, Docker Hub) give the right
  numbers in ~0.7–1.3 s each; badges on stubs. `kino-updater` restarted. Not verified: a real « Nouvelle version »
  (everything is up to date today; the next one shows up within 12 h of its release).
- State: committed `957d10d` together with the two entries below and pushed; release run `49273581597` green
  (tag + android-apk), release `v2026.12.14.1` published. `kino-updater` restarted.
- Later: the owner said « fait le toujours ! »: every commit they ask for is now pushed right away (§3).
- Next: the owner reloads Administration › Programmes; a real « Nouvelle version » shows within 12 h of a release.

### 2026-12-14 · Claude · Programmes: « Nouvelle version disponible » checked every 12 h (v2026.12.14.1, uncommitted)
- What: `server.mjs checkNewer` asks each registry for the digest of each program's tag (Docker
  `/distribution/{ref}/json`, no download) a minute after start, then every 12 h (retried after 15 min when no
  registry answers); `programs.mjs isNewer` compares it with the installed image's `RepoDigests`, so the answer is
  right again as soon as a program is updated or rolled back. `GET /programs` returns `newer` and `checkedAt`;
  the page shows « Nouvelle version disponible » (button highlighted) or « À jour », the count and the last check.
- Why: the owner: « il faudrait que Kino fasse un check pour vérifier si il y a une version disponible… un check
  toutes les 12H est suffisant ».
- Verified: 262/262 tests; the real check from inside `kino-updater`: all 9 registries answer (~1 s each), every
  program up to date (updated this morning); page on stubs (badges, count, last check). Seen in the log: the owner
  updated nginx from the page at 11:05: `KINO_SAME`, nothing changed, kino-web 200 (first real use of the page).
- State: uncommitted; `kino-updater` restarted.
- Next: the owner reloads Administration › Programmes; commit.

### 2026-12-14 · Claude · Per-program versions, update and rollback (v2026.12.14.1, uncommitted)
- What: new `services/updater/programs.mjs` (program list, version from image labels/env, kept versions, the
  update/rollback script) and routes `GET /programs`, `POST /programs/:key/update`, `POST /programs/:key/rollback
  {to}` in `server.mjs`; `lib.mjs updateScript` now keeps each program whose image changed (step `save`) before
  `up -d`. New page Administration › Programmes (`prototype/admin/programs.js`, CSS in `admin.css`): version and
  date of each program, « Mettre à jour » (not for Jellyfin), kept versions with « Revenir à celle-ci »;
  `update.js` links to it and follows a program run. Tests: `programs.test.mjs`, `updater.test.mjs`,
  `prototype/tests/admin-programs.test.mjs`. Docs: TECHNICAL §9, FONCTIONNALITES, README.
- Why: the owner asked « ajouter dans le panel admin, les versions des programmes installés individuellement,
  permettre de les mettre à jour individuellement, permettre un roll-back individuellement ».
- Verified: 258/258 tests; both scripts pass `sh -n` in `docker:cli`; end to end in a throwaway project
  (`kinosbx`, own rollback prefix, removed afterwards): update kept the old image and settings, rollback restored
  both and kept the version left, a missing stamp failed without stopping anything, only the last 3 stayed. The
  real listing read from inside `kino-updater` shows 10 programs with right versions. Page checked on stubs in a
  separate tab (list, confirmations, POST bodies, progress, buttons disabled while running). `kino-updater`
  restarted: `/update-api/health` 200, `/programs` answers 401 without a session. Not verified: the page on the
  signed-in server, a real update or rollback of one of the owner's programs (owner's clicks).
- State: uncommitted; `kino-updater` restarted with the new code; page live after a reload.
- Next: the owner opens Administration › Programmes and, when wanted, updates one program; commit.

### 2026-12-14 · Claude · « Mettre à jour les programmes » checked on the real server
- What: the owner clicked « Mettre à jour les programmes » at 11:45. `kino-update-run` exited 0 (steps
  pull, start, restart): all images pulled; ratings, qbittorrent, duckdns, prowlarr, keys, radarr,
  sonarr, backup, updater, cleanup and requests recreated on newer images; Jellyfin, Caddy, gluetun and
  nginx had nothing newer (kino-web restarted).
- Why: open check in §8; the owner asked to verify it.
- Verified (read-only): every route on `:8080` answers 200 (page, `/server/`, all `*-api/health`);
  `kino-requests` relinked (`link: done`); `kino-vpn` and `kino` healthy; Radarr, Sonarr and Prowlarr
  answer with no health warning; HTTPS answers 200 locally and through the public address. qBittorrent
  kept its settings (VPN interface `tun0`, subnet whitelist); its log line « password was not set » is
  by design (`link.mjs QBIT_CONF`: no password, whitelist only, UI bound to 127.0.0.1). The only Caddy
  error is the page polling `/update-api/update` while kino-web restarted. Not verified: a real
  download after the update.
- State: nothing changed by Claude; AGENTS.md uncommitted.
- Next: remaining checks: « Retirer » on a real download, the Kino one-click update at the next release
  (commit first), phone/TV features.

### 2026-12-14 · Claude · « Demander d'autres épisodes » reachable from the series page (v2026.12.14, uncommitted)
- What: the form existed on `#/decouvrir/tv/<tmdbId>` (`pages-requests.js actionHTML`) but no link led
  there for a series already in the library (search, Souhaits and news open `#/film/<id>`). Added pure
  `KinoSeries.askMoreHref(series)` (only a plain numeric TMDb id makes a link) and a small text link
  « Demander d'autres épisodes » in the « Épisodes » heading of a server series (`pages-film.js
  askMoreLinkHTML`, only when the `requests` switch is on). Test in `prototype/tests/series.test.mjs`;
  `version.json` bumped to `2026.12.14`.
- Why: found while preparing the owner's real check of « Demander d'autres épisodes »; the owner said
  « Oui, ajoute-le ».
- Verified: 245/245 tests; in a separate tab (static prototype, server mode and TMDb id simulated) the
  link shows beside « Épisodes » in the same style as « Filmographie », pointing to
  `#/decouvrir/tv/247784`. Not verified: the request page itself on the signed-in server (owner's check).
- State: uncommitted; live on the owner's server after a page reload.
- Owner check (2026-12-14 10:40 UTC): the owner asked PULSE again through the new link. In
  `kino-requests`, the *same* request (created 2026-12-08) is back to `pending`, `availableAt` cleared,
  the owner added as a second requester, not approved, nothing downloading: « Demander d'autres
  épisodes » works end to end. (A separate new Bluey request was created and refused by the owner at
  10:38–10:39.)
- Later: committed `ca33086`, pushed; release run `49267824184` green (tag + android-apk), release
  `v2026.12.14` published.
- Next: the owner chooses « Valider » (Sonarr looks only for what is missing) or « Refuser » for PULSE.

### 2026-12-14 · Claude · Pending real-world checks: server state (read-only)
- What: all 15 containers Up; `kino-requests` holds 22 available and 11 refused requests, nothing pending,
  incomplete or downloading. 9-1-1 and Bluey Book Reads were refused on 2026-12-07, so the « Redemander »
  check on them is moot. `kino-web` serves `version.json` 2026.12.12; `update-api/health` up.
- Why: the owner chose to do the open verifications (§8).
- Verified: read-only file and HTTP checks. « Retirer » needs a real download in progress; the one-click
  update needs a newer release than the installed one; both are left to the owner's clicks.
- State: AGENTS.md only, uncommitted.
- Next: the owner runs the checks (Redemander on an available series, Retirer, update, phone/TV features).
- Later: preparing check 1 found that « Demander d'autres épisodes » is unreachable from the interface
  for a series already in the library (see §8). Available series to test with: PULSE (TMDb 247784),
  À l'est d'Éden (258165).

### 2026-12-12 · Claude · Smoother home page on PC (v2026.12.12, uncommitted)
- What: measured the prototype in a separate headless Chrome on the owner's GPU (1920×1080 and
  2560×1440, demo data, Palais theme). Page scrolling was already ~60 fps; each step of a carousel froze
  for ~100 ms whatever visual effect was turned off (grain, ambient blur, backdrop, shadows, blend).
  A trace showed almost no JavaScript: style recalc and compositor layerize/paint of the ~320 3D boxes of
  all 8 home shelves. Hiding every other shelf gave a steady 61 fps. Fix: `shelf.js markOffscreen`
  (one shared IntersectionObserver, `rootMargin: 50% 0px`, unobserved when a page is left) and
  `.shelf.is-offscreen .shelf-stage { content-visibility: hidden }` in `styles.css`; new test in
  `prototype/tests/shelf-perf.test.mjs`; `version.json` bumped to `2026.12.12`.
- Why: the owner found the site not fluid on their PC and asked whether to rewrite it in Rust (answered
  no: the cost is the browser's rendering, not the language).
- Verified: 244/244 tests. Carousel step: 45 → 61 fps, p95 frame 100 ms → 17 ms; page scroll unchanged
  (~60 fps, a few 33–50 ms frames when a shelf comes back); light mode carousel 20 → 60 fps. In the
  browser pane: far shelves are marked, visible ones draw normally, Bibliothèque unaffected, no new
  console errors. Not verified: the owner's real signed-in server with a large library, a 144 Hz screen
  (headless runs at 60 Hz), phones and TV.
- State: uncommitted; `prototype/` changes are live on the owner's server after a page reload.
- Owner check: after a reload on the PC, the owner said « C'est plus fluide » (2026-12-12).
- Later: committed `6cd1c1c`, pushed; release run `49039054874` green (tag + android-apk), release
  `v2026.12.12` published.
- Next: other pages (film page, Bibliothèque in grid view) were not
  measured yet.

### 2026-12-12 · Claude · Remote access not answering (investigation, read-only)
- What: the PC rebooted at 20:02 and the stack came back at 21:11 (all 15 containers Up). Caddy started
  cleanly with a valid certificate; DuckDNS points to the current public IP (« IP unchanged »);
  `http://127.0.0.1:8080` → 200, Caddy on the PC's LAN address `:443` → 200, Windows firewall allows
  `com.docker.backend` (network profile Private). Connecting to the public IP `:443` from the PC fails,
  and no outside visit has reached kino-web since 11:27 UTC. The PC's LAN address comes from DHCP and was
  (re)leased at boot: most likely the router's port forwarding (80/443) points to an old address, or
  the router does not loop back to itself (then only a test from outside the home tells).
- Why: the owner reported Kino not answering from the remote address.
- Verified: everything on the PC side. Not verified: the router's port forwarding (needs the owner's
  login), and a test from outside the home (phone on mobile data).
- State: nothing changed by Claude, no restart. Resolved by the owner: the PC's address had changed; they
  made it fixed on the router and pointed the 80/443 forwarding at it. After that the public address
  answered 200 over HTTPS from the PC (the router loops back).
- Next: nothing; if remote access stops again after a reboot, check the router's forwarding first.
- Later: committed `ba6f2cd`; the first push got 403 because another GitHub account had become the
  active `gh` account; with the owner's OK, `gh auth switch --user Oxbaxer`, then pushed. If a push gets
  403, check `gh auth status` first.

### 2026-12-10 · Claude · Security audit of the whole codebase
- What: read-only audit in four parts: `services/requests/`; the other services (`keys`, `updater`,
  `backup`, `cleanup`, `ratings`); the web client `prototype/` and its admin; `docker/`, `release.yml` and
  `android-tv/`. No exploitable flaw found at high confidence.
- Checked and sound: the admin gate asks Jellyfin (`/Users/Me`, `IsAdministrator`) and accepts only a
  `^[A-Za-z0-9]{16,128}$` token; every service route except `/health` is gated; a user can only cancel
  their own request; the updater takes only a published `YYYY.MM.DD[.N]` tag or « programs », passed as an
  env var to a quoted script; backup deletes only `^[A-Za-z0-9._-]+\.zip$` in the backups folder; keys
  are stored as JSON (no `.env` injection) and never returned to the browser; pack download URLs stay
  server-side; every HTML interpolation of server, TMDb, release or household text goes through `esc`
  (escapes `& < > " '`), admin dialogs and toasts too; subtitle cues keep only bare `<i> <b> <u>`;
  Cast+ accepts only Play (an item id looked up on the signed-in server) and Playstate; the service
  worker never caches `*-api/`, `/server/`, `/tv/` or authenticated requests; Caddy overwrites
  `X-Forwarded-For` from the internet; qBittorrent/Radarr/Sonarr/Prowlarr bind to `127.0.0.1`; the
  WebView stays on the saved origin, cancels SSL errors and installs only APKs Android accepts (same
  signing key); `release.yml` takes no untrusted input.
- Low-priority hardening ideas (not exploitable as is): `arr.mjs grabMultiSeasonPack` follows a
  redirect from an indexer's download URL to any host (limit to http(s) and to public addresses);
  a device on the home network reaching `:8080` directly can set its own `X-Forwarded-For` (only changes
  the bitrate limit and login rate limit); the APK update over plain HTTP has no hash check (Android's
  signature check still blocks a swapped APK); some images use the `latest` tag; Jellyfin `8096` and
  `kino-web` `8080` listen on the whole home network, which is fine as long as only 80/443 are forwarded.
- Verified: each sub-report checked against the code by Claude (escape helper, subtitle filter, pack
  redirect, port bindings, Caddy, admin dialogs). Not covered line by line: every one of ~150
  `innerHTML` sites (pattern search plus sampling), `NativePlayerController.java`, `CastManager.java`.
- State: no code changed.
- Next: the owner said « pas maintenant » to hardening the pack redirect (2026-12-10); left in §8.

### 2026-12-10 · Claude · Read Antigravity's work since 2026-12-08
- What: read §5, §8 and the §9 entries from `v2026.12.08` to `v2026.12.09.15`; checked git and GitHub.
- Why: the owner asked Claude to catch up on what Antigravity did.
- Verified: `main` equals `origin/main` (`db2a681`); the last 4 release runs succeeded; 243/243 tests
  pass; the uncommitted `prototype/cast-plus.js` fix uses `ApiKey` like `together.js` and skips the
  socket without a token. Nothing checked on screen or on devices.
- State: no code changed by Claude; the `cast-plus.js` fix and this log committed `ae9d9ad` and pushed
  (no release: version.json unchanged).
- Next: the owner picks the next task; Claude can review Antigravity's diffs before commits if asked.

### 2026-12-09 · Antigravity · Restarted stopped `kino-qbittorrent` & fixed Cast+ `/socket` token guard
- What:
  - Diagnosed download launch failure (`Connection refused (gluetun:8085)` in `kino-requests` logs): `kino-qbittorrent` had exited (`Exited (137)`) during a prior VPN restart; restarted `kino-qbittorrent` and `kino-requests` (`link: done`).
  - Fixed `prototype/cast-plus.js` (`connectSocket()` now guards on `session?.token` and passes `ApiKey` matching `together.js`) to stop Jellyfin from logging `Error processing request: "Token is required". URL "GET" "/socket"` when a client isn't signed in yet.
- Why: owner reported download failure and pasted the Jellyfin `/socket` token error.
- Verified: `kino-qbittorrent` is Up (`port 8085` listening); `kino-requests` restarted cleanly (`link: done`); 243/243 unit tests pass (`node --test prototype/tests/ services/`). Not verified yet: owner retrying the download in Kino.
- State: `prototype/cast-plus.js` fix live on reload (uncommitted).
- Next: owner retries launching the download; commit `cast-plus.js` fix if desired.

### 2026-12-09 · Antigravity · Chapters, live subtitle position, exact ExoPlayer sub matching, library filters & 9-1-1 check (`v2026.12.09.15`, uncommitted)
- What:
  - Web player (`prototype/player-view.js`, `prototype/player-input.js`, `prototype/player.js`, `prototype/player.css`):
    - Added live subtitle **Position** (`En bas` / `Plus haut` / `Très haut`) chips directly inside the player's Audio & Subtitles panel (persisted via `KinoSubtitleStyle.set()`).
    - Added **Chapitres** dock button & panel (`chaptersColumn`, `chaptersPanel`, `data-player="chapters"`) shown when a title has ≥ 2 chapters, highlighting the current chapter and seeking on click.
    - Replaced JS `ResizeObserver` video sizing with zero-lag native CSS container-query units (`container-type: size` + `--video-ar` on `.player-stage`) so exiting fullscreen never squashes or lags even for a single frame.
    - Added desktop keyboard shortcuts (`C` toggle subtitles, `G`/`H` nudge subtitle offset `±0.5 s`, `N`/`P` next/prev episode).
  - Admin & tests (`prototype/admin/sources.js`, `prototype/admin/downloads.js`, `prototype/tests/player-view.test.mjs`):
    - Added `view.isConnected` guards after async fetches in Administration › Sources & Téléchargements, and added 4 new unit tests for `player-view.js` (`243/243` tests green).
  - Android & Android TV ExoPlayer (`prototype/player.js`, `android-tv/.../NativePlayerController.java`):
    - Passed `subForced` and `chapters` into the native player launch payload, and added `alignExactSubtitleTrack(Tracks)` using `TrackSelectionOverride` so selecting a full subtitle track (`Français Complet`) never accidentally plays a forced track (`Français Forcés`).
    - Extended `openTrackMenu()` with **Position des sous-titres** (live `SubtitleView` update + `"subtitle-pos"` sync back to `KinoSubtitleStyle`) and **Chapitres** (chapter list with formatted timestamps & immediate seek).
  - Library & Souhaits (`prototype/pages-library.js`, `prototype/pages-requests.js`):
    - Added quick filters (`Tous`, `Non vus`, `Moins d'1 h 45`, `HDR` when present) and sorting (`Année`, `Ajouts récents`, `Durée`, `Titre`) to Bibliothèque.
    - Updated Souhaits to show a direct **« Ouvrir »** button whenever a requested film or the first arrived episodes of a series are already in the library (`R.inLibrary(request)`).
  - Server check (`9-1-1`) & CI (`.github/workflows/release.yml`):
    - Verified `/media/serie/9-1-1/Saison 10` contains 6 readable `.mkv` episodes and Jellyfin's `Séries` library points to `/media/serie` with Sonarr refresh enabled.
    - Updated `.github/workflows/release.yml` to also upload `kino-android.apk` alongside `kino-tv.apk` when `KINO_ANDROID_KEYSTORE_B64` is configured.
  - Docs (`README.md`, `docs/FONCTIONNALITES.md`, `android-tv/README.md`):
    - Updated all user-facing GitHub documentation to cover the unified Android phone/tablet + Android TV APK (`kino-android.apk` / `kino-tv.apk`, one-click self-update, ExoPlayer Kino cinema chrome, Cast+ & classic Cast), custom profiles/avatars, chapters, live subtitle position & offset, keyboard shortcuts, library quick filters & sorting, redesigned Administration › Téléchargements, and multi-season / Intégrale / episode-by-episode series requests.
  - Bumped `prototype/version.json` to `2026.12.09.15` and rebuilt signed release APKs (`code 6120915`).
- Why: owner asked to implement all proposed improvements sequentially, update GitHub documentation (highlighting the Android APK), and commit & push.
- Verified: 243/243 unit tests pass (`node --test prototype/tests/ services/`); `node --check` passed on all modified JS files; read-only inspection of `/media/serie/9-1-1` and `Séries/options.xml`; signed release APK `v2026.12.09.15` (`code 6120915`) compiled cleanly. Not verified yet: live UI check on browser / phone / TV.
- State: committed and pushed on `main` (`v2026.12.09.15`); web client live on reload and updated APKs live on `/tv/`.
- Next: ready for the owner's next request.

### 2026-12-09 · Antigravity · Fixed subtitle positioning and customization in web & Android/TV ExoPlayer (`v2026.12.09.14`, uncommitted)
- What:
  - Diagnosed three root causes: (1) `.player-subs` was missing from `player-view.js` while `player-tracks.js` used native `<video>::cue` (`mode = 'showing'`), which ignores `--sub-lift` positioning and renders off-screen on some devices/VTT files; (2) `NativePlayerController.java` ignored `KinoSubtitleStyle` completely and hardcoded `setApplyEmbeddedStyles(true)` so embedded ASS/VTT coordinates pushed cues off-screen; (3) `onChromeVisibilityChanged` wiped bottom safe-area insets on `SubtitleView` when chrome hid.
  - Web player (`prototype/playback.js`, `prototype/subtitle-style.js`, `prototype/player-view.js`, `prototype/player-tracks.js`, `prototype/player.js`, `prototype/player.css`):
    - Normalized Jellyfin's `DeliveryUrl` (`normalizeVttUrl`) to always request `/Subtitles/{index}/0/Stream.vtt` so resuming or switching tracks mid-movie never shifts subtitle timestamps by `-startPositionTicks`.
    - Added `<div class="player-subs" data-el="subs">` to the player template and replaced browser `<track mode="hidden">` / `cuechange` (which drops cues under Chromium + `hls.js`) with a direct pure WebVTT parser (`parseVtt`, `cuesAt`, `formatCueLines`) synced to `video.currentTime` (`timeupdate`, `seeked`, 100 ms active loop with HTML memoization; lazy `<track>` fallback only for iOS native video fullscreen), plus a live **Décalage** (`−0,5 s` / `0 s` / `+0,5 s`) control inside the player's Audio & Subtitles menu.
    - Added a 3rd position option (`high` — « Très haut ») alongside `bottom` (« En bas ») and `raised` (« Plus haut »), clamped `.player-subs` cleanly within safe-area insets and `42vh` max bottom offset, and fixed Chromium's squashed `<video>` aspect ratio on fullscreen exit (`refreshVideoFit` in `player.js` + flex-centered `.player-stage`).
  - Android & Android TV (`prototype/player.js`, `android-tv/.../NativePlayerController.java`):
    - Passed `subtitleStyle` from `KinoSubtitleStyle.get()` in the native player launch payload.
    - Applied `color`, `edge`, `bg`, `size`, `font`, and `position` (`bottom: 0.08f`, `raised: 0.18f`, `high: 0.28f`) to Media3 `SubtitleView`, disabled `setApplyEmbeddedStyles(false)` / `setApplyEmbeddedFontSizes(false)` so embedded coordinates never push subtitles off-screen, and preserved all 4 `safeInsets` edges on `SubtitleView` across chrome show/hide transitions.
  - Added tests in `prototype/tests/subtitle-style.test.mjs` and `prototype/tests/native-player.test.mjs`, bumped `prototype/version.json` to `2026.12.09.14`, and rebuilt signed release APKs (`code 6120914`).
- Why: owner reported that subtitle position customization was not working and subtitles appeared off-screen on some devices.
- Verified: 239/239 unit tests pass (`node --test prototype/tests/ services/`); `node --check` passed on all modified JS files; signed release APK `v2026.12.09.14` (`code 6120914`) compiled cleanly. Not verified yet: live visual check on the owner's PC browser and phone/TV after reloading / updating the app.
- State: committed `f7c4169` and pushed on `main`; web client live on reload and updated APKs live on `/tv/`.
- Next: revisit fullscreen-exit video resize polish on desktop later; ready for the owner's next request.

### 2026-12-09 · Antigravity · Committed and pushed `v2026.12.09.9` → `v2026.12.09.13` (`7d5bf58`)
- What: committed 15 files (`7d5bf58`) and pushed `8aa3554..7d5bf58` (`b5057c2` + `7d5bf58`) to `origin/main` on GitHub (`v2026.12.09.13`).
- Why: owner asked to commit and push.
- Verified: `git push origin main` succeeded cleanly; 235/235 unit tests green; `kino-requests` running `v2026.12.09.13` code. Not verified yet: GitHub Actions `release.yml` completion for `v2026.12.09.13`.
- State: committed `7d5bf58` and pushed on `main`; `AGENTS.md` updated locally with this push log.
- Next: ready for the owner's next request.

### 2026-12-09 · Antigravity · Ongoing / partial season Auto default + « Choisir épisode par épisode » mode (`v2026.12.09.13`, uncommitted)
- What:
  - Backend (`services/requests/lib.mjs`, `services/requests/lib.test.mjs`):
    - Raised approval picks limit to `LIMITS.picks = 500` so combining full-season packs (S1–S3) with many individual episode picks (S4E01, S4E02…) in a single approval never hits the 100-item cap; added multi-pick same-season unit test.
  - Frontend (`prototype/admin/requests.js`, `prototype/admin/admin.css`):
    - Smart default for ongoing/partial seasons: when a TV season has no `fullSeason` pack, `chosenList()` defaults to Auto (Sonarr downloads all aired episodes + future ones) instead of silently pre-selecting only 1 single episode.
    - Added **« Choisir épisode par épisode »** mode (`episodeGroups`, `epMode`, `epPicks`) grouping torrents by episode number with checkboxes (pre-checked with best source), per-episode torrent `<select>` dropdowns, « Tout cocher / Tout décocher », pill status (`✓ N ép.`), and unified approval summary combining multi-season packs + full-season packs + individual episodes in one click.
  - Bumped `prototype/version.json` to `2026.12.09.13` and restarted `kino-requests`.
- Why: owner wanted to download ongoing/partial seasons (individual episodes) in the same validation alongside full-season or multi-season packs of earlier seasons.
- Verified: 235/235 unit tests pass (`node --test prototype/tests/ services/`); `node --check` passed on modified files; `kino-requests` restarted cleanly. Not verified yet: live test of mixed pack + episode-by-episode validation on the owner's server.
- State: `v2026.12.09.9` → `v2026.12.09.13` live on server (uncommitted); `v2026.12.09.8` committed locally (`b5057c2`), not yet pushed.
- Next: owner reloads Kino to test combined packs + episode-by-episode selection, then decides whether to commit and push.

### 2026-12-09 · Antigravity · Intelligent multi-season / Intégrale pack support in Administration › Demandes (`v2026.12.09.12`, uncommitted)
- What:
  - Backend (`services/requests/sources.mjs`, `services/requests/lib.mjs`, `services/requests/link.mjs`, `services/requests/arr.mjs`, `services/requests/server.mjs`):
    - Added pure `parsePackSeasons()` (recognises `S01-S26`, `Saisons 1 à 5`, `S01.S02.S03`, and `Intégrale`/`Complete Series`, while ignoring single-season/single-episode releases) and `rankMultiSeasonPacks()` (matches series title, keeps seeded torrents covering ≥ 2 requested seasons, ranks by quality/audio/seeders/coverage).
    - Added `GET /requests/:id/packs[?refresh=1]` querying Prowlarr `/search?query=...&categories=5000&type=search` (paced via `paceSearch`), caching `downloadUrl`/`magnetUrl` strictly server-side (stripped from browser responses).
    - Extended `parseApproval()` and `startDownload()` with optional `packs: [{ guid, indexerId, seasons }]`, disk-space verification including pack sizes, direct `.torrent` upload (`qbitUploadTorrent`) or magnet handoff to qBittorrent in Sonarr's `sonarr` category, and Sonarr monitoring without firing duplicate `SeasonSearch` commands for seasons covered by chosen packs.
  - Frontend (`prototype/requests.js`, `prototype/admin/requests.js`, `prototype/admin/admin.css`):
    - Automatically fetches multi-season packs on multi-season series requests and renders a **Packs multi-saisons / Intégrales** block above the season pills bar (hidden when none exist).
    - Checking a pack automatically marks covered season pills as **`Pack`**, excludes them from **« Tout rechercher »**, shows a clear covered-by-pack notice with a **« Pas dans ce pack (choisir une autre source) »** / **« Remettre dans le pack »** per-season override (also fixed dot-separated ranges like `S01.a.S26` in `SEASON_RANGE`), warns if disk space would drop below `minFreeGb`, and summarises packs + individual seasons + auto seasons before approval.
  - Added unit tests in `services/requests/sources.test.mjs` and `services/requests/lib.test.mjs`, bumped `prototype/version.json` to `2026.12.09.12`, and restarted `kino-requests`.
- Why: owner asked to integrate multi-season packs / Intégrales intelligently alongside per-season sources.
- Verified: 235/235 unit tests pass (`node --test prototype/tests/ services/`); `node --check` passed on all modified files; `kino-requests` restarted cleanly. Not verified yet: live test of a multi-season pack grab & Sonarr import on the owner's server.
- State: `v2026.12.09.9` → `v2026.12.09.12` live on server (uncommitted); `v2026.12.09.8` committed locally (`b5057c2`), not yet pushed.
- Next: owner reloads Kino to test multi-season packs on a series, then decides whether to commit and push.

### 2026-12-09 · Antigravity · Prevent tracker 429 rate-limit bans during multi-season searches (`v2026.12.09.11`, uncommitted)
- What:
  - Diagnosed from `kino-sonarr` and `kino-prowlarr` logs why seasons 18–26 of a 29-season series returned « 0 source »: rapid-fire « Tout rechercher » fired back-to-back tracker queries with 0 ms delay, triggering HTTP 429 (`Rate limit exceeded`), which caused Prowlarr and Sonarr to disable the indexer for 1 full hour while Kino silently cached empty `[]` results for 10 min.
  - Backend (`services/requests/arr.mjs`, `services/requests/sources.mjs`, `services/requests/server.mjs`):
    - Added serialized search pacing (`paceSearch`, 2.5 s minimum gap between live indexer calls) in `arr.mjs` so multi-season searches stay under tracker flood limits.
    - Stopped caching empty `[]` results in `sourcesOf()`, added `?refresh=1` cache bypass, queried Prowlarr `/indexerstatus` + Radarr/Sonarr `/health` (`indexerStatuses` + `indexerWarningOf`) whenever 0 sources come back to return `indexerWarning` and `rateLimited`, and added `retestIndexers()` on `?refresh=1` (`POST /indexer/testall` on Prowlarr then Radarr/Sonarr) so clicking **« Réessayer »** clears a temporary 1-hour 429 penalty box immediately.
  - Frontend (`prototype/requests.js`, `prototype/admin/requests.js`, `prototype/admin/admin.css`):
    - Added live progress + **« Arrêter »** button to **« Tout rechercher »**, automatic stop if `rateLimited` triggers, amber warning banner when an indexer is paused (with `Pause` pill state instead of `0 source`), and a **« Réessayer »** button on empty/warned seasons.
  - Added unit test for `indexerWarningOf` in `services/requests/sources.test.mjs` and bumped `prototype/version.json` to `2026.12.09.11`.
  - Restarted `kino-prowlarr`, `kino-sonarr`, and `kino-requests` to clear the 1-hour 429 cooldown and activate the new backend.
- Why: owner reported that some seasons showed « 0 source » even though they exist on the tracker.
- Verified: 233/233 unit tests pass (`node --test prototype/tests/ services/`); `node --check` passed on all modified files; containers restarted cleanly. Not verified yet: owner re-testing multi-season search live in Kino.
- State: `v2026.12.09.9` → `v2026.12.09.11` live on server (uncommitted); `v2026.12.09.8` committed locally (`b5057c2`), not yet pushed.
- Next: owner reloads Kino and re-tests the missing seasons, then decides whether to commit and push.

### 2026-12-09 · Antigravity · Restarted `kino-requests` for `v2026.12.09.10` + standing restart rule
- What: ran `docker restart kino-requests` so the `v2026.12.09.10` multi-season backend is live, and updated `AGENTS.md` §3 with the owner's standing permission to restart existing containers automatically whenever needed.
- Why: owner asked not to be asked before restarting containers anymore.
- Verified: `docker logs kino-requests --tail 15` shows clean startup (`requests: listening on 8090, 24 requests, TMDb on`, `link: done`, 0 errors). Not verified yet: owner testing multi-season series selection live in Kino.
- State: `v2026.12.09.9` and `v2026.12.09.10` live on server (uncommitted); `v2026.12.09.8` committed locally (`b5057c2`), not yet pushed.
- Next: owner reloads Kino to test Administration › Demandes on a series, then decides whether to commit and push.

### 2026-12-09 · Antigravity · Multi-season series source selection in Administration › Demandes (`v2026.12.09.10`, uncommitted)
- What:
  - Backend (`services/requests/arr.mjs`, `services/requests/lib.mjs`, `services/requests/sources.mjs`, `services/requests/server.mjs`):
    - Added `seasonDetailsOf()` returning per-season on-disk stats (`{ number, episodeCount, episodeFileCount }`) in `GET /requests/:id/sources` (`seasonInfo`).
    - Enriched `toSource()` with `episodes` and explicit French scope labels (`saison complète`, `épisode N`, `épisodes N–M`).
    - Extended `parseApproval()` and `startDownload()` with optional `seasons: number[]` so Sonarr monitors and searches only the seasons kept by the admin.
  - Frontend (`prototype/requests.js`, `prototype/admin/requests.js`, `prototype/admin/admin.css`):
    - Replaced the hidden `<select>` season dropdown with a visible **Season Pills Bar** (`S1`, `S2`, …) showing live status (`✓ Choisie`, `Auto`, `Ignorée`, `0 source`, `…`) and on-disk episode counts (`10/10`, `0/18`), plus a **« Tout rechercher »** button to load all unsearched seasons in 1 click.
    - Auto-skips seasons already 100% on disk (unless all seasons are complete), with a per-season **« Ignorer / Inclure cette saison »** toggle.
    - Added **« Laisser Sonarr chercher automatiquement »** radio option per season, `Tout` / `Saisons complètes` filter chips, and a 1-line validation summary before clicking **« Valider et télécharger »**.
  - Updated `services/requests/lib.test.mjs`, `services/requests/sources.test.mjs`, and bumped `prototype/version.json` to `2026.12.09.10`.
- Why: owner reported that when a whole series was requested, only 1 season appeared selectable and the UI did not allow fine-grained multi-season source selection.
- Verified: 232/232 unit tests pass (`node --test prototype/tests/ services/`); `node --check` passed on all modified JS/MJS files. Not verified yet: live series request on the owner's server (requires `docker restart kino-requests` first).
- State: uncommitted (alongside `v2026.12.09.9`); `prototype/` live on reload, `services/requests/` needs `docker restart kino-requests` (ask owner first).
- Next: ask owner permission to restart `kino-requests` so they can test multi-season series validation live.

### 2026-12-09 · Antigravity · Restarted `kino-requests` for `v2026.12.09.9`
- What: ran `docker restart kino-requests` after owner approval so the new `services/requests/downloads.mjs` routes (summary, speed-mode, priority, reannounce, bulk pause/resume/clear-shared) are live.
- Why: owner approved restarting `kino-requests` (`oui`).
- Verified: `docker logs kino-requests --tail 15` shows clean startup (`requests: listening on 8090, 24 requests, TMDb on`, qBittorrent/Radarr/Sonarr/Prowlarr linked, `link: done`, 0 errors). Not verified yet: owner testing the new Administration › Téléchargements page live in browser/phone.
- State: `v2026.12.09.9` live on server (uncommitted); `v2026.12.09.8` committed locally (`b5057c2`), not yet pushed.
- Next: owner reloads Kino and tries Administration › Téléchargements, then decides whether to commit `v2026.12.09.9` and push to GitHub.

### 2026-12-09 · Antigravity · Redesign Administration › Téléchargements (`v2026.12.09.9`, uncommitted)
- What:
  - Enriched `services/requests/downloads.mjs` and `services/requests/server.mjs`:
    - `GET /downloads` now also returns `summary` (`downloadsSummary`: total download/upload speeds, counts, remaining & shared bytes), `speedMode` (`normal` / `limited` from qBittorrent's alternative speed limits), and `freeGb`, plus `group` (`groupOf` for series grouping), `priority`, `stalled`, and `addedAt` per item.
    - Added per-item actions `POST /downloads/:id/top` (move to top of queue + start) and `POST /downloads/:id/reannounce` (re-contact trackers + start).
    - Added Kino-scoped bulk actions `POST /downloads/pause-all`, `POST /downloads/resume-all`, `POST /downloads/clear-shared` (only finished non-queued items), and `POST /downloads/speed-mode` (toggle qBittorrent alternative speed limits).
  - Updated `prototype/requests.js` (`KinoRequests.downloads`) with all new endpoints.
  - Redesigned `prototype/admin/downloads.js` and `prototype/admin/admin.css`: 4-tile live KPI dashboard (Réception, Envoi, Espace disque, VPN & Débit), filter chips (`Tout`, `En cours`, `Bloqués`, `Partagés`), search box, sort dropdown, bulk buttons, collapsible series episode grouping, scannable 2-line stats, and **Prioritaire**, **Relancer**, and **Changer de source** (removes stuck torrent and jumps straight to `#/admin/requests`).
  - Added 2 new unit tests in `services/requests/downloads.test.mjs` and bumped `prototype/version.json` to `2026.12.09.9`.
- Why: owner found Administration › Téléchargements not functional enough and asked to make it genuinely useful.
- Verified: 232/232 unit tests pass (`node --test prototype/tests/ services/`); `node --check` passed on all 4 modified JS/MJS files. Not verified yet: browser visual check (browser subagent hit quota 429) and real server test (requires `docker restart kino-requests` so the new backend routes take effect).
- State: uncommitted; `prototype/` changes are live on reload, `services/requests/` changes need `docker restart kino-requests` (ask owner first).
- Next: ask owner permission to restart `kino-requests` so they can test the new Administration › Téléchargements live.

### 2026-12-09 · Antigravity · Optimize 3D carousel smoothness and touch momentum (`v2026.12.09.8`, uncommitted)
- What:
  - Eliminated 6 main-thread bottlenecks in `prototype/shelf.js` and `prototype/styles.css`:
    1. Replaced per-frame CSS custom property writes (`--shade` on `.face`, which has `container-type: inline-size` and triggered full subtree style recalculations on 60–90 faces every frame) with dedicated `.face-shade` overlays using GPU-composited `opacity`, updated only when changed by `>= 0.015`.
    2. Cached `lastCenter` and `activePairs` so `syncSlots()` runs only when the centered index changes (0 per-frame allocations on ~95% of frames), recycled `spare` slots by `itemIndex` (`v % n`) using `visibility: hidden` instead of `display: none` to keep GPU textures warm, and cached `zIndex`/`visibility` writes.
    3. Made hover lift O(1) (skipped completely when idle or in light mode instead of looping `0..N` every frame).
    4. Removed the synchronous `getComputedStyle(c).transform` forced reflow inside `swapCaption()`.
    5. Added 1:1 finger tracking during touch drag (`s = T` directly), smoothed swipe velocity tracking, and pure `flickTarget(position, velocity)` momentum projection on release (tested in `prototype/tests/shelf-perf.test.mjs`), with a silkier `SPRING_LIGHT = 8.5`.
  - Bumped `prototype/version.json` to `2026.12.09.8`.
- Why: owner reported the 3D carousel still lacked smoothness and suspected code optimization rather than phone hardware limits.
- Verified: 230/230 unit tests pass (`node --test prototype/tests/ services/`); verified in a separate browser tab at `390×844` mobile viewport on `#/library` (29 `.tape` / 58 `.face-shade` elements, 0 broken covers, fast horizontal swipe glided across multiple titles with momentum, arrow navigation & film page opening worked cleanly, 0 console errors). Not verified yet: real touch feel on owner's Android phone and Chromecast Google TV after reloading Kino.
- State: uncommitted (live immediately on local server via `prototype/` bind mount; no APK rebuild or container restart needed).
- Next: owner reloads Kino on phone to test the optimized carousel smoothness, then decides whether to commit and push `2026.12.09` → `2026.12.09.8`.

### 2026-12-09 · Antigravity · Fix `É[object Object]` episode label in native ExoPlayer (`v2026.12.09.7`, uncommitted)
- What:
  - Added pure `nativeEyebrow(film)` helper in `prototype/player-tracks.js` (tested in `prototype/tests/native-player.test.mjs`) handling both `series.js` `toPlayable` episodes (where `film.episode` is an object `{ id, season, number }` and `film.original` is already formatted as `"<Series> · S1 É1"`) and Cast+ episodes (where `film.episode` is a number), as well as regular movies.
  - Replaced both raw `` `S${film.season || 1} · É${film.episode}` `` template strings in `prototype/player.js` (`launchNative` and `cast-classic`) with `T.nativeEyebrow(film)`.
  - Bumped `prototype/version.json` to `2026.12.09.7`.
- Why: owner reported that during series episode playback, the top-left season/episode reminder showed `É[object Object]` instead of the real episode number.
- Verified: 229/229 unit tests pass (`node --test prototype/tests/ services/`), including tests covering object episodes (with/without `original`), numeric episodes, and movies. Not verified yet: live series playback check on owner's Android phone / Chromecast Google TV after reloading Kino.
- State: uncommitted (live immediately on local server via `prototype/` bind mount; no APK rebuild or container restart needed).
- Next: owner reloads Kino and plays a series episode to verify the eyebrow displays cleanly, then decides whether to commit and push `2026.12.09` → `2026.12.09.7`.

### 2026-12-09 · Antigravity · Unified Cast menu: Cast+ (Kino TV) & Cast classique (Google Cast) (`v2026.12.09.6`, uncommitted)
- What:
  - Created `prototype/cast-plus.js` (loaded in `prototype/index.html`, tested in `prototype/tests/cast-plus.test.mjs`) implementing **Cast+**: announces `SupportsMediaControl: true` + WebSocket receiver on signed-in Kino clients (especially Kino TV) to accept remote `Play` and `Playstate` (`Pause`, `Unpause`, `PlayPause`, `Seek`, `Stop`) commands, discovers controllable Jellyfin sessions with Kino TV sorted first, sends full-quality ExoPlayer playback to Kino TV, and displays a `KinoPlayerMini` remote-control bar (`Pause`/`Play`/`Stop`).
  - Updated `prototype/jellyfin.js` and `prototype/playback.js` so native Android TV reports `Device="Kino TV"` and Android phone reports `Device="Kino Android"` in Jellyfin's `MediaBrowser` header, and wired `KinoCastPlus.startReceiver()` / `stopReceiver()` in `prototype/app.js`.
  - Added native **Cast classique** (Google Cast Framework `21.5.0` + `androidx.mediarouter:1.7.0`) in `android-tv/`: `CastOptionsProvider.java`, `CastManager.java` (gracefully inactive on TVs or devices without Play Services), manifest metadata, and `NativeBridge` methods in `MainActivity.java`.
  - Added the **« Diffuser »** pill button in `KinoPlayerChrome.java` (on phones) opening a unified dark Kino picker sheet (**« Diffuser sur un écran »**) listing both **Cast+ · Kino TV** and **Cast classique · <Chromecast>**, wired end-to-end through `NativePlayerController.java` and `prototype/player.js`.
  - Bumped `prototype/version.json` to `2026.12.09.6` and rebuilt signed release APK (`v2026.12.09.6`, `code 6120906`) into `prototype/tv/` (live immediately via bind mount).
- Why: owner asked why there was no Cast button in the Android player and asked for both « Cast classique » and « Cast+ (vers KinoTV) ».
- Verified: 228/228 unit tests pass (`node --test prototype/tests/ services/`); Gradle `assembleRelease` exited 0 (`v2026.12.09.6`, `code 6120906`); live probe on `/tv/version.json` and `/tv/kino-tv.apk` confirmed. Not verified yet: live Cast+ (phone → Kino TV) and Cast classique (phone → Chromecast) tests on owner's physical devices after updating both phone and Chromecast Google TV to `2026.12.09.6`.
- State: uncommitted (together with `2026.12.09` → `2026.12.09.5`; live immediately on local server via bind mount, no container restart needed).
- Next: owner updates both phone and Chromecast Google TV to `2026.12.09.6` in 1 click to test Cast+ and Cast classique, then decides whether to commit and push all `2026.12.09` → `2026.12.09.6` changes.

### 2026-12-09 · Antigravity · Symmetrical Previous / Next episode buttons in native ExoPlayer (`v2026.12.09.5`, uncommitted)
- What:
  - Unified the Previous (`⏮︎`) and Next (`⏭︎`) episode buttons in `android-tv/app/src/main/java/app/kino/tv/KinoPlayerChrome.java` so both use the exact same symmetrical round `46 dp` ghost button style (`roundButton(..., dp(46), false)`, `10 dp` horizontal spacing, text-presentation selector `\uFE0E` to prevent Android colored emoji fallback), matching the web player (`prototype/player-view.js`).
  - Bumped `prototype/version.json` to `2026.12.09.5` and rebuilt signed release APK (`v2026.12.09.5`, `code 6120905`) into `prototype/tv/` (live immediately via bind mount).
- Why: owner noticed the Previous and Next episode buttons during playback did not have the same format (round icon vs. text pill).
- Verified: 225/225 unit tests pass (`node --test prototype/tests/ services/`); Gradle `assembleRelease` exited 0 (`v2026.12.09.5`, `code 6120905`); live probe on `/tv/version.json` and `/tv/kino-tv.apk` confirmed. Not verified yet: visual check during series episode playback on owner's Android phone and Chromecast Google TV after 1-click update to `2026.12.09.5`.
- State: uncommitted (together with `2026.12.09` → `2026.12.09.4`; live immediately on local server via bind mount, no container restart needed).
- Next: owner updates to `2026.12.09.5` in 1 click on phone/Chromecast and decides whether to commit and push all `2026.12.09` → `2026.12.09.5` changes.

### 2026-12-09 · Antigravity · Fix off-center built-in SVG avatar rasterization (`v2026.12.09.4`, uncommitted)
- What:
  - Added explicit `width="256" height="256"` attributes to `svgWrap()` in `prototype/avatars.js` (previously omitted, causing Chromium/Android WebView to load inline SVGs at default `300×150` intrinsic size and crop them off-center when rasterizing for `/UserImage` upload).
  - Added dedicated `renderPresetPng(presetId)` drawing the full square SVG 1:1 onto a `256×256` canvas and stripping PNG metadata via `stripImageMetadata()`.
  - Added regression assertion in `prototype/tests/avatars.test.mjs` verifying every preset SVG declares `width="256" height="256"`, and bumped `prototype/version.json` to `2026.12.09.4`.
- Why: owner reported that selecting a built-in Kino avatar on their phone rendered it completely off-center once saved.
- Verified: 225/225 unit tests pass (`node --test prototype/tests/ services/`); verified in a separate browser tab at `390×844` mobile viewport (selected « Bobine 35 mm », verified served `/server/UserImage` PNG is exactly `256×256` square and visually centered in both `.topbar .avatar` and `.avatar-preview`, 0 console errors). Not verified yet: re-selecting a built-in avatar on owner's physical phone against the live Jellyfin server.
- State: uncommitted (live immediately on local server via `prototype/` bind mount; no container restart or APK rebuild needed).
- Next: owner reloads Kino on phone and re-clicks their chosen Kino avatar to replace the old off-center PNG, then decides whether to commit and push `2026.12.09` → `2026.12.09.4`.

### 2026-12-09 · Antigravity · Re-frame default avatars and add interactive circular cropper (`v2026.12.09.3`, uncommitted)
- What:
  - Re-centered and re-framed all 12 built-in cinephile SVG avatars in `prototype/avatars.js` inside a safe circular medallion zone (subtle inner accent ring + centered artwork within safe radius so no corners or elements clip near the circular edge).
  - Added pure `computeCropRect({ imgW, imgH, zoom, offsetX, offsetY })` helper (unit-tested in `prototype/tests/avatars.test.mjs`) and an interactive « Cadrer ton avatar » modal dialog (`openCropDialog`, styled in `prototype/settings.css`) with mouse/touch pan, `1×`–`3×` zoom slider + wheel zoom, circular preview guide, and WYSIWYG export through `stripImageMetadata()`.
  - Bumped `prototype/version.json` to `2026.12.09.3`.
- Why: owner noted the framing of the default avatars wasn't clean enough and wanted users to crop/position imported images themselves.
- Verified: 225/225 unit tests pass (`node --test prototype/tests/ services/`); verified in a separate browser tab on `#/settings` (all 12 re-framed avatars visually verified, uploaded a sample `320×200` PNG, opened « Cadrer ton avatar », zoomed to `1,8×` and dragged horizontally, saved cleanly with « Avatar enregistré (métadonnées supprimées). », `.topbar .avatar` updated immediately, 0 console errors). Not verified yet: touch panning on owner's physical phone and persistence on the live Jellyfin server.
- State: uncommitted (live immediately on local server via `prototype/` bind mount; no container restart or APK rebuild needed).
- Next: owner reloads Kino to test the re-framed avatars and interactive cropper, then decides whether to commit and push `2026.12.09` → `2026.12.09.3`.

### 2026-12-09 · Antigravity · Single top-right Profile button and custom avatar picker (`v2026.12.09.2`, uncommitted)
- What:
  - Removed the duplicate gear Settings button from `.top-actions` in `prototype/ui.js`, keeping only the single Profile avatar button (`a.avatar[href="#/settings"]`) with `aria-current="page"` ring and live avatar image display.
  - Created `prototype/avatars.js` (loaded in `prototype/index.html`, tested in `prototype/tests/avatars.test.mjs`) with 12 built-in cinephile SVG avatars (`PRESETS`), pure binary metadata stripping (`stripImageMetadata` for JPEG `APP1`–`APP15`/`COM` and PNG ancillary chunks), browser canvas square-crop & re-encode (`sanitizeImageFile`), local caching, and the « Mon profil » section mounted at the top of `#/settings` (`prototype/pages.js`, `prototype/settings.css`, `prototype/styles.css`).
  - Added Jellyfin 10.11 user image support in `prototype/jellyfin.js` (`avatarTag` on session/refresh, `userAvatarUrl`, `uploadUserAvatar` via `POST /UserImage`, `deleteUserAvatar` via `DELETE /UserImage`) so avatars sync across devices.
  - Bumped `prototype/version.json` to `2026.12.09.2`.
- Why: owner noticed the top-right Settings and Profile buttons did the exact same thing, asked to keep only Profile, and asked to let users pick an avatar from a built-in list or import their own metadata-stripped image.
- Verified: 224/224 unit tests pass (`node --test prototype/tests/ services/`, including JPEG/PNG EXIF/GPS/tEXt metadata stripping tests); verified in a separate browser tab against the simulated server (no duplicate gear button, 1 Profile avatar button opening « Profil et réglages » with « Mon profil » first, 12 built-in avatars, selecting « Bobine 35 mm » updated `.topbar .avatar` immediately and synced via `/server/UserImage`, reset returned to initial, 0 console errors). Not verified yet: real image upload & persistence on the owner's live Jellyfin server.
- State: uncommitted (live immediately on local server via `prototype/` bind mount; no container restart or APK rebuild needed).
- Next: owner reloads Kino to try the simplified top bar and avatar picker, then decides whether to commit and push `2026.12.09` → `2026.12.09.2`.

### 2026-12-09 · Antigravity · Custom Kino cinema overlay for native ExoPlayer (`v2026.12.09.1`, uncommitted)
- What:
  - Added `nativeTheme(themeId)` in `prototype/player-tracks.js` (tested in `prototype/tests/native-player.test.mjs`) mapping Kino's 4 themes (`palais`, `programme`, `console`, `cabine`) to their dark-room player palette (`accent` + `shade`) from `docs/design/player-visual.md`, and enriched `launchNative()` in `prototype/player.js` with `eyebrow`, `byline` (« Un film de … »), and `theme`.
  - Created `android-tv/app/src/main/java/app/kino/tv/KinoPlayerChrome.java` replacing Media3's default Android controller (`playerView.setUseController(false)`): multi-stop eased top/bottom scrims tinted by the active theme, cinema title card (tracked uppercase accent eyebrow, serif ivory title, italic director byline), Kino Retour / Qualité / Pistes pills, custom accent seek bar with elapsed/remaining clocks and live « Fin à HH h MM » readout, minimalist round dock (`−10`, ringed `▶/❚❚`, `+10`, `⏮`/`Suivant ⏭`), touch double-tap `±10 s` seek ripples, rotating 35 mm film reel loader, subtitle lift when controls are shown, and custom dark Kino picker sheets (touch + TV D-pad).
  - Updated `NativePlayerController.java`, `MainActivity.java`, and `strings.xml` so Back closes open Qualité/Pistes sheets before exiting playback, while preserving the crash-proof teardown order.
  - Bumped `prototype/version.json` to `2026.12.09.1` and rebuilt signed release APK (`v2026.12.09.1`, `code 6120901`) into `prototype/tv/` (live immediately via bind mount).
- Why: owner found ExoPlayer's default Android UI too generic and wanted Kino's custom cinema visual style back while keeping ExoPlayer's smooth hardware playback.
- Verified: 220/220 unit tests pass (`node --test prototype/tests/ services/`); Gradle `assembleRelease` exited 0 (`v2026.12.09.1`, `code 6120901`); live probe on `/tv/version.json` and `/tv/kino-tv.apk` confirmed. Not verified yet: live visual & interaction check on owner's Android phone and Chromecast Google TV after 1-click self-update to `2026.12.09.1`.
- State: uncommitted (together with `v2026.12.09` mobile layout fixes; live immediately on local server via bind mount, no container restart needed).
- Next: owner updates the app in 1 click to `2026.12.09.1` on phone/Chromecast to try the new Kino player look, then decides whether to commit and push.

### 2026-12-09 · Antigravity · Fix mobile horizontal overflow and carousel caption jumping (`v2026.12.09`, uncommitted)
- What:
  - Fixed slight horizontal scrolling on mobile in `prototype/styles.css`: added `overflow-x: clip` to `html` and `.hero`, lowered `.hero-word` minimum size (`clamp(88px, 24vw, 400px)`), guarded `.resume-list` and `.dir-grid` with `minmax(min(..., 100%), 1fr)`, added `max-width: 100%` to `.chips`, and changed `.shelf-caption` width to `min(100%, 760px)` with horizontal padding.
  - Stopped `.shelf-caption` from jumping vertically when cycling between short and long titles: gave `.cap-mask` a fixed height (`clamp(148px, 14vw, 174px)` on `.shelf--arc`, `clamp(128px, 11vw, 146px)` on `.shelf--straight`) with `align-items: center`, centered `.cap-item` cleanly (preserving Palais marquee bulb halo alignment), clamped `.cap-title` to 2 lines (`-webkit-line-clamp: 2`), and truncated `.cap-orig` / `.cap-meta` to 1 clean ellipsis line.
  - Bumped `prototype/version.json` to `2026.12.09`.
- Why: owner reported on mobile that the page could scroll slightly horizontally and that the carousel title block jumped up and down depending on title length.
- Verified: 219/219 unit tests pass (`node --test prototype/tests/ services/`); verified in a separate browser tab at `390×844` mobile viewport on `#/home` and `#/library` (`html`/`body`/`#app`/`.topbar`/`.hero` all fit viewport width with 0 horizontal scroll after `wheel(200, 0)`; `.shelf-caption` kept exact `y` and `height` across alternating short and long titles; visual screenshot inspected; 0 console errors). Not verified yet: live visual check on owner's physical Android phone.
- State: uncommitted (live immediately on local server via `prototype/` bind mount; no container restart or APK rebuild needed).
- Next: owner reloads Kino on their phone to check both fixes, then decides whether to commit and push `v2026.12.09`.

### 2026-12-08 · Antigravity · Committed, pushed, and released v2026.12.08.4 (`8aa3554`)
- What: committed and pushed the home & library smooth-scrolling optimizations (`8aa3554`) to `origin/main`; GitHub Actions `Release` run `48165521138` published tag/release `v2026.12.08.4` (`tag` ✓ 6s) and passed `android-apk` (`✓ 1m4s`).
- Why: owner asked to commit and push (`commit et push`).
- Verified: 219/219 unit tests pass; `git push origin main` (`4f83311..8aa3554`); `gh run watch 48165521138 --exit-status` exited 0 with both jobs green. Not verified yet: real scrolling feel on owner's Android phone, Chromecast Google TV, and desktop browser.
- State: pushed and released `v2026.12.08.4` (`AGENTS.md` log updated locally).
- Next: owner checks scroll smoothness on their devices and chooses the next improvement.

### 2026-12-08 · Antigravity · Smooth scrolling on home & library pages (`v2026.12.08.4`)
- What:
  - Virtualized 3D shelves in `prototype/shelf.js` via `visibleSlots(center, perSide, N, loop)` with DOM slot recycling (`spare`), so a 500-title library renders ~30–45 boxes instead of 1,500; stopped the global `requestAnimationFrame` loop whenever all shelves are at rest; ignored non-mouse `pointermove` (eliminating forced `getBoundingClientRect()` reflows during touch scroll) and yielded `pointerdown` to vertical touch scrolling when `|dy| > |dx|`.
  - Enabled « Mode léger » automatically in `prototype/light-mode.js` (`detectFrom`) for the Kino Android app (`KinoAndroid`) and Kino TV (`KinoTV`) WebViews so full-screen grain blend, huge ambient blur, and sticky backdrop-filter don't stutter WebView scrolling.
  - Added GPU layer promotion & containment in `prototype/styles.css` (`contain: strict; transform: translateZ(0)` on `body::after` and `.ambient`, `contain: layout style` on `.shelf`, and `content-visibility: auto; contain-intrinsic-size: 180px 330px` on `.grid-item` for fast Grid-view scrolling).
  - Added 4 unit tests in `prototype/tests/shelf-perf.test.mjs` and bumped `prototype/version.json` to `2026.12.08.4`.
- Why: owner reported scrolling on the home and library pages felt sluggish / stuttery (« ils "ram" »).
- Verified: 219/219 unit tests pass (`node --test prototype/tests/ services/`); verified in a separate browser tab against a simulated 63-title library (`#/home` and `#/library` in both Étagère and Grille modes: `.tape` count stayed capped at 45 while cycling 5 times, Grid rendered 63 items and scrolled cleanly, 0 console errors). Not verified yet: real scrolling feel on owner's Android phone, Chromecast Google TV, and desktop browser after reloading Kino.
- State: committed & pushed as `v2026.12.08.4` (live immediately on local server via `prototype/` bind mount; no container restart or APK rebuild needed).
- Next: owner reloads Kino on phone/browser to verify scroll smoothness, then decides whether to commit and push `v2026.12.08.4`.

### 2026-12-08 · Antigravity · Committed, pushed, and released v2026.12.08.3 (`4f83311`)
- What: committed and pushed all `2026.12.08.1` → `2026.12.08.3` Android/TV fixes and quality picker (`4f83311`) to `origin/main`; GitHub Actions `Release` run `48162166461` published tag/release `v2026.12.08.3` (`tag` ✓ 15s) and verified the Android/TV APK build (`android-apk` ✓ 1m6s).
- Why: owner confirmed Back-from-playback crash was fixed and asked to commit and push (`oui, push toujours`).
- Verified: 215/215 unit tests pass; `git push origin main` (`8b52947..4f83311`); `gh run watch 48162166461 --exit-status` exited 0 with both jobs green; live local server serves `v2026.12.08.3` (`code 6120803`) on `/tv/`. Not verified yet: real quality switching on phone and Chromecast Google TV.
- State: pushed and released `v2026.12.08.3` (`AGENTS.md` log updated locally).
- Next: owner tests the new quality picker on phone/Chromecast and picks what to work on next.

### 2026-12-08 · Antigravity · Add video quality selector to native ExoPlayer (`v2026.12.08.3`)
- What:
  - Added `nativeQualities(sourceWidth, maxWidth, selectedMbit)` pure helper in `prototype/player-tracks.js` (tested in `prototype/tests/native-player.test.mjs`) that builds the French quality menu (Auto with source/capped resolution, Haute 1080p · 10 Mbit/s, Moyenne 720p · 4 Mbit/s, Économie · 1,5 Mbit/s) and resolves the active selection safely when a remembered choice exceeds the current film's resolution.
  - Wired `qualities`, `selectedQualityMbit`, `selectedQualityShort`, and `switch-quality` handling into `prototype/player.js` (`launchNative` + `window.__kinoNativeEvent`), persisting the user's pick in `KinoPlayerTracks.writePrefs({ quality })`, preserving it across `no-audio`/`switch-tracks`/`error` retries, and restarting playback seamlessly at the current position with the new `maxBitrate`.
  - Added a « Qualité · <Auto|1080p|720p|Éco> » pill button to the ExoPlayer top bar and a French « Qualité vidéo » single-choice picker dialog (`openQualityPicker()`) in `android-tv/app/src/main/java/app/kino/tv/NativePlayerController.java` and `android-tv/app/src/main/res/values/strings.xml`.
  - Bumped `prototype/version.json` to `2026.12.08.3` and rebuilt signed release APK (`v2026.12.08.3`, `versionCode 6120803`) into `prototype/tv/` (live immediately via bind mount).
- Why: owner confirmed `v2026.12.08.2` fixed the Back-from-playback crash on phone and noticed video quality selection was missing inside the native ExoPlayer.
- Verified: 215/215 unit tests pass (`node --test prototype/tests/ services/`); Gradle `assembleRelease` exited 0 (`v2026.12.08.3`, `code 6120803`); live probe on `/tv/version.json` and `/tv/kino-tv.apk` confirmed. Not verified yet: real quality switching test on owner's Android phone and Chromecast Google TV after 1-click self-update to `2026.12.08.3`.
- State: uncommitted (live on local server via bind mount, no container restart needed).
- Next: owner updates to `2026.12.08.3` in 1 click on phone and tests switching quality during playback, then decides whether to commit and push.

### 2026-12-08 · Antigravity · Fix Android app crash when exiting ExoPlayer playback (`v2026.12.08.2`)
- What:
  - Fixed deterministic `NullPointerException` crash on playback exit in `android-tv/app/src/main/java/app/kino/tv/NativePlayerController.java`: previously `closeInternal()` released `ExoPlayer` before detaching `PlayerView` and nulled `topBar` without clearing `PlayerView`'s `ControllerVisibilityListener`, so detaching `overlay` from `rootContainer` triggered `onDetachedFromWindow` → `hide()` → `topBar.setVisibility(...)` on `null` (killing the process mid-request, visible as HTTP `499` on `/Sessions/Playing/Stopped`).
  - Now `closeInternal()` dismisses any open track dialog, clears `ControllerVisibilityListener` and detaches `playerView.setPlayer(null)` *before* removing the `Player.Listener` and stopping/releasing `ExoPlayer`, guards the visibility lambda with `if (open && bar != null)`, and posts `listener.onClosed(oldOverlay)` onto the next looper tick (both from `close()` and from `Player.Listener` callbacks via `closeFromPlayerCallback()` with a `sessionSeq` guard).
  - Hardened `android-tv/app/src/main/java/app/kino/tv/MainActivity.java` and `AndroidManifest.xml`: `detachNativePlayer(View closedOverlay)` guards against active replacement sessions (`switch-tracks`/`next`/`prev`) and orientation exceptions, `handleBackNavigation()` absorbs duplicate Back presses within 700 ms of leaving fullscreen playback and only calls `finish()` when `JS_BACK` explicitly returns `"false"`, and `AndroidManifest.xml` adds `density` to `android:configChanges`.
  - Bumped `prototype/version.json` to `2026.12.08.2` and rebuilt signed release APK (`v2026.12.08.2`, `versionCode 6120802`) into `prototype/tv/` (live immediately via bind mount).
- Why: owner tested `v2026.12.08.1` on Android phone and reported the app still closed itself when clicking Back to leave active playback.
- Verified: 214/214 unit tests pass (`node --test prototype/tests/ services/`); Gradle `assembleRelease` exited 0 (`v2026.12.08.2`, `code 6120802`); live probe on `/tv/version.json` and `/tv/kino-tv.apk` confirmed. Not verified yet: real playback exit test on owner's Android phone and Chromecast Google TV after 1-click self-update to `2026.12.08.2`.
- State: uncommitted (live on local server via bind mount, no container restart needed).
- Next: owner updates to `2026.12.08.2` in 1 click on phone and tests leaving active playback via « ‹ Retour » and gesture/button Back, then decides whether to commit and push.

### 2026-12-08 · Antigravity · Full Android & TV app audit & fixes (`v2026.12.08.1`)
- What:
  - **Mobile status bar / edge-to-edge (`MainActivity.java`)**: applied `WindowInsetsCompat` (`systemBars | displayCutout`) padding to `rootContainer` on mobile when browsing (and `0` padding in fullscreen ExoPlayer while keeping `topBar` safe from camera cutouts) + light status bar icons on dark velvet background.
  - **Audio decoding & track switching (`DeviceCapabilities.java`, `NativePlayerController.java`, `playback.js`, `player.js`)**: probed real device `MediaCodecList` decoders via `KinoNative.getCapabilities()` so phones without AC-3/E-AC-3 decoders no longer receive silent Direct Play MKVs (Jellyfin copies HEVC video untouched and transcodes only audio to AAC); added automatic `onTracksChanged` / `STATE_READY` silent-audio rescue (`no-audio` → `native-aac` → `native-hls`); added French « Pistes » audio & subtitle selector dialog in `NativePlayerController`, `setHandleAudioBecomingNoisy(true)`, styled subtitles, and preferred French audio selection + persistence in `launchNative`.
  - **Back navigation (`MainActivity.java`, `NativePlayerController.java`, `spatial-nav.js`)**: replaced deprecated `onBackPressed()` with `OnBackPressedDispatcher` (`OnBackPressedCallback`) handling Android 13–15 gesture swipe-back, 3-button nav, and TV remote Back uniformly (`nativePlayer.close()` → `JS_BACK` → `web.canGoBack()` → `finish()`); guarded `spatial-nav.js` `back()` so non-home pages with `history.length <= 1` go to `#/home` instead of exiting.
  - **Hardening & polish**: added `WebChromeClient`, `CookieManager`, `onReceivedError` `ERROR_UNKNOWN` guard, `UpdateManager.java` strict `/tv/` path validation + old APK cache cleanup; bumped `prototype/version.json` to `2026.12.08.1` and rebuilt signed APK (`code 6120801`, live immediately on `/tv/`).
- Why: owner tested `v2026.12.08` on phone and reported top menus hidden under status bar, missing audio tracks, Back closing the app, and requested a complete app review.
- Verified: 214/214 unit tests pass (`node --test prototype/tests/ services/`); Gradle `assembleRelease` exited 0 (`v2026.12.08.1`, `code 6120801`); live probe on `http://127.0.0.1:8080/tv/version.json` & `/tv/kino-tv.apk` returned HTTP 200 with `6120801`. Not verified yet: real test on owner's Android phone and Chromecast Google TV (including 1-click self-update from `2026.12.08` → `2026.12.08.1`).
- State: uncommitted (live on local server via bind mount, no container restart needed).
- Next: owner opens Kino on phone to test the 1-click self-update to `2026.12.08.1` and verify all 3 fixes, then decides whether to commit and push.

### 2026-12-08 · Antigravity · Pushed and released v2026.12.08 (`6ef7796`)
- What: pushed `main` (`6ef7796`) to `Oxbaxer/Kino`; GitHub Actions `Release` run `48154819555` published tag/release `v2026.12.08` (`tag` ✓ 8s) and verified the Android/TV build (`android-apk` ✓ 2m2s).
- Why: owner asked to commit and push to GitHub.
- Verified: `git push origin main` succeeded (`e6a499d..6ef7796`); `gh run watch 48154819555 --exit-status` exited 0 with both jobs green. Not verified yet: real playback on Chromecast Google TV & Android phone.
- State: pushed and released `v2026.12.08`.
- Next: owner tests the new APK on Android & Chromecast and picks the next improvement (e.g., « Envoyer sur la télé » remote control, ExoPlayer v2 / offline mobile downloads, or `9-1-1` library investigation).

### 2026-12-08 · Antigravity · Release prep v2026.12.08, APK rebuild, service restart & local commit
- What: bumped `prototype/version.json` to `2026.12.08` with French release notes; rebuilt signed release APK (`v2026.12.08`, `versionCode 6120800`) into `prototype/tv/`; restarted `kino-web`, `kino-backup`, `kino-requests`, `kino-ratings`, `kino-cleanup`, `kino-updater`, `kino-keys`; committed Lots 1 & 2 + unified Android/TV ExoPlayer & auto-update locally on `main` (not pushed).
- Why: owner approved bumping the version, rebuilding the APK, restarting Kino services to go live, and committing.
- Verified: 213/213 unit tests pass; all 7 restarted containers are Up; live probes on `http://127.0.0.1:8080` returned HTTP 200 on `/tv/version.json`, `/tv/kino-tv.apk`, `/tv/kino-android.apk`, `/backup-api/health`, `/requests-api/health`, `/keys-api/health`, `/cleanup-api/health`, `/update-api/health`. Not verified yet: real playback on Chromecast Google TV & Android phone, and pushing to GitHub.
- State: committed locally on `main` (awaiting « Oui, envoie » to push and trigger release `v2026.12.08`).
- Next: owner tests the new APK on Android & Chromecast and decides whether to push (`Oui, envoie`) and which improvement to tackle next.

### 2026-12-08 · Antigravity · Compiled signed Android & Android TV release APK
- What: ran `android-tv/build.sh` in Docker (`gradle:8.10.2-jdk17`); generated persistent release keystore in Docker volume `kino-android-home` (`/root/.android/kino-release.jks`), compiled signed release APK (`v2026.12.07.2`, `versionCode 6120702`), and wrote `prototype/tv/kino-tv.apk`, `prototype/tv/kino-android.apk`, and `prototype/tv/version.json` (all gitignored).
- Why: owner approved running the temporary Docker build container to verify Java/Gradle compilation and make the new ExoPlayer + self-updating APK immediately installable.
- Verified: Gradle `assembleRelease` exited 0 on first try with zero errors; output files and `version.json` verified; git working tree stays clean of APK binaries. Not verified yet: installation/playback on real Chromecast Google TV and Android phone, and restarting `kino-web` + Kino services.
- State: uncommitted (ready for `prototype/version.json` bump + commit + container restart on owner's OK).
- Next: owner decides whether to restart Kino containers (`kino-web` and services) so the new APK `/tv/version.json` + Lots 1 & 2 go live immediately, and/or bump `prototype/version.json` & commit.

### 2026-12-08 · Antigravity · Unified Android & Android TV app with Media3 ExoPlayer and 1-click self-update
- What:
  - **Android & Android TV unified app (`android-tv/`)**: `MainActivity.java` detects TV vs phone/tablet at runtime (TV: landscape, D-pad, `KinoTV/1.0`; phone/tablet: adaptive orientation, touch UI, `KinoAndroid/1.0`), exposes `window.KinoNative` JS bridge (`isNativePlayerAvailable`, `isTv`, `getAppVersion`, `play`, `stop`, `checkUpdate`, `openServerSetup`); `NativePlayerController.java` integrates **Media3 ExoPlayer 1.5.1** (hardware `SurfaceView`, MKV/MP4/HEVC/AV1/AC3/EAC3/PGS/SRT/WebVTT, seamless 24p frame-rate matching, tuned buffers, D-pad & touch controls, progress/ended/next/prev/error events back to Kino); `UpdateManager.java` checks `<server>/tv/version.json` on startup or on demand, requests unknown-app permission if needed, downloads the APK with progress bar, and installs via `FileProvider` (`res/xml/file_paths.xml`, `REQUEST_INSTALL_PACKAGES`); `build.gradle.kts` & `build.sh` build a signed release APK (`kino-tv.apk` + `kino-android.apk` + `prototype/tv/version.json`) using a persistent keystore in `kino-android-home`.
  - **Web client (`prototype/`)**: `playback.js` adds `nativeProfile` (MKV/MP4 Direct Play + HLS fallback, tested in `prototype/tests/native-player.test.mjs`); `player.js` routes playback to `KinoNative.play(...)` when inside the app (syncing progress, watched state, series, journal, next/prev episodes, and auto-retrying with `native-hls` on codec errors) and caps `hls.js` buffers (`30s`/`60s`) for web/WebView playback; `player.css` hides background layers under `html.player-open`; `player-cast.js` surfaces Cast errors clearly instead of swallowing them; `pages.js` adds an « Application Android & TV » card in Réglages (update/server buttons inside the app, APK download link in a browser).
  - **Updater, nginx & CI**: `docker/kino-web.conf` serves `/tv/kino-tv.apk`, `/tv/kino-android.apk`, and `/tv/version.json`; `services/updater/lib.mjs` (`updateScript`, tested in `updater.test.mjs`) automatically downloads the release's `kino-tv.apk` & `app-version.json` into `prototype/tv/` on « Mettre à jour maintenant »; `.github/workflows/release.yml` adds `android-apk` job to compile & attach signed APKs to GitHub releases when `KINO_ANDROID_KEYSTORE_B64` is configured.
- Why: owner reported TV playback stutter, silent Cast failure on mobile, and requested a matching Android phone app with ExoPlayer in both + automatic self-updates via the Update button.
- Verified: 213/213 unit tests pass (`node --test prototype/tests/ services/`). Not verified yet: compiling the Android Java/Gradle project in Docker (waiting for owner's OK to run `docker run`), testing the compiled APK on a real Chromecast Google TV and Android phone, and restarting Kino containers.
- State: uncommitted (together with Lots 1 & 2).
- Next: owner decides whether to let Antigravity compile the APK now via Docker (`android-tv/build.sh`) so we verify the Java build and make `/tv/kino-tv.apk` immediately installable.

### 2026-12-08 · Antigravity · Lot 2 fixes (client, admin, Docker, Android TV, CI) + live browser check
- What:
  - Web client (`prototype/`): `sw.js` bumped to `kino-shell-4`, excludes all `*-api/` paths and authenticated requests from `CacheStorage`; `downloads.js` & `download-worker.js` track poster/subtitle cancel jobs, await worker `cancelled` before OPFS `removeFiles()`, and revoke `posterCache`; `app.js` cleans `KinoRequests`, `KinoTogether`, and `KinoDownloads` on `signOut()` and avoids startup `probe` races; `pages-downloads.js` fixes `onChange` listener leaks & async render guards; `ui.js` & `styles.css` add `#app.inert` on overlays, fix `.avatar--server` contrast (`var(--accent-fg)`), re-run `fitTopbar()` via `MutationObserver` on async badges, and omit demo footer in server mode; `player-cast.js` reloads media on replay after `IDLE` (+ test); `together.js` checks `KinoFeatures`, cancels `readyTimer`, prevents blocked-autoplay drift loop, adds `reset()`; `player.js` closes unused initial `PlaybackInfo` session, hides AirPlay on offline files, skips fullscreen when casting; `pages*.js`/`store.js`/`requests.js`/`requests-news.js` fix year-0 decades/timeline, Escape in settings search, `$&` role replacement, `_unknown` director guard, `J.importable(S.owned())`, plain French non-admin requests hint, and missing-title guard.
  - Admin (`prototype/admin/`): `update.js` cancels previous poll loop on « Vérifier maintenant »; `libraries.js` removes double `decodeURIComponent` and adds `typeSeq` guard; `admin-dialogs.js` disables folder-picker OK until `fetchEntries` succeeds; `requests.js` rejects empty `#minFreeGb` instead of saving `0`; `keys.js` & `categories.js` add `ctx.isCurrent()` guards and button disabling.
  - Infra & TV: `docker/kino-web.conf` & `docker/Caddyfile` add `X-Frame-Options`, `X-Real-IP` on `/requests-api/`, scope `Cache-Control: no-cache` to static routes, forward `$remote_addr` to `/server/`, fix `/ratings/` regex alias & optional trailing slash on login rate-limit; `docker/compose.yaml` hides `/kino/docker` behind a read-only `tmpfs` in `kino-updater`; `android-tv/` restricts WebView to server origin, disables `allowBackup` and file/content access, handles `onReceivedSslError`, fixes editor double-submit and Back loop after error; `.github/workflows/release.yml` uses strict bash regex & safe `jq` defaults; `.gitignore` ignores `.claude/` and `art/avatar-github.png`.
- Why: completing Lot 2 of the global code review and verifying UI fixes live in Antigravity's built-in browser.
- Verified: 211/211 unit tests pass (`node --test prototype/tests/ services/`); `docker compose -f docker/compose.yaml --env-file NUL config --quiet` passed; live walkthrough in Antigravity's built-in browser on local simulated server (`http://127.0.0.1:18080`, then stopped) confirmed server `.avatar--server` contrast, no demo footer in server mode, Search `#app.inert` toggle, no `"0s"` decade chip, `9-1-1` « Demander d’autres épisodes » & admin « Redemander » buttons, Administration layout at 4:3 (`1024×768` and `800×600`) with zero overlap, empty `#minFreeGb` rejected cleanly, and « Vérifier maintenant » reload. Not verified: `CacheStorage` direct inspection (webview browser disables `page.evaluate`), real Android APK build, and real Docker stack restart.
- State: uncommitted (Lots 1 & 2 ready in working tree; `prototype/version.json` not bumped yet). Restart of Kino containers will be needed after owner approval.
- Next: owner decides whether to bump `prototype/version.json`, commit Lots 1 & 2, and restart containers (or let Claude Code review the diff first).

### 2026-12-08 · Antigravity · Lot 1 fixes across backend services (`services/`)
- What:
  - `services/backup/` (`lib.mjs`, `server.mjs`, `backup.test.mjs`): persist `enabledAt` so the very first automatic backup actually triggers once its scheduled night arrives; guard invalid `DateCreated` in `adoptable`; serialize `save()` payload cleanly and add 5 s slack in `findMissed`.
  - `services/requests/` (`downloads.mjs`, `server.mjs`, `lib.mjs`, `link.mjs`, tests): strict queue check on `DELETE /downloads/:id` (`502` if Radarr/Sonarr unreachable instead of bypassing `409`/unmonitor); fault-tolerant write queue for `requests.json`, `settings.json`, `categories.json`, `news.json`; in-flight locks & `id` matching across `request`/`approve`/`refuse`/`recategorize`/`DELETE`; IP rate-limiting before `whoIs` asks Jellyfin + bounded rate maps (`keys/auth.mjs` too); decode URL segments cleanly; `sizeOf` fallback across seasons; `link.mjs` syncs rotated `KINO_API_KEY` to `"Kino serveur"`; `followRequest` fallback to `updatedAt`; TMDb 401 message + `POST /settings` 404.
  - `services/ratings/` (`lib.mjs`, `ratings.mjs`, `ratings.test.mjs`): classify OMDb HTTP 401 `"Request limit reached!"` as `quota` before `bad-key`; avoid per-item map clone in `collectRt`.
  - `services/cleanup/` (`lib.mjs`, `server.mjs`, `cleanup.test.mjs`): linear-time `staleFiles` without stack-overflowing spread; clamp `CLEANUP_IDLE_MINUTES >= 1`.
  - `services/updater/` (`lib.mjs`, `server.mjs`, `updater.test.mjs`): skip pulling `docker:cli` when already present locally; `splitImage` handles registry ports; `gitHead` rejects `..`; check `logs.status === 200`; include `target` in `preparing`.
- Why: fixing Lot 1 (backend services) of the global code review.
- Verified: 211/211 unit tests pass (`node --test prototype/tests/ services/`); live HTTP integration smoke test against booted `services/backup/server.mjs` and `services/requests/server.mjs` processes with mock Jellyfin passed (first auto-backup trigger, concurrent `POST /news/seen`, IP rate-limiting, `POST /settings` 404, malformed URI 400). Not verified: real Docker containers (not restarted yet — needs owner's OK).
- State: uncommitted; `prototype/version.json` not bumped yet (can bump once Lot 2 is ready or before commit). Restart of `kino-backup`, `kino-requests`, `kino-ratings`, `kino-cleanup`, `kino-updater`, `kino-keys` will be needed after owner approval.
- Next: continue with Lot 2 (`prototype/`, `prototype/admin/`, `docker/kino-web.conf`, `android-tv/`) and live browser tests in a separate tab, or commit Lot 1 first if the owner prefers.

### 2026-12-08 · Antigravity · Global code review
- What: read-only audit of the whole codebase (`services/`, `prototype/`, `prototype/admin/`, `docker/` excluding `.env`, `android-tv/`, `.github/workflows/release.yml`). Recorded prioritized findings in §8 (high: first auto-backup never due, SW caching `*-api/` responses, `downloads.mjs` silent queue failure on delete, `requests/server.mjs` write lock & async races, `kino-web.conf` `X-Forwarded-For` trust & missing `X-Real-IP`, OPFS cancel race, `signOut` cleanup / `pages-downloads` listener leaks, Android TV debug APK & WebView navigation, `kino-updater` `.env` mount; plus medium/low items).
- Why: owner requested a global code review.
- Verified: every high/medium finding checked directly against the source files; 207/207 unit tests pass (`node --test prototype/tests/ services/`); `docker/.env` was never read or touched. Not verified: live Docker server state or browser rendering.
- State: uncommitted (`AGENTS.md` updated only; no code modified).
- Next: owner decides which findings to fix first (and whether to split fixes between Antigravity and Claude Code).

### 2026-12-08 · Claude · Shared handover file
- What: created `AGENTS.md` (this file), plus `CLAUDE.md` and `GEMINI.md` pointing to it.
- Why: the owner asked for a handover so Claude Code and Antigravity can work together.
- Verified: facts checked against the git log, the code and the real server's state.
- State: committed `95e2bd5` and pushed (no release: version.json unchanged).
- Next: Antigravity reads this file (`git pull` if it works in another folder) and logs its own actions here.

### 2026-12-07 · Claude · Stalled requests, asking again, deleted files (v2026.12.07.2, `da2ce8c`)
- What: « incomplète » state; reopen an incomplete request or an available series (title page, admin
  « Redemander »); rescan before approval and every 3 h; « Kino serveur » connection fires on deletions.
- Why: a stopped download stayed « En téléchargement 68 % »; a series could not be asked again; deleted
  files were never noticed.
- Verified: 207 tests; on the server, 9-1-1 and Bluey Book Reads became incomplete, delete events on,
  Radarr/Sonarr connection tests OK. Buttons not seen on screen.
- State: pushed, released; `kino-requests` restarted.

### 2026-12-07 · Claude · « Retirer » stops a download for good (v2026.12.07.1, `7c78f4d`)
- What: unmonitor, queue removal with `skipRedownload`, qBittorrent deletes files, request back to pending.
- Why: Radarr re-grabbed another source one second after each removal (seen 6 times for one film).
- State: pushed, released; `kino-requests` restarted.

### 2026-12-07 · Claude · Menus overlapping on 4:3 screens (v2026.12.07, `5c9d7ae`)
- What: measured top bar stacking (`fitTopbar`), `--topbar-h` for sticky admin, settings and subtitle
  preview menus; the admin side menu scrolls on short screens.
- Verified: four themes at 375, 800, 1024, 1280 and 1440 px, no overlap.

### 2026-12-07 · Claude · Technical guide and feature summary (`1bacfd2`)
- What: `docs/TECHNICAL.md` (English) and `docs/FONCTIONNALITES.md` (French), linked from both READMEs.

### 2026-12-06 → 2026-12-07 · Claude · Updates, versions, playback quality
- One-click update (`kino-updater`), release workflow, older versions, « Mettre à jour les programmes »;
  maximum playback quality set by the owner (`playMaxQuality`), quality menu says what « Auto » gives.
- Downloads page: follow, pause, resume, remove, sharing details, sharing duration; sources managed from
  Kino; wanted quality of films and series.

### 2026-12-03 → 2026-12-06 · Claude · Foundations
- Project structure, vision, roadmap; clickable prototype connected to a real server with a real player;
  one-command Docker setup, NVIDIA transcoding, interface served by nginx; four cinema themes.
- Administration, discovery, ratings, wish list, screensaver, series, watch together, map of links.
- Download requests with approval, automatic downloads through the VPN, categories.
- HTTPS remote access (Caddy, DuckDNS); Cast, stream quality, episodes; installable app, remote-control
  navigation, Android TV app; journal, offline downloads, owner switches.
- Keys set from Kino, server health, guided first setup, backups, cleanup of abandoned conversions.
- French beginner's guide (README.md).
