import { test } from "node:test";
import assert from "node:assert/strict";
import { audioOf, resolutionOf, rankSources, toSource, enoughSpace } from "./sources.mjs";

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
