// Pure helpers for the ratings collector: config, OMDb parsing, selection, state shape.
// Reads by ratings.mjs (the collector) and ratings.test.mjs.

const IMDB_ID = /^tt\d+$/;
const DAY_MS = 86_400_000;

export const MESSAGES = {
  ok: "",
  quota: "Quota du jour atteint : la collecte reprend demain.",
  "no-key": "Ajoute ta clé OMDb dans Administration › Clés et services pour récupérer les notes IMDb et Rotten Tomatoes.",
  "bad-key": "OMDb a refusé ta clé : vérifie-la dans Administration › Clés et services.",
  "no-server-key": "Ajoute la clé du serveur Kino dans Administration › Clés et services : le bouton « Créer automatiquement » s’en charge.",
  "server-error": "Le serveur Kino est injoignable : nouvelle tentative au prochain passage.",
  "omdb-down": "OMDb est injoignable : nouvelle tentative au prochain passage.",
  "mdblist-bad-key": "MDBList a refusé ta clé : vérifie-la dans Administration › Clés et services. Les notes IMDb restent à jour.",
};

function positiveInt(raw, name, fallback) {
  if (raw === undefined || raw === "") return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0) throw new Error(`${name} must be a positive integer (got "${raw}")`);
  return n;
}

export function loadConfig(env) {
  return {
    omdbKey: (env.OMDB_API_KEY ?? "").trim(),
    kinoKey: (env.KINO_API_KEY ?? "").trim(),
    kinoUrl: (env.KINO_URL || "http://kino:8096").replace(/\/+$/, ""),
    dailyBudget: positiveInt(env.OMDB_DAILY_BUDGET, "OMDB_DAILY_BUDGET", 900),
    // Optional second source, only for the Rotten Tomatoes score (OMDb no longer sends it).
    mdblistKey: (env.MDBLIST_API_KEY ?? "").trim(),
    mdblistBudget: positiveInt(env.MDBLIST_DAILY_BUDGET, "MDBLIST_DAILY_BUDGET", 900),
    refreshDays: positiveInt(env.RATINGS_REFRESH_DAYS, "RATINGS_REFRESH_DAYS", 30),
    dir: env.RATINGS_DIR || "/data",
    everyMinutes: positiveInt(env.RUN_EVERY_MINUTES, "RUN_EVERY_MINUTES", 60),
  };
}

/**
 * Turn a /Items response into unique {id, created, kind} entries plus the total count.
 * kind is "show" for series, else "movie" (MDBList needs it in its route).
 */
export function readLibrary(json) {
  const list = Array.isArray(json?.Items) ? json.Items : [];
  const byId = new Map();
  for (const it of list) {
    const id = it?.ProviderIds?.Imdb;
    if (typeof id !== "string" || !IMDB_ID.test(id)) continue;
    const created = Date.parse(it.DateCreated) || 0;
    const kind = it.Type === "Series" ? "show" : "movie";
    if (!byId.has(id) || created > byId.get(id).created) byId.set(id, { created, kind });
  }
  const entries = [...byId].map(([id, { created, kind }]) => ({ id, created, kind }));
  return { entries, total: list.length };
}

function toInt(text) {
  const n = Number(String(text ?? "").replace(/[^\d]/g, ""));
  return String(text ?? "").match(/\d/) ? n : undefined;
}

const RT_URL = /^https:\/\/www\.rottentomatoes\.com\/[\w\-/]+$/;

/** Parse one OMDb response (HTTP status + JSON body) into an outcome. */
export function parseOmdb(body, httpStatus = 200, nowIso = new Date().toISOString()) {
  const error = String(body?.Error ?? "");
  if (/invalid api key/i.test(error) || httpStatus === 401) return { kind: "bad-key" };
  if (/limit reached/i.test(error)) return { kind: "quota" };
  if (body?.Response === "False") {
    // Any other refusal is about this title only (OMDb answers "Error getting data." for some ids):
    // set it aside until the next pass instead of blocking the whole rotation on it.
    return { kind: "item", item: { missing: true, at: nowIso } };
  }
  if (httpStatus >= 400 || !body || typeof body !== "object") return { kind: "error", message: `HTTP ${httpStatus}` };
  const item = {};
  const imdb = Number(body.imdbRating);
  if (body.imdbRating && body.imdbRating !== "N/A" && Number.isFinite(imdb)) item.imdb = Math.round(imdb * 10) / 10;
  const votes = body.imdbVotes && body.imdbVotes !== "N/A" ? toInt(body.imdbVotes) : undefined;
  if (votes !== undefined && item.imdb !== undefined) item.imdbVotes = votes;
  const rt = (body.Ratings ?? []).find((r) => r?.Source === "Rotten Tomatoes");
  const rtValue = rt ? toInt(rt.Value) : undefined;
  if (rtValue !== undefined) item.rt = rtValue;
  const meta = body.Metascore && body.Metascore !== "N/A" ? toInt(body.Metascore) : undefined;
  if (meta !== undefined) item.meta = meta;
  // OMDb rarely sends the Tomatometer any more, but it still knows the Rotten Tomatoes page.
  if (typeof body.tomatoURL === "string" && RT_URL.test(body.tomatoURL)) item.rtUrl = body.tomatoURL;
  if (Object.keys(item).length === 0) return { kind: "item", item: { missing: true, at: nowIso } };
  return { kind: "item", item: { ...item, at: nowIso } };
}

/**
 * Parse one MDBList media answer: only the Rotten Tomatoes critics score ("tomatoes", 0-100).
 * Outcomes: {kind:"rt", rt?} | {kind:"quota"} | {kind:"bad-key"} | {kind:"error"}.
 */
export function parseMdblist(body, httpStatus = 200) {
  if (httpStatus === 401 || httpStatus === 403) return { kind: "bad-key" };
  if (httpStatus === 429 || /limit exceeded/i.test(String(body?.error ?? ""))) return { kind: "quota" };
  if (httpStatus === 404) return { kind: "rt" };
  if (httpStatus >= 400 || !body || typeof body !== "object") return { kind: "error", message: `HTTP ${httpStatus}` };
  const list = Array.isArray(body.ratings) ? body.ratings : [];
  const tomatoes = list.find((r) => r?.source === "tomatoes");
  const raw = tomatoes?.value;
  const value = Number(raw);
  const valid = raw !== null && raw !== undefined && raw !== "" && Number.isFinite(value) && value >= 0 && value <= 100;
  return valid ? { kind: "rt", rt: Math.round(value) } : { kind: "rt" };
}

/** An OMDb refresh replaces the entry but keeps what MDBList found (rt, rtAt) when OMDb has no score. */
export function mergeOmdb(previous, fresh) {
  if (!previous || fresh.rt !== undefined || previous.rtAt === undefined) return fresh;
  if (previous.rt === undefined) return { ...fresh, rtAt: previous.rtAt };
  const { missing, ...rest } = fresh;
  return { ...rest, rt: previous.rt, rtAt: previous.rtAt };
}

/** Puts an MDBList answer into an entry; a found score makes a "missing" entry rated. */
export function withRt(item, rt, nowIso) {
  if (rt === undefined) return { ...item, rtAt: nowIso };
  const { missing, ...rest } = item;
  return { ...rest, rt, rtAt: nowIso };
}

/**
 * Titles to ask MDBList for: entries OMDb already handled that have no Tomatometer from OMDb,
 * never asked first (newest added first), then asked longer than refreshDays ago (oldest first).
 */
export function pickRtDue(library, items, now, refreshDays, limit) {
  if (limit <= 0) return [];
  const threshold = now - refreshDays * DAY_MS;
  const fresh = [];
  const stale = [];
  for (const { id, created } of library) {
    const item = items[id];
    if (!item || (item.rt !== undefined && item.rtAt === undefined)) continue;
    const at = Date.parse(item.rtAt ?? "");
    if (Number.isNaN(at)) fresh.push({ id, created });
    else if (at <= threshold) stale.push({ id, at });
  }
  fresh.sort((a, b) => b.created - a.created || a.id.localeCompare(b.id));
  stale.sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
  return [...fresh, ...stale].slice(0, limit).map((x) => x.id);
}

/**
 * Titles to fetch now: never-fetched first (newest DateCreated first),
 * then stale ones (oldest fetch first). Returns at most `limit` ids.
 */
export function pickDue(library, items, now, refreshDays, limit) {
  if (limit <= 0) return [];
  const threshold = now - refreshDays * DAY_MS;
  const fresh = [];
  const stale = [];
  for (const { id, created } of library) {
    const at = Date.parse(items[id]?.at ?? "");
    if (!items[id] || Number.isNaN(at)) fresh.push({ id, created });
    else if (at <= threshold) stale.push({ id, at });
  }
  fresh.sort((a, b) => b.created - a.created || a.id.localeCompare(b.id));
  stale.sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
  return [...fresh, ...stale].slice(0, limit).map((x) => x.id);
}

export function utcDate(ms) {
  return new Date(ms).toISOString().slice(0, 10);
}

/** Today's counter: reset when the UTC date changes, budget follows the current config. */
export function rollDay(today, now, budget) {
  const date = utcDate(now);
  const used = today && today.date === date && Number.isInteger(today.used) ? today.used : 0;
  return { date, used, budget };
}

export function computeCoverage(library, total, items, now, refreshDays) {
  const rated = library.filter(({ id }) => items[id] && !items[id].missing).length;
  const due = pickDue(library, items, now, refreshDays, Infinity).length;
  return { total, withImdb: library.length, rated, due };
}
