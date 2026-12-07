# Kino requests: wishes, approval and automatic downloads (v1)

Status: phases 1 to 5 built · Scope: Kino web client, administration, Docker stack.
Golden rule: always usable and intuitive for the greatest number. French UI ("tu"), English code.

## What the user sees

1. **Search** finds titles in the library. When the title is missing, a box « Chercher aussi hors de
   ma bibliothèque » extends the search to TMDb (French titles, posters, and the IMDb id of each title).
   TMDb rather than IMDb: IMDb has no open access for software; TMDb is the base the server, Radarr and
   Sonarr already use.
2. A title found that way opens a light title page with one action: **« Demander le téléchargement »**.
   A series asks which seasons (all, or some); a series still airing then gets its new episodes on its
   own, filed in the right season, without a new approval.
3. **Souhaits** (formerly « Se procurer ») lists the user's requests and their state: en attente,
   refusée (with the admin's reason), en téléchargement (42 %), disponible. The « buy it » notion is gone.
   Items of the old list become pending requests (one-time migration).
4. When a requested title is ready it appears in a **« Nouveau »** banner on its requester's home page,
   and a badge on the menu tells what changed.

Everyone can request, children profiles included; every request goes through the administrator.
The administrator's own requests skip the queue and open the choice of source at once.

## What the administrator sees (Administration › Demandes)

- The queue of pending requests, a badge on the menu with their number.
- For each: the title, who asked, the proposed **category** (from the category rules, changeable in one
  click) and the **best source** Kino found (quality, language, seeders). « Valider » takes it;
  « Voir les autres sources » lists them all; « Refuser » asks for an optional reason.
- A short reminder that downloading is the responsibility of whoever runs the server.
- Downloads are refused when less than the minimum free disk space (setting, default 50 GB) would remain.

## Categories (Administration › Catégories)

- Built in: Films (C:\Bibliotheque\Film) and Séries (C:\Bibliotheque\serie), as today.
- The admin adds as many as wanted: Documentaires, Animation, Manga…
- A category can hold films and series; on disk Kino splits it (`Manga\Films`, `Manga\Series`) and
  creates one server library for each half, with every metadata fetcher enabled.
- Rules propose the category of a request: kind (film / series), genres (any of them), country of
  origin, original language (e.g. Manga = Animation + Japan). Every condition chosen must hold; a
  category without any condition is never proposed on its own. First matching category wins (the
  administrator orders them); else Films / Séries. The category is set when the request is made and
  can be changed in Demandes while it is pending (a title already added to Radarr / Sonarr moves).
- How it is built: services/requests/categories.mjs (rules, folder names), /data/categories.json;
  the service creates the folders (writable by Radarr / Sonarr) and adds them as Radarr / Sonarr library
  folders; the admin page creates the server libraries « Manga — Films » and « Manga — Séries »
  (French metadata, every metadata and image source on). Removing a category keeps its folders, files
  and libraries; its requests fall back to Films / Séries. Built-in categories cannot change.

## Preferences

French audio (VF or MULTI) first, VO kept when the file has both. The wanted quality is set in Administration ›
Demandes › « Qualité voulue », for films and series apart (`settings.quality`: 720, 1080 by default, or 2160 =
« 4K, sinon 1080p »), with a largest film size (`maxMovieGb`, 40 by default, 0 for none). It orders the sources
and picks the quality profile of a new title: Radarr's / Sonarr's own « HD-720p » or « HD-1080p », or Kino's
« Kino 4K ou 1080p » made once from their « Ultra-HD » (no BR-DISK / Raw-HD). The administrator can always pick
another source when approving.

## Architecture

```
browser ── kino-web (nginx) ──/requests-api/──▶ kino-requests (Node)
                                                  │  checks the user's server token, stores requests
                                                  ├─▶ TMDb (search, details)
                                                  ├─▶ Radarr (films)  ─┐
                                                  ├─▶ Sonarr (series) ─┼─▶ Prowlarr (indexers)
                                                  └─▶ Kino server       └─▶ qBittorrent ── gluetun (NordVPN)
```

- **kino-requests** (services/requests, Node, like kino-ratings): the only holder of the keys
  (TMDb, Radarr, Sonarr, Prowlarr, qBittorrent). The browser never sees them. Each call carries the
  user's server token; the service asks the server who that is and whether they are an administrator.
  Requests are stored in a JSON file in a Docker volume.
- **Radarr / Sonarr** get the title, with the category's root folder, **unmonitored** the first time the
  admin opens its sources, so nothing downloads before « Valider »; the service lists the releases
  (`GET /api/v3/release`, a series one season at a time) and ranks them (services/requests/sources.mjs:
  wanted quality, MULTI / VF, seeders, size; torrents only). « Valider » monitors the film or the seasons asked
  (« all » also monitors new episodes), grabs the chosen sources (`POST /api/v3/release`) and starts a
  search for what has none. A refusal removes the title again if Kino added it. Sonarr files episodes
  in `Saison NN` folders itself.
- The minimum free space is checked on the library disk against the size of the chosen sources.
- **qBittorrent** runs inside the **gluetun** container's network (NordVPN, WireGuard): no VPN, no
  traffic. Downloads go to C:\Bibliotheque\Telechargements, on the same disk as the library, so the
  finished file is moved, not copied.
- After an import, Radarr / Sonarr notify the server (Connect › Jellyfin/Emby), which refreshes the
  library. Every 30 seconds the service reads Radarr's and Sonarr's queues and files for each approved
  request (lib.mjs followRequest): « en téléchargement » with its percentage (a series counts the aired
  episodes of the seasons asked), then « disponible ». A series stays followed after that: each new
  episode imported is recorded as an event. A download in trouble (Radarr / Sonarr warning) shows to
  the administrator. When nothing is in the queue any more and something is missing (a download
  removed, nothing found 30 minutes after « Valider », files deleted by hand), the request is
  « incomplète ». Asking again for an incomplete title, or for a series already available (a new
  season, episodes to replace), reopens the same request as pending (lib.mjs reaskRequest); importing
  old wishes never does. « Valider » first has Radarr / Sonarr rescan the title's folder, and titles
  with something missing are rescanned every 3 hours, so files deleted by hand count as missing; the
  « Kino serveur » connection also fires on file and title deletions, so the server forgets them.
- **News** (`GET /news`, `POST /news/seen`): what became available, and new episodes, since the user
  last looked. The home page shows them in a « Nouveau » banner (« Masquer » marks them seen); the
  « Souhaits » menu entry shows their number, and opening the Souhaits page marks them seen. The menu
  numbers (news, and pending requests for an administrator) are read again every minute.
- Keys: TMDb key and NordVPN WireGuard private key are written by the installer in docker/.env (never
  in Git). Radarr, Sonarr and Prowlarr keys are read by the service from their own config files.
  Indexers are added in Administration › Sources (`services/requests/indexers.mjs`, Prowlarr's API, admins only;
  Prowlarr full-syncs them to Radarr and Sonarr) or in Prowlarr itself; the service links Prowlarr to Radarr and Sonarr.

## Phases

1. **Stack**: gluetun + qBittorrent + Prowlarr + Radarr + Sonarr in Docker, linked together, folders
   created. Done when a test download goes through the VPN and lands in the right folder.
2. **Requests**: kino-requests service, extended search, « Demander le téléchargement », Souhaits page,
   migration of the old list.
3. **Approval**: Administration › Demandes, ranked sources, disk space check, refusal with reason.
4. **Automation**: progress, import, library refresh, menu badges, « Nouveau » banner, new episodes of
   airing series.
5. **Categories**: Administration › Catégories, rules, folders and libraries created by Kino.
