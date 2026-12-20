// Tests of library.mjs: a title Radarr / Sonarr delivered but the server does not show gets its library scanned.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ownedKeys, scansDue, SCAN_MS, RECENT_MS } from "./library.mjs";

const now = Date.parse("2026-12-20T17:30:00Z");
const nia = { id: "r1", kind: "tv", tmdbId: 312850, status: "available", availableAt: "2026-12-20T16:09:52Z", category: "manga" };
const folders = [
  { ItemId: "lib-series", Locations: ["/media/serie"] },
  { ItemId: "lib-manga-series", Locations: ["/media/Manga/Series/"] },
  { ItemId: "lib-manga-films", Locations: ["/media/Manga/Films"] },
];
const rootOf = (r) => (r.category === "manga" ? (r.kind === "tv" ? "/media/Manga/Series" : "/media/Manga/Films") : "/media/serie");

test("what the server shows: films and series by TMDb id, other kinds ignored", () => {
  const keys = ownedKeys([
    { Type: "Series", ProviderIds: { Tmdb: "312850" } },
    { Type: "Movie", ProviderIds: { Tmdb: "438631" } },
    { Type: "Episode", ProviderIds: { Tmdb: "1" } },
    { Type: "Movie", ProviderIds: {} },
  ]);
  assert.deepEqual([...keys].sort(), ["movie:438631", "tv:312850"]);
  assert.deepEqual([...ownedKeys([{ Type: "Series", ProviderIds: { Imdb: "tt41296544", Tvdb: "473266" } }])].sort(), ["imdb:tt41296544", "tvdb:473266"]);
});

test("a title just delivered but missing: its own library is scanned", () => {
  assert.deepEqual(scansDue([nia], new Set(), folders, rootOf, new Map(), now), ["lib-manga-series"]);
});

test("nothing to scan when the server already shows it, or it is not available yet", () => {
  assert.deepEqual(scansDue([nia], new Set(["tv:312850"]), folders, rootOf, new Map(), now), []);
  assert.deepEqual(scansDue([{ ...nia, tvdbId: 473266 }], new Set(["tvdb:473266"]), folders, rootOf, new Map(), now), [], "found by another id");
  assert.deepEqual(scansDue([{ ...nia, status: "downloading", availableAt: null }], new Set(), folders, rootOf, new Map(), now), []);
});

test("a library is not scanned again within SCAN_MS; an old title is left alone", () => {
  const recent = new Map([["lib-manga-series", now - SCAN_MS + 60_000]]);
  assert.deepEqual(scansDue([nia], new Set(), folders, rootOf, recent, now), []);
  const later = new Map([["lib-manga-series", now - SCAN_MS - 1]]);
  assert.deepEqual(scansDue([nia], new Set(), folders, rootOf, later, now), ["lib-manga-series"]);
  const old = { ...nia, availableAt: new Date(now - RECENT_MS - 1).toISOString() };
  assert.deepEqual(scansDue([old], new Set(), folders, rootOf, new Map(), now), []);
});

test("each library once, and a folder no library holds is skipped", () => {
  const other = { ...nia, id: "r2", tmdbId: 1 };
  const film = { id: "r3", kind: "movie", tmdbId: 2, status: "available", availableAt: nia.availableAt, category: "x" };
  const rootX = (r) => (r.id === "r3" ? "/media/Ailleurs" : rootOf(r));
  assert.deepEqual(scansDue([nia, other, film], new Set(), folders, rootX, new Map(), now), ["lib-manga-series"]);
});
