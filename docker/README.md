# Run Kino with Docker

Works on Windows (Docker Desktop), Linux and NAS systems that support Docker (Synology Container Manager, etc.).

This runs the upstream Jellyfin server, pinned to a release and never modified; Kino's own features are the
small services next to it ([DECISIONS.md](../docs/DECISIONS.md) 006).

## Install

1. Copy `.env.example` to `.env`.
2. In `.env`, set `KINO_MEDIA` to the folder that holds your films and series
   (for example `D:/Films` on Windows, `/volume1/video` on a Synology NAS).
3. In this folder, run:

   ```sh
   docker compose up -d
   ```

4. Open http://localhost:8096 (or `http://<server-ip>:8096` from another device) and follow the setup wizard.
   When adding a library, your media folder appears inside the server as **`/media`**.

5. Open the Kino interface at http://localhost:8080 (or `http://<server-ip>:8080` from a phone, tablet or TV)
   and sign in with the account created in the wizard.

Finish the setup wizard before changing `.env` or restarting the server: a restart during the wizard
locks it once the administrator account exists, and the rest of the setup must then be done from the dashboard.

## Good to know

- Your media folder is mounted **read-only**: Kino never modifies or deletes your files.
- Settings, users and the library database live in the `kino-config` Docker volume; thumbnails in `kino-cache`.
- The server restarts on its own with Docker.
- The Kino interface is served by a small `kino-web` container (nginx) straight from the `prototype/` folder:
  `git pull` updates it, with no rebuild.
- **NVIDIA graphics card** (optional): video conversion is much faster on the card than on the processor,
  and HDR / Dolby Vision is tone-mapped properly for screens that cannot show it. Follow the steps at the top of
  `compose.nvidia.yaml`. Measured on an RTX 5070 Ti with a 4K Dolby Vision film: jumping ahead went from about
  7 s to 1 s before the picture is back, and conversion runs at about 8× real time.
- On Windows, the first time you open Kino from another device, the firewall may ask whether to allow Docker
  on private networks: answer yes.

## Ratings (optional)

The `kino-ratings` container collects IMDb and Rotten Tomatoes ratings for your films and series from OMDb.
It works in rotation: about 900 titles per day (the free OMDb limit is 1,000), and each title is revisited
every 30 days. New titles are fetched first.

1. Get a free OMDb key at https://www.omdbapi.com/apikey.aspx (choose FREE, confirm the e-mail) and put it in
   `.env` as `OMDB_API_KEY`.
2. In Kino, go to Administration › Clés API, create a key named "Notes", and put it in `.env` as `KINO_API_KEY`.
3. Optional, for the Rotten Tomatoes score (OMDb no longer sends it): sign in at https://mdblist.com, open
   Preferences › API (https://mdblist.com/preferences/#api), create a free key and put it in `.env` as
   `MDBLIST_API_KEY`. It follows the same rotation, with its own budget (900 a day, free limit 1,000).
4. Run `docker compose up -d`.

The keys stay in `.env` on your machine (never committed to Git) and are only given to the `kino-ratings`
container. Without them, nothing breaks: Administration › Notes tells you what is missing. Progress
(titles rated, today's budget) is shown in the same place.

## Automatic backups

The `kino-backup` container asks the server for a backup every night, week or month (Administration ›
Sauvegarde › Sauvegarde automatique; off until switched on there) and keeps only its newest few. It uses the
server key (`KINO_API_KEY`, or the one created in Administration › Clés et services). It mounts the
`kino-config` volume only to delete its own old files in `data/backups/`; backups made by hand are never
removed. Settings and history live in the `kino-backup` volume.

## Conversions cleanup

The `kino-cleanup` container removes what the server's video conversions leave in the `kino-cache` volume
(`transcodes/`) once none of a conversion's files changed for 2 hours. The server removes them itself when a
viewer stops, but a device that goes to sleep or loses its connection never says so, and the server's own
cleanup only clears files older than a day (a 4K film can leave 7 GB). Set `KINO_CLEANUP_IDLE_MINUTES` in
`.env` to change the delay. Administration › État du serveur shows how much the folder holds (« Fichiers de
lecture », from `/cleanup-api/cleanup`, administrators only); the container mounts `services/keys` only for that check.

## Update

Administration › Mise à jour › « Mettre à jour maintenant » does it all: `kino-updater` (services/updater, at
`/update-api/`, admins only, no published port) starts one fixed job in a short-lived container `kino-update-run`
(image `docker:cli`), so the job survives Kino's containers restarting. It:

1. gets the new files: `git pull --ff-only` for a git copy (refused when tracked files were changed by hand), else
   GitHub's ZIP copied over the Kino folder (`.env` is not in it; the Docker volumes are never touched);
2. runs `docker compose pull`, `docker compose up -d`, then restarts Kino's own services (their code is mounted).

« Mettre à jour les programmes » (`POST /update {programs: true}`) runs the same job without step 1: only
newer images within each tag (`latest` for the linuxserver ones, `2` for Caddy, `v3` for gluetun…); the server
image stays pinned by `KINO_SERVER_VERSION`.

Versions: `prototype/version.json` (`YYYY.MM.DD[.N]`) is the version. On each push to main that changes it,
`.github/workflows/release.yml` tags the commit `v<version>` and publishes a GitHub release with its French notes.
« Revenir à une version précédente » lists those tags (GitHub API, read at most hourly by kino-updater,
`GET /versions`) and installs one with `POST /update {version}`: the tag's ZIP, or for a git copy
`git checkout --detach` on the tag (« Mettre à jour maintenant » goes back to `main`). Only published tags are
accepted. Versions older than the first tag cannot be chosen.

It reuses the project name and compose files recorded on its own container by Docker Compose, and reaches the
Kino folder through Docker Desktop's `/run/desktop/mnt/host/<drive>/…` on Windows. kino-updater mounts Docker's
socket for that: it never runs anything the page sends. By hand, as before: get the new files, then
`docker compose pull` and `docker compose up -d`. To change only the server version, change
`KINO_SERVER_VERSION` in `.env`, then run `docker compose up -d` again.

## Stop

```sh
docker compose down
```

Your settings and library are kept in the Docker volumes.

## Requests and downloads (optional)

`compose.downloads.yaml` adds what Kino needs to download the titles users request
(see [docs/design/requests-contract.md](../docs/design/requests-contract.md)):
a VPN tunnel (gluetun, NordVPN by default), qBittorrent inside it, Prowlarr, Radarr and Sonarr.

1. Fill in the « Téléchargements » part of `.env` (see `.env.example`): the VPN key, and a TMDb key.
2. Add `compose.downloads.yaml` to `COMPOSE_FILE` in `.env`, then run `docker compose up -d`.
3. Add your indexers in Administration › Sources (or in Prowlarr: http://localhost:9696). Kino links everything
   else at each start.

- qBittorrent has no access to the internet outside the VPN: if the tunnel is down, nothing is downloaded.
- Downloads go to `Telechargements` in your media folder, then Radarr moves films to `Film` and Sonarr
  files episodes in `serie/<Série>/Saison NN`. These programs write in your media folder; the server
  itself still reads it only.
- A finished download is shared for 2 days (Administration › Téléchargements: 1 day to no limit, `seedingDays`
  in the requests settings, applied to qBittorrent at once and at every start), then qBittorrent stops it and
  Radarr / Sonarr remove it from `Telechargements` (the library copy is a hard link and stays: no extra space).
- Their pages answer only on this machine (127.0.0.1), never on the network. Each one also answers only to
  its own names (`*__SERVER__ALLOWEDHOSTS` in `compose.downloads.yaml`: the service and container names Kino
  and Prowlarr use, `localhost`, `127.0.0.1`).
- If the VPN does not connect while the provider's own app works, the key is the problem: create a new
  access token and get a new key. If WireGuard is blocked on your network, use OpenVPN (see `.env.example`).

## Access from outside the home (optional)

`compose.remote.yaml` publishes Kino at `https://<name>.duckdns.org` for family and friends
(step-by-step guide for non-technical users: the README, « Accès depuis l'extérieur »).

1. Sign in at https://www.duckdns.org, add a sub domain, and put its name and the token in `.env`
   (`KINO_DUCKDNS_NAME`, `KINO_DUCKDNS_TOKEN`).
2. Add `compose.remote.yaml` to `COMPOSE_FILE` in `.env`, then run `docker compose up -d`.
3. On the Internet box, forward TCP ports 80 and 443 to this machine (and reserve its local address).

- `kino-caddy` (Caddy) gets and renews the Let's Encrypt certificate and passes everything to `kino-web`.
- `kino-web` is the single entry point: the interface at `/`, the server at `/server/` (API, pictures,
  video, WebSocket), requests at `/requests-api/`. Sign-in is limited to 10 attempts a minute per address.
  The client offers `<this address>/server` as the server address, at home and outside alike.
- `kino-duckdns` keeps the name pointing at the home's IPv4 address.
- Only the interface is published: the server port (8096) and the download programs are not.
- Remote limits (bit rate): the server must tell outside visitors from home ones. Docker Desktop (Windows, Mac)
  hides every visitor behind its own private address, so `kino-caddy` sends such visitors on with
  `X-Forwarded-For: 203.0.113.10` (documentation range, never local); real public addresses pass as they are.
  Once, in Administration › Réseau › Options avancées, set **Proxys de confiance** to `kino-web` and
  **Réseaux de ta maison** to `10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16`, set the default limit in
  Administration › Général › Lecture hors de la maison, then `docker restart kino`. Sign-in attempts in the
  server log then show `203.0.113.10` for outside visitors.
- The player's **Qualité** menu (Auto, 1080p, 720p, Économie) lets each viewer ask for less than the limit;
  the choice is remembered per device.
- Casting to a Chromecast / Google TV (Chrome, Default Media Receiver) only works from this https address:
  Google refuses http pages, and the TV opens the server's URLs itself. The player asks the server for an H.264
  1080p SDR stream with stereo AAC (`castProfile` in `prototype/playback.js`).
- The interface is an installable web app from this https address (Android, iOS, desktop):
  `prototype/manifest.webmanifest`, `prototype/icons/` and `prototype/sw.js`. The service worker caches only
  `offline.html`; every other request goes to the network, so updates show at once. kino-web serves the manifest
  as `application/manifest+json` (`kino-web.conf`).
- The Android TV app (`android-tv/`, built in Docker by `android-tv/build.sh`) is offered by kino-web at
  `/tv/kino-tv.apk` once built (git-ignored; see `android-tv/README.md`).
