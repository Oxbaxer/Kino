// Who is asking, for Kino's administrator-only services (kino-keys, kino-backup): the request carries the
// user's server session (header X-Kino-Token), the Kino server says who that is. Unknown tokens are limited
// per address, so nobody can make the server check thousands of them; known users are cached 30 s.
import { HttpError } from "./lib.mjs";

const HTTP_TIMEOUT_MS = 10_000;
const USER_CACHE_MS = 30_000;
const CACHE_MAX = 200;
const RATE = { windowMs: 60_000, max: 30 };
const TOKEN = /^[A-Za-z0-9]{16,128}$/;

/**
 * At most `max` calls per key (an address) in `windowMs`: throws HttpError 429 beyond. The map stays small.
 * @returns {(key: string) => void}
 */
export function createRateLimit({ windowMs, max, message = "Trop de demandes d’un coup : attends une minute." }) {
  const calls = new Map();
  return function limit(key) {
    const now = Date.now();
    const recent = (calls.get(key) || []).filter((t) => now - t < windowMs);
    if (recent.length >= max) throw new HttpError(429, message);
    if (calls.size >= CACHE_MAX * 2) {
      for (const [k, times] of calls) if (!times.some((t) => now - t < windowMs)) calls.delete(k);
      if (calls.size >= CACHE_MAX * 2) calls.clear();
    }
    calls.set(key, [...recent, now]);
  };
}

/**
 * @param {{ kinoUrl: string, refused: string }} options refused: the French sentence for non-administrators
 * @returns {(req: import("node:http").IncomingMessage) => Promise<{ id: string, admin: boolean, token: string }>}
 */
export function createAdminGate({ kinoUrl, refused }) {
  const users = new Map();   // token → { user, until }
  const calls = new Map();   // key → timestamps of the last minute

  function limitRate(key) {
    const now = Date.now();
    const recent = (calls.get(key) || []).filter((t) => now - t < RATE.windowMs);
    if (recent.length >= RATE.max) throw new HttpError(429, "Trop de demandes d’un coup : attends une minute.");
    if (calls.size >= CACHE_MAX * 2) {
      for (const [k, times] of calls) {
        if (!times.some((t) => now - t < RATE.windowMs)) calls.delete(k);
      }
      if (calls.size >= CACHE_MAX * 2) calls.clear();
    }
    calls.set(key, [...recent, now]);
  }

  async function askServer(token) {
    const res = await fetch(`${kinoUrl}/Users/Me`, {
      headers: { Authorization: `MediaBrowser Token="${token}"` },
      signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
    }).catch(() => null);
    if (!res) throw new HttpError(503, "Le serveur Kino ne répond pas.");
    if (res.status === 401) throw new HttpError(401, "Ta session a expiré : reconnecte-toi.");
    if (!res.ok) throw new HttpError(503, "Le serveur Kino ne répond pas.");
    const me = await res.json();
    const user = { id: String(me.Id), admin: Boolean(me.Policy?.IsAdministrator) };
    if (users.size >= CACHE_MAX) users.clear();
    users.set(token, { user, until: Date.now() + USER_CACHE_MS });
    return user;
  }

  return async function admin(req) {
    const token = req.headers["x-kino-token"];
    if (typeof token !== "string" || !TOKEN.test(token)) throw new HttpError(401, "Connecte-toi à ton serveur Kino.");
    const cached = users.get(token);
    let user = cached && cached.until > Date.now() ? cached.user : null;
    if (!user) {
      limitRate(`ip:${req.headers["x-real-ip"] || req.socket.remoteAddress}`);
      user = await askServer(token);
    }
    if (!user.admin) throw new HttpError(403, refused);
    limitRate(user.id);
    return { ...user, token };
  };
}
