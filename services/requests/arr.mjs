// Kino requests: what the service asks Radarr (films) and Sonarr (series) for an approval
// (docs/design/requests-contract.md). A title is added unmonitored the first time the administrator
// looks at its sources, so nothing downloads before « Valider »; « Valider » monitors it, grabs the
// chosen sources and lets Radarr / Sonarr search the rest. Read by server.mjs.
import { chmod, mkdir, statfs } from "node:fs/promises";
import path from "node:path";
import { APPS, appClient, prowlarrClient, qbitCall, qbitUploadTorrent } from "./link.mjs";
import { HttpError, notAiredYet, refusalMessage, seasonsWanted } from "./lib.mjs";
import { profilePlan } from "./sources.mjs";

const SEARCH_TIMEOUT_MS = 150_000;   // a release search asks every indexer
const SEARCH_PACE_MS = 2_500;      // minimum gap between live tracker searches to avoid 429 rate-limit bans
const GRAB_TIMEOUT_MS = 60_000;
const NAMES = { radarr: "Radarr", sonarr: "Sonarr" };
const MEDIA = "/media";

let lastSearchAt = 0;
let searchChain = Promise.resolve();

/** Serializes live indexer searches with a gentle gap so private trackers do not trigger 1-hour 429 bans. */
function paceSearch(fn) {
  const run = searchChain.then(async () => {
    const wait = lastSearchAt + SEARCH_PACE_MS - Date.now();
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    try {
      return await fn();
    } finally {
      lastSearchAt = Date.now();
    }
  });
  searchChain = run.catch(() => {});
  return run;
}

/** Calls Radarr or Sonarr; a failure becomes a short French message (details in the log only). */
async function ask(service, method, route, body, timeoutMs) {
  const call = await appClient(service).catch((err) => {
    console.error(`arr: ${service} key: ${err.message}`);
    throw new HttpError(503, `${NAMES[service]} n’est pas installé ou pas encore démarré.`);
  });
  try {
    return await call(method, route, body, timeoutMs);
  } catch (err) {
    console.error(`arr: ${service} ${method} ${route.split("?")[0]}: ${err.message}`);
    if (err.name === "TimeoutError") throw new HttpError(504, `${NAMES[service]} met trop de temps à répondre : réessaie dans un instant.`);
    if (err.status >= 400 && err.status < 500) throw new HttpError(502, refusalMessage(service, err.body));
    throw new HttpError(502, `${NAMES[service]} ne répond pas : réessaie dans un instant.`);
  }
}

/** The quality profile for the wanted resolution (Administration › Demandes), Kino's 4K one made when missing. */
async function profileId(service, resolution) {
  const plan = profilePlan(await ask(service, "GET", "/qualityprofile"), resolution);
  if (!plan) throw new HttpError(502, `${NAMES[service]} n’a aucun profil de qualité.`);
  if (plan.id !== undefined) return plan.id;
  return (await ask(service, "POST", "/qualityprofile", plan.create)).id;
}

async function ensureMovie(request, root, resolution) {
  const found = await ask("radarr", "GET", `/movie?tmdbId=${request.tmdbId}`);
  if (found?.length) return { service: "radarr", id: found[0].id, added: false };
  const lookup = await ask("radarr", "GET", `/movie/lookup/tmdb?tmdbId=${request.tmdbId}`);
  const made = await ask("radarr", "POST", "/movie", {
    ...lookup,
    qualityProfileId: await profileId("radarr", resolution),
    rootFolderPath: root,
    monitored: false,
    minimumAvailability: "released",
    addOptions: { searchForMovie: false, monitor: "none" },
  });
  return { service: "radarr", id: made.id, added: true };
}

async function ensureSeries(request, root, resolution) {
  if (!request.tvdbId) throw new HttpError(409, "TMDb ne connaît pas l’identifiant TheTVDB de cette série : Sonarr ne peut pas la trouver.");
  const found = await ask("sonarr", "GET", `/series?tvdbId=${request.tvdbId}`);
  if (found?.length) return { service: "sonarr", id: found[0].id, added: false };
  const [lookup] = await ask("sonarr", "GET", `/series/lookup?term=tvdb:${request.tvdbId}`);
  if (!lookup) throw new HttpError(404, "Sonarr ne trouve pas cette série.");
  const made = await ask("sonarr", "POST", "/series", {
    ...lookup,
    qualityProfileId: await profileId("sonarr", resolution),
    rootFolderPath: root,
    seasonFolder: true,
    monitored: false,
    monitorNewItems: "none",
    seasons: (lookup.seasons || []).map((s) => ({ ...s, monitored: false })),
    addOptions: { monitor: "none", searchForMissingEpisodes: false, searchForCutoffUnmetEpisodes: false },
  });
  return { service: "sonarr", id: made.id, added: true };
}

/**
 * The title in Radarr / Sonarr, added unmonitored in `root` when missing: { service, id, added }.
 * A new title gets the quality profile of `resolution` (720, 1080 or 2160); one already there keeps its own.
 */
export function ensureTitle(request, root, resolution) {
  return request.kind === "movie" ? ensureMovie(request, root, resolution) : ensureSeries(request, root, resolution);
}

const trimSlash = (p) => String(p || "").replace(/\/+$/, "");

/**
 * Moves a title Kino added (no file yet) to another library folder: the administrator changed its
 * category after looking at its sources. A title that was already there stays where it is.
 */
export async function moveTitle(arr, root) {
  if (!arr?.added) return;
  const route = arr.service === "radarr" ? `/movie/${arr.id}` : `/series/${arr.id}`;
  const item = await ask(arr.service, "GET", route);
  if (trimSlash(item.rootFolderPath) === root) return;
  await ask(arr.service, "PUT", `${route}?moveFiles=false`, { ...item, rootFolderPath: root, path: `${root}/${path.posix.basename(item.path)}` });
}

/** The folders of a new category, writable by Radarr and Sonarr, and known to them as library folders. */
export async function prepareRoots(roots) {
  for (const [kind, root] of Object.entries(roots)) {
    await mkdir(root, { recursive: true });
    await chmod(path.posix.dirname(root), 0o777);   // this service runs as root; Radarr and Sonarr do not
    await chmod(root, 0o777);
    const service = kind === "movie" ? "radarr" : "sonarr";
    const known = await ask(service, "GET", "/rootfolder");
    if (!known.some((r) => trimSlash(r.path) === root)) await ask(service, "POST", "/rootfolder", { path: root });
  }
}

/** The seasons of the series in Sonarr that the request covers. */
export async function seasonsOf(request, arr) {
  const series = await ask("sonarr", "GET", `/series/${arr.id}`);
  return seasonsWanted(request, (series.seasons || []).map((s) => s.seasonNumber));
}

/** Per-season episode counts from Sonarr for every season covered by the request. */
export async function seasonDetailsOf(request, arr) {
  const series = await ask("sonarr", "GET", `/series/${arr.id}`);
  const byNum = new Map((series.seasons || []).map((s) => [s.seasonNumber, s]));
  const wanted = seasonsWanted(request, [...byNum.keys()]);
  return wanted.map((n) => {
    const s = byNum.get(n);
    return {
      number: n,
      episodeCount: Number(s?.statistics?.episodeCount) || 0,
      episodeFileCount: Number(s?.statistics?.episodeFileCount) || 0,
    };
  });
}

/** A series not out yet: the date of its first episode ("" when unknown), else null (films: always null). */
export async function notAiredOf(arr) {
  if (arr.service !== "sonarr") return null;
  return notAiredYet(await ask("sonarr", "GET", `/series/${arr.id}`));
}

/** The releases the indexers offer (raw, ranked by sources.mjs): a film, or one season of a series. */
export function releasesFor(arr, season) {
  const route = arr.service === "radarr" ? `/release?movieId=${arr.id}` : `/release?seriesId=${arr.id}&seasonNumber=${season}`;
  return paceSearch(() => ask(arr.service, "GET", route, undefined, SEARCH_TIMEOUT_MS));
}

/** Active indexer cooldowns from Prowlarr and health warnings from Radarr / Sonarr. */
export async function indexerStatuses(service) {
  const [statuses, health] = await Promise.all([
    prowlarrClient().then((call) => call("GET", "/indexerstatus", undefined, 10_000)).catch(() => []),
    healthOf(service).catch(() => []),
  ]);
  return { statuses: Array.isArray(statuses) ? statuses : [], health: Array.isArray(health) ? health : [] };
}

/** Retests indexers in Prowlarr then Radarr / Sonarr to clear a temporary 429 cooldown immediately. */
export async function retestIndexers(service) {
  await prowlarrClient().then((call) => call("POST", "/indexer/testall", undefined, 30_000)).catch(() => {});
  await ask(service, "POST", "/indexer/testall", undefined, 30_000).catch(() => {});
}

/** Searches Prowlarr directly for a series title (TV category 5000) to surface multi-season / Intégrale packs. */
export async function searchProwlarrSeries(title) {
  const q = String(title || "").trim();
  if (!q) return [];
  const call = await prowlarrClient().catch(() => null);
  if (!call) return [];
  const route = `/search?query=${encodeURIComponent(q)}&categories=5000&type=search`;
  return paceSearch(() => call("GET", route, undefined, SEARCH_TIMEOUT_MS))
    .then((list) => (Array.isArray(list) ? list : []))
    .catch((err) => {
      console.error(`arr: prowlarr pack search: ${err.message}`);
      return [];
    });
}

/** Downloads a Prowlarr torrent (or magnet) and adds it to qBittorrent under Sonarr's category so Sonarr imports it. */
async function grabMultiSeasonPack(pack) {
  const category = APPS.sonarr.category;
  if (pack.downloadUrl) {
    try {
      let res = await fetch(pack.downloadUrl, { redirect: "manual", signal: AbortSignal.timeout(GRAB_TIMEOUT_MS) });
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get("location") || "";
        if (loc.startsWith("magnet:")) {
          await qbitCall("/torrents/add", { urls: loc, category });
          return;
        }
        if (loc) res = await fetch(loc, { signal: AbortSignal.timeout(GRAB_TIMEOUT_MS) });
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const bytes = await res.arrayBuffer();
      if (!bytes.byteLength) throw new Error("empty torrent");
      await qbitUploadTorrent(bytes, category);
      return;
    } catch (err) {
      if (!pack.magnetUrl) {
        console.error(`arr: grab pack failed: ${err.message}`);
        throw new HttpError(502, "Impossible d’envoyer le pack multi-saisons à qBittorrent.");
      }
    }
  }
  if (pack.magnetUrl) {
    await qbitCall("/torrents/add", { urls: pack.magnetUrl, category });
    return;
  }
  throw new HttpError(409, "Ce pack n’a plus de lien de téléchargement : relance la recherche.");
}

async function monitorMovie(arr) {
  const movie = await ask("radarr", "GET", `/movie/${arr.id}`);
  if (!movie.monitored) await ask("radarr", "PUT", `/movie/${arr.id}`, { ...movie, monitored: true });
}

/** Monitors the series and the seasons asked; « all » also brings the future episodes. */
async function monitorSeries(request, arr, seasons) {
  const series = await ask("sonarr", "GET", `/series/${arr.id}`);
  const wanted = new Set(seasons);
  await ask("sonarr", "PUT", `/series/${arr.id}`, {
    ...series,
    monitored: true,
    monitorNewItems: request.seasons === "all" ? "all" : series.monitorNewItems || "none",
    seasons: series.seasons.map((s) => (wanted.has(s.seasonNumber) ? { ...s, monitored: true } : s)),
  });
  const episodes = await ask("sonarr", "GET", `/episode?seriesId=${arr.id}`);
  const ids = episodes.filter((e) => wanted.has(e.seasonNumber)).map((e) => e.id);
  if (ids.length) await ask("sonarr", "PUT", "/episode/monitor", { episodeIds: ids, monitored: true });
}

const RESCAN_WAIT_MS = 60_000;
const RESCAN_POLL_MS = 1_000;
const COMMAND_OVER = new Set(["completed", "failed", "aborted", "cancelled", "orphaned"]);

/**
 * Asks Radarr / Sonarr to look at the title's folder again, so files deleted by hand count as missing (they
 * only notice on their own every 12 hours). `wait`: until it is done (at most a minute), before a search.
 */
export async function rescan(arr, { wait = false } = {}) {
  const body = arr.service === "radarr" ? { name: "RescanMovie", movieId: arr.id } : { name: "RescanSeries", seriesId: arr.id };
  const command = await ask(arr.service, "POST", "/command", body);
  const until = Date.now() + RESCAN_WAIT_MS;
  while (wait && command?.id && Date.now() < until) {
    const now = await ask(arr.service, "GET", `/command/${command.id}`);
    if (COMMAND_OVER.has(now?.status)) return;
    await new Promise((resolve) => setTimeout(resolve, RESCAN_POLL_MS));
  }
}

/**
 * « Valider »: looks at what is really on disk, monitors the title, grabs each chosen pack and source,
 * and asks Radarr / Sonarr to search only what has no chosen pack or source.
 */
export async function startDownload(request, arr, picks, chosenSeasons = null, packs = []) {
  await rescan(arr, { wait: true });
  if (arr.service === "radarr") {
    await monitorMovie(arr);
    for (const pick of picks) await ask("radarr", "POST", "/release", { guid: pick.guid, indexerId: pick.indexerId }, GRAB_TIMEOUT_MS);
    if (!picks.length) await ask("radarr", "POST", "/command", { name: "MoviesSearch", movieIds: [arr.id] });
    return;
  }
  const allSeasons = await seasonsOf(request, arr);
  const seasons = Array.isArray(chosenSeasons) && chosenSeasons.length
    ? allSeasons.filter((n) => chosenSeasons.includes(n))
    : allSeasons;
  if (!seasons.length) return;
  const activeSet = new Set(seasons);
  const activePacks = (Array.isArray(packs) ? packs : []).filter((p) => p.seasons.some((n) => activeSet.has(n)));
  const packedSeasons = new Set(activePacks.flatMap((p) => p.seasons));
  const activePicks = picks.filter((p) => (p.season === null || activeSet.has(p.season)) && !packedSeasons.has(p.season));
  await monitorSeries(request, arr, seasons);
  for (const pack of activePacks) await grabMultiSeasonPack(pack);
  for (const pick of activePicks) await ask("sonarr", "POST", "/release", { guid: pick.guid, indexerId: pick.indexerId }, GRAB_TIMEOUT_MS);
  const handled = new Set([...packedSeasons, ...activePicks.map((p) => p.season)]);
  for (const season of seasons.filter((n) => !handled.has(n))) {
    await ask("sonarr", "POST", "/command", { name: "SeasonSearch", seriesId: arr.id, seasonNumber: season });
  }
}

/** Takes back out of Radarr / Sonarr a title Kino added only to look at its sources (a refusal). */
export async function removeTitle(arr) {
  if (!arr?.added) return;
  const route = arr.service === "radarr" ? `/movie/${arr.id}?deleteFiles=false` : `/series/${arr.id}?deleteFiles=false`;
  await ask(arr.service, "DELETE", route).catch(() => {});
}

// ---------- Follow-up ----------

const QUEUE_PAGE = 1000;

/** A queue line as followRequest needs it: sizes, and what went wrong if anything. */
function toQueued(record) {
  const warned = record.trackedDownloadStatus === "warning" || record.trackedDownloadStatus === "error";
  const message = record.errorMessage || record.statusMessages?.[0]?.messages?.[0] || record.statusMessages?.[0]?.title || "";
  return { size: Number(record.size) || 0, sizeleft: Number(record.sizeleft) || 0, problem: warned ? String(message) : "" };
}

/** The download queues of Radarr and Sonarr, read once per round. A program that does not answer gives []. */
export async function queues() {
  const read = (service) => ask(service, "GET", `/queue?pageSize=${QUEUE_PAGE}`).then((q) => q.records || []).catch(() => []);
  const [radarr, sonarr] = await Promise.all([read("radarr"), read("sonarr")]);
  return { radarr, sonarr };
}

/** { ready, total, queued } of one request: files present and expected, downloads under way. */
export async function snapshotOf(request, all) {
  const { arr } = request;
  if (arr.service === "radarr") {
    const movie = await ask("radarr", "GET", `/movie/${arr.id}`);
    const queued = all.radarr.filter((q) => q.movieId === arr.id).map(toQueued);
    return { ready: movie.hasFile ? 1 : 0, total: 1, queued };
  }
  const series = await ask("sonarr", "GET", `/series/${arr.id}`);
  const wanted = new Set(seasonsWanted(request, (series.seasons || []).map((s) => s.seasonNumber)));
  const counted = (series.seasons || []).filter((s) => wanted.has(s.seasonNumber));
  const queued = all.sonarr.filter((q) => q.seriesId === arr.id && wanted.has(q.seasonNumber)).map(toQueued);
  return {
    ready: counted.reduce((n, s) => n + (s.statistics?.episodeFileCount || 0), 0),
    total: counted.reduce((n, s) => n + (s.statistics?.episodeCount || 0), 0),
    queued,
  };
}

/** Free bytes on the library disk. */
/** Radarr's or Sonarr's own list of problems [{ source, type, message }], or null when it does not answer. */
export async function healthOf(service) {
  try {
    const list = await ask(service, "GET", "/health", undefined, 10_000);
    return (Array.isArray(list) ? list : []).map((i) => ({
      source: String(i?.source ?? ""), type: String(i?.type ?? ""), message: String(i?.message ?? "").slice(0, 300),
    }));
  } catch {
    return null;
  }
}

export async function freeBytes() {
  const s = await statfs(MEDIA);
  return s.bavail * s.bsize;
}
