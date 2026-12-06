// Keys saved from Kino (Administration › Clés et services), shared by Kino's own services.
// A key saved in Kino wins over the same key in docker/.env; removing it there falls back to .env.
// The file is small JSON { "<id>": "<value>" }, written only by services/keys/server.mjs.
import { readFileSync, statSync } from "node:fs";

/** The keys Kino can manage, with the .env variable each one stands for. */
export const KEYS = Object.freeze({
  omdb: { env: "OMDB_API_KEY", label: "OMDb" },
  mdblist: { env: "MDBLIST_API_KEY", label: "MDBList" },
  tmdb: { env: "TMDB_API_KEY", label: "TMDb" },
  kino: { env: "KINO_API_KEY", label: "Kino" },
});

export const KEYS_FILE = process.env.KINO_KEYS_FILE || "/kino-keys/keys.json";

const KEY_PATTERN = /^[A-Za-z0-9._-]{8,1024}$/;

/** A key as services accept it: letters, digits, dot, dash, underscore; no spaces. */
export function validKey(value) {
  return typeof value === "string" && KEY_PATTERN.test(value);
}

/** The saved keys from the file's text: only known ids with valid values are kept. */
export function parseStored(text) {
  let raw;
  try {
    raw = JSON.parse(text);
  } catch {
    return {};
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  return Object.fromEntries(Object.keys(KEYS).filter((id) => validKey(raw[id])).map((id) => [id, raw[id]]));
}

/** The environment as services should see it: saved keys replace the .env ones. */
export function effectiveEnv(env, stored) {
  const out = { ...env };
  for (const [id, { env: name }] of Object.entries(KEYS)) {
    if (stored[id]) out[name] = stored[id];
  }
  return out;
}

/** Where a key comes from: "kino" (saved in Kino), "env" (docker/.env) or null (missing). */
export function keySource(env, stored, id) {
  if (stored[id]) return "kino";
  return env[KEYS[id].env] ? "env" : null;
}

/** A reader of the saved keys that rereads the file only when it changed. Missing file → {}. */
export function createReader(file = KEYS_FILE) {
  let seen = null;
  let cached = {};
  return function read() {
    let stamp;
    try {
      const s = statSync(file);
      stamp = `${s.mtimeMs}:${s.size}`;
    } catch {
      seen = null;
      cached = {};
      return cached;
    }
    if (stamp !== seen) {
      try {
        cached = parseStored(readFileSync(file, "utf8"));
        seen = stamp;
      } catch {
        cached = {};
      }
    }
    return cached;
  };
}
