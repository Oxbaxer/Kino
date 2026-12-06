// Pure helpers of the keys service (server.mjs): what the admin page shows, how each key is tested
// against its own service, and reading what the page sends. Keys are never returned to the page.
import { KEYS, keySource, validKey } from "./stored.mjs";

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

/** The name Kino gives the server key it creates by itself (Administration › Clés API). */
export const CREATED_APP = "Kino services";

const TEST_TITLE = "tt0111161";
const TMDB = "https://api.themoviedb.org/3";

/** What the admin page shows: where each key comes from, and the .env-only settings, never a value. */
export function keysView(env, stored) {
  return {
    keys: Object.entries(KEYS).map(([id, { label, env: name }]) => ({ id, label, env: name, source: keySource(env, stored, id) })),
    vpn: { set: env.KINO_VPN_SET === "yes" },
    remote: { name: String(env.KINO_DUCKDNS_NAME || ""), set: env.KINO_DUCKDNS_SET === "yes" },
  };
}

/** The value sent by the page: "" removes the key saved in Kino, anything else must look like a key. */
export function parseKeyInput(body) {
  const value = typeof body?.value === "string" ? body.value.trim() : null;
  if (value === null) throw new HttpError(400, "Demande illisible.");
  if (value !== "" && !validKey(value)) throw new HttpError(400, "Cette clé ne ressemble pas à une clé : vérifie qu’elle est complète, sans espace.");
  return value;
}

/** The one request that tells whether a key works, against fixed addresses only. */
export function testRequest(id, key, kinoUrl) {
  const k = encodeURIComponent(key);
  if (id === "omdb") return { url: `https://www.omdbapi.com/?i=${TEST_TITLE}&apikey=${k}`, headers: {} };
  if (id === "mdblist") return { url: `https://api.mdblist.com/imdb/movie/${TEST_TITLE}/?apikey=${k}`, headers: {} };
  if (id === "tmdb") {
    return key.startsWith("eyJ")
      ? { url: `${TMDB}/configuration`, headers: { Authorization: `Bearer ${key}` } }
      : { url: `${TMDB}/configuration?api_key=${k}`, headers: {} };
  }
  if (id === "kino") return { url: `${kinoUrl}/System/Info`, headers: { Authorization: `MediaBrowser Token="${key}"` } };
  throw new HttpError(404, "Clé inconnue.");
}

/** The French verdict of a test from the service's answer. */
export function verdict(id, status, body) {
  const name = KEYS[id].label;
  const error = String(body?.Error ?? body?.error ?? body?.status_message ?? "");
  // OMDb answers 401 both for a wrong key and for a spent quota: the quota is checked first.
  if (status === 429 || /limit (reached|exceeded)/i.test(error)) return { ok: true, message: `La clé ${name} est bonne ; son quota du jour est atteint, la suite reprend demain.` };
  if (status === 401 || status === 403 || /invalid api key/i.test(error)) return { ok: false, message: `${name} refuse cette clé : vérifie-la.` };
  if (status >= 200 && status < 300 && !(id === "omdb" && body?.Response === "False")) return { ok: true, message: `La clé ${name} fonctionne.` };
  return { ok: false, message: `${name} a répondu de façon inattendue (${status}) : réessaie dans un instant.` };
}

/** The key Kino just created on the server: the newest one carrying its name. */
export function newestCreated(list) {
  const items = Array.isArray(list?.Items) ? list.Items : [];
  const mine = items.filter((i) => i?.AppName === CREATED_APP && typeof i.AccessToken === "string");
  mine.sort((a, b) => String(b.DateCreated ?? "").localeCompare(String(a.DateCreated ?? "")));
  return mine[0]?.AccessToken ?? null;
}

/** The keys Kino created earlier than `keep`, to remove (keys named otherwise are never touched). */
export function olderCreated(list, keep) {
  const items = Array.isArray(list?.Items) ? list.Items : [];
  return items.filter((i) => i?.AppName === CREATED_APP && typeof i.AccessToken === "string" && i.AccessToken !== keep)
    .map((i) => i.AccessToken);
}
