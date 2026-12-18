// Tests of the requests service's pure part (lib.mjs): node --test services/requests
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  InputError, tmdbAuth, toResult, toDetails, parseRequestInput, newRequest, activeFor, joinRequest,
  cancelRequest, visibleTo, parseWishes, bestMatch, parseApproval, approveRequest, refuseRequest, allOnDisk, closeAsAvailable, reopenRequest, reaskRequest, canReask, parseSettings, seasonsWanted, isFollowed, followRequest, newsFor, refusalMessage, notAiredYet, discoverQuery, discoverResults, discoverPage, discoverHasMore, DISCOVER_MAX_PAGES, PLATFORMS, platformCards,
} from "./lib.mjs";

const ANNE = { id: "u1", name: "Anne", admin: false };
const BOB = { id: "u2", name: "Bob", admin: false };
const ADMIN = { id: "u9", name: "Admin", admin: true };
const NOW = Date.parse("2026-12-05T10:00:00Z");

const tvDetails = () => toDetails("tv", {
  id: 1399, name: "Le Trône de fer", original_name: "Game of Thrones", first_air_date: "2011-04-17",
  last_air_date: "2019-05-19", in_production: false, poster_path: "/p.jpg", genres: [{ name: "Drame" }],
  origin_country: ["US"], original_language: "en", episode_run_time: [60],
  external_ids: { imdb_id: "tt0944947" },
  seasons: [{ season_number: 0, name: "Épisodes spéciaux" }, { season_number: 1, name: "Saison 1", episode_count: 10, air_date: "2011-04-17" }],
});

test("tmdbAuth uses the header for a read access token, the query for an API key", () => {
  assert.deepEqual(tmdbAuth("eyJhbGciOi.x.y").headers, { Authorization: "Bearer eyJhbGciOi.x.y" });
  assert.deepEqual(tmdbAuth("abc123").query, { api_key: "abc123" });
});

test("toResult keeps films and series, in French, and leaves people out", () => {
  const film = toResult({ media_type: "movie", id: 27205, title: "Inception", original_title: "Inception", release_date: "2010-07-15", poster_path: "/i.jpg" });
  assert.deepEqual([film.kind, film.title, film.original, film.year], ["movie", "Inception", "", 2010]);
  assert.equal(film.poster, "https://image.tmdb.org/t/p/w342/i.jpg");
  assert.equal(toResult({ media_type: "person", id: 1, name: "Nolan" }), null);
  assert.equal(toResult({ media_type: "tv", id: 2, name: "" }), null);
});

test("toDetails gives the IMDb id, the seasons without specials, and what the rules need", () => {
  const d = tvDetails();
  assert.equal(d.imdbId, "tt0944947");
  assert.equal(d.original, "Game of Thrones");
  assert.equal(d.yearEnd, 2019);
  assert.deepEqual(d.seasons, [{ number: 1, name: "Saison 1", episodes: 10, year: 2011 }]);
  assert.deepEqual([d.genres, d.countries, d.language, d.runtime], [["Drame"], ["US"], "en", 60]);
});

test("parseRequestInput accepts a film, a whole series or some seasons, and refuses the rest", () => {
  assert.deepEqual(parseRequestInput({ kind: "movie", tmdbId: 5, seasons: [1] }), { kind: "movie", tmdbId: 5, seasons: null });
  assert.equal(parseRequestInput({ kind: "tv", tmdbId: 5 }).seasons, "all");
  assert.deepEqual(parseRequestInput({ kind: "tv", tmdbId: 5, seasons: [3, 1, 3] }).seasons, [1, 3]);
  for (const bad of [null, { kind: "book", tmdbId: 5 }, { kind: "tv", tmdbId: -1 }, { kind: "tv", tmdbId: 5, seasons: [] }, { kind: "tv", tmdbId: 5, seasons: [0] }]) {
    assert.throws(() => parseRequestInput(bad), InputError);
  }
});

test("a second asker joins the request under way, and the seasons add up", () => {
  const first = newRequest(tvDetails(), { kind: "tv", tmdbId: 1399, seasons: [1] }, ANNE, NOW, "r1");
  assert.equal(first.status, "pending");
  assert.equal(activeFor([first], "tv", 1399), first);
  assert.equal(activeFor([{ ...first, status: "refused" }], "tv", 1399), null);
  const joined = joinRequest(first, { seasons: [2] }, BOB, NOW + 1000);
  assert.deepEqual(joined.seasons, [1, 2]);
  assert.deepEqual(joined.requesters.map((r) => r.name), ["Anne", "Bob"]);
  assert.equal(joinRequest(joined, { seasons: "all" }, ANNE, NOW).seasons, "all");
  assert.equal(joinRequest(joined, { seasons: [1] }, ANNE, NOW).requesters.length, 2);
  assert.equal(first.requesters.length, 1);
});

test("cancelling: an asker leaves, the last one removes it, an administrator removes it, others cannot", () => {
  const shared = joinRequest(newRequest(tvDetails(), { seasons: "all" }, ANNE, NOW, "r1"), { seasons: "all" }, BOB, NOW);
  assert.deepEqual(cancelRequest(shared, ANNE, NOW).request.requesters.map((r) => r.name), ["Bob"]);
  assert.deepEqual(cancelRequest(newRequest(tvDetails(), { seasons: "all" }, ANNE, NOW, "r2"), ANNE, NOW), { removed: true });
  assert.deepEqual(cancelRequest(shared, ADMIN, NOW), { removed: true });
  const alone = newRequest(tvDetails(), { seasons: "all" }, ANNE, NOW, "r3");
  assert.throws(() => cancelRequest(alone, BOB, NOW), /pas ta demande/);
  assert.throws(() => cancelRequest({ ...alone, status: "approved" }, ANNE, NOW), /plus en attente/);
});

test("visibleTo shows a user their requests, and all of them to an administrator who asks", () => {
  const a = newRequest(tvDetails(), { seasons: "all" }, ANNE, NOW, "a");
  const b = newRequest(tvDetails(), { seasons: "all" }, BOB, NOW + 5, "b");
  assert.deepEqual(visibleTo([a, b], ANNE).map((r) => r.id), ["a"]);
  assert.deepEqual(visibleTo([a, b], ADMIN, true).map((r) => r.id), ["b", "a"]);
  assert.deepEqual(visibleTo([a, b], BOB, true).map((r) => r.id), ["b"]);
});

test("old wishes are cleaned and matched by year", () => {
  const wishes = parseWishes({ wishes: [{ title: "  Le  Fil ", year: 1990 }, { title: "", imdbId: "tt0111161" }, { title: "" }, { title: "X", year: 3 }] });
  assert.deepEqual(wishes, [{ title: "Le Fil", year: 1990, imdbId: "" }, { title: "", year: null, imdbId: "tt0111161" }, { title: "X", year: null, imdbId: "" }]);
  assert.throws(() => parseWishes({}), InputError);
  const results = [{ title: "Le Fil", year: 2015 }, { title: "Le Fil", year: 1991 }];
  assert.equal(bestMatch(results, { year: 1990 }).year, 1991);
  assert.equal(bestMatch(results, { year: 1950 }), null);
  assert.equal(bestMatch(results, { year: null }).year, 2015);
});

test("toDetails keeps the TheTVDB id of a series, which Sonarr needs", () => {
  const details = toDetails("tv", { id: 5, name: "S", external_ids: { tvdb_id: 81189 }, seasons: [] });
  assert.equal(details.tvdbId, 81189);
  assert.equal(toDetails("movie", { id: 6, title: "F", external_ids: { tvdb_id: 1 } }).tvdbId, null);
});

test("approving and refusing: only a pending request is refused, a refused one can be approved later", () => {
  const pending = { id: "r1", status: "pending", reason: "", requesters: [] };
  const refused = refuseRequest(pending, ADMIN, "  Déjà en Blu-ray  ", NOW);
  assert.equal(refused.status, "refused");
  assert.equal(refused.reason, "Déjà en Blu-ray");
  assert.throws(() => refuseRequest(refused, ADMIN, "", NOW), InputError);
  const approved = approveRequest(refused, ADMIN, NOW);
  assert.equal(approved.status, "approved");
  assert.equal(approved.reason, "");
  assert.equal(approved.approvedBy.userId, ADMIN.id);
  assert.throws(() => approveRequest(approved, ADMIN, NOW), InputError);
});

test("a request whose only download was removed goes back to pending, to choose another source", () => {
  const downloading = { id: "r1", status: "downloading", progress: 42, problem: "Lent", approvedBy: { userId: "u9" }, ready: 0 };
  const reopened = reopenRequest(downloading, NOW);
  assert.deepEqual([reopened.status, reopened.progress, reopened.problem, reopened.approvedBy], ["pending", 0, "", null]);
  assert.equal(approveRequest(reopened, ADMIN, NOW).status, "approved");
  assert.equal(reopenRequest({ ...downloading, ready: 3 }, NOW).status, "downloading");   // episodes already there: kept
  assert.equal(reopenRequest({ ...downloading, status: "available" }, NOW).status, "available");
});

test("parseApproval keeps valid picks and refuses the rest", () => {
  assert.deepEqual(parseApproval({}), { picks: [] });
  assert.deepEqual(parseApproval({ picks: [{ guid: "g", indexerId: 3, season: 2 }] }), { picks: [{ guid: "g", indexerId: 3, season: 2 }] });
  assert.deepEqual(parseApproval({
    picks: [
      { guid: "s1", indexerId: 1, season: 1 },
      { guid: "s4e1", indexerId: 1, season: 4 },
      { guid: "s4e2", indexerId: 1, season: 4 },
    ],
    seasons: [1, 4],
  }), {
    picks: [
      { guid: "s1", indexerId: 1, season: 1 },
      { guid: "s4e1", indexerId: 1, season: 4 },
      { guid: "s4e2", indexerId: 1, season: 4 },
    ],
    seasons: [1, 4],
  });
  assert.deepEqual(parseApproval({ picks: [], seasons: [3, 1, 1] }), { picks: [], seasons: [1, 3] });
  assert.deepEqual(parseApproval({ picks: [], packs: [{ guid: "p1", indexerId: 2, seasons: [2, 1, 2] }] }), {
    picks: [],
    packs: [{ guid: "p1", indexerId: 2, seasons: [1, 2] }],
  });
  assert.throws(() => parseApproval({ picks: [], packs: [{ guid: "p1", indexerId: 2, seasons: [1] }] }), InputError);
  assert.throws(() => parseApproval({ picks: [], seasons: [] }), InputError);
  assert.throws(() => parseApproval({ picks: [], seasons: [-1] }), InputError);
  assert.throws(() => parseApproval({ picks: [{ guid: "", indexerId: 3 }] }), InputError);
  assert.throws(() => parseApproval({ picks: "x" }), InputError);
});

test("settings and wanted seasons", () => {
  assert.deepEqual(parseSettings({ minFreeGb: 80 }), { minFreeGb: 80 });
  assert.throws(() => parseSettings({ minFreeGb: -1 }), InputError);
  assert.deepEqual(parseSettings({ quality: { movie: 2160, tv: 1080 }, maxMovieGb: 0 }), { quality: { movie: 2160, tv: 1080 }, maxMovieGb: 0 });
  assert.throws(() => parseSettings({ quality: { movie: 4000, tv: 1080 } }), InputError);
  assert.throws(() => parseSettings({ maxMovieGb: 1.5 }), InputError);
  assert.throws(() => parseSettings({}), InputError);
  assert.deepEqual(parseSettings({ seedingDays: 0 }), { seedingDays: 0 });
  assert.deepEqual(parseSettings({ seedingDays: 14 }), { seedingDays: 14 });
  assert.throws(() => parseSettings({ seedingDays: 3 }), InputError);
  assert.deepEqual(seasonsWanted({ seasons: "all" }, [0, 1, 2, 3]), [1, 2, 3]);
  assert.deepEqual(seasonsWanted({ seasons: [2, 9] }, [0, 1, 2, 3]), [2]);
});

const followed = (over) => ({
  id: "r1", kind: "movie", tmdbId: 1, title: "F", status: "approved", progress: 0, arr: { service: "radarr", id: 1 },
  requesters: [{ userId: ANNE.id, name: "Anne", at: "2026-12-01T00:00:00.000Z" }], ...over,
});

test("a film goes from approved to downloading with its progress, then available", () => {
  const start = followRequest(followed(), { ready: 0, total: 1, queued: [] }, NOW);
  assert.equal(start.status, "approved");
  assert.equal(followRequest(start, { ready: 0, total: 1, queued: [] }, NOW + 1000), start);
  const half = followRequest(start, { ready: 0, total: 1, queued: [{ size: 100, sizeleft: 58 }] }, NOW);
  assert.equal(half.status, "downloading");
  assert.equal(half.progress, 42);
  const done = followRequest(half, { ready: 1, total: 1, queued: [] }, NOW);
  assert.equal(done.status, "available");
  assert.equal(done.progress, 100);
  assert.equal(done.availableAt, new Date(NOW).toISOString());
  assert.equal(followRequest(done, { ready: 1, total: 1, queued: [] }, NOW + 1000), done);
  assert.equal(isFollowed(done), false);
});

test("a series stays available and records its new episodes; a download problem is kept", () => {
  const series = followed({ kind: "tv", seasons: "all", arr: { service: "sonarr", id: 1 } });
  const part = followRequest(series, { ready: 5, total: 10, queued: [{ size: 10, sizeleft: 5, problem: "Pas de partageurs" }] }, NOW);
  assert.equal(part.progress, 55);
  assert.equal(part.problem, "Pas de partageurs");
  const done = followRequest(part, { ready: 10, total: 10, queued: [] }, NOW);
  assert.equal(done.status, "available");
  assert.equal(isFollowed(done), true);
  const later = followRequest(done, { ready: 10, total: 11, queued: [] }, NOW + 1000);
  assert.equal(later.status, "available");
  const more = followRequest(later, { ready: 12, total: 12, queued: [] }, NOW + 2000);
  assert.deepEqual(more.events.map((e) => e.added), [2]);
});

test("nothing downloading any more and something missing: incomplete, not « en téléchargement » forever", () => {
  const approvedAt = new Date(NOW).toISOString();
  const series = followed({ kind: "tv", seasons: "all", arr: { service: "sonarr", id: 4 }, status: "downloading", progress: 68, approvedBy: { userId: "u9", at: approvedAt } });
  const stuck = followRequest(series, { ready: 11, total: 16, queued: [] }, NOW + 60_000);
  assert.deepEqual([stuck.status, stuck.progress], ["incomplete", 68]);
  assert.equal(isFollowed(stuck), true);   // still followed: it comes back when Sonarr downloads again
  assert.equal(followRequest(stuck, { ready: 11, total: 16, queued: [{ size: 10, sizeleft: 5 }] }, NOW + 120_000).status, "downloading");
  // Just approved, the search still running: not incomplete yet…
  const fresh = followed({ approvedBy: { userId: "u9", at: approvedAt } });
  assert.equal(followRequest(fresh, { ready: 0, total: 1, queued: [] }, NOW + 60_000).status, "approved");
  // …but nothing found after a while is said too (even if approvedBy.at is missing).
  assert.equal(followRequest(fresh, { ready: 0, total: 1, queued: [] }, NOW + 3_600_000).status, "incomplete");
  const noAt = followed({ approvedBy: { userId: "u9" }, updatedAt: approvedAt });
  assert.equal(followRequest(noAt, { ready: 0, total: 1, queued: [] }, NOW + 3_600_000).status, "incomplete");
});

test("asking again for an incomplete or available title reopens it for the administrator", () => {
  const series = followed({ kind: "tv", seasons: [1], status: "incomplete", progress: 68, availableAt: null, approvedBy: { userId: "u9" }, problem: "x" });
  const again = reaskRequest(series, { seasons: [2] }, BOB, NOW);
  assert.deepEqual([again.status, again.progress, again.approvedBy, again.problem], ["pending", 0, null, ""]);
  assert.deepEqual(again.seasons, [1, 2]);
  assert.deepEqual(again.requesters.map((r) => r.userId), [ANNE.id, BOB.id]);
  const avail = followed({ kind: "tv", seasons: "all", status: "available", availableAt: new Date(NOW).toISOString(), events: [{ at: "x", added: 1 }] });
  const reopened = reaskRequest(avail, { seasons: "all" }, ANNE, NOW);
  assert.deepEqual([reopened.status, reopened.availableAt, reopened.events.length], ["pending", null, 1]);
  assert.equal(canReask(followed({ status: "available" })), true);
  assert.equal(canReask(followed({ status: "incomplete" })), true);
  assert.equal(canReask(followed({ status: "downloading" })), false);
  assert.equal(canReask(followed({ status: "refused" })), false);
});

test("newsFor tells a user what arrived since they last looked", () => {
  const at = (ms) => new Date(NOW + ms).toISOString();
  const list = [
    followed({ id: "a", status: "available", availableAt: at(1000) }),
    followed({ id: "b", kind: "tv", status: "available", availableAt: at(-5000), events: [{ at: at(2000), added: 1 }, { at: at(3000), added: 2 }] }),
    followed({ id: "c", status: "available", availableAt: at(1000), requesters: [{ userId: BOB.id, name: "Bob" }] }),
  ];
  const news = newsFor(list, ANNE.id, at(0));
  assert.deepEqual(news.map((n) => [n.id, n.type, n.count]), [["b", "episodes", 3], ["a", "available", undefined]]);
  assert.deepEqual(newsFor(list, ANNE.id, at(5000)), []);
});

test("a series is all on disk when every requested season has all its episodes", () => {
  assert.equal(allOnDisk([{ number: 1, episodeCount: 10, episodeFileCount: 10 }]), true, "one season, complete (PULSE)");
  assert.equal(allOnDisk([{ number: 1, episodeCount: 10, episodeFileCount: 10 }, { number: 2, episodeCount: 8, episodeFileCount: 7 }]), false);
  assert.equal(allOnDisk([{ number: 1, episodeCount: 0, episodeFileCount: 0 }]), false, "nothing aired yet is not « complete »");
  assert.equal(allOnDisk([]), false);
  assert.equal(allOnDisk(null), false);
});

test("a pending request whose episodes are all there is closed as available, without downloading", () => {
  const pending = newRequest({ kind: "tv", tmdbId: 1399, seasons: "all" }, tvDetails(), ANNE, NOW);
  const closed = closeAsAvailable(pending, ADMIN, NOW + 1000);
  assert.equal(closed.status, "available");
  assert.equal(closed.progress, 100);
  assert.equal(closed.availableAt, new Date(NOW + 1000).toISOString());
  assert.deepEqual(closed.approvedBy, { userId: "u9", name: "Admin", at: new Date(NOW + 1000).toISOString() });
  assert.deepEqual(closed.requesters, pending.requesters, "the requesters stay, so they are told it is there");
  assert.throws(() => closeAsAvailable({ ...pending, status: "refused" }, ADMIN, NOW), /en attente/);
});

test("a source Sonarr or Radarr refuses gets its reason in plain French", () => {
  const body = (message) => JSON.stringify({ message, description: "NzbDrone.Core…" });
  assert.match(refusalMessage("sonarr", body("Unable to find matching series and episodes, will need to be manually provided")),
    /ne correspond à aucun épisode/);
  assert.match(refusalMessage("radarr", body("Unable to find matching movie, will need to be manually provided")),
    /ne correspond pas à ce film/);
  assert.equal(refusalMessage("sonarr", body("Disk full")), "Sonarr a refusé l’opération (« Disk full »).",
    "an unknown refusal keeps Sonarr's own words, since its log is out of reach");
  assert.equal(refusalMessage("radarr", "<html>oops</html>"), "Radarr a refusé l’opération.");
  assert.equal(refusalMessage("sonarr", undefined), "Sonarr a refusé l’opération.");
  assert.equal(refusalMessage("sonarr", body("x".repeat(400))).length < 230, true, "a long message is cut");
});

test("a series with no episode out yet says when the first one comes", () => {
  const now = Date.parse("2026-12-18T12:00:00Z");
  assert.equal(notAiredYet({ status: "upcoming", firstAired: "2026-12-25T00:00:00Z" }, now), "2026-12-25T00:00:00Z");
  assert.equal(notAiredYet({ status: "upcoming" }, now), "", "upcoming with no date: still not out, date unknown");
  assert.equal(notAiredYet({ status: "continuing", firstAired: "2020-01-01T00:00:00Z" }, now), null);
  assert.equal(notAiredYet({ status: "continuing", firstAired: "2027-01-01T00:00:00Z" }, now), "2027-01-01T00:00:00Z");
  assert.equal(notAiredYet(null, now), null);
});

test("the catalogue lists are a fixed set of TMDb routes", () => {
  const now = Date.parse("2026-12-18T12:00:00Z");
  assert.deepEqual(discoverQuery({ list: "trending" }, now), { route: "/trending/all/week", params: {}, kind: null });
  const movies = discoverQuery({ list: "movies" }, now);
  assert.equal(movies.route, "/discover/movie");
  assert.equal(movies.kind, "movie");
  assert.equal(movies.params["vote_count.gte"], "300", "only films enough people have seen, not the world's obscure hits");
  assert.deepEqual(discoverQuery({ list: "series" }, now), { route: "/trending/tv/week", params: {}, kind: "tv" },
    "the series of the week: TMDb's « popular » series are endless shows (Doraemon, The Simpsons)");
  assert.equal(movies.params.without_genres, "10763|10764|10767", "no news, reality or talk shows");
  for (const gone of ["upcoming", "newseries"]) assert.throws(() => discoverQuery({ list: gone }, now), InputError, `${gone} was removed`);
  const animeFilms = discoverQuery({ list: "animefilms" }, now);
  assert.deepEqual([animeFilms.route, animeFilms.kind, animeFilms.params.with_genres, animeFilms.params.with_original_language],
    ["/discover/movie", "movie", "16", "ja"], "Japanese animated films");
  const genre = discoverQuery({ list: "genre", kind: "tv", genre: "16" }, now);
  assert.deepEqual([genre.route, genre.kind, genre.params.with_genres], ["/discover/tv", "tv", "16"]);
  assert.throws(() => discoverQuery({ list: "../../account" }, now), InputError);
  assert.throws(() => discoverQuery({ list: "genre", kind: "person", genre: "16" }, now), InputError);
  assert.throws(() => discoverQuery({ list: "genre", kind: "movie", genre: "16&x=1" }, now), InputError);
});

test("catalogue results get their kind when TMDb leaves it out, people are dropped", () => {
  const json = { results: [
    { id: 1, title: "Dune", release_date: "2021-09-15", poster_path: "/a.jpg" },
    { id: 2, name: "Quelqu'un", media_type: "person" },
  ] };
  const out = discoverResults(json, "movie");
  assert.equal(out.length, 1);
  assert.equal(out[0].kind, "movie");
  assert.equal(out[0].year, 2021);
  assert.equal(discoverResults({ results: [{ id: 3, name: "Lupin", media_type: "tv" }, { id: 4, name: "X", media_type: "person" }] }, null).length, 1);
  assert.deepEqual(discoverResults({}, "tv"), []);
  assert.equal(discoverResults({ results: [{ id: 5, name: "Late Show", media_type: "tv", genre_ids: [10767] }] }, null).length, 0,
    "trending has no filter of its own: talk shows dropped here");
});

test("a catalogue list goes page by page, up to a limit", () => {
  assert.equal(discoverPage(undefined), 1);
  assert.equal(discoverPage("3"), 3);
  assert.equal(discoverPage(String(DISCOVER_MAX_PAGES)), DISCOVER_MAX_PAGES);
  for (const bad of ["0", "-1", "2.5", "abc", String(DISCOVER_MAX_PAGES + 1)]) assert.throws(() => discoverPage(bad), InputError, bad);
  assert.equal(discoverHasMore({ total_pages: 40 }, 2), true);
  assert.equal(discoverHasMore({ total_pages: 2 }, 2), false);
  assert.equal(discoverHasMore({ total_pages: 500 }, DISCOVER_MAX_PAGES), false, "never past the limit");
  assert.equal(discoverHasMore({}, 1), false);
});

test("anime is Japanese animated series, all or one genre", () => {
  const all = discoverQuery({ list: "anime" });
  assert.deepEqual([all.route, all.kind, all.params.with_genres, all.params.with_original_language], ["/discover/tv", "tv", "16", "ja"]);
  assert.equal(discoverQuery({ list: "anime", genre: "18" }).params.with_genres, "16,18", "animation AND drama");
  assert.equal(discoverQuery({ list: "anime", genre: "16" }).params.with_genres, "16");
  assert.throws(() => discoverQuery({ list: "anime", genre: "18|99" }), InputError);
});

test("a platform's catalogue: its films or its series, in its country", () => {
  const netflix = discoverQuery({ list: "platform", kind: "movie", platform: "netflix" });
  assert.deepEqual([netflix.route, netflix.kind, netflix.params.with_watch_providers, netflix.params.watch_region, netflix.params.with_watch_monetization_types],
    ["/discover/movie", "movie", "8", "FR", "flatrate"]);
  assert.equal(discoverQuery({ list: "platform", kind: "tv", platform: "hulu" }).params.watch_region, "US", "Hulu is American only");
  assert.equal(discoverQuery({ list: "platform", kind: "tv", platform: "paramount" }).params.with_watch_providers, "531|2303",
    "every offer of one platform");
  const arte = discoverQuery({ list: "platform", kind: "tv", platform: "arte" }).params;
  assert.deepEqual([arte.with_watch_providers, arte.with_watch_monetization_types], ["234", "free|ads|flatrate"], "Arte is free");
  assert.equal(discoverQuery({ list: "platform", kind: "tv", platform: "adn" }).params.with_watch_providers, "2173");
  assert.throws(() => discoverQuery({ list: "platform", kind: "movie", platform: "8" }), InputError, "keys only, never a raw id");
  assert.throws(() => discoverQuery({ list: "platform", kind: "anime", platform: "netflix" }), InputError);
  assert.ok(PLATFORMS.every((p) => /^[a-z]+$/.test(p.key) && p.name && p.providers.length && /^[A-Z]{2}$/.test(p.region)));
  assert.equal(new Set(PLATFORMS.map((p) => p.key)).size, PLATFORMS.length);
});

test("a platform tile: its name, TMDb's logo of its first provider and how many films and series it has", () => {
  const lists = { FR: [{ provider_id: 8, logo_path: "/netflix.jpg" }, { provider_id: 337, logo_path: "/disney.jpg" }], US: [{ provider_id: 15, logo_path: "/hulu.jpg" }] };
  const platforms = [
    { key: "netflix", name: "Netflix", providers: [8], region: "FR" },
    { key: "hulu", name: "Hulu", providers: [15], region: "US" },
    { key: "max", name: "Max", providers: [1899], region: "FR" },
  ];
  assert.deepEqual(platformCards(platforms, lists, [8374, 2044, null]), [
    { key: "netflix", name: "Netflix", logo: "https://image.tmdb.org/t/p/w154/netflix.jpg", count: 8374 },
    { key: "hulu", name: "Hulu", logo: "https://image.tmdb.org/t/p/w154/hulu.jpg", count: 2044 },
    { key: "max", name: "Max", logo: null, count: null },
  ]);
});

test("a platform's catalogue sorted (popular, newest, oldest, best rated) and narrowed to one genre", () => {
  const now = new Date("2026-12-18T10:00:00Z");
  const q = (extra) => discoverQuery({ list: "platform", kind: "movie", platform: "netflix", ...extra }, now).params;
  assert.equal(q({}).sort_by, "popularity.desc", "popular by default");
  const newest = q({ sort: "newest" });
  assert.equal(newest.sort_by, "primary_release_date.desc");
  assert.equal(newest["primary_release_date.lte"], "2026-12-18", "nothing announced for later");
  const series = discoverQuery({ list: "platform", kind: "tv", platform: "netflix", sort: "oldest" }, now).params;
  assert.equal(series.sort_by, "first_air_date.asc");
  assert.ok(series["first_air_date.gte"], "titles with no date left out");
  const rated = q({ sort: "rated" });
  assert.equal(rated.sort_by, "vote_average.desc");
  assert.ok(Number(rated["vote_count.gte"]) >= 100, "a mark given by enough people");
  assert.equal(q({ genre: "18" }).with_genres, "18");
  assert.equal(q({ genre: "" }).with_genres, undefined);
  assert.throws(() => q({ sort: "random" }), InputError);
  assert.throws(() => q({ genre: "18|35" }), InputError);
});
