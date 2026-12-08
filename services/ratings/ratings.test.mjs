import { test } from "node:test";
import assert from "node:assert/strict";
import { pickDue, parseOmdb, rollDay, loadConfig, readLibrary, computeCoverage, parseMdblist, mergeOmdb, withRt, pickRtDue } from "./lib.mjs";

const NOW = Date.parse("2026-12-04T12:00:00Z");
const DAY = 86_400_000;
const ago = (days) => new Date(NOW - days * DAY).toISOString();

test("pickDue puts never-fetched first, newest added first", () => {
  const library = [
    { id: "tt1", created: 100 },
    { id: "tt2", created: 300 },
    { id: "tt3", created: 200 },
  ];
  assert.deepEqual(pickDue(library, {}, NOW, 30, 10), ["tt2", "tt3", "tt1"]);
});

test("pickDue then returns stale titles, oldest fetch first, and skips fresh ones", () => {
  const library = [
    { id: "tt1", created: 1 }, { id: "tt2", created: 2 },
    { id: "tt3", created: 3 }, { id: "tt4", created: 4 },
  ];
  const items = {
    tt1: { imdb: 7, at: ago(40) },
    tt2: { imdb: 7, at: ago(10) },
    tt3: { missing: true, at: ago(90) },
  };
  assert.deepEqual(pickDue(library, items, NOW, 30, 10), ["tt4", "tt3", "tt1"]);
});

test("pickDue honours the limit and a zero budget", () => {
  const library = [{ id: "tt1", created: 1 }, { id: "tt2", created: 2 }];
  assert.deepEqual(pickDue(library, {}, NOW, 30, 1), ["tt2"]);
  assert.deepEqual(pickDue(library, {}, NOW, 30, 0), []);
  assert.deepEqual(pickDue(library, {}, NOW, 30, -5), []);
});

test("parseOmdb reads rating, comma votes, Tomatometer and Metascore", () => {
  const out = parseOmdb({
    Response: "True", imdbRating: "8.7", imdbVotes: "2,412,000", Metascore: "74",
    Ratings: [{ Source: "Internet Movie Database", Value: "8.7/10" }, { Source: "Rotten Tomatoes", Value: "73%" }],
  }, 200, "T");
  assert.deepEqual(out, { kind: "item", item: { imdb: 8.7, imdbVotes: 2412000, rt: 73, meta: 74, at: "T" } });
});

test("parseOmdb treats N/A fields as absent", () => {
  const out = parseOmdb({ Response: "True", imdbRating: "6.1", imdbVotes: "N/A", Metascore: "N/A", Ratings: [] }, 200, "T");
  assert.deepEqual(out, { kind: "item", item: { imdb: 6.1, at: "T" } });
});

test("parseOmdb stores missing when nothing is rated or the title is unknown", () => {
  const none = parseOmdb({ Response: "True", imdbRating: "N/A", imdbVotes: "N/A", Metascore: "N/A", Ratings: [] }, 200, "T");
  assert.deepEqual(none, { kind: "item", item: { missing: true, at: "T" } });
  for (const Error of ["Incorrect IMDb ID.", "Movie not found!"]) {
    assert.deepEqual(parseOmdb({ Response: "False", Error }, 200, "T"), { kind: "item", item: { missing: true, at: "T" } });
  }
});

test("parseOmdb recognises quota and bad key (also on HTTP 401)", () => {
  assert.deepEqual(parseOmdb({ Response: "False", Error: "Request limit reached!" }, 200), { kind: "quota" });
  assert.deepEqual(parseOmdb({ Response: "False", Error: "Request limit reached!" }, 401), { kind: "quota" });
  assert.deepEqual(parseOmdb({ Response: "False", Error: "Invalid API key!" }, 200), { kind: "bad-key" });
  assert.deepEqual(parseOmdb({ Response: "False", Error: "Invalid API key!" }, 401), { kind: "bad-key" });
  // A refusal about one title sets it aside instead of blocking the rotation.
  assert.deepEqual(parseOmdb({ Response: "False", Error: "Error getting data." }, 200, "T").item, { missing: true, at: "T" });
  assert.equal(parseOmdb(null, 503).kind, "error");
});

test("rollDay keeps the counter within a UTC day and resets on a new day", () => {
  const today = { date: "2026-12-04", used: 412, budget: 900 };
  assert.deepEqual(rollDay(today, NOW, 800), { date: "2026-12-04", used: 412, budget: 800 });
  assert.deepEqual(rollDay(today, NOW + DAY, 900), { date: "2026-12-05", used: 0, budget: 900 });
  assert.deepEqual(rollDay(undefined, NOW, 900), { date: "2026-12-04", used: 0, budget: 900 });
});

test("loadConfig applies defaults and validates numbers", () => {
  const cfg = loadConfig({});
  assert.equal(cfg.dailyBudget, 900);
  assert.equal(cfg.refreshDays, 30);
  assert.equal(cfg.kinoUrl, "http://kino:8096");
  assert.equal(cfg.everyMinutes, 60);
  assert.throws(() => loadConfig({ OMDB_DAILY_BUDGET: "abc" }), /OMDB_DAILY_BUDGET/);
  assert.throws(() => loadConfig({ RATINGS_REFRESH_DAYS: "0" }), /RATINGS_REFRESH_DAYS/);
});

test("readLibrary keeps unique valid IMDb ids and counts every item", () => {
  const lib = readLibrary({ Items: [
    { ProviderIds: { Imdb: "tt1" }, DateCreated: "2026-01-01T00:00:00Z" },
    { ProviderIds: { Imdb: "tt1" }, DateCreated: "2026-02-01T00:00:00Z" },
    { ProviderIds: { Imdb: "bad" } },
    { ProviderIds: {} },
    { ProviderIds: { Imdb: "tt9" }, Type: "Series", DateCreated: "2026-03-01T00:00:00Z" },
  ] });
  assert.equal(lib.total, 5);
  assert.deepEqual(lib.entries, [
    { id: "tt1", created: Date.parse("2026-02-01T00:00:00Z"), kind: "movie" },
    { id: "tt9", created: Date.parse("2026-03-01T00:00:00Z"), kind: "show" },
  ]);
});

test("computeCoverage counts the current library only", () => {
  const entries = [{ id: "tt1", created: 1 }, { id: "tt2", created: 2 }];
  const items = { tt1: { imdb: 7, at: ago(1) }, tt2: { missing: true, at: ago(1) }, tt9: { imdb: 5, at: ago(1) } };
  assert.deepEqual(computeCoverage(entries, 3, items, NOW, 30), { total: 3, withImdb: 2, rated: 1, due: 0 });
});

// ---------- MDBList (Rotten Tomatoes score only) ----------

test("parseMdblist reads the tomatoes score and ignores other sources", () => {
  const body = { ratings: [{ source: "imdb", value: 8.7 }, { source: "tomatoes", value: 73 }, { source: "popcorn", value: 86 }] };
  assert.deepEqual(parseMdblist(body, 200), { kind: "rt", rt: 73 });
  assert.deepEqual(parseMdblist({ ratings: [{ source: "tomatoes", value: null }] }, 200), { kind: "rt" });
  assert.deepEqual(parseMdblist({ ratings: [{ source: "tomatoes", value: 140 }] }, 200), { kind: "rt" });
  assert.deepEqual(parseMdblist({}, 404), { kind: "rt" });
});

test("parseMdblist recognises a refused key, the daily limit and server errors", () => {
  assert.deepEqual(parseMdblist({}, 401), { kind: "bad-key" });
  assert.deepEqual(parseMdblist({ error: "Daily API limit exceeded!" }, 429), { kind: "quota" });
  assert.equal(parseMdblist(null, 500).kind, "error");
});

test("mergeOmdb keeps the MDBList score when an OMDb refresh has none", () => {
  const prev = { imdb: 8, rt: 73, rtAt: "2026-11-01T00:00:00Z", at: "2026-11-01T00:00:00Z" };
  assert.deepEqual(mergeOmdb(prev, { imdb: 8.1, at: "2026-12-01T00:00:00Z" }),
    { imdb: 8.1, at: "2026-12-01T00:00:00Z", rt: 73, rtAt: "2026-11-01T00:00:00Z" });
  assert.deepEqual(mergeOmdb(prev, { imdb: 8.1, rt: 75, at: "x" }), { imdb: 8.1, rt: 75, at: "x" });
  assert.deepEqual(mergeOmdb(undefined, { imdb: 7, at: "x" }), { imdb: 7, at: "x" });
});

test("withRt adds the score, clears missing, and records the attempt even without a score", () => {
  assert.deepEqual(withRt({ missing: true, at: "a" }, 90, "b"), { at: "a", rt: 90, rtAt: "b" });
  assert.deepEqual(withRt({ imdb: 7, at: "a" }, undefined, "b"), { imdb: 7, at: "a", rtAt: "b" });
});

test("pickRtDue asks only for collected titles without an OMDb score, then the stale ones", () => {
  const now = Date.parse("2026-12-04T00:00:00Z");
  const lib = [
    { id: "tt1", created: 1 }, { id: "tt2", created: 2 }, { id: "tt3", created: 3 },
    { id: "tt4", created: 4 }, { id: "tt5", created: 5 },
  ];
  const items = {
    tt1: { imdb: 7, at: "2026-12-01T00:00:00Z" },                                   // never asked
    tt2: { imdb: 7, rt: 50, at: "2026-12-01T00:00:00Z" },                           // OMDb gave a score
    tt3: { imdb: 7, rt: 60, rtAt: "2026-10-01T00:00:00Z", at: "2026-12-01T00:00:00Z" }, // stale
    tt4: { imdb: 7, rtAt: "2026-12-01T00:00:00Z", at: "2026-12-01T00:00:00Z" },     // asked recently
    // tt5: not collected by OMDb yet
  };
  assert.deepEqual(pickRtDue(lib, items, now, 30, 10), ["tt1", "tt3"]);
  assert.deepEqual(pickRtDue(lib, items, now, 30, 1), ["tt1"]);
  assert.deepEqual(pickRtDue(lib, items, now, 30, 0), []);
});

test("loadConfig reads the optional MDBList key and budget", () => {
  const cfg = loadConfig({ MDBLIST_API_KEY: " abc ", MDBLIST_DAILY_BUDGET: "500" });
  assert.equal(cfg.mdblistKey, "abc");
  assert.equal(cfg.mdblistBudget, 500);
  assert.equal(loadConfig({}).mdblistKey, "");
  assert.throws(() => loadConfig({ MDBLIST_DAILY_BUDGET: "0" }));
});
