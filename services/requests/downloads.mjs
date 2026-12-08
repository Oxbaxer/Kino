// Kino requests: the downloads under way and the finished ones still shared, for Administration ›
// Téléchargements. qBittorrent says how each one goes; Radarr's and Sonarr's queues say which title it is.
// Only Kino's downloads (categories radarr and sonarr) are shown or touched: what the owner adds to
// qBittorrent by hand stays out of reach.
// Routes (administrators only, behind /requests-api/):
//   GET    /downloads               { vpn, items }
//   POST   /downloads/:id/pause     stops it for now (qBittorrent)
//   POST   /downloads/:id/resume
//   DELETE /downloads/:id           under way: stopped for good, its files deleted, that source set aside and
//                                   the title no longer wanted (nothing comes back by itself; its request goes
//                                   back to pending); finished: sharing stops (the library keeps its copy)
import { HttpError } from "./lib.mjs";

const HASH = /^[a-f0-9]{40}(?:[a-f0-9]{24})?$/;
const KINO_CATEGORIES = new Set(["radarr", "sonarr"]);
const NO_ETA = 8_640_000;   // qBittorrent's « infinity »
// qBittorrent 4 and 5 states → what the page says.
const STATES = {
  downloading: "downloading", forcedDL: "downloading", metaDL: "starting", forcedMetaDL: "starting",
  stalledDL: "waiting", queuedDL: "queued", stoppedDL: "paused", pausedDL: "paused",
  checkingDL: "checking", checkingResumeData: "checking", moving: "checking", allocating: "checking",
  uploading: "sharing", stalledUP: "sharing", forcedUP: "sharing", queuedUP: "sharing", checkingUP: "sharing",
  stoppedUP: "shared", pausedUP: "shared", error: "error", missingFiles: "error",
};
const pad = (n) => String(n).padStart(2, "0");

/** A queue line's title: « Film (2020) », « Série · S01E02 » or « Série · saison 1 ». */
export function titleOf(record) {
  if (record?.movie?.title) return record.movie.year ? `${record.movie.title} (${record.movie.year})` : record.movie.title;
  if (record?.series?.title) {
    const e = record.episode;
    if (e && Number.isInteger(e.seasonNumber) && Number.isInteger(e.episodeNumber)) return `${record.series.title} · S${pad(e.seasonNumber)}E${pad(e.episodeNumber)}`;
    return Number.isInteger(record.seasonNumber) ? `${record.series.title} · saison ${record.seasonNumber}` : record.series.title;
  }
  return cleanName(record?.title);
}

/** « Avatar.Fire.and.Ash.2025.MULTi.1080p » → « Avatar Fire and Ash (2025) »; else the name cut at its quality. */
export function cleanName(name) {
  const spaced = String(name || "").replace(/[._]+/g, " ").trim();
  const year = /^(.+?)[\s([]+((?:19|20)\d{2})\b/.exec(spaced);
  if (year) return `${year[1].trim()} (${year[2]})`;
  return spaced.split(/\s(?:2160p|1080p|720p|480p|MULTi|VOSTFR|FRENCH)\b/i)[0].trim().slice(0, 200) || "Sans nom";
}

function problemOf(record) {
  if (!record || !["warning", "error"].includes(record.trackedDownloadStatus)) return "";
  return String(record.errorMessage || record.statusMessages?.[0]?.messages?.[0] || record.statusMessages?.[0]?.title || "").slice(0, 300);
}

/**
 * Kino's downloads, those under way first.
 * @param {object[]} torrents qBittorrent's /torrents/info
 * @param {{ radarr: object[], sonarr: object[] }} queues Radarr's and Sonarr's queue records
 */
export function downloadsView(torrents, queues) {
  const byHash = new Map();
  for (const [service, list] of Object.entries(queues || {})) {
    for (const r of list || []) if (r?.downloadId) byHash.set(String(r.downloadId).toLowerCase(), { service, record: r });
  }
  const items = (Array.isArray(torrents) ? torrents : [])
    .filter((t) => HASH.test(t?.hash || "") && (KINO_CATEGORIES.has(t.category) || byHash.has(t.hash)))
    .map((t) => {
      const q = byHash.get(t.hash);
      const size = Number(t.size) || 0;
      const progress = Math.max(0, Math.min(1, Number(t.progress) || 0));
      const eta = Number(t.eta);
      return {
        id: t.hash, title: q ? titleOf(q.record) : cleanName(t.name), release: String(t.name || "").slice(0, 300),
        kind: (q?.service ?? t.category) === "sonarr" ? "tv" : "movie",
        state: STATES[t.state] || "other", done: progress >= 1,
        progress: Math.round(progress * 1000) / 10, size, left: Math.max(0, Math.round(size * (1 - progress))),
        speed: Number(t.dlspeed) || 0, eta: Number.isFinite(eta) && eta >= 0 && eta < NO_ETA ? eta : null,
        seeds: Number(t.num_seeds) || 0, sharedFor: Number(t.seeding_time) || 0,
        // Sharing: what was sent, the ratio (sent / size), who is connected now, and who has or wants the file.
        uploaded: Number(t.uploaded) || 0, ratio: Math.round((Number(t.ratio) || 0) * 100) / 100, upSpeed: Number(t.upspeed) || 0,
        connected: { seeds: Number(t.num_seeds) || 0, peers: Number(t.num_leechs) || 0 },
        swarm: { seeds: Math.max(0, Number(t.num_complete) || 0), peers: Math.max(0, Number(t.num_incomplete) || 0) },
        completedAt: Number(t.completion_on) > 0 ? new Date(Number(t.completion_on) * 1000).toISOString() : null,
        inQueue: Boolean(q), problem: problemOf(q?.record),
      };
    });
  return items.sort((a, b) => Number(a.done) - Number(b.done) || a.title.localeCompare(b.title, "fr"));
}

/**
 * Radarr / Sonarr stop wanting what this download brings (the film, or its episodes), so they neither fetch
 * another source at once nor grab one later from their RSS feeds. A new « Valider » wants it again (arr.mjs).
 */
async function stopWanting(call, service, records) {
  if (service === "radarr") {
    const movieIds = [...new Set(records.map((r) => r.movieId).filter(Number.isInteger))];
    if (movieIds.length) await call("PUT", "/movie/editor", { movieIds, monitored: false });
    return;
  }
  const episodeIds = [...new Set(records.map((r) => r.episodeId).filter(Number.isInteger))];
  if (episodeIds.length) await call("PUT", "/episode/monitor", { episodeIds, monitored: false });
}

/**
 * The routes above, given qBittorrent's caller, Radarr's / Sonarr's callers, the VPN state (link.mjs), and
 * `onRemoved({ service, titleId, othersQueued })`, told when a download under way of a title was removed.
 */
export function createDownloadsRoute({ qbit, app, vpn, onRemoved = async () => {} }) {
  async function readQueues({ strict = false } = {}) {
    const read = async (service) => {
      try {
        const call = await app(service);
        return (await call("GET", "/queue?pageSize=1000&includeMovie=true&includeSeries=true&includeEpisode=true"))?.records || [];
      } catch {
        if (strict) throw new HttpError(502, "Impossible de joindre Radarr ou Sonarr pour vérifier l’état de ce téléchargement : réessaie dans un instant.");
        return [];
      }
    };
    const [radarr, sonarr] = await Promise.all([read("radarr"), read("sonarr")]);
    return { radarr, sonarr };
  }

  async function current({ strict = false } = {}) {
    const [torrents, queues, link] = await Promise.all([qbit("/torrents/info"), readQueues({ strict }), vpn()]);
    return { queues, view: { vpn: link, items: downloadsView(torrents, queues) } };
  }

  async function remove(id, queues, item) {
    if (item.done && item.inQueue) throw new HttpError(409, "Ce fichier est en train d’être rangé dans ta bibliothèque : attends quelques minutes.");
    const ofThis = (r) => String(r.downloadId).toLowerCase() === id;
    const service = ["radarr", "sonarr"].find((s) => queues[s].some(ofThis));
    if (service) {
      // Under way (a finished one in a queue was refused above): stopped for good, that source set aside.
      const records = queues[service].filter(ofThis);
      const call = await app(service);
      await stopWanting(call, service, records);
      await call("DELETE", `/queue/${records[0].id}?removeFromClient=true&blocklist=true&skipRedownload=true`);
    }
    // qBittorrent drops it with its files (what was downloaded, and the parts of an unfinished one), even when
    // Radarr / Sonarr missed them; for a finished one still shared, the library keeps its own copy.
    await qbit("/torrents/delete", { hashes: id, deleteFiles: "true" });
    if (service) {
      const titleOf = (r) => (service === "radarr" ? r.movieId : r.seriesId);
      const titleId = titleOf(queues[service].find(ofThis));
      const othersQueued = queues[service].some((r) => !ofThis(r) && titleOf(r) === titleId);
      await onRemoved({ service, titleId, othersQueued });
    }
    return { removed: true };
  }

  async function act(req, id, action) {
    if (!HASH.test(id)) throw new HttpError(404, "Ce téléchargement n’existe plus.");
    const { queues, view } = await current({ strict: req.method === "DELETE" && !action });
    const item = view.items.find((i) => i.id === id);
    if (!item) throw new HttpError(404, "Ce téléchargement n’existe plus.");
    if (req.method === "POST" && action === "pause") { await qbit("/torrents/stop", { hashes: id }); return { paused: true }; }
    if (req.method === "POST" && action === "resume") { await qbit("/torrents/start", { hashes: id }); return { paused: false }; }
    if (req.method === "DELETE" && !action) return remove(id, queues, item);
    throw new HttpError(404, "Adresse inconnue.");
  }

  return async function downloadsRoute(req, parts) {
    try {
      if (req.method === "GET" && parts.length === 1) return (await current()).view;
      if (parts.length === 2 || parts.length === 3) return await act(req, parts[1], parts[2]);
      throw new HttpError(404, "Adresse inconnue.");
    } catch (err) {
      if (err instanceof HttpError) throw err;
      console.error(`downloads: ${req.method} ${parts[0]}${parts[2] ? `/${parts[2]}` : ""}: ${err?.status ?? err?.code ?? err?.name}`);
      throw new HttpError(502, req.method === "GET"
        ? "qBittorrent ne répond pas : le VPN est peut-être coupé. Réessaie dans un instant."
        : "Le changement n’a pas pu être fait : qBittorrent, Radarr ou Sonarr ne répond pas. Réessaie dans un instant.");
    }
  };
}
