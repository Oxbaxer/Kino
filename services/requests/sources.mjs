// Ranks the releases Radarr / Sonarr find (GET /api/v3/release) the way Kino prefers them
// (docs/design/requests-contract.md, Preferences): the wanted quality (1080p unless the administrator chose
// otherwise), French audio (MULTI or VF) first, enough seeders, a sensible size. Pure: read by server.mjs,
// arr.mjs and sources.test.mjs. No I/O here.

const GB = 1e9;
const MULTI = /\bMULTI(?:[._ -]?(?:VFF|VFQ|VF2|VFI|TRUEFRENCH|FRENCH))?\b/i;
const FRENCH = /\b(?:TRUEFRENCH|VFF|VFQ|VFI|VF2|VF|FRENCH)\b/i;
const SUBBED = /\bVOSTFR\b/i;
const BAD_SOURCE = /^(?:CAM|TELESYNC|TELECINE|WORKPRINT|REGIONAL|DVDSCR)/i;
// Points for each resolution, by the quality the administrator wants (Administration › Demandes).
const RESOLUTION_SCORE = {
  720: { 720: 40, 1080: 25, 2160: 0 },
  1080: { 1080: 40, 720: 20, 2160: 15 },
  2160: { 2160: 40, 1080: 30, 720: 10 },
};
export const DEFAULT_PREFS = Object.freeze({ resolution: 1080, maxGb: 40 });
const SCORE = {
  audio: { MULTI: 35, VF: 30, VOSTFR: 5, VO: 0 },
  noSeeders: -50,
  seedersMax: 25,
  badSource: -60,
  rejected: -10,
  tooSmall: -20,
  tooBig: -15,
  seasonPack: 10,
};
const MOVIE_MIN = 0.7 * GB;

/** MULTI (French and original), VF (French only), VOSTFR (original, French subtitles) or VO. */
export function audioOf(release) {
  const title = String(release.title || "");
  const languages = (release.languages || []).map((l) => String(l?.name || "").toLowerCase());
  if (MULTI.test(title) || (languages.includes("french") && languages.length > 1)) return "MULTI";
  if (FRENCH.test(title) || languages.includes("french")) return "VF";
  if (SUBBED.test(title)) return "VOSTFR";
  return "VO";
}

/** 2160, 1080, 720, 480 or 0 when unknown. */
export function resolutionOf(release) {
  const fromQuality = Number(release.quality?.quality?.resolution);
  if (fromQuality > 0) return fromQuality;
  const match = /\b(2160|1080|720|480)p\b/i.exec(String(release.title || ""));
  return match ? Number(match[1]) : /\b4K\b/i.test(String(release.title || "")) ? 2160 : 0;
}

const sizeText = (bytes) => `${(bytes / GB).toLocaleString("fr-FR", { maximumFractionDigits: bytes < 10 * GB ? 1 : 0 })} Go`;
function qualityText(release, r) {
  if (r) return r === 2160 ? "4K" : `${r}p`;
  const name = String(release.quality?.quality?.name || "");
  return name && name !== "Unknown" ? name : "Qualité inconnue";
}

/** Radarr's and Sonarr's most frequent reasons, in French; others are kept as they are. */
function rejectionText(reason) {
  const text = String(reason?.reason ?? reason).slice(0, 200);
  if (/Language .* is wanted, but found/i.test(text)) return "langue différente de celle du profil Radarr / Sonarr";
  if (/is not wanted in profile/i.test(text)) return "qualité hors du profil Radarr / Sonarr";
  return text;
}

/**
 * The score of one release: higher is better.
 * @param {{ resolution: 720|1080|2160, maxGb: number }} prefs maxGb: a film above it loses points (0: no limit)
 */
export function scoreOf(release, kind, prefs = DEFAULT_PREFS) {
  const resolution = resolutionOf(release);
  const seeders = Math.max(0, Number(release.seeders) || 0);
  const size = Number(release.size) || 0;
  const points = RESOLUTION_SCORE[prefs.resolution] || RESOLUTION_SCORE[DEFAULT_PREFS.resolution];
  let score = (points[resolution] || 0) + SCORE.audio[audioOf(release)];
  score += seeders === 0 ? SCORE.noSeeders : Math.min(SCORE.seedersMax, 8 * Math.log10(seeders + 1));
  if (BAD_SOURCE.test(String(release.quality?.quality?.name || ""))) score += SCORE.badSource;
  if (release.rejected) score += SCORE.rejected;
  if (kind === "movie" && size && size < MOVIE_MIN) score += SCORE.tooSmall;
  if (kind === "movie" && prefs.maxGb > 0 && size > prefs.maxGb * GB) score += SCORE.tooBig;
  if (kind === "tv" && release.fullSeason) score += SCORE.seasonPack;
  return Math.round(score * 10) / 10;
}

/** One release as the administrator sees it, with a short French « why ». */
export function toSource(release, kind, prefs = DEFAULT_PREFS) {
  const resolution = resolutionOf(release);
  const audio = audioOf(release);
  const seeders = Math.max(0, Number(release.seeders) || 0);
  const size = Number(release.size) || 0;
  const episodes = Array.isArray(release.episodeNumbers)
    ? release.episodeNumbers.filter((n) => Number.isInteger(n) && n >= 0)
    : [];
  const scopeLabel = kind !== "tv" ? ""
    : release.fullSeason ? "saison complète"
      : episodes.length === 1 ? `épisode ${episodes[0]}`
        : episodes.length > 1 ? `épisodes ${episodes[0]}–${episodes[episodes.length - 1]}` : "";
  return {
    guid: String(release.guid),
    indexerId: Number(release.indexerId) || 0,
    indexer: String(release.indexer || ""),
    title: String(release.title || "").slice(0, 300),
    size,
    seeders,
    resolution,
    audio,
    season: Number.isInteger(release.seasonNumber) ? release.seasonNumber : null,
    fullSeason: Boolean(release.fullSeason),
    episodes,
    rejected: Boolean(release.rejected),
    rejections: (release.rejections || []).slice(0, 2).map(rejectionText),
    score: scoreOf(release, kind, prefs),
    why: [
      qualityText(release, resolution),
      audio,
      `${seeders} partageur${seeders > 1 ? "s" : ""}`,
      size ? sizeText(size) : "",
      scopeLabel,
    ].filter(Boolean).join(" · "),
  };
}

/** Torrent releases only (Kino has no Usenet client), best first. */
export function rankSources(releases, kind, prefs = DEFAULT_PREFS) {
  return (Array.isArray(releases) ? releases : [])
    .filter((r) => r && r.guid && (r.protocol === undefined || r.protocol === "torrent"))
    .map((r) => toSource(r, kind, prefs))
    .sort((a, b) => b.score - a.score || b.seeders - a.seeders);
}

/** Whether `need` bytes fit and still leave the minimum free space. */
export function enoughSpace(freeBytes, needBytes, minFreeGb) {
  return freeBytes - needBytes >= minFreeGb * GB;
}

const KINO_4K = "Kino 4K ou 1080p";
// A whole Blu-ray disc or raw capture: not a file the server plays as it is.
const UNPLAYABLE = /br-?disk|raw-?hd/i;
const nameOfItem = (item) => String(item?.name || item?.quality?.name || "");
const resolutionOfItem = (item) => Number(item?.quality?.resolution ?? item?.items?.[0]?.quality?.resolution) || 0;

/**
 * The quality profile of Radarr / Sonarr for the wanted resolution: their own « HD-720p » or « HD-1080p »,
 * or, for 4K, Kino's own profile (4K, or 1080p when there is no 4K) to create from their « Ultra-HD ».
 * @returns {{ id: number } | { create: object } | null}
 */
export function profilePlan(profiles, resolution) {
  const list = Array.isArray(profiles) ? profiles : [];
  const byName = (re) => list.find((p) => re.test(String(p.name || "")));
  if (resolution === 2160) {
    const mine = list.find((p) => p.name === KINO_4K);
    if (mine) return { id: mine.id };
    const base = byName(/ultra/i);
    if (base) {
      const items = base.items.map((i) => {
        const allowed = [1080, 2160].includes(resolutionOfItem(i)) && !UNPLAYABLE.test(nameOfItem(i));
        return { ...i, allowed, items: (i.items || []).map((x) => ({ ...x, allowed })) };
      });
      const { id: _drop, ...rest } = base;
      return { create: { ...rest, name: KINO_4K, upgradeAllowed: false, items } };
    }
  }
  const wanted = resolution === 720 ? byName(/^HD-720p$/i) : byName(/^HD-1080p$/i);
  const chosen = wanted || byName(/1080p/i) || list[0];
  return chosen ? { id: chosen.id } : null;
}

/**
 * Turns Prowlarr /indexerstatus entries and Radarr / Sonarr /health warnings into a plain French
 * warning when an indexer is temporarily paused (usually after too many rapid searches / HTTP 429).
 */
export function indexerWarningOf(statuses, health = [], now = Date.now()) {
  const active = (Array.isArray(statuses) ? statuses : [])
    .map((s) => Date.parse(s?.disabledTill || ""))
    .filter((ms) => Number.isFinite(ms) && ms > now);
  if (active.length) {
    const maxMs = Math.max(...active);
    const mins = Math.max(1, Math.ceil((maxMs - now) / 60_000));
    const wait = mins >= 60 ? `${Math.floor(mins / 60)} h ${mins % 60 ? `${mins % 60} min` : ""}`.trim() : `${mins} min`;
    return `Ton site de téléchargement a été mis temporairement en pause (trop de recherches rapprochées, encore ~${wait}). Clique sur « Réessayer » pour le réactiver et relancer la recherche.`;
  }
  const pausedInArr = (Array.isArray(health) ? health : [])
    .some((h) => /Indexer.*StatusCheck/i.test(String(h?.source || "")));
  if (pausedInArr) {
    return "Ton site de téléchargement est temporairement en pause dans Radarr / Sonarr suite à trop de recherches rapprochées. Clique sur « Réessayer » pour le réactiver et relancer la recherche.";
  }
  return null;
}

const SEASON_RANGE = /\bS(\d{1,2})[._\s]*(?:[-–]|to|[àa])[._\s]*S?(\d{1,2})\b/i;
const WORD_RANGE = /\b(?:saisons?|seasons?)[._\s]+(\d{1,2})[._\s]*(?:[-–]|to|[àa])[._\s]*(\d{1,2})\b/i;
const SINGLE_SEASON_TOKEN = /\b(?:S(\d{1,2})(?!E\d)|(?:saison|season)[._\s]+(\d{1,2}))\b/gi;
const EPISODE_MARKER = /\bS\d{1,2}E\d{1,3}\b/i;
const INTEGRALE = /\b(?:int[eé]grale?|complete[._\s-]+series|full[._\s-]+series|s[eé]rie[._\s-]+compl[eè]te)\b/i;

function seasonRange(start, end) {
  const a = Number(start);
  const b = Number(end);
  if (!Number.isInteger(a) || !Number.isInteger(b) || a < 1 || b <= a || b - a > 80) return null;
  const out = [];
  for (let n = a; n <= b; n += 1) out.push(n);
  return out;
}

/**
 * Parses a release title to detect multi-season packs (e.g. « S01-S05 », « Saisons 1 à 5 »,
 * « S01.S02.S03 », or « Intégrale »). Single-season or single-episode releases return null.
 */
export function parsePackSeasons(title, knownSeasons = []) {
  const text = String(title || "");
  if (!text) return null;
  const known = [...new Set((knownSeasons || []).filter((n) => Number.isInteger(n) && n >= 1))].sort((a, b) => a - b);
  const isComplete = (list) => known.length >= 2 && known.every((n) => list.includes(n));

  const rangeHit = SEASON_RANGE.exec(text) || WORD_RANGE.exec(text);
  if (rangeHit) {
    const seasons = seasonRange(rangeHit[1], rangeHit[2]);
    if (seasons) return { seasons, exact: true, complete: isComplete(seasons) };
  }

  // Multiple distinct season markers like « S01.S02.S03 » (without episode numbers).
  if (!EPISODE_MARKER.test(text)) {
    const found = new Set();
    for (const m of text.matchAll(SINGLE_SEASON_TOKEN)) {
      const n = Number(m[1] || m[2]);
      if (Number.isInteger(n) && n >= 1 && n <= 99) found.add(n);
    }
    if (found.size >= 2) {
      const seasons = [...found].sort((a, b) => a - b);
      return { seasons, exact: true, complete: isComplete(seasons) };
    }
    if (found.size === 1) return null;   // « S01 COMPLETE » or « Saison 2 INTEGRALE » is a single-season pack
  } else {
    return null;
  }

  if (INTEGRALE.test(text) && known.length >= 2) {
    return { seasons: known, exact: false, complete: true };
  }
  return null;
}

const normTokens = (s) => String(s || "")
  .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
  .toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().split(/\s+/).filter((t) => t.length >= 2);

function matchesSeriesTitle(releaseTitle, seriesTitle) {
  const wanted = normTokens(seriesTitle);
  if (!wanted.length) return true;
  const hay = new Set(normTokens(releaseTitle));
  const hits = wanted.filter((t) => hay.has(t)).length;
  return hits >= Math.max(1, Math.ceil(wanted.length * 0.75));
}

function formatRangeLabel(seasons, exact) {
  if (!exact) return "Intégrale (saisons à vérifier)";
  const contiguous = seasons.every((n, i) => i === 0 || n === seasons[i - 1] + 1);
  if (contiguous) return `S${seasons[0]}–S${seasons[seasons.length - 1]}`;
  return seasons.map((n) => `S${n}`).join(", ");
}

/**
 * Filters and ranks Prowlarr search hits to surface only multi-season packs matching the series
 * and covering at least 2 requested seasons. Returned objects keep `downloadUrl` / `magnetUrl`
 * so the server can cache and grab them (strip URLs before sending to the browser).
 */
export function rankMultiSeasonPacks(releases, { seriesTitle = "", requestedSeasons = [], missingSeasons = [], prefs = DEFAULT_PREFS } = {}) {
  const reqSet = new Set(requestedSeasons);
  const missSet = new Set(missingSeasons.length ? missingSeasons : requestedSeasons);
  const out = [];
  for (const r of (Array.isArray(releases) ? releases : [])) {
    if (!r || !r.guid || (r.protocol !== undefined && r.protocol !== "torrent")) continue;
    const seeders = Math.max(0, Number(r.seeders) || 0);
    if (seeders <= 0) continue;
    if (!r.downloadUrl && !r.magnetUrl) continue;
    if (!matchesSeriesTitle(r.title, seriesTitle)) continue;
    const parsed = parsePackSeasons(r.title, requestedSeasons);
    if (!parsed) continue;
    const covered = reqSet.size ? parsed.seasons.filter((n) => reqSet.has(n)) : parsed.seasons;
    if (covered.length < 2) continue;
    const coveredMissing = covered.filter((n) => missSet.has(n));
    if (!coveredMissing.length) continue;

    const resolution = resolutionOf(r);
    const audio = audioOf(r);
    const size = Number(r.size) || 0;
    const rangeLabel = formatRangeLabel(covered, parsed.exact);
    const baseScore = scoreOf({ ...r, fullSeason: true }, "tv", prefs);
    const score = Math.round((baseScore + Math.min(25, coveredMissing.length * 2) + (parsed.exact ? 4 : 0)) * 10) / 10;
    out.push({
      guid: String(r.guid),
      indexerId: Number(r.indexerId) || 0,
      indexer: String(r.indexer || ""),
      title: String(r.title || "").slice(0, 300),
      size,
      seeders,
      resolution,
      audio,
      seasons: covered,
      rangeLabel,
      exact: parsed.exact,
      complete: parsed.complete,
      score,
      downloadUrl: r.downloadUrl ? String(r.downloadUrl) : "",
      magnetUrl: r.magnetUrl ? String(r.magnetUrl) : "",
      why: [
        qualityText(r, resolution),
        audio,
        `${seeders} partageur${seeders > 1 ? "s" : ""}`,
        size ? sizeText(size) : "",
        parsed.exact ? `Pack ${rangeLabel} (${covered.length} saisons)` : rangeLabel,
      ].filter(Boolean).join(" · "),
    });
  }
  return out.sort((a, b) => b.score - a.score || b.seeders - a.seeders);
}
