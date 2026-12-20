// Kino requests: a title Radarr / Sonarr delivered must show in the server's library.
//
// The server watches its folders, and Radarr / Sonarr tell it about each import, yet it can miss a title
// (seen 2026-12-20: the first series filed in a category's empty folder, never watched). So once a request
// is available, Kino checks the server shows it and otherwise asks it to scan its libraries.
// Pure decisions here (tested in library.test.mjs); the calls to the server are in server.mjs.

export const SCAN_MS = 30 * 60_000;            // one library is not scanned again within 30 minutes
export const RECENT_MS = 2 * 24 * 3_600_000;   // only titles available in the last 2 days are checked
export const CHECK_MS = 2 * 60_000;            // how often the server's library is read when one is due

const trimSlash = (p) => String(p || "").replace(/\/+$/, "");

/** What the server shows: "movie:<tmdbId>" / "tv:<tmdbId>", and "imdb:<id>" / "tvdb:<id>" (an item may lack its TMDb id). */
export function ownedKeys(items) {
  const keys = new Set();
  for (const item of items || []) {
    const kind = item.Type === "Movie" ? "movie" : item.Type === "Series" ? "tv" : "";
    const tmdb = item.ProviderIds?.Tmdb;
    if (!kind) continue;
    if (tmdb) keys.add(`${kind}:${Number(tmdb)}`);
    if (item.ProviderIds?.Imdb) keys.add(`imdb:${item.ProviderIds.Imdb}`);
    if (item.ProviderIds?.Tvdb) keys.add(`tvdb:${Number(item.ProviderIds.Tvdb)}`);
  }
  return keys;
}

const shows = (owned, r) => owned.has(`${r.kind}:${Number(r.tmdbId)}`)
  || (r.imdbId && owned.has(`imdb:${r.imdbId}`)) || (r.tvdbId && owned.has(`tvdb:${Number(r.tvdbId)}`));

/** Recently available requests, which the server must show by now. */
export function recentlyAvailable(requests, now) {
  return requests.filter((r) => r.status === "available" && r.availableAt && now - Date.parse(r.availableAt) <= RECENT_MS);
}

/**
 * The libraries (ItemId of /Library/VirtualFolders) to scan: those holding the folder of a recently available
 * title the server does not show, unless scanned within SCAN_MS (`lastScan`: ItemId → ms). Each one once.
 */
export function scansDue(requests, owned, folders, rootOf, lastScan, now) {
  const due = new Set();
  for (const r of recentlyAvailable(requests, now)) {
    if (shows(owned, r)) continue;
    const root = trimSlash(rootOf(r));
    const library = folders.find((f) => (f.Locations || []).some((loc) => {
      const l = trimSlash(loc);
      return root === l || root.startsWith(`${l}/`);
    }));
    if (!library || now - (lastScan.get(library.ItemId) || 0) < SCAN_MS) continue;
    due.add(library.ItemId);
  }
  return [...due];
}
