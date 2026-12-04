# IMDb and Rotten Tomatoes ratings: contract (v1)

Goal: show the IMDb rating and the Rotten Tomatoes Tomatometer on title pages, from OMDb
(omdbapi.com, free key = 1,000 requests a day), without ever exhausting the quota and without
putting any key in the browser or in Git.

## Pieces

| Piece | Where | Role |
|---|---|---|
| Collector | `services/ratings/ratings.mjs`, run by the `kino-ratings` container (`node:24-alpine`, no dependencies) | Reads the library from the Kino server, asks OMDb within the daily budget, writes `ratings.json` |
| Web server | `kino-web` (nginx) | Serves the collector's volume read-only at `/ratings/` |
| Client | `prototype/ratings.js` (`window.KinoRatings`), title page, admin section `ratings` | Reads `/ratings/ratings.json`, shows the ratings and the collector's status |

## Secrets

- `OMDB_API_KEY` and `KINO_API_KEY` (a server API key created in Kino › Administration › Clés API) live only in
  `docker/.env` (gitignored). `.env.example` lists them empty, with instructions.
- Only the collector container receives them. Neither key is ever written to `ratings.json`, logged, or sent to
  the browser.

## Rotation

- Daily budget: `OMDB_DAILY_BUDGET` (default 900, under the 1,000 limit to leave a margin for manual use).
  The day is counted in UTC. If OMDb answers "Request limit reached!" before the budget is used, the collector stops
  for the day.
- Refresh interval: `RATINGS_REFRESH_DAYS` (default 30). A title is due when it was never fetched, or when its
  last fetch is older than the interval.
- Order: never-fetched titles first (most recently added first), then the stalest ones. Movies and series
  that have an IMDb id only; others are counted as "sans identifiant IMDb".
- The collector wakes every hour: it reloads the library (new titles), spends what is left of today's budget, and
  writes the file after every batch so progress is never lost. A title with no ratings on OMDb is stored as
  `missing` and retried at the next interval like the others.

## `ratings.json` (served at `/ratings/ratings.json`)

```json
{
  "version": 1,
  "status": "ok",
  "message": "",
  "updatedAt": "2026-12-04T21:00:00Z",
  "nextRunAt": "2026-12-04T22:00:00Z",
  "refreshDays": 30,
  "today": { "date": "2026-12-04", "used": 412, "budget": 900 },
  "coverage": { "total": 1450, "withImdb": 1432, "rated": 812, "due": 620 },
  "items": {
    "tt0816692": { "imdb": 8.7, "imdbVotes": 2412000, "rt": 73, "meta": 74, "at": "2026-12-04T20:14:03Z" },
    "tt0000001": { "missing": true, "at": "2026-12-04T20:14:05Z" }
  }
}
```

- `status`: `ok` | `quota` (today's budget or OMDb's limit reached, resumes tomorrow) | `no-key` (OMDB_API_KEY empty)
  | `bad-key` (OMDb refused the key) | `no-server-key` (KINO_API_KEY empty) | `server-error` (Kino server unreachable).
  `message` is a short French sentence for the admin page.
- `rated`: titles with at least one rating stored. `due`: titles waiting for a first or a new fetch.
- Ratings: `imdb` (0–10, one decimal), `imdbVotes` (integer), `rt` (Tomatometer %, integer), `meta` (Metascore,
  integer), `rtUrl` (the title's rottentomatoes.com page). Any of them may be absent.
- Measured in December 2026: OMDb returns `N/A` for the Tomatometer (even with `tomatoes=true`) but still returns
  `tomatoURL`. The collector asks with `tomatoes=true`; the client shows the score when present, else a link.

## Second source: MDBList (Rotten Tomatoes score only)

- Optional key `MDBLIST_API_KEY` (free at mdblist.com › Preferences › API: 1,000 requests a day, reset at 00:00 UTC),
  in `docker/.env` only, like the other keys. Without it, nothing changes.
- After the OMDb pass, the collector asks `GET https://api.mdblist.com/imdb/{movie|show}/{imdbId}/?apikey=…` (`show` for series; the documented `any` answers HTTP 400) for titles
  OMDb already handled and that have no Tomatometer from OMDb: never asked first (newest added first), then those
  asked more than `RATINGS_REFRESH_DAYS` ago. Own budget: `MDBLIST_DAILY_BUDGET` (default 900), counted in UTC.
- It reads `ratings[]` entry `source: "tomatoes"` (`value`, 0–100) into `rt`, and writes `rtAt` (time of the
  last MDBList answer, even when it had no score). An OMDb refresh keeps `rt` / `rtAt` when OMDb has no score.
  A score found for a title OMDb marked `missing` makes it rated.
- HTTP 401/403 → `rtSource.status = "bad-key"` (and the French `message` when the main status is `ok`);
  HTTP 429 or "Daily API limit exceeded!" → `quota`, resumes the next UTC day; network or server error → `down`.
- The file then carries `rtSource: { status: ok|quota|bad-key|down, today: { date, used, budget } }`.
- The client keys titles by IMDb id (`ProviderIds.Imdb` from the server).
