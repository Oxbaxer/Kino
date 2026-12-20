// Kino requests service (docs/design/requests-contract.md). Zero dependencies, Node 24.
// Holds the keys (TMDb, and the download programs' through link.mjs); the browser never sees them.
// Every call carries the user's server token (header X-Kino-Token): the Kino server says who they are.
// Routes (behind kino-web at /requests-api/):
//   GET  /health                      { tmdb: boolean }
//   GET  /search?q=                   TMDb films and series, in French
//   GET  /titles/:kind/:tmdbId        one title (kind: movie | tv), with its seasons
//   GET  /discover?list=&kind=&genre=&platform=&page= a catalogue list (trending, movies, series, animefilms, anime,
//                                     genre, platform),
//                                     one page of ~20: { results, more }
//   GET  /discover/genres             the genres of films and series, to browse
//   GET  /discover/platforms          the streaming platforms to browse [{ key, name, logo, count }]
//   GET  /requests[?all=1]            my requests (all of them for an administrator with all=1)
//   POST /requests                    { kind, tmdbId, seasons }  → « Demander le téléchargement »
//   DELETE /requests/:id              cancels a pending request
//   POST /requests/import             { wishes: [{ title, year, imdbId }] } → the old « Se procurer » list
//   GET  /news                        what arrived for me since I last looked (« Nouveau » on the home page)
//   POST /news/seen                   I have seen it
// Administrators only:
//   GET  /requests/:id/sources[?season=N][&force=1]   ranked sources (a series: one season at a time); a series
//                                     already all on disk answers { allOnDisk: true } without searching, unless force
//   POST /requests/:id/approve        { picks: [{ guid, indexerId, season }] } → monitors, grabs, searches the rest
//   POST /requests/:id/refuse         { reason }
//   POST /requests/:id/close          a series already all on disk: available, nothing downloaded
//   PUT  /requests/:id/category       { category } (a pending request)
//   GET  /health/details              free space, Radarr / Sonarr problems, VPN (État du serveur)
//   GET  /settings, PUT /settings     { minFreeGb, quality: { movie, tv }, maxMovieGb, seedingDays } (and the free
//                                     space now; `notice` when qBittorrent could not take the sharing time yet)
//   GET  /categories                  every category (with its folders) and TMDb genres
//   POST /categories                  { name, kinds, rules } → folders, Radarr / Sonarr library folders
//   PUT  /categories/order            { ids } (first matching rule wins)
//   PUT  /categories/:id, DELETE /categories/:id
//   /indexers…                       the download sources (Prowlarr), see indexers.mjs
//   /downloads…                      the downloads under way and shared (qBittorrent), see downloads.mjs
import { createServer } from "node:http";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";
import {
  InputError, HttpError, LIMITS, DEFAULT_SETTINGS, loadConfig, tmdbAuth, toResult, toDetails, discoverQuery, discoverResults, discoverPage, discoverHasMore, PLATFORMS, platformCards, KINDS, parseRequestInput,
  newRequest, activeFor, joinRequest, cancelRequest, visibleTo, parseWishes, bestMatch, parseApproval,
  approveRequest, refuseRequest, allOnDisk, closeAsAvailable, reopenRequest, reaskRequest, canReask, parseSettings, isFollowed, followRequest, newsFor,
} from "./lib.mjs";
import { appClient, ensureSeedingLimit, linkStack, prowlarrClient, qbitCall, vpnState } from "./link.mjs";
import { createIndexersRoute } from "./indexers.mjs";
import { createDownloadsRoute } from "./downloads.mjs";
import { rankSources, enoughSpace, indexerWarningOf, rankMultiSeasonPacks } from "./sources.mjs";
import {
  allCategories, rootFor, proposeCategory, categoryOf, parseNewCategory, parseCategoryChange, reorder,
} from "./categories.mjs";
import {
  ensureTitle, seasonsOf, seasonDetailsOf, notAiredOf, releasesFor, indexerStatuses, retestIndexers, searchProwlarrSeries, startDownload, removeTitle, freeBytes, healthOf, queues, snapshotOf, moveTitle, prepareRoots, rescan,
} from "./arr.mjs";
import { createReader } from "../keys/stored.mjs";
import { ownedKeys, recentlyAvailable, scansDue, CHECK_MS } from "./library.mjs";

const cfg = loadConfig(process.env);
// The TMDb key saved in Kino (Administration › Clés et services) wins over docker/.env, read hot.
const readKeys = createReader();
const tmdbKey = () => readKeys().tmdb || cfg.tmdbKey;
const serverKey = () => readKeys().kino || process.env.KINO_API_KEY || "";
const FILE = path.join(cfg.dataDir, "requests.json");
const SETTINGS_FILE = path.join(cfg.dataDir, "settings.json");
const NEWS_FILE = path.join(cfg.dataDir, "news.json");
const CATEGORIES_FILE = path.join(cfg.dataDir, "categories.json");
const GENRES_CACHE_MS = 24 * 3_600_000;
const WATCH_MS = 30_000;          // how often downloads are followed
const WATCH_SOON_MS = 5_000;      // the first look after « Valider »
const RESCAN_MS = 3 * 3_600_000;  // a title with something missing: Radarr / Sonarr look at its folder again
const SOURCES_CACHE_MS = 25 * 60_000;   // Radarr / Sonarr keep found releases about 30 minutes
const GB = 1e9;
const TMDB = "https://api.themoviedb.org/3";
const HTTP_TIMEOUT_MS = 10_000;
const USER_CACHE_MS = 60_000;
const TITLE_CACHE_MS = 3_600_000;
const CACHE_MAX = 500;
const RATE = { windowMs: 60_000, max: 120, authMax: 30 };
const RELINK_MS = 30 * 60_000;
const TOKEN = /^[A-Za-z0-9]{16,128}$/;

// ---------- Storage: one JSON file, written whole, one write at a time ----------

let requests = [];
let writing = Promise.resolve();

async function loadRequests() {
  try {
    const parsed = JSON.parse(await readFile(FILE, "utf8"));
    requests = Array.isArray(parsed.requests) ? parsed.requests : [];
  } catch (err) {
    if (err.code !== "ENOENT") console.error(`requests: unreadable ${FILE} (${err.message}), starting empty`);
    requests = [];
  }
}

const fileWrites = new Map();   // file path → chained write promise

function writeJsonQueued(file, data) {
  const prev = fileWrites.get(file) || Promise.resolve();
  const next = prev.catch(() => {}).then(async () => {
    const tmp = `${file}.tmp`;
    await writeFile(tmp, data);
    await rename(tmp, file);
  });
  fileWrites.set(file, next);
  return next;
}

/** Replaces the list and saves it; resolves once on disk. */
function commit(next) {
  requests = next;
  writing = writeJsonQueued(FILE, JSON.stringify({ version: 1, requests: next }));
  return writing;
}

// ---------- Who is asking ----------

const users = new Map();   // token → { user, until }

async function whoIs(req) {
  const token = req.headers["x-kino-token"];
  if (typeof token !== "string" || !TOKEN.test(token)) throw new HttpError(401, "Connecte-toi à ton serveur Kino.");
  const cached = users.get(token);
  if (cached && cached.until > Date.now()) return cached.user;
  limitRateKey(`ip:${req.headers["x-real-ip"] || req.socket.remoteAddress}`, RATE.authMax);
  const res = await fetch(`${cfg.kinoUrl}/Users/Me`, {
    headers: { Authorization: `MediaBrowser Token="${token}"` },
    signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
  }).catch(() => null);
  if (!res) throw new HttpError(503, "Le serveur Kino ne répond pas.");
  if (res.status === 401) throw new HttpError(401, "Ta session a expiré : reconnecte-toi.");
  if (!res.ok) throw new HttpError(503, "Le serveur Kino ne répond pas.");
  const me = await res.json();
  const user = { id: String(me.Id), name: String(me.Name || "?"), admin: Boolean(me.Policy?.IsAdministrator) };
  if (users.size >= CACHE_MAX) users.clear();
  users.set(token, { user, until: Date.now() + USER_CACHE_MS });
  return user;
}

const calls = new Map();   // key → timestamps of the last minute

function limitRateKey(key, max = RATE.max) {
  const now = Date.now();
  const recent = (calls.get(key) || []).filter((t) => now - t < RATE.windowMs);
  if (recent.length >= max) throw new HttpError(429, "Trop de demandes d’un coup : réessaie dans une minute.");
  if (calls.size >= CACHE_MAX * 2) {
    for (const [k, times] of calls) {
      if (!times.some((t) => now - t < RATE.windowMs)) calls.delete(k);
    }
    if (calls.size >= CACHE_MAX * 2) calls.clear();
  }
  calls.set(key, [...recent, now]);
}

function limitRate(user) {
  limitRateKey(user.id);
}

// ---------- TMDb ----------

const titles = new Map();   // "kind:id" → { details, until }

async function tmdb(route, params = {}) {
  const key = tmdbKey();
  if (!key) throw new HttpError(503, "La recherche hors bibliothèque n’est pas encore activée : ajoute la clé TMDb dans Administration › Clés et services.");
  const auth = tmdbAuth(key);
  const query = new URLSearchParams({ language: "fr-FR", ...params, ...auth.query });
  const res = await fetch(`${TMDB}${route}?${query}`, { headers: auth.headers, signal: AbortSignal.timeout(HTTP_TIMEOUT_MS) }).catch(() => null);
  if (!res) throw new HttpError(503, "TMDb ne répond pas : réessaie dans un instant.");
  if (res.status === 401) throw new HttpError(503, "TMDb refuse la clé : vérifie-la dans Administration › Clés et services.");
  if (res.status === 404) throw new HttpError(404, "Ce titre n’existe pas sur TMDb.");
  if (!res.ok) throw new HttpError(503, "TMDb ne répond pas : réessaie dans un instant.");
  return res.json();
}

async function search(q) {
  const json = await tmdb("/search/multi", { query: q, include_adult: "false", page: "1" });
  return (json.results || []).map(toResult).filter(Boolean);
}

const discovered = new Map();   // "route?params" → { results, until }
const DISCOVER_CACHE_MS = 6 * 60 * 60 * 1000;
const DISCOVER_CACHE_MAX = 500;

/** One page (~20 titles) of a catalogue list, kept 6 h: the same for everyone, and TMDb changes it slowly. */
async function discover(query, pageValue) {
  const { route, params, kind } = discoverQuery(query);
  const page = discoverPage(pageValue);
  const key = `${route}?${new URLSearchParams({ ...params, page: String(page) })}`;
  const hit = discovered.get(key);
  if (hit && hit.until > Date.now()) return hit.results;
  const json = await tmdb(route, { ...params, page: String(page) });
  const results = { results: discoverResults(json, kind), more: discoverHasMore(json, page) };
  if (discovered.size >= DISCOVER_CACHE_MAX) discovered.clear();
  discovered.set(key, { results, until: Date.now() + DISCOVER_CACHE_MS });
  return results;
}

/** How many films and series a platform's catalogue holds (null when TMDb does not answer). */
async function platformCount(platform) {
  try {
    const pages = await Promise.all(KINDS.map((kind) => {
      const { route, params } = discoverQuery({ list: "platform", kind, platform: platform.key });
      return tmdb(route, { ...params, page: "1" });
    }));
    return pages.reduce((sum, json) => sum + (Number(json.total_results) || 0), 0);
  } catch {
    return null;
  }
}

/** The platform tiles with their logos and counts, kept 6 h (only once everything answered). */
async function discoverPlatforms() {
  const key = "platforms";
  const hit = discovered.get(key);
  if (hit && hit.until > Date.now()) return hit.results;
  const regions = [...new Set(PLATFORMS.map((p) => p.region))];
  const lists = Object.fromEntries(await Promise.all(regions.map(async (region) => {
    const json = await tmdb("/watch/providers/movie", { watch_region: region }).catch(() => ({}));
    return [region, json.results || []];
  })));
  const counts = await Promise.all(PLATFORMS.map(platformCount));
  const results = platformCards(PLATFORMS, lists, counts);
  if (results.every((p) => p.logo && p.count !== null)) discovered.set(key, { results, until: Date.now() + DISCOVER_CACHE_MS });
  return results;
}

/** The genres of films and of series, with their TMDb ids, to browse by genre. */
async function discoverGenres() {
  const key = "genres";
  const hit = discovered.get(key);
  if (hit && hit.until > Date.now()) return hit.results;
  const [movie, tv] = await Promise.all([tmdb("/genre/movie/list"), tmdb("/genre/tv/list")]);
  const pick = (json) => (json.genres || []).filter((g) => Number.isInteger(g.id) && g.name).map((g) => ({ id: g.id, name: String(g.name).slice(0, 60) }));
  const results = { movie: pick(movie), tv: pick(tv) };
  discovered.set(key, { results, until: Date.now() + DISCOVER_CACHE_MS });
  return results;
}

async function details(kind, tmdbId) {
  const key = `${kind}:${tmdbId}`;
  const cached = titles.get(key);
  if (cached && cached.until > Date.now()) return cached.details;
  const value = toDetails(kind, await tmdb(`/${kind}/${tmdbId}`, { append_to_response: "external_ids" }));
  if (titles.size >= CACHE_MAX) titles.clear();
  titles.set(key, { details: value, until: Date.now() + TITLE_CACHE_MS });
  return value;
}

/** The TMDb title of an old wish: by its IMDb id when known, else by title and year. */
async function findWish(wish) {
  if (wish.imdbId) {
    const json = await tmdb(`/find/${wish.imdbId}`, { external_source: "imdb_id" });
    const hit = json.movie_results?.[0] ? { kind: "movie", tmdbId: json.movie_results[0].id }
      : json.tv_results?.[0] ? { kind: "tv", tmdbId: json.tv_results[0].id } : null;
    if (hit) return hit;
  }
  if (!wish.title) return null;
  const match = bestMatch(await search(wish.title), wish);
  return match ? { kind: match.kind, tmdbId: match.tmdbId } : null;
}

// ---------- Requests ----------

const inFlightTitles = new Set();     // "kind:tmdbId" currently being created
const inFlightRequests = new Set();   // request ids undergoing approval/refusal/removal

function withRequestLock(id, fn) {
  if (inFlightRequests.has(id)) throw new HttpError(409, "Cette demande est déjà en cours de traitement.");
  inFlightRequests.add(id);
  return Promise.resolve().then(fn).finally(() => inFlightRequests.delete(id));
}

/**
 * Adds `user` to the request for this title (a new one, or the one under way). `reask`: a title already
 * requested that is incomplete or available is asked again (not when importing old wishes).
 */
async function request(input, user, { reask = true } = {}) {
  const titleKey = `${input.kind}:${input.tmdbId}`;
  const matchExisting = async () => {
    const existing = activeFor(requests, input.kind, input.tmdbId);
    if (existing) {
      const joined = joinRequest(existing, input, user, Date.now());
      await commit(requests.map((r) => (r.id === existing.id ? joined : r)));
      return { request: joined, created: false };
    }
    // Something missing (incomplete, files deleted) or a series wanting more: the same request, asked again.
    const before = requests.find((r) => r.kind === input.kind && r.tmdbId === input.tmdbId && canReask(r));
    if (before && !reask) return { request: before, created: false };
    if (before) {
      const again = reaskRequest(before, input, user, Date.now());
      await commit(requests.map((r) => (r.id === before.id ? again : r)));
      return { request: again, created: false, again: true };
    }
    return null;
  };
  const immediate = await matchExisting();
  if (immediate) return immediate;
  if (inFlightTitles.has(titleKey)) throw new HttpError(409, "Cette demande est déjà en cours d’enregistrement.");
  inFlightTitles.add(titleKey);
  try {
    const title = await details(input.kind, input.tmdbId);
    const raced = await matchExisting();
    if (raced) return raced;
    const made = { ...newRequest(title, input, user, Date.now(), randomUUID()), category: proposeCategory(title, categories) };
    await commit([...requests, made]);
    return { request: made, created: true };
  } finally {
    inFlightTitles.delete(titleKey);
  }
}

async function importWishes(wishes, user) {
  let created = 0;
  const notFound = [];
  for (const wish of wishes) {
    const hit = await findWish(wish).catch(() => null);
    if (!hit) { notFound.push(wish.title || wish.imdbId); continue; }
    const out = await request({ ...hit, seasons: hit.kind === "tv" ? "all" : null }, user, { reask: false });
    if (out.created) created += 1;
  }
  return { created, notFound };
}

// ---------- Administrator ----------

let settings = { ...DEFAULT_SETTINGS };

async function loadSettings() {
  try {
    settings = { ...DEFAULT_SETTINGS, ...parseSettings(JSON.parse(await readFile(SETTINGS_FILE, "utf8"))) };
  } catch (err) {
    if (err.code !== "ENOENT") console.error(`requests: unreadable ${SETTINGS_FILE} (${err.message}), defaults used`);
  }
}

async function saveSettings(next) {
  settings = next;
  await writeJsonQueued(SETTINGS_FILE, JSON.stringify(next));
}

async function settingsView() {
  const free = await freeBytes().catch(() => null);
  return { ...settings, freeGb: free === null ? null : Math.floor(free / GB) };
}

/** For Administration › État du serveur: free space, Radarr and Sonarr's own problems, the VPN link. */
async function healthDetails() {
  const [free, radarr, sonarr, vpn] = await Promise.all([freeBytes().catch(() => null), healthOf("radarr"), healthOf("sonarr"), vpnState()]);
  return { freeGb: free === null ? null : Math.floor(free / GB), minFreeGb: settings.minFreeGb, apps: { radarr, sonarr }, vpn };
}

function needAdmin(user) {
  if (!user.admin) throw new HttpError(403, "Réservé à l’administrateur.");
}

function findRequest(id) {
  const found = requests.find((r) => r.id === id);
  if (!found) throw new HttpError(404, "Cette demande n’existe plus.");
  return found;
}

/** Replaces one request by id (the list may have changed during a slow call). */
function update(id, change) {
  let next = null;
  const list = requests.map((r) => (r.id === id ? (next = change(r)) : r));
  if (!next) throw new HttpError(404, "Cette demande n’existe plus.");
  return commit(list).then(() => next);
}

/** The title in Radarr / Sonarr, added unmonitored the first time; remembered on the request. */
async function arrOf(request) {
  if (request.arr) return request.arr;
  let current = request;
  if (request.kind === "tv" && !request.tvdbId) {
    current = { ...request, tvdbId: (await details("tv", request.tmdbId)).tvdbId };
  }
  const arr = await ensureTitle(current, rootFor(categoryOf(request, categories), request.kind), settings.quality[request.kind]);
  await update(request.id, (r) => ({ ...r, tvdbId: current.tvdbId ?? r.tvdbId ?? null, arr }));
  return arr;
}

const found = new Map();   // "requestId:season" → { sources, until }
const foundPacks = new Map();   // requestId → { packs (with downloadUrl/magnetUrl), until }

/** Strip server-only download/magnet URLs before sending packs to the browser. */
const publicPack = ({ downloadUrl: _d, magnetUrl: _m, ...rest }) => rest;

/** Multi-season / Intégrale packs from Prowlarr for a series covering at least 2 seasons. */
async function packsOf(request, { refresh = false } = {}) {
  if (request.kind !== "tv") return { packs: [] };
  const arr = await arrOf(request);
  const seasonInfo = await seasonDetailsOf(request, arr);
  const requestedSeasons = seasonInfo.map((s) => s.number);
  if (requestedSeasons.length < 2) return { packs: [] };
  const cached = !refresh && foundPacks.get(request.id);
  if (cached && cached.until > Date.now() && cached.packs.length) {
    return { packs: cached.packs.map(publicPack) };
  }
  const missingSeasons = seasonInfo
    .filter((s) => !s.episodeCount || s.episodeFileCount < s.episodeCount)
    .map((s) => s.number);
  const prefs = { resolution: settings.quality.tv, maxGb: settings.maxMovieGb };
  const raw = await searchProwlarrSeries(request.title);
  const packs = rankMultiSeasonPacks(raw, {
    seriesTitle: request.title,
    requestedSeasons,
    missingSeasons,
    prefs,
  });
  if (packs.length) {
    if (foundPacks.size >= CACHE_MAX) foundPacks.clear();
    foundPacks.set(request.id, { packs, until: Date.now() + SOURCES_CACHE_MS });
  } else {
    foundPacks.delete(request.id);
  }
  return { packs: packs.map(publicPack) };
}

/** The sources of a film, or of one season (the first wanted when none is given). */
async function sourcesOf(request, seasonParam, { refresh = false, force = false } = {}) {
  const arr = await arrOf(request);
  const seasonInfo = request.kind === "tv" ? await seasonDetailsOf(request, arr) : null;
  // A series not out yet: what the indexers find is something else (often the films), so the panel says so.
  const notAired = request.kind === "tv" ? await notAiredOf(arr).catch(() => null) : null;
  const seasons = seasonInfo ? seasonInfo.map((s) => s.number) : null;
  if (seasons && !seasons.length) throw new HttpError(409, "Sonarr ne connaît encore aucune des saisons demandées.");
  const season = seasons ? (seasons.includes(seasonParam) ? seasonParam : seasons[0]) : null;
  // Everything asked for is already there: no search (it would only offer to download it all again).
  if (!force && allOnDisk(seasonInfo)) return { seasons, seasonInfo, notAired, season, sources: [], allOnDisk: true, indexerWarning: null, rateLimited: false };
  const key = `${request.id}:${season}`;
  const cached = !refresh && found.get(key);
  if (cached && cached.until > Date.now() && cached.sources.length) {
    return { seasons, seasonInfo, notAired, season, sources: cached.sources, indexerWarning: null, rateLimited: false };
  }
  if (refresh) {
    const before = await indexerStatuses(arr.service);
    if (indexerWarningOf(before.statuses, before.health)) await retestIndexers(arr.service);
  }
  const prefs = { resolution: settings.quality[request.kind], maxGb: settings.maxMovieGb };
  const sources = rankSources(await releasesFor(arr, season), request.kind, prefs)
    .map((s) => (season === null ? s : { ...s, season }));
  let indexerWarning = null;
  if (sources.length) {
    if (found.size >= CACHE_MAX) found.clear();
    found.set(key, { sources, until: Date.now() + SOURCES_CACHE_MS });
  } else {
    found.delete(key);
    const after = await indexerStatuses(arr.service);
    indexerWarning = indexerWarningOf(after.statuses, after.health);
  }
  return { seasons, seasonInfo, notAired, season, sources, indexerWarning, rateLimited: Boolean(indexerWarning) };
}

/** The size of a chosen source, from the last search (0 when unknown). */
function sizeOf(request, pick) {
  const direct = found.get(`${request.id}:${request.kind === "tv" ? pick.season : null}`);
  const hit = direct?.sources.find((s) => s.guid === pick.guid);
  if (hit) return hit.size || 0;
  if (request.kind === "tv") {
    for (const [key, entry] of found) {
      if (!key.startsWith(`${request.id}:`)) continue;
      const match = entry.sources.find((s) => s.guid === pick.guid);
      if (match) return match.size || 0;
    }
  }
  return 0;
}

async function approve(request, input, admin) {
  return withRequestLock(request.id, async () => {
    const current = findRequest(request.id);
    approveRequest(current, admin, Date.now());   // checks the state before anything is downloaded
    const cachedPacks = foundPacks.get(current.id)?.packs || [];
    const resolvedPacks = (input.packs || []).map((p) => {
      const hit = cachedPacks.find((c) => c.guid === p.guid && c.indexerId === p.indexerId);
      if (!hit) throw new HttpError(409, "Le pack multi-saisons a expiré : relance la recherche des packs.");
      return { ...hit, seasons: p.seasons };
    });
    const need = input.picks.reduce((sum, p) => sum + sizeOf(current, p), 0)
      + resolvedPacks.reduce((sum, p) => sum + (p.size || 0), 0);
    const free = await freeBytes();
    if (!enoughSpace(free, need, settings.minFreeGb)) {
      throw new HttpError(409, `Pas assez de place : il resterait moins de ${settings.minFreeGb} Go libres sur le disque (${Math.floor(free / GB)} Go libres aujourd’hui).`);
    }
    const arr = await arrOf(current);
    await startDownload(current, arr, input.picks, input.seasons, resolvedPacks);
    found.forEach((_, key) => { if (key.startsWith(`${current.id}:`)) found.delete(key); });
    foundPacks.delete(current.id);
    setTimeout(watch, WATCH_SOON_MS);
    return update(current.id, (r) => ({ ...approveRequest(r, admin, Date.now()), arr: { ...arr, added: false } }));
  });
}

async function refuse(request, reason, admin) {
  return withRequestLock(request.id, async () => {
    const current = findRequest(request.id);
    refuseRequest(current, admin, reason, Date.now());
    await removeTitle(current.arr);
    return update(current.id, (r) => ({ ...refuseRequest(r, admin, reason, Date.now()), arr: null }));
  });
}

/** A series whose requested seasons are all on disk (Sonarr says so, checked again here): available, nothing grabbed. */
async function close(request, admin) {
  return withRequestLock(request.id, async () => {
    const current = findRequest(request.id);
    if (current.kind !== "tv") throw new HttpError(400, "Seule une série peut être close ainsi.");
    closeAsAvailable(current, admin, Date.now());
    if (!allOnDisk(await seasonDetailsOf(current, await arrOf(current)))) {
      throw new HttpError(409, "Il manque encore des épisodes sur le disque : choisis une source ou laisse Sonarr chercher.");
    }
    return update(current.id, (r) => closeAsAvailable(r, admin, Date.now()));
  });
}

async function adminRoute(req, parts, url, user) {
  needAdmin(user);
  if (parts[0] === "settings") {
    if (req.method === "GET") return settingsView();
    if (req.method === "PUT") {
      const changes = parseSettings(await readJson(req));
      await saveSettings({ ...settings, ...changes });
      found.clear();   // the sources already found are ranked again with the new quality
      const view = await settingsView();
      if (changes.seedingDays === undefined || await ensureSeedingLimit(settings.seedingDays)) return view;
      return { ...view, notice: "Enregistré. qBittorrent ne répond pas pour l’instant : la durée s’appliquera dès son retour." };
    }
    throw new HttpError(404, "Adresse inconnue.");
  }
  const request = findRequest(parts[1]);
  if (req.method === "GET" && parts[2] === "sources") {
    const season = url.searchParams.has("season") ? Number(url.searchParams.get("season")) : null;
    const refresh = url.searchParams.get("refresh") === "1";
    return sourcesOf(request, season, { refresh, force: url.searchParams.get("force") === "1" });
  }
  if (req.method === "GET" && parts[2] === "packs") {
    const refresh = url.searchParams.get("refresh") === "1";
    return packsOf(request, { refresh });
  }
  if (req.method === "POST" && parts[2] === "approve") return approve(request, parseApproval(await readJson(req)), user);
  if (req.method === "POST" && parts[2] === "refuse") return refuse(request, (await readJson(req))?.reason, user);
  if (req.method === "POST" && parts[2] === "close") return close(request, user);
  if (req.method === "PUT" && parts[2] === "category") return recategorize(request, (await readJson(req))?.category);
  throw new HttpError(404, "Adresse inconnue.");
}

// ---------- Categories ----------

let categories = [];   // the administrator's categories, in order (Films and Séries are built in)
let genres = null;     // { names, until }: TMDb's genres in French, for the rules

async function loadCategories() {
  try {
    const parsed = JSON.parse(await readFile(CATEGORIES_FILE, "utf8"));
    categories = Array.isArray(parsed.categories) ? parsed.categories : [];
  } catch (err) {
    if (err.code !== "ENOENT") console.error(`requests: unreadable ${CATEGORIES_FILE} (${err.message}), starting empty`);
  }
}

async function saveCategories(next) {
  categories = next;
  await writeJsonQueued(CATEGORIES_FILE, JSON.stringify({ version: 1, categories: next }));
}

async function genreNames() {
  if (genres && genres.until > Date.now()) return genres.names;
  const lists = await Promise.all([tmdb("/genre/movie/list"), tmdb("/genre/tv/list")]).catch(() => [{}, {}]);
  const names = [...new Set(lists.flatMap((l) => (l.genres || []).map((g) => g.name)).filter(Boolean))].sort((a, b) => a.localeCompare(b, "fr"));
  if (names.length) genres = { names, until: Date.now() + GENRES_CACHE_MS };
  return names;
}

/** A category with the folders of its halves, as the administration shows it. */
const withRoots = (c) => ({ ...c, roots: Object.fromEntries(c.kinds.map((k) => [k, rootFor(c, k)])) });

async function categoriesRoute(req, parts, user) {
  needAdmin(user);
  if (req.method === "GET" && parts.length === 1) return { categories: allCategories(categories).map(withRoots), genres: await genreNames() };
  if (req.method === "POST" && parts.length === 1) {
    const made = parseNewCategory(await readJson(req), categories, randomUUID());
    await prepareRoots(withRoots(made).roots);
    await saveCategories([...categories, made]);
    return withRoots(made);
  }
  if (req.method === "PUT" && parts[1] === "order" && parts.length === 2) {
    await saveCategories(reorder(categories, (await readJson(req))?.ids));
    return allCategories(categories).map(withRoots);
  }
  const current = categories.find((c) => c.id === parts[1]);
  if (!current || parts.length !== 2) throw new HttpError(404, "Cette catégorie n’existe plus.");
  if (req.method === "PUT") {
    const changed = parseCategoryChange(current, await readJson(req));
    const added = changed.kinds.filter((k) => !current.kinds.includes(k));
    await prepareRoots(Object.fromEntries(added.map((k) => [k, rootFor(changed, k)])));
    await saveCategories(categories.map((c) => (c.id === current.id ? changed : c)));
    return withRoots(changed);
  }
  if (req.method === "DELETE") {
    await saveCategories(categories.filter((c) => c.id !== current.id));
    return { removed: true };
  }
  throw new HttpError(404, "Adresse inconnue.");
}

/** The administrator puts a pending request in another category (before « Valider »). */
async function recategorize(request, id) {
  return withRequestLock(request.id, async () => {
    const current = findRequest(request.id);
    if (current.status !== "pending") throw new InputError("Seule une demande en attente peut changer de catégorie.");
    const category = allCategories(categories).find((c) => c.id === id);
    if (!category || !category.kinds.includes(current.kind)) {
      throw new InputError(`Cette catégorie ne contient pas de ${current.kind === "movie" ? "films" : "séries"}.`);
    }
    await moveTitle(current.arr, rootFor(category, current.kind));
    return update(current.id, (r) => ({ ...r, category: category.id, updatedAt: new Date().toISOString() }));
  });
}

// ---------- Follow-up and news ----------

let watching = false;

const rescannedAt = new Map();   // "service:id" → last rescan asked (ms)

/**
 * Files deleted by hand: Radarr / Sonarr are asked to look again at titles with something missing (or a
 * series, which may have lost episodes), every few hours, so the request and the library tell the truth.
 */
function rescanMissing(followed) {
  const now = Date.now();
  for (const r of followed.filter((x) => x.status === "incomplete" || (x.status === "available" && x.kind === "tv"))) {
    const key = `${r.arr.service}:${r.arr.id}`;
    if (now - (rescannedAt.get(key) || 0) < RESCAN_MS) continue;
    rescannedAt.set(key, now);
    rescan(r.arr).catch((err) => console.error(`watch: rescan ${key}: ${err.message}`));
  }
}

/** Asks Radarr / Sonarr where each approved request stands: progress, availability, new episodes. */
async function watch() {
  if (watching) return;
  watching = true;
  try {
    const followed = requests.filter(isFollowed);
    if (!followed.length) { await checkLibrary(); return; }
    rescanMissing(followed);
    const all = await queues();
    for (const r of followed) {
      const snap = await snapshotOf(r, all).catch(() => null);   // a title removed from Radarr / Sonarr: skipped
      if (!snap) continue;
      const now = Date.now();
      const latest = requests.find((x) => x.id === r.id);
      if (latest && isFollowed(latest) && followRequest(latest, snap, now) !== latest) {
        await update(r.id, (x) => followRequest(x, snap, now));
      }
    }
    await checkLibrary();
  } catch (err) {
    console.error(`watch: ${err.message}`);
  } finally {
    watching = false;
  }
}

const scannedAt = new Map();   // server library ItemId → last scan asked (ms)
let libraryCheckedAt = 0;

/** The server, with its own key (never a user's): read its library, ask a scan. */
async function serverCall(route, method = "GET") {
  const res = await fetch(`${cfg.kinoUrl}${route}`, {
    method,
    headers: { Authorization: `MediaBrowser Token="${serverKey()}"` },
    signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`server ${method} ${route.split("?")[0]}: ${res.status}`);
  return res.status === 204 ? null : res.json().catch(() => null);
}

/**
 * A title just delivered that the server does not show (it missed the import): the server is asked to scan
 * its libraries (library.mjs decides, at most once per library every SCAN_MS). Read every CHECK_MS, and only while such a title is recent.
 */
async function checkLibrary() {
  const now = Date.now();
  if (now - libraryCheckedAt < CHECK_MS || !serverKey() || !recentlyAvailable(requests, now).length) return;
  libraryCheckedAt = now;
  try {
    const [items, folders] = await Promise.all([
      serverCall("/Items?Recursive=true&IncludeItemTypes=Movie,Series&Fields=ProviderIds&EnableImages=false"),
      serverCall("/Library/VirtualFolders"),
    ]);
    const rootOf = (r) => rootFor(categoryOf(r, categories), r.kind);
    const due = scansDue(requests, ownedKeys(items?.Items), folders || [], rootOf, scannedAt, now);
    if (!due.length) return;
    // The whole scan (« Analyser toutes les médiathèques »): scanning only that library does not help when the
    // server never linked its folder (seen with a category's folder still empty when the server started).
    for (const id of due) scannedAt.set(id, now);
    console.log(`library: a delivered title is missing (library ${due.join(", ")}), scanning the server's libraries`);
    await serverCall("/Library/Refresh", "POST");
  } catch (err) {
    console.error(`library: ${err.message}`);
  }
}

let seen = {};   // userId → when they last dismissed « Nouveau » (ISO)

async function loadSeen() {
  try {
    const parsed = JSON.parse(await readFile(NEWS_FILE, "utf8"));
    seen = parsed && typeof parsed === "object" ? parsed : {};
  } catch (err) {
    if (err.code !== "ENOENT") console.error(`requests: unreadable ${NEWS_FILE} (${err.message}), starting empty`);
  }
}

async function markSeen(user) {
  seen = { ...seen, [user.id]: new Date().toISOString() };
  await writeJsonQueued(NEWS_FILE, JSON.stringify(seen));
  return { seenAt: seen[user.id] };
}

// ---------- HTTP ----------

async function readJson(req) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > LIMITS.body) throw new HttpError(413, "Demande trop longue.");
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8") || "null"); } catch { throw new InputError("Demande illisible."); }
}

async function route(req, url) {
  let parts;
  try {
    parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
  } catch {
    throw new InputError("Adresse invalide.");
  }
  if (req.method === "GET" && url.pathname === "/health") return { tmdb: Boolean(tmdbKey()) };
  const user = await whoIs(req);
  limitRate(user);
  if (req.method === "GET" && url.pathname === "/health/details") {
    needAdmin(user);
    return healthDetails();
  }
  if (req.method === "GET" && parts[0] === "search" && parts.length === 1) {
    const q = (url.searchParams.get("q") || "").trim().slice(0, LIMITS.query);
    return q.length < 2 ? [] : search(q);
  }
  if (req.method === "GET" && parts[0] === "discover" && parts.length === 2 && parts[1] === "genres") return discoverGenres();
  if (req.method === "GET" && parts[0] === "discover" && parts.length === 2 && parts[1] === "platforms") {
    return discoverPlatforms();
  }
  if (req.method === "GET" && parts[0] === "discover" && parts.length === 1) {
    const q = url.searchParams;
    return discover({ list: q.get("list") || "", kind: q.get("kind") || "", genre: q.get("genre") || "", platform: q.get("platform") || "", sort: q.get("sort") || "" },
      q.get("page"));
  }
  if (req.method === "GET" && parts[0] === "titles" && parts.length === 3) {
    const tmdbId = Number(parts[2]);
    const { kind } = parseRequestInput({ kind: parts[1], tmdbId, seasons: "all" });
    return details(kind, tmdbId);
  }
  if (parts[0] === "news" && parts.length === 1 && req.method === "GET") return newsFor(requests, user.id, seen[user.id] || "");
  if (parts[0] === "news" && parts[1] === "seen" && parts.length === 2 && req.method === "POST") return markSeen(user);
  if (parts[0] === "categories") return categoriesRoute(req, parts, user);
  if (parts[0] === "indexers") {
    needAdmin(user);
    return indexersRoute(req, parts);
  }
  if (parts[0] === "downloads") {
    needAdmin(user);
    return downloadsRoute(req, parts);
  }
  if ((parts[0] === "settings" && parts.length === 1) || (parts[0] === "requests" && parts.length === 3)) {
    return adminRoute(req, parts, url, user);
  }
  if (parts[0] === "requests") {
    if (req.method === "GET" && parts.length === 1) return visibleTo(requests, user, url.searchParams.get("all") === "1");
    if (req.method === "POST" && parts.length === 1) return request(parseRequestInput(await readJson(req)), user);
    if (req.method === "POST" && parts[1] === "import" && parts.length === 2) return importWishes(parseWishes(await readJson(req)), user);
    if (req.method === "DELETE" && parts.length === 2) {
      return withRequestLock(parts[1], async () => {
        const found = findRequest(parts[1]);
        const out = cancelRequest(found, user, Date.now());
        if (out.removed) await removeTitle(found.arr);
        const latest = requests.find((r) => r.id === found.id);
        if (!latest) return { removed: true };
        const final = cancelRequest(latest, user, Date.now());
        await commit(final.removed ? requests.filter((r) => r.id !== latest.id) : requests.map((r) => (r.id === latest.id ? final.request : r)));
        return { removed: Boolean(final.removed) };
      });
    }
  }
  throw new HttpError(404, "Adresse inconnue.");
}

function send(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(body));
}

const server = createServer(async (req, res) => {
  try {
    const data = await route(req, new URL(req.url, "http://requests"));
    send(res, 200, { ok: true, data });
  } catch (err) {
    if (err instanceof InputError) return send(res, 400, { ok: false, error: err.message });
    if (err instanceof HttpError) return send(res, err.status, { ok: false, error: err.message });
    console.error(`requests: ${req.method} ${req.url?.split("?")[0]}: ${err.stack || err.message}`);
    send(res, 500, { ok: false, error: "Le service des demandes a rencontré un problème. Réessaie dans un instant." });
  }
});

const indexersRoute = createIndexersRoute({ prowlarr: prowlarrClient, readJson });
/** A download removed by hand: the requests for that title with nothing left go back to pending (lib.mjs). */
async function reopenAfterRemoval({ service, titleId, othersQueued }) {
  if (othersQueued) return;
  const now = Date.now();
  const hit = requests.filter((r) => r.arr?.service === service && r.arr?.id === titleId && reopenRequest(r, now) !== r);
  for (const r of hit) await update(r.id, (x) => reopenRequest(x, now));
}

const downloadsRoute = createDownloadsRoute({
  qbit: qbitCall,
  app: appClient,
  vpn: vpnState,
  freeGb: async () => { const b = await freeSpace(); return b === null ? null : Math.floor(b / GB); },
  onRemoved: reopenAfterRemoval,
});

async function relink() {
  try { await linkStack({ seedingDays: settings.seedingDays }); } catch (err) { console.error(`link: ${err.message}`); }
}

await mkdir(cfg.dataDir, { recursive: true });
await loadRequests();
await loadSettings();
await loadSeen();
await loadCategories();
server.listen(cfg.port, () => console.log(`requests: listening on ${cfg.port}, ${requests.length} requests, TMDb ${tmdbKey() ? "on" : "off (no TMDb key yet)"}`));
relink();
setInterval(relink, RELINK_MS).unref();
setInterval(watch, WATCH_MS).unref();
watch();
