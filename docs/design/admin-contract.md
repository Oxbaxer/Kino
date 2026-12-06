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
| `prototype/admin/settings-playback.js` | settings agent | section `playback` |
| `prototype/admin/settings-system.js` | settings agent | sections `devices`, `apikeys`, `plugins` |
| `prototype/admin/features.js` | main session | section `features`: Kino's features on or off for everyone (`prototype/features.js`), saved as a `/* kino-features:{…} */` comment in the branding custom CSS (`/Branding/Configuration`, `POST /System/Configuration/branding`) |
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
