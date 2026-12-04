# Kino ratings collector

Reads the library from the Kino server, asks OMDb for IMDb / Rotten Tomatoes ratings within a daily budget,
and writes `ratings.json` (contract: `docs/design/ratings-contract.md`). Node 24, no dependencies.
It runs in the `kino-ratings` container (see `docker/compose.yaml`); nginx serves its output at `/ratings/`.

Environment: `OMDB_API_KEY`, `KINO_API_KEY`, `MDBLIST_API_KEY` (optional, Rotten Tomatoes score),
`MDBLIST_DAILY_BUDGET` (900), `KINO_URL` (default `http://kino:8096`), `OMDB_DAILY_BUDGET` (900),
`RATINGS_REFRESH_DAYS` (30), `RATINGS_DIR` (`/data`), `RUN_EVERY_MINUTES` (60). Keys are never logged or stored.

- `ratings.mjs`: the loop (run at start, then every `RUN_EVERY_MINUTES`).
- `lib.mjs`: pure helpers (config, OMDb and MDBList parsing, `pickDue` / `pickRtDue` selection, day rollover).

Tests: `node --test services/ratings`
