// Pure helpers of the requests service (docs/design/requests-contract.md): configuration, TMDb
// mapping, request validation and changes. Read by server.mjs and lib.test.mjs. No I/O here.

export const KINDS = ["movie", "tv"];
// « incomplete »: nothing downloads any more and something is missing (a download removed, nothing found,
// files deleted): it can be asked again.
export const STATUSES = ["pending", "approved", "refused", "downloading", "incomplete", "available"];
export const LIMITS = { query: 100, title: 200, seasons: 100, picks: 500, wishes: 500, body: 64_000 };
const IMDB_ID = /^tt\d{5,10}$/;
const TMDB_IMAGE = "https://image.tmdb.org/t/p/";

export class InputError extends Error {}

/** An error with its HTTP status, shown to the user as is. */
export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export const DEFAULT_SETTINGS = { minFreeGb: 50, quality: { movie: 1080, tv: 1080 }, maxMovieGb: 40, seedingDays: 2 };
export const SEEDING_DAYS = [1, 2, 7, 14, 30, 0];   // 0: no limit
const RESOLUTIONS = [720, 1080, 2160];

export function loadConfig(env) {
  return {
    port: Number(env.PORT) || 8090,
    kinoUrl: (env.KINO_URL || "http://kino:8096").replace(/\/+$/, ""),
    tmdbKey: (env.TMDB_API_KEY ?? "").trim(),
    dataDir: env.REQUESTS_DIR || "/data",
  };
}

/** TMDb accepts the short « API key » (v3, in the query) or the long « read access token » (v4, a header). */
export function tmdbAuth(key) {
  return key.startsWith("eyJ") ? { headers: { Authorization: `Bearer ${key}` }, query: {} } : { headers: {}, query: { api_key: key } };
}

const yearOf = (date) => (typeof date === "string" && /^\d{4}/.test(date) ? Number(date.slice(0, 4)) : null);
const image = (path, size) => (typeof path === "string" && path.startsWith("/") ? `${TMDB_IMAGE}${size}${path}` : null);
const text = (value, max) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** One result of TMDb's /search/multi as Kino shows it, or null (people, and anything else). */
export function toResult(item) {
  if (!item || !KINDS.includes(item.media_type) || !Number.isInteger(item.id)) return null;
  const movie = item.media_type === "movie";
  const title = text(movie ? item.title : item.name, LIMITS.title);
  if (!title) return null;
  const original = text(movie ? item.original_title : item.original_name, LIMITS.title);
  return {
    kind: item.media_type,
    tmdbId: item.id,
    title,
    original: original && original !== title ? original : "",
    year: yearOf(movie ? item.release_date : item.first_air_date),
    poster: image(item.poster_path, "w342"),
    overview: text(item.overview, 1200),
  };
}

/** A TMDb /movie/{id} or /tv/{id} (with external_ids) as Kino needs it for the title page and the rules. */
export function toDetails(kind, json) {
  const movie = kind === "movie";
  const title = text(movie ? json.title : json.name, LIMITS.title);
  const original = text(movie ? json.original_title : json.original_name, LIMITS.title);
  const imdbId = json.imdb_id || json.external_ids?.imdb_id || "";
  const tvdbId = movie ? null : json.external_ids?.tvdb_id;
  const countries = movie ? (json.production_countries || []).map((c) => c.iso_3166_1) : json.origin_country || [];
  return {
    kind,
    tmdbId: json.id,
    imdbId: IMDB_ID.test(imdbId) ? imdbId : "",
    tvdbId: Number.isInteger(tvdbId) && tvdbId > 0 ? tvdbId : null,
    title,
    original: original && original !== title ? original : "",
    year: yearOf(movie ? json.release_date : json.first_air_date),
    yearEnd: movie || json.in_production ? null : yearOf(json.last_air_date),
    airing: !movie && Boolean(json.in_production),
    poster: image(json.poster_path, "w500"),
    backdrop: image(json.backdrop_path, "w1280"),
    overview: text(json.overview, 2000),
    genres: (json.genres || []).map((g) => g.name).filter(Boolean),
    countries: countries.filter((c) => typeof c === "string" && /^[A-Z]{2}$/.test(c)),
    language: typeof json.original_language === "string" ? json.original_language : "",
    runtime: movie ? json.runtime || 0 : json.episode_run_time?.[0] || 0,
    seasons: movie ? [] : (json.seasons || [])
      .filter((s) => Number.isInteger(s.season_number) && s.season_number > 0)
      .map((s) => ({ number: s.season_number, name: text(s.name, 100), episodes: s.episode_count || 0, year: yearOf(s.air_date) })),
  };
}

/** The body of « Demander le téléchargement »: { kind, tmdbId, seasons: 'all' | [1, 2] }. Throws InputError. */
export function parseRequestInput(body) {
  if (!body || typeof body !== "object") throw new InputError("Demande illisible.");
  const { kind, tmdbId, seasons } = body;
  if (!KINDS.includes(kind)) throw new InputError("Type de titre inconnu.");
  if (!Number.isInteger(tmdbId) || tmdbId <= 0) throw new InputError("Titre inconnu.");
  if (kind === "movie") return { kind, tmdbId, seasons: null };
  if (seasons === "all" || seasons === undefined) return { kind, tmdbId, seasons: "all" };
  if (!Array.isArray(seasons) || !seasons.length || seasons.length > LIMITS.seasons
    || !seasons.every((n) => Number.isInteger(n) && n > 0 && n < 1000)) {
    throw new InputError("Choisis au moins une saison.");
  }
  return { kind, tmdbId, seasons: [...new Set(seasons)].sort((a, b) => a - b) };
}

const who = (user, at) => ({ userId: user.id, name: user.name, at });

/** A new request, pending: the administrator approves it and chooses the source (phase 3). */
export function newRequest(details, input, user, now, id) {
  const at = new Date(now).toISOString();
  return {
    id,
    kind: details.kind,
    tmdbId: details.tmdbId,
    imdbId: details.imdbId,
    tvdbId: details.tvdbId ?? null,
    title: details.title,
    original: details.original,
    year: details.year,
    poster: details.poster,
    genres: details.genres,
    countries: details.countries,
    language: details.language,
    airing: details.airing,
    seasons: input.seasons,
    status: "pending",
    reason: "",
    progress: 0,
    requesters: [who(user, at)],
    createdAt: at,
    updatedAt: at,
  };
}

const ACTIVE = new Set(["pending", "approved", "downloading"]);

/** The request still under way for the same title, if any: a second asker joins it. */
export function activeFor(requests, kind, tmdbId) {
  return requests.find((r) => r.kind === kind && r.tmdbId === tmdbId && ACTIVE.has(r.status)) || null;
}

/** The request with `user` among its askers, and the seasons asked added (a series). */
export function joinRequest(request, input, user, now) {
  const at = new Date(now).toISOString();
  const asked = request.requesters.some((r) => r.userId === user.id);
  const seasons = request.kind !== "tv" ? null
    : request.seasons === "all" || input.seasons === "all" ? "all"
      : [...new Set([...(request.seasons || []), ...(input.seasons || [])])].sort((a, b) => a - b);
  return {
    ...request,
    seasons,
    requesters: asked ? request.requesters : [...request.requesters, who(user, at)],
    updatedAt: at,
  };
}

/**
 * Cancels a pending request for `user`: their name leaves it; the request goes when no one is left
 * (an administrator who did not ask removes it). Returns { request } or { removed: true }; throws InputError.
 */
export function cancelRequest(request, user, now) {
  if (request.status !== "pending") throw new InputError("Cette demande n’est plus en attente : elle ne peut plus être annulée.");
  const isAsker = request.requesters.some((r) => r.userId === user.id);
  if (!isAsker && !user.admin) throw new InputError("Ce n’est pas ta demande.");
  const left = isAsker ? request.requesters.filter((r) => r.userId !== user.id) : [];
  if (!left.length) return { removed: true };
  return { request: { ...request, requesters: left, updatedAt: new Date(now).toISOString() } };
}

/** What a user sees: their own requests; an administrator sees all of them with `all`. Newest first. */
export function visibleTo(requests, user, all = false) {
  return requests
    .filter((r) => (all && user.admin) || r.requesters.some((x) => x.userId === user.id))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** The old « Se procurer » wishes to bring in: [{ title, year, imdbId }], cleaned. Throws InputError. */
export function parseWishes(body) {
  const list = Array.isArray(body?.wishes) ? body.wishes : null;
  if (!list || list.length > LIMITS.wishes) throw new InputError("Liste illisible.");
  return list.map((w) => ({
    title: text(w?.title, LIMITS.title),
    year: Number.isInteger(w?.year) && w.year > 1880 && w.year < 2100 ? w.year : null,
    imdbId: typeof w?.imdbId === "string" && IMDB_ID.test(w.imdbId) ? w.imdbId : "",
  })).filter((w) => w.title || w.imdbId);
}

/** Among TMDb search results, the one matching an old wish: same year when known (±1), else the first. */
export function bestMatch(results, wish) {
  const usable = results.filter(Boolean);
  if (!wish.year) return usable[0] || null;
  return usable.find((r) => r.year === wish.year) || usable.find((r) => r.year && Math.abs(r.year - wish.year) <= 1) || null;
}

// ---------- Administrator: approve, refuse, settings ----------

const GUID_MAX = 2000;
const REASON_MAX = 300;

/** The body of « Valider »: { picks: [{ guid, indexerId, season? }] }. No pick: Radarr / Sonarr search on their own. */
export function parseApproval(body) {
  const picks = body?.picks ?? [];
  if (!Array.isArray(picks) || picks.length > LIMITS.picks) throw new InputError("Choix de sources illisible.");
  const out = {
    picks: picks.map((p) => {
      if (typeof p?.guid !== "string" || !p.guid || p.guid.length > GUID_MAX || !Number.isInteger(p.indexerId) || p.indexerId < 0) {
        throw new InputError("Choix de sources illisible.");
      }
      const season = Number.isInteger(p.season) && p.season >= 0 ? p.season : null;
      return { guid: p.guid, indexerId: p.indexerId, season };
    }),
  };
  if (body?.seasons !== undefined) {
    if (!Array.isArray(body.seasons) || !body.seasons.length || body.seasons.length > LIMITS.seasons) {
      throw new InputError("Choisis au moins une saison à télécharger.");
    }
    const clean = [...new Set(body.seasons)].sort((a, b) => a - b);
    if (!clean.every((n) => Number.isInteger(n) && n >= 1 && n <= 999)) {
      throw new InputError("Numéro de saison invalide.");
    }
    out.seasons = clean;
  }
  if (body?.packs !== undefined) {
    if (!Array.isArray(body.packs) || body.packs.length > 20) {
      throw new InputError("Choix de packs illisible.");
    }
    out.packs = body.packs.map((p) => {
      if (typeof p?.guid !== "string" || !p.guid || p.guid.length > GUID_MAX || !Number.isInteger(p.indexerId) || p.indexerId < 0) {
        throw new InputError("Choix de packs illisible.");
      }
      if (!Array.isArray(p.seasons) || p.seasons.length > LIMITS.seasons) {
        throw new InputError("Saisons du pack invalides.");
      }
      const clean = [...new Set(p.seasons)].sort((a, b) => a - b);
      if (clean.length < 2 || !clean.every((n) => Number.isInteger(n) && n >= 1 && n <= 999)) {
        throw new InputError("Un pack doit couvrir au moins 2 saisons.");
      }
      return { guid: p.guid, indexerId: p.indexerId, seasons: clean };
    });
  }
  return out;
}

const APPROVABLE = new Set(["pending", "refused"]);

/** The request approved by `admin`: a refused one can still be approved later. Throws InputError. */
export function approveRequest(request, admin, now) {
  if (!APPROVABLE.has(request.status)) throw new InputError("Cette demande est déjà validée.");
  const at = new Date(now).toISOString();
  return { ...request, status: "approved", reason: "", approvedBy: who(admin, at), updatedAt: at };
}

/**
 * The request after its download was removed from Administration › Téléchargements: back to pending, so the
 * administrator can choose another source or refuse it. Kept as it is when something is already there (a
 * series' first episodes) or it is not under way.
 */
export function reopenRequest(request, now) {
  if (!["approved", "downloading"].includes(request.status) || (request.ready || 0) > 0) return request;
  return { ...request, status: "pending", progress: 0, problem: "", approvedBy: null, updatedAt: new Date(now).toISOString() };
}

/** The request refused by `admin`, with the reason its askers will read. Throws InputError. */
export function refuseRequest(request, admin, reason, now) {
  if (request.status !== "pending") throw new InputError("Seule une demande en attente peut être refusée.");
  const at = new Date(now).toISOString();
  return { ...request, status: "refused", reason: text(reason, REASON_MAX), refusedBy: who(admin, at), updatedAt: at };
}

/**
 * Whether every requested season of a series is already all on disk (Sonarr's seasonDetailsOf: { number,
 * episodeCount, episodeFileCount }). Then there is nothing to download: « Demander d'autres épisodes » on a
 * series one already has whole, for instance.
 */
export function allOnDisk(seasonInfo) {
  return Array.isArray(seasonInfo) && seasonInfo.length > 0
    && seasonInfo.every((s) => s.episodeCount > 0 && s.episodeFileCount >= s.episodeCount);
}

/** A pending request whose episodes are all there already: available now, nothing downloaded. Throws InputError. */
export function closeAsAvailable(request, admin, now) {
  if (request.status !== "pending") throw new InputError("Seule une demande en attente peut être close.");
  const at = new Date(now).toISOString();
  return { ...request, status: "available", progress: 100, availableAt: at, problem: "", approvedBy: who(admin, at), updatedAt: at };
}

/**
 * The administrator's settings, each one optional: { minFreeGb, quality: { movie, tv }, maxMovieGb, seedingDays }
 * (resolutions 720, 1080 or 2160; maxMovieGb and seedingDays 0 for no limit). Throws InputError.
 */
export function parseSettings(body) {
  const out = {};
  if (body?.minFreeGb !== undefined) {
    const minFreeGb = body.minFreeGb;
    if (!Number.isInteger(minFreeGb) || minFreeGb < 0 || minFreeGb > 100_000) throw new InputError("Indique un nombre de Go entre 0 et 100 000.");
    out.minFreeGb = minFreeGb;
  }
  if (body?.quality !== undefined) {
    const { movie, tv } = body.quality || {};
    if (!RESOLUTIONS.includes(movie) || !RESOLUTIONS.includes(tv)) throw new InputError("Choisis 720p, 1080p ou 4K.");
    out.quality = { movie, tv };
  }
  if (body?.maxMovieGb !== undefined) {
    const maxMovieGb = body.maxMovieGb;
    if (!Number.isInteger(maxMovieGb) || maxMovieGb < 0 || maxMovieGb > 1_000) throw new InputError("Indique une taille entre 0 et 1 000 Go.");
    out.maxMovieGb = maxMovieGb;
  }
  if (body?.seedingDays !== undefined) {
    if (!SEEDING_DAYS.includes(body.seedingDays)) throw new InputError("Choisis une durée de partage proposée.");
    out.seedingDays = body.seedingDays;
  }
  if (!Object.keys(out).length) throw new InputError("Rien à enregistrer.");
  return out;
}

// ---------- Follow-up: progress, availability, new episodes, news ----------

const EVENTS_MAX = 20;
const PROBLEM_MAX = 200;
const FOLLOWED = new Set(["approved", "downloading", "incomplete", "available"]);
// After « Valider », Radarr / Sonarr search for a while before anything shows in their queue.
const SEARCH_GRACE_MS = 30 * 60_000;
const REASKABLE = new Set(["incomplete", "available"]);

/** Whether a new ask for this title reopens this request (something missing, or a series wanting more). */
export const canReask = (request) => REASKABLE.has(request.status);

/**
 * The request asked again by `user` (seasons added for a series): back to pending, for the administrator to
 * choose sources again. Its history of new episodes is kept.
 */
export function reaskRequest(request, input, user, now) {
  return { ...joinRequest(request, input, user, now), status: "pending", progress: 0, problem: "", approvedBy: null, availableAt: null };
}

/** Whether the service still follows this request in Radarr / Sonarr (a series keeps getting episodes). */
export function isFollowed(request) {
  return Boolean(request.arr) && FOLLOWED.has(request.status) && (request.status !== "available" || request.kind === "tv");
}

/**
 * The request after a look at Radarr / Sonarr. `snap`: { ready, total, queued: [{ size, sizeleft, problem }] }:
 * files present and expected (a film: 1; a series: aired episodes of the seasons asked), downloads under way.
 * Once available it stays available; a series then records its new episodes as events.
 * Returns the same object when nothing changed.
 */
export function followRequest(request, snap, now) {
  const at = new Date(now).toISOString();
  const queued = snap.queued || [];
  const partial = queued.reduce((sum, q) => sum + (q.size > 0 ? Math.max(0, Math.min(1, (q.size - q.sizeleft) / q.size)) : 0), 0);
  const done = snap.total > 0 && snap.ready >= snap.total;
  const availableAt = request.availableAt || (done ? at : null);
  let status = request.status;
  let progress = request.progress || 0;
  const since = Date.parse(request.approvedBy?.at || request.updatedAt || at);
  const searching = Number.isFinite(since) && now - since < SEARCH_GRACE_MS;
  if (availableAt) { status = "available"; progress = 100; }
  else if (queued.length) {
    status = "downloading";
    progress = Math.min(99, Math.floor(((snap.ready + partial) / Math.max(1, snap.total)) * 100));
  } else if (snap.ready > 0 || !searching) {
    // Nothing downloads any more and something is missing: said as it is, not « en téléchargement » forever.
    status = "incomplete";
    progress = Math.min(99, Math.floor((snap.ready / Math.max(1, snap.total)) * 100));
  }
  const before = request.ready || 0;
  const added = request.availableAt && snap.ready > before ? snap.ready - before : 0;
  const events = added ? [...(request.events || []), { at, added }].slice(-EVENTS_MAX) : request.events || [];
  const problem = text(queued.find((q) => q.problem)?.problem || "", PROBLEM_MAX);
  const next = { ...request, status, progress, availableAt, ready: snap.ready, total: snap.total, problem, events };
  const was = { availableAt: null, ready: 0, total: 0, problem: "", ...request };
  const changed = added > 0 || ["status", "progress", "availableAt", "ready", "total", "problem"].some((k) => next[k] !== was[k]);
  return changed ? { ...next, updatedAt: at } : request;
}

/**
 * What is new for a user since `seenAt` (ISO, or "" for never): their titles that became available,
 * and the new episodes of their series. Newest first.
 */
export function newsFor(requests, userId, seenAt) {
  const after = (iso) => Boolean(iso) && (!seenAt || iso > seenAt);
  return requests
    .filter((r) => r.requesters.some((x) => x.userId === userId))
    .map((r) => {
      const base = { id: r.id, kind: r.kind, tmdbId: r.tmdbId, imdbId: r.imdbId, title: r.title, poster: r.poster };
      if (after(r.availableAt)) return { ...base, type: "available", at: r.availableAt };
      const recent = (r.events || []).filter((e) => after(e.at));
      if (!recent.length) return null;
      return { ...base, type: "episodes", count: recent.reduce((n, e) => n + e.added, 0), at: recent[recent.length - 1].at };
    })
    .filter(Boolean)
    .sort((a, b) => b.at.localeCompare(a.at));
}

/** The seasons a request covers among those of the series (season 0, the extras, left out). */
export function seasonsWanted(request, allSeasons) {
  const known = allSeasons.filter((n) => Number.isInteger(n) && n > 0);
  return request.seasons === "all" ? known : known.filter((n) => request.seasons?.includes(n));
}

const ARR_NAMES = { radarr: "Radarr", sonarr: "Sonarr" };
const REFUSAL_REASONS = [
  [/matching series and episodes/i, "Cette source ne correspond à aucun épisode de la série : c’est sans doute un film, une autre série ou une saison pas encore sortie. Choisis une autre source."],
  [/matching movie|unable to parse/i, "Cette source ne correspond pas à ce film. Choisis une autre source."],
];
const REFUSAL_DETAIL_MAX = 160;

/**
 * Why Radarr / Sonarr refused (the body of their error answer), in plain French. Their own log is out of reach from
 * Kino, so an unknown reason keeps their words, cut short.
 */
export function refusalMessage(service, body) {
  const name = ARR_NAMES[service] || service;
  let message = "";
  try { message = String(JSON.parse(body)?.message || ""); } catch { message = ""; }
  const known = REFUSAL_REASONS.find(([pattern]) => pattern.test(message));
  if (known) return known[1];
  if (!message) return `${name} a refusé l’opération.`;
  const detail = message.length > REFUSAL_DETAIL_MAX ? `${message.slice(0, REFUSAL_DETAIL_MAX)}…` : message;
  return `${name} a refusé l’opération (« ${detail} »).`;
}

/**
 * A series not out yet (Sonarr's series): the date of its first episode ("" when unknown), else null.
 * @param {{ status?: string, firstAired?: string } | null} series
 */
export function notAiredYet(series, now = Date.now()) {
  if (!series) return null;
  const first = Date.parse(series.firstAired || "");
  if (Number.isFinite(first)) return first > now ? series.firstAired : null;
  return series.status === "upcoming" ? "" : null;
}

const NOT_FILMS = [10763, 10764, 10767];
const ANIMATION = 16;   // TMDb genre, for films and series   // TMDb genres News, Reality, Talk: not for a film library

/**
 * The streaming platforms to browse: TMDb's provider ids (every offer of one platform), the country whose catalogue is
 * shown (France, or the United States for those that only exist there) and, when not a subscription, its offers. A fixed list: the page sends a key, never an id.
 */
export const PLATFORMS = [
  { key: "netflix", name: "Netflix", providers: [8], region: "FR" },
  { key: "prime", name: "Prime Video", providers: [119], region: "FR" },
  { key: "disney", name: "Disney+", providers: [337], region: "FR" },
  { key: "apple", name: "Apple TV+", providers: [350], region: "FR" },
  { key: "max", name: "Max", providers: [1899], region: "FR" },
  { key: "paramount", name: "Paramount+", providers: [531, 2303], region: "FR" },
  { key: "canal", name: "Canal+", providers: [381, 345], region: "FR" },
  { key: "crunchyroll", name: "Crunchyroll", providers: [283, 1968], region: "FR" },
  // ADN is on TMDb only as its Amazon channel (the same catalogue); Arte is free, not a subscription.
  { key: "adn", name: "ADN", providers: [2173], region: "FR" },
  { key: "arte", name: "Arte", providers: [234], region: "FR", offers: "free|ads|flatrate" },
  { key: "hulu", name: "Hulu", providers: [15], region: "US" },
  { key: "peacock", name: "Peacock", providers: [386], region: "US" },
];
/** The orders a platform's catalogue can be shown in. */
export const PLATFORM_SORTS = ["popular", "newest", "oldest", "rated"];

/** TMDb's parameters for one order: by date, the date of the film's release or of the series' first episode. */
function platformSort(sort, kind, now) {
  const order = sort || "popular";
  if (!PLATFORM_SORTS.includes(order)) throw new InputError("Ce tri n’existe pas.");
  const date = kind === "movie" ? "primary_release_date" : "first_air_date";
  if (order === "newest") return { sort_by: `${date}.desc`, [`${date}.lte`]: now.toISOString().slice(0, 10) };
  if (order === "oldest") return { sort_by: `${date}.asc`, [`${date}.gte`]: "1900-01-01" };
  if (order === "rated") return { sort_by: "vote_average.desc", "vote_count.gte": "200" };
  return {};
}

const POPULAR = { sort_by: "popularity.desc", include_adult: "false", without_genres: NOT_FILMS.join("|") };

/**
 * The TMDb route of one catalogue list (« Tendances », « Films populaires »… or a genre). Only these, so the page can
 * never make the service ask TMDb anything else. TMDb's own « popular » lists are worldwide (talk shows, local hits):
 * these ask for titles enough people rated. Throws InputError.
 * @param {{ list?: string, kind?: string, genre?: string, platform?: string, sort?: string }} query
 * @param {Date} [now] today, for « Plus récents » (nothing announced for later)
 */
export function discoverQuery({ list, kind, genre, platform, sort } = {}, now = new Date()) {
  switch (list) {
    case "trending": return { route: "/trending/all/week", params: {}, kind: null };
    case "movies": return { route: "/discover/movie", params: { ...POPULAR, "vote_count.gte": "300" }, kind: "movie" };
    case "series": return { route: "/trending/tv/week", params: {}, kind: "tv" };
    case "animefilms": return { route: "/discover/movie", params: { ...POPULAR, "vote_count.gte": "100",
      with_original_language: "ja", with_genres: String(ANIMATION) }, kind: "movie" };
    case "platform": {
      const where = PLATFORMS.find((p) => p.key === platform);
      if (!where || !KINDS.includes(kind)) throw new InputError("Cette plateforme n’existe pas.");
      const chosen = genre === undefined || genre === null || genre === "" ? "" : String(genre);
      if (chosen && !/^\d{1,6}$/.test(chosen)) throw new InputError("Ce genre n’existe pas.");
      return { route: `/discover/${kind}`, params: { ...POPULAR, "vote_count.gte": "10", watch_region: where.region,
        with_watch_providers: where.providers.join("|"), with_watch_monetization_types: where.offers || "flatrate",
        ...(chosen ? { with_genres: chosen } : {}), ...platformSort(sort, kind, now) }, kind };
    }
    case "anime": {
      // Japanese animated series, all of them or one genre among them (« Animés · Drame »).
      const extra = genre === undefined || genre === null || genre === "" ? "" : String(genre);
      if (extra && !/^\d{1,6}$/.test(extra)) throw new InputError("Ce genre n’existe pas.");
      return { route: "/discover/tv", params: { ...POPULAR, "vote_count.gte": "50", with_original_language: "ja",
        with_genres: extra && extra !== String(ANIMATION) ? `${ANIMATION},${extra}` : String(ANIMATION) }, kind: "tv" };
    }
    case "genre":
      if (!KINDS.includes(kind) || !/^\d{1,6}$/.test(String(genre || ""))) throw new InputError("Ce genre n’existe pas.");
      return { route: `/discover/${kind}`, params: { ...POPULAR, "vote_count.gte": "100", with_genres: String(genre) }, kind };
    default: throw new InputError("Cette liste n’existe pas.");
  }
}

/** The titles of a catalogue list, like the search's (toResult); `kind` fills in what TMDb leaves out. */
export function discoverResults(json, kind) {
  return (json?.results || [])
    .filter((item) => !(item.genre_ids || []).some((g) => NOT_FILMS.includes(g)))
    .map((item) => toResult(kind && !item.media_type ? { ...item, media_type: kind } : item)).filter(Boolean);
}

/** How far a catalogue row goes (20 titles a page): enough to browse, not the whole of TMDb. */
export const DISCOVER_MAX_PAGES = 15;

/** The page asked for (1 when none). Throws InputError. */
export function discoverPage(value) {
  if (value === undefined || value === null || value === "") return 1;
  const page = Number(value);
  if (!Number.isInteger(page) || page < 1 || page > DISCOVER_MAX_PAGES) throw new InputError("Cette page n’existe pas.");
  return page;
}

/** Whether TMDb has another page after `page`, within the limit. */
export function discoverHasMore(json, page) {
  return page < Math.min(Number(json?.total_pages) || 0, DISCOVER_MAX_PAGES);
}

/**
 * The platform tiles: key, name, logo (TMDb's, of the platform's first provider in its country) and how many films and
 * series its catalogue holds (null when TMDb did not say).
 * @param {typeof PLATFORMS} platforms
 * @param {Record<string, Array<{ provider_id: number, logo_path?: string }>>} providerLists TMDb's providers, per country
 * @param {Array<number | null>} counts in the order of `platforms`
 */
export function platformCards(platforms, providerLists, counts) {
  return platforms.map((p, i) => {
    const provider = (providerLists[p.region] || []).find((x) => x.provider_id === p.providers[0]);
    return { key: p.key, name: p.name, logo: image(provider?.logo_path, "w154"), count: Number.isFinite(counts[i]) ? counts[i] : null };
  });
}
