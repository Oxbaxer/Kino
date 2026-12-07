# Kino administration: contract between the admin files (v1)

Goal: administrator profiles manage the whole server from Kino, without opening the upstream dashboard.
Golden rule: always usable and intuitive for the greatest number. French UI ("tu"), English code.

## Access

- `KinoServer.current()` gains `isAdmin` (from `GET /Users/Me` → `Policy.IsAdministrator`), refreshed by
  `KinoServer.refreshMe()` at every `startServer()`. Never trust it for security: the server enforces it.
- Entry points, visible only when `isAdmin` (server mode): a shield icon button in the top bar
  (`aria-label="Administration"`, `href="#/admin"`) and a "Serveur" card in Réglages linking to `#/admin`.
- Routes: `#/admin` (overview) and `#/admin/<section>[/<arg>]`. Non-admins and demo mode get the not-found page.

## Files (load order in index.html, after pages.js and before app.js)

| File | Owner | Global / role |
|---|---|---|
| `prototype/admin/admin.css` | foundation | All admin styles, prefix `.adm-`. Uses theme tokens only. Loaded after the themes, before `player.css`. |
| `prototype/admin/admin-ui.js` | foundation | `window.KinoAdminUI`: the markup kit, `formValues`, `saveBar`, `toast` (exposed as `KinoAdmin.ui`) |
| `prototype/admin/admin-dialogs.js` | foundation | adds `confirm`, `prompt`, `pickFolder` to the kit |
| `prototype/admin/admin.js` | foundation | `window.KinoAdmin`: shell, nav, router entry `render(sectionId, arg)`, `api`, `ApiError` |
| `prototype/admin/overview.js` | overview agent | sections `overview`, `activity`, `tasks`, `logs` |
| `prototype/admin/libraries.js` | libraries agent | section `libraries` |
| `prototype/admin/users-policy.js` | users agent | `window.KinoAdminUsersPolicy`: policy forms, loaded just before `users.js` |
| `prototype/admin/users.js` | users agent | section `users` |
| `prototype/admin/settings.js` | settings agent | sections `general`, `network` + `window.KinoAdminSettings` helpers (load first) |
| `prototype/admin/settings-playback.js` | settings agent | section `playback`; its first card « Qualité maximale de lecture » is Kino's option `playMaxQuality` (features.js, kept in the branding CSS, saved through `mountConfigForm`'s `alsoSave`); playback.js turns it into a Width limit in the device profile, so the server scales wider films down |
| `prototype/admin/settings-system.js` | settings agent | sections `devices`, `apikeys`, `plugins` |
| `prototype/admin/features.js` | main session | section `features`: Kino's features on or off for everyone (`prototype/features.js`), saved as a `/* kino-features:{…} */` comment in the branding custom CSS (`/Branding/Configuration`, `POST /System/Configuration/branding`) |
| `prototype/admin/update-check.js` | main session | `window.KinoUpdate`: compares `prototype/version.json` with the one on GitHub's main branch (raw, at most every 6 h, cached in localStorage `kino-update-check`) |
| `prototype/admin/update.js` | main session | section `update` (« Mise à jour »): installed and latest version, what is new, « Mettre à jour maintenant » through `/update-api/update` (services/updater: POST starts it, GET gives `{install, run: {state, step, reason}}`, polled every 3 s, page reloaded when done), the version installed on the server (and a git copy's branch and commit), « Mettre à jour les programmes » (`POST {programs: true}`: newer images only), « Revenir à une version précédente » (`GET /update-api/versions`, the `v…` tags made by `.github/workflows/release.yml`; `POST {version}`), and the steps by hand with copyable commands (the only way when kino-updater is missing). **Every release that users should know about bumps `prototype/version.json`** (`YYYY.MM.DD[.N]`, newest entry first, French sentences) |
| `prototype/admin/backup.js` | main session | section `backup` (« Sauvegarde »): the server's own backups, `GET /Backup` (404 → « serveur trop ancien »), `POST /Backup/Create` (`{Database, Subtitles, Metadata (toggle), Trickplay: false}`), `POST /Backup/Restore` (`{ArchiveFileName}`, danger confirm, then waits for `/System/Info/Public` to answer again). Gives the `docker cp` commands to copy `/config/data/backups` elsewhere. Health check `backup` (health-checks.js) warns when there is none or the newest is over 30 days old. Copy buttons use the kit's `ui.command` / `ui.copyText`. Card « Sauvegarde automatique »: `GET`/`PUT /backup-api/backup` (`{enabled, every: day|week|month, keep}`) on services/backup (kino-backup), which runs `POST /Backup/Create` with the server key at night (03:00 container time), retries a failure an hour later, and deletes only its own oldest zips through the `kino-config` mount; its `lastError` turns the health check `backup` to « À regarder ». Backups it made are labelled « automatique » (`made`). Both services check administrators with `services/keys/auth.mjs` |
| `prototype/admin/health-alert.js` | main session | `window.KinoHealthAlert`: for administrators, runs `KinoHealth.run` (health.js) at most every 30 min while visible, and lights a dot (`.nav-alert`) on the top bar's Administration button and on « État du serveur » for points not seen yet (`alertOf`; seen = opening that page, localStorage `kino-health-seen` per server and user). `ui.page()` calls `paint()`; requests.js asks it for the button's spoken name |
| `prototype/setup.js` | main session | `window.KinoSetup`: Kino's own first-time setup, shown by app.js instead of the connect page when `/System/Info/Public` says `StartupWizardCompleted: false`. Unauthenticated (FirstTimeSetupOrElevated): `/Startup/Configuration`, `GET` then `POST /Startup/User`, `/Environment/DirectoryContents` under `/media`, `/Library/VirtualFolders` (via `KinoAdminLibraries.createForCategory`), `/Startup/RemoteAccess`, `/Startup/Complete`; then signs in, sets the conversions to one minute ahead and one kept behind (`LIGHT_ENCODING` on `/System/Configuration/encoding`, about 80 MB per viewer) and refreshes the libraries. Steps already done are skipped on « Réessayer ». Pure choices (`guessKind`, `libraryPlan`, `checkAccount`) tested in `prototype/tests/setup.test.mjs` |
| `prototype/admin/health-checks.js` | main session | `window.KinoHealthChecks`: pure judgement of each check (state ok/warn/bad/off/unknown, French sentence, fix link); tested in `prototype/tests/health.test.mjs` |
| `prototype/admin/health.js` | main session | section `health` (« État du serveur »), read-only: `/System/Info`, `/Library/VirtualFolders`, `/System/Info/Storage`, `/ScheduledTasks`, `/keys-api/keys`, `/requests-api/health` and `/requests-api/health/details` (admin: free space, Radarr/Sonarr `/health`, qBittorrent's VPN link), ratings status, remote address reachability, `/cleanup-api/cleanup` (services/cleanup, admin: size of the conversions folder, check `temporary` « Fichiers de lecture », « À regarder » over 20 GB) |
| `prototype/admin/sources.js` | main session | section `sources` (« Sources », Gestion): Prowlarr's indexers through `KinoRequests.indexers` → `/requests-api/indexers…` (services/requests/indexers.mjs): state (active, paused after failures, off), « Essayer », « Désactiver » (bulk `enable`), « Retirer » (danger confirm), and adding from Prowlarr's catalogue (torrent only, French sites by default) with only the fields a person must give (key, login); captcha sites are sent to Prowlarr |
| `prototype/admin/downloads.js` | main session | section `downloads` (« Téléchargements », Gestion): Kino's downloads (qBittorrent categories radarr / sonarr) through `KinoRequests.downloads` → `/requests-api/downloads…` (services/requests/downloads.mjs), named from Radarr's / Sonarr's queues, refreshed every 5 s (not while a download has the focus). « Pause » / « Reprendre » (qBittorrent stop / start); « Retirer » stops it for good: the title unmonitored (Radarr movie editor / Sonarr episodes), queue `DELETE ?removeFromClient=true&blocklist=true&skipRedownload=true`, qBittorrent `delete deleteFiles=true` (files gone even if Radarr / Sonarr missed them), and its request back to pending when nothing else of the title is there or downloading; a finished one still shared: « Arrêter le partage » (refused while not yet imported). Card « Durée de partage »: `seedingDays` (1, 2, 7, 14, 30 days or 0 = no limit) through `PUT /requests-api/settings`, applied to qBittorrent's global sharing time |
| `prototype/admin/keys.js` | main session | section `keys` (« Clés et services »): the services' keys (OMDb, MDBList, TMDb, server key) saved, tested and created through the keys service (`services/keys`, at `/keys-api/`, admins only). Keys are never sent back to the page; a key saved there wins over `docker/.env` and is read hot by kino-ratings and kino-requests. VPN and DuckDNS stay in `.env` (read only at container start) and are shown read-only |

Section files only call `KinoAdmin.register(...)` and use the kit below. They never touch other files.

## `window.KinoAdmin` API (implemented by the foundation)

```js
KinoAdmin.register({
  id: 'users',                 // route segment
  group: 'Gestion',            // nav group heading: 'Serveur' | 'Gestion' | 'Lecture' | 'Avancé'
  label: 'Utilisateurs',       // nav label
  icon: '<svg…>',              // 24×24 stroke icon, currentColor
  order: 20,                   // sort inside the group
  render: async (view, ctx) => { … },   // view: HTMLElement to fill; ctx below
});

// ctx passed to render:
ctx.arg           // string after the section id in the route, or ''
ctx.api           // KinoAdmin.api
ctx.ui            // KinoAdmin.ui
ctx.go(hash)      // navigate
ctx.isCurrent()   // false once the user navigated away (guard async work with it)

// HTTP, with the session's auth header. Returns parsed JSON or null; throws KinoAdmin.ApiError
// {message (French, user-facing), status, kind: 'network'|'auth'|'forbidden'|'server'}.
// A non-JSON response (e.g. text/plain logs) is returned as a string; 204 / empty body → null.
KinoAdmin.api(path, { method = 'GET', body, query } = {})

// UI kit: every function returns an HTML string (values are escaped by the kit) unless noted.
ui.esc(value)
ui.header({ title, intro, actions })          // page title + one-line explanation + right-side buttons HTML
ui.card({ title, intro, body, footer })       // a settings group
ui.field({ id, label, hint, type: 'text'|'number'|'password'|'url', value, min, max, placeholder, required })
ui.toggle({ id, label, hint, checked })       // a switch (role="switch")
ui.select({ id, label, hint, value, options: [{ value, label }] })
ui.button({ label, action, variant: 'primary'|'ghost'|'danger', icon })  // data-adm-action="<action>"
ui.table({ columns: [{ label, className }], rows: [[cellHtml…]], empty })
ui.badge(text, tone: 'neutral'|'good'|'warn'|'bad')
ui.empty({ title, text })
ui.loading(text)                              // placeholder while fetching
ui.error(err)                                 // friendly error block with a "Réessayer" button
                                              // (data-adm-action="retry"): the shell re-renders the section
ui.formValues(rootEl)                         // DOM → { id: value } (toggles → boolean, number → Number,
                                              // empty number → null)
ui.saveBar(rootEl, { onSave: async (values) => {}, onReset })   // DOM helper: sticky "Enregistrer /
                                              // Annuler" bar shown once a field changes; handles busy state,
                                              // success toast "Modifications enregistrées", error toast.
                                              // Returns { check(), rebase() } for programmatic field changes.
ui.toast(message, tone)                       // DOM helper
ui.confirm({ title, text, confirmLabel, danger }) → Promise<boolean>   // DOM helper, accessible dialog
ui.prompt({ title, label, value, type }) → Promise<string|null>        // DOM helper
ui.pickFolder({ title }) → Promise<string|null>                        // DOM helper: browses the SERVER's
                                              // folders via /Environment/Drives, /Environment/DirectoryContents
```

## Writing rules (all files)

- **Read before write**: Jellyfin config endpoints replace the whole object. Always GET the current object,
  change only the fields the form owns, POST the full object back.
- **Explain, don't expose**: every setting gets a French label and a one-line hint in plain words.
  Hide upstream jargon behind "Options avancées" (a collapsible `<details class="adm-advanced">`).
- **Destructive actions** (delete user, remove library, revoke key, restart, shutdown, uninstall plugin)
  always go through `ui.confirm` with `danger: true` and say exactly what happens.
- Never show tokens/API keys in full: show the first 6 characters, with a "Copier" button.
- Accessibility: real labels, visible focus, keyboard and TV-remote reachable, `aria-live` via toasts.
- No console.log, functions < 50 lines, files < 800 lines (split if needed), escape everything.
- Agents never call mutating endpoints against the live server while developing; the main session tests.

## Endpoints by section (Jellyfin 10.11 API, server 12.4)

- overview: `/System/Info`, `/Sessions?activeWithinSeconds=960`, `/System/ActivityLog/Entries`,
  `/Library/VirtualFolders` (counts via `/Items/Counts`), `/System/Restart`, `/System/Shutdown`,
  `/ScheduledTasks`, `/ScheduledTasks/Running/{id}` (POST start, DELETE stop), `/System/Logs`, `/System/Logs/Log?name=`.
- libraries: `/Library/VirtualFolders` (GET, POST `?name=&collectionType=&refreshLibrary=true` with
  `{LibraryOptions}`, DELETE `?name=`), `/Library/VirtualFolders/Name?name=&newName=`,
  `/Library/VirtualFolders/Paths` (POST/DELETE), `/Library/VirtualFolders/LibraryOptions`, `/Library/Refresh`,
  `/Localization/Cultures`, `/Localization/Countries`.
- users: `/Users` (GET), `/Users/New` (POST), `/Users/{id}` (GET, DELETE), `/Users/{id}/Policy` (POST),
  `/Users/Password?userId=` (POST `{NewPw, ResetPassword}`), `/Library/MediaFolders`, `/Localization/ParentalRatings`.
- general: `/System/Configuration` (ServerName, UICulture, PreferredMetadataLanguage, MetadataCountryCode, …),
  `/Localization/Options`.
- playback: `/System/Configuration/encoding` (hardware acceleration, tone mapping, throttling, …).
- network: `/System/Configuration/network`.
- devices: `/Devices` (GET, DELETE `?id=`).
- apikeys: `/Auth/Keys` (GET, POST `?app=`, DELETE `/Auth/Keys/{key}`).
- plugins: `/Plugins`, `/Packages`, `/Repositories`, `/Plugins/{id}/{version}/Enable|Disable`, DELETE plugin.
