# Run Kino with Docker

Works on Windows (Docker Desktop), Linux and NAS systems that support Docker (Synology Container Manager, etc.).

For now this runs the upstream Jellyfin server, pinned to a release. Kino-Server images will replace it
once the fork carries its own changes.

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

## Update

Change `KINO_SERVER_VERSION` in `.env`, then run `docker compose up -d` again.

## Stop

```sh
docker compose down
```

Your settings and library are kept in the Docker volumes.
