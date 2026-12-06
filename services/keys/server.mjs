// Kino keys service: lets administrators save, test and create the keys of Kino's services from
// Administration › Clés et services, instead of editing docker/.env. Zero dependencies, Node 24.
// Keys are written to one small file read by kino-ratings and kino-requests; they are never sent back
// to the page, never logged.
//   GET  /health
//   GET  /keys                 (admin) where each key comes from, VPN and remote access status
//   PUT  /keys/:id {value}     (admin) save a key ("" goes back to docker/.env)
//   POST /keys/:id/test {value?} (admin) try a key (the one given, or the one in use)
//   POST /keys/kino/create     (admin) create the server key and save it
import { createServer } from "node:http";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { KEYS, KEYS_FILE, effectiveEnv, parseStored } from "./stored.mjs";
import { HttpError, CREATED_APP, keysView, parseKeyInput, testRequest, verdict, newestCreated, olderCreated } from "./lib.mjs";

const PORT = Number(process.env.KEYS_PORT) || 8091;
const KINO_URL = (process.env.KINO_URL || "http://kino:8096").replace(/\/+$/, "");
const HTTP_TIMEOUT_MS = 10_000;
const USER_CACHE_MS = 30_000;
const CACHE_MAX = 200;
const RATE = { windowMs: 60_000, max: 30 };
const BODY_MAX = 8_192;
const TOKEN = /^[A-Za-z0-9]{16,128}$/;

// ---------- Storage: one JSON file, written whole, one write at a time, readable by root only ----------

let writing = Promise.resolve();

async function readStored() {
  try {
    return parseStored(await readFile(KEYS_FILE, "utf8"));
  } catch (err) {
    if (err.code !== "ENOENT") console.error(`keys: unreadable ${KEYS_FILE} (${err.code || err.message})`);
    return {};
  }
}

function saveKey(id, value) {
  // A failed write (disk full…) must not block the next ones: start from a settled chain.
  writing = writing.catch(() => {}).then(async () => {
    const current = await readStored();
    const next = { ...current };
    if (value) next[id] = value; else delete next[id];
    const tmp = `${KEYS_FILE}.tmp`;
    await writeFile(tmp, JSON.stringify(next), { mode: 0o600 });
    await rename(tmp, KEYS_FILE);
  });
  return writing;
}

// ---------- Who is asking: only the server's administrators ----------

const users = new Map();   // token → { user, until }

async function admin(req) {
  const token = req.headers["x-kino-token"];
  if (typeof token !== "string" || !TOKEN.test(token)) throw new HttpError(401, "Connecte-toi à ton serveur Kino.");
  const cached = users.get(token);
  let user = cached && cached.until > Date.now() ? cached.user : null;
  if (!user) {
    // Unknown tokens are limited per address, so nobody can make the server check thousands of them.
    limitRate(`ip:${req.headers["x-real-ip"] || req.socket.remoteAddress}`);
    user = await askServer(token);
  }
  if (!user.admin) throw new HttpError(403, "Seuls les administrateurs règlent les clés.");
  limitRate(user.id);
  return { ...user, token };
}

async function askServer(token) {
  const res = await fetch(`${KINO_URL}/Users/Me`, {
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

const calls = new Map();   // userId → timestamps of the last minute

function limitRate(userId) {
  const now = Date.now();
  const recent = (calls.get(userId) || []).filter((t) => now - t < RATE.windowMs);
  if (recent.length >= RATE.max) throw new HttpError(429, "Trop de demandes d’un coup : attends une minute.");
  calls.set(userId, [...recent, now]);
}

// ---------- Actions ----------

async function testKey(id, given) {
  const key = given || effectiveEnv(process.env, await readStored())[KEYS[id].env];
  if (!key) return { ok: false, message: "Aucune clé à tester pour l’instant." };
  const { url, headers } = testRequest(id, key, KINO_URL);
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(HTTP_TIMEOUT_MS) }).catch(() => null);
  if (!res) return { ok: false, message: `${KEYS[id].label} ne répond pas : vérifie la connexion Internet du serveur, puis réessaie.` };
  const body = await res.json().catch(() => null);
  return verdict(id, res.status, body);
}

let creating = null;   // one creation at a time, so two clicks never keep each other's key

/** Creates a server key with the administrator's own session, then keeps it for Kino's services. */
function createServerKey(token) {
  if (!creating) creating = createOnce(token).finally(() => { creating = null; });
  return creating;
}

async function createOnce(token) {
  const auth = { Authorization: `MediaBrowser Token="${token}"` };
  const made = await fetch(`${KINO_URL}/Auth/Keys?app=${encodeURIComponent(CREATED_APP)}`, {
    method: "POST", headers: auth, signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
  }).catch(() => null);
  if (!made?.ok) throw new HttpError(502, "Le serveur Kino n’a pas pu créer la clé : réessaie dans un instant.");
  const list = await fetch(`${KINO_URL}/Auth/Keys`, { headers: auth, signal: AbortSignal.timeout(HTTP_TIMEOUT_MS) })
    .then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const key = newestCreated(list);
  if (!key) throw new HttpError(502, "La clé a été créée mais Kino ne la retrouve pas : réessaie.");
  await saveKey("kino", key);
  // The keys Kino created before are no longer used: remove them so they do not pile up.
  await Promise.all(olderCreated(list, key).map((old) => fetch(`${KINO_URL}/Auth/Keys/${encodeURIComponent(old)}`, {
    method: "DELETE", headers: auth, signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
  }).catch(() => null)));
  return { ok: true, message: "Clé du serveur créée et enregistrée." };
}

// ---------- HTTP ----------

async function readJson(req) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > BODY_MAX) throw new HttpError(413, "Demande trop longue.");
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8") || "null"); } catch { throw new HttpError(400, "Demande illisible."); }
}

async function route(req, url) {
  const parts = url.pathname.split("/").filter(Boolean);
  if (req.method === "GET" && url.pathname === "/health") return { up: true };
  if (parts[0] !== "keys") throw new HttpError(404, "Adresse inconnue.");
  const user = await admin(req);
  if (parts.length === 1 && req.method === "GET") return keysView(process.env, await readStored());
  const id = parts[1];
  if (!Object.hasOwn(KEYS, id)) throw new HttpError(404, "Clé inconnue.");
  if (parts.length === 2 && req.method === "PUT") {
    await saveKey(id, parseKeyInput(await readJson(req)));
    return keysView(process.env, await readStored());
  }
  if (parts[2] === "test" && parts.length === 3 && req.method === "POST") {
    const body = await readJson(req);
    return testKey(id, body?.value ? parseKeyInput(body) : "");
  }
  if (id === "kino" && parts[2] === "create" && parts.length === 3 && req.method === "POST") return createServerKey(user.token);
  throw new HttpError(404, "Adresse inconnue.");
}

function send(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(body));
}

const server = createServer(async (req, res) => {
  try {
    send(res, 200, { ok: true, data: await route(req, new URL(req.url, "http://keys")) });
  } catch (err) {
    if (err instanceof HttpError) return send(res, err.status, { ok: false, error: err.message });
    console.error(`keys: ${req.method} ${req.url?.split("?")[0]}: ${err.message}`);
    send(res, 500, { ok: false, error: "Le service des clés a rencontré un problème. Réessaie dans un instant." });
  }
});

await mkdir(path.dirname(KEYS_FILE), { recursive: true });
server.listen(PORT, () => console.log(`keys: listening on ${PORT}`));
