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
    rejected: Boolean(release.rejected),
    rejections: (release.rejections || []).slice(0, 2).map(rejectionText),
    score: scoreOf(release, kind, prefs),
    why: [
      qualityText(release, resolution),
      audio,
      `${seeders} partageur${seeders > 1 ? "s" : ""}`,
      size ? sizeText(size) : "",
      kind === "tv" && release.fullSeason ? "saison complète" : "",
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
