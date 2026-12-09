import { test } from "node:test";
import assert from "node:assert/strict";
import { audioOf, resolutionOf, rankSources, toSource, enoughSpace, profilePlan, indexerWarningOf, parsePackSeasons, rankMultiSeasonPacks } from "./sources.mjs";

const GB = 1e9;
const release = (over) => ({
  guid: over.title, indexerId: 1, indexer: "Test", protocol: "torrent", seeders: 50, size: 8 * GB,
  quality: { quality: { name: "Bluray-1080p", resolution: 1080 } }, languages: [], ...over,
});

test("reads the audio from the release name and its languages", () => {
  assert.equal(audioOf(release({ title: "Film.2020.MULTi.1080p.BluRay" })), "MULTI");
  assert.equal(audioOf(release({ title: "Film.2020.TRUEFRENCH.1080p" })), "VF");
  assert.equal(audioOf(release({ title: "Film.2020.VOSTFR.1080p" })), "VOSTFR");
  assert.equal(audioOf(release({ title: "Film.2020.1080p", languages: [{ name: "French" }, { name: "English" }] })), "MULTI");
  assert.equal(audioOf(release({ title: "Film.2020.1080p.SUBFRENCH" })), "VO");
});

test("reads the resolution from the quality, else from the name", () => {
  assert.equal(resolutionOf(release({ title: "x" })), 1080);
  assert.equal(resolutionOf({ title: "Film.720p.WEB" }), 720);
  assert.equal(resolutionOf({ title: "Film.4K.HDR" }), 2160);
  assert.equal(resolutionOf({ title: "Film" }), 0);
});

test("puts 1080p French audio first, then VO, dead and camera releases last", () => {
  const ranked = rankSources([
    release({ title: "Film.2020.1080p.VO" }),
    release({ title: "Film.2020.MULTi.1080p" }),
    release({ title: "Film.2020.MULTi.2160p", quality: { quality: { resolution: 2160 } }, size: 30 * GB }),
    release({ title: "Film.2020.MULTi.1080p.dead", seeders: 0 }),
    release({ title: "Film.2020.FRENCH.CAM", quality: { quality: { name: "CAM", resolution: 480 } } }),
  ], "movie");
  assert.deepEqual(ranked.map((s) => s.title), [
    "Film.2020.MULTi.1080p", "Film.2020.MULTi.2160p", "Film.2020.1080p.VO", "Film.2020.MULTi.1080p.dead", "Film.2020.FRENCH.CAM",
  ]);
});

test("keeps torrents only", () => {
  const ranked = rankSources([release({ title: "a", protocol: "usenet" }), release({ title: "b" })], "movie");
  assert.deepEqual(ranked.map((s) => s.title), ["b"]);
});

test("explains a source in French", () => {
  const source = toSource(release({ title: "Série.S01.MULTi.1080p", seeders: 1, size: 12.4 * GB, fullSeason: true, seasonNumber: 1 }), "tv");
  assert.equal(source.why, "1080p · MULTI · 1 partageur · 12 Go · saison complète");
  assert.equal(source.season, 1);

  const single = toSource(release({ title: "Série.S01E03.MULTi.1080p", seeders: 12, size: 1.5 * GB, fullSeason: false, seasonNumber: 1, episodeNumbers: [3] }), "tv");
  assert.equal(single.why, "1080p · MULTI · 12 partageurs · 1,5 Go · épisode 3");
  assert.deepEqual(single.episodes, [3]);

  const multi = toSource(release({ title: "Série.S01E03-E05.MULTi.1080p", seeders: 4, size: 4.5 * GB, fullSeason: false, seasonNumber: 1, episodeNumbers: [3, 4, 5] }), "tv");
  assert.equal(multi.why, "1080p · MULTI · 4 partageurs · 4,5 Go · épisodes 3–5");
  assert.deepEqual(multi.episodes, [3, 4, 5]);
});

test("refuses a download that would leave less than the minimum free space", () => {
  assert.equal(enoughSpace(100 * GB, 40 * GB, 50), true);
  assert.equal(enoughSpace(100 * GB, 60 * GB, 50), false);
});

test("names a quality without resolution, and translates Radarr's usual reasons", () => {
  const source = toSource(release({
    title: "Film.VOSTFR.DVDRip", quality: { quality: { name: "DVD", resolution: 0 } }, rejected: true,
    rejections: [{ reason: "DVD is not wanted in profile" }, { reason: "Original Language (English) is wanted, but found French" }],
  }), "movie");
  assert.match(source.why, /^DVD · VOSTFR/);
  assert.deepEqual(source.rejections, ["qualité hors du profil Radarr / Sonarr", "langue différente de celle du profil Radarr / Sonarr"]);
});

test("the wanted quality comes first: 4K when asked, 720p when space matters", () => {
  const list = [
    release({ title: "Film.MULTi.720p", quality: { quality: { resolution: 720 } }, size: 3 * GB }),
    release({ title: "Film.MULTi.1080p" }),
    release({ title: "Film.MULTi.2160p", quality: { quality: { resolution: 2160 } }, size: 30 * GB }),
  ];
  assert.equal(rankSources(list, "movie")[0].title, "Film.MULTi.1080p");
  assert.equal(rankSources(list, "movie", { resolution: 2160, maxGb: 80 })[0].title, "Film.MULTi.2160p");
  assert.equal(rankSources(list, "movie", { resolution: 720, maxGb: 40 })[0].title, "Film.MULTi.720p");
});

test("a film above the chosen size loses its place, unless there is no limit", () => {
  const list = [
    release({ title: "Film.MULTi.2160p.REMUX", quality: { quality: { resolution: 2160 } }, size: 60 * GB }),
    release({ title: "Film.MULTi.2160p.WEB", quality: { quality: { resolution: 2160 } }, size: 15 * GB, seeders: 20 }),
  ];
  assert.equal(rankSources(list, "movie", { resolution: 2160, maxGb: 40 })[0].title, "Film.MULTi.2160p.WEB");
  assert.equal(rankSources(list, "movie", { resolution: 2160, maxGb: 0 })[0].title, "Film.MULTi.2160p.REMUX");
});

test("the quality profile: theirs for 720p and 1080p, Kino's own 4K-or-1080p made from Ultra-HD", () => {
  const q = (name, resolution, allowed = false) => ({ quality: { name, resolution }, allowed, items: [] });
  const ultra = { id: 5, name: "Ultra-HD", cutoff: 31, items: [q("HDTV-720p", 720), { id: 1002, name: "WEB 1080p", allowed: false, items: [q("WEBDL-1080p", 1080)] }, q("Bluray-2160p", 2160, true), q("BR-DISK", 1080)] };
  const profiles = [{ id: 1, name: "Any" }, { id: 3, name: "HD-720p" }, { id: 4, name: "HD-1080p" }, ultra];
  assert.deepEqual(profilePlan(profiles, 720), { id: 3 });
  assert.deepEqual(profilePlan(profiles, 1080), { id: 4 });
  const made = profilePlan(profiles, 2160).create;
  assert.equal(made.name, "Kino 4K ou 1080p");
  assert.equal(made.id, undefined);
  assert.deepEqual(made.items.map((i) => i.allowed), [false, true, true, false]);
  assert.deepEqual(profilePlan([...profiles, { id: 9, name: "Kino 4K ou 1080p" }], 2160), { id: 9 });
  assert.deepEqual(profilePlan([{ id: 1, name: "Any" }], 2160), { id: 1 });
  assert.equal(profilePlan([], 1080), null);
});

test("indexerWarningOf detects active indexer cooldowns and Sonarr/Radarr health warnings", () => {
  const now = Date.UTC(2026, 11, 9, 14, 0, 0);
  assert.equal(indexerWarningOf([], [], now), null);
  assert.equal(indexerWarningOf([{ disabledTill: new Date(now - 60_000).toISOString() }], [], now), null);
  const until = new Date(now + 35 * 60_000).toISOString();
  const msg = indexerWarningOf([{ indexerId: 1, disabledTill: until }], [], now);
  assert.match(msg, /temporairement en pause/i);
  assert.match(msg, /35 min/);
  const fromHealth = indexerWarningOf([], [{ source: "IndexerStatusCheck", message: "Indexers unavailable due to failures" }], now);
  assert.match(fromHealth, /temporairement en pause/i);
});

test("parsePackSeasons detects explicit multi-season ranges and Intégrales, and ignores single seasons", () => {
  assert.deepEqual(parsePackSeasons("South.Park.S01-S05.MULTi.1080p.WEB", [1, 2, 3, 4, 5, 6]), {
    seasons: [1, 2, 3, 4, 5], exact: true, complete: false,
  });
  assert.deepEqual(parsePackSeasons("South.Park.S01.a.S26.INTEGRALE.MULTi.1080p", [1, 2, 26, 27, 28, 29]), {
    seasons: Array.from({ length: 26 }, (_, i) => i + 1), exact: true, complete: false,
  });
  assert.deepEqual(parsePackSeasons("Breaking.Bad.Saisons.1.a.5.TRUEFRENCH.1080p", [1, 2, 3, 4, 5]), {
    seasons: [1, 2, 3, 4, 5], exact: true, complete: true,
  });
  assert.deepEqual(parsePackSeasons("Friends.S01.S02.S03.MULTi.1080p", [1, 2, 3, 4]), {
    seasons: [1, 2, 3], exact: true, complete: false,
  });
  assert.deepEqual(parsePackSeasons("South.Park.INTEGRALE.MULTi.1080p", [1, 2, 3]), {
    seasons: [1, 2, 3], exact: false, complete: true,
  });
  // Single season or single episode must NOT be treated as a multi-season pack:
  assert.equal(parsePackSeasons("South.Park.S01.COMPLETE.MULTi.1080p", [1, 2, 3]), null);
  assert.equal(parsePackSeasons("South.Park.S01E03.MULTi.1080p", [1, 2, 3]), null);
  assert.equal(parsePackSeasons("South.Park.Saison.2.INTEGRALE.FRENCH", [1, 2, 3]), null);
});

test("rankMultiSeasonPacks keeps matching multi-season torrents with seeders and ranks best first", () => {
  const prowlarr = [
    { guid: "single", indexerId: 1, indexer: "T", protocol: "torrent", seeders: 40, size: 8 * GB, title: "South.Park.S01.MULTi.1080p", downloadUrl: "http://p/1" },
    { guid: "dead", indexerId: 1, indexer: "T", protocol: "torrent", seeders: 0, size: 50 * GB, title: "South.Park.S01-S05.MULTi.1080p", downloadUrl: "http://p/2" },
    { guid: "other", indexerId: 1, indexer: "T", protocol: "torrent", seeders: 30, size: 40 * GB, title: "Other.Show.S01-S05.MULTi.1080p", downloadUrl: "http://p/3" },
    { guid: "vo", indexerId: 1, indexer: "T", protocol: "torrent", seeders: 20, size: 40 * GB, title: "South.Park.S01-S05.1080p.WEB", downloadUrl: "http://p/4" },
    { guid: "multi", indexerId: 1, indexer: "T", protocol: "torrent", seeders: 15, size: 45 * GB, title: "South.Park.S01-S05.MULTi.1080p.WEB", downloadUrl: "http://p/5" },
  ];
  const packs = rankMultiSeasonPacks(prowlarr, {
    seriesTitle: "South Park",
    requestedSeasons: [1, 2, 3, 4, 5, 6],
    missingSeasons: [1, 2, 3, 4, 5, 6],
  });
  assert.deepEqual(packs.map((p) => p.guid), ["multi", "vo"]);
  assert.deepEqual(packs[0].seasons, [1, 2, 3, 4, 5]);
  assert.equal(packs[0].rangeLabel, "S1–S5");
  assert.match(packs[0].why, /Pack S1–S5/);
});
