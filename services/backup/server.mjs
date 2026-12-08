// Kino automatic backups: asks the Kino server for a backup every day, week or month, at night, and removes
// its own oldest ones so only the newest few stay (backups made by hand are never touched). Settings come
// from Administration › Sauvegarde. Zero dependencies, Node 24.
//   GET /health
//   GET /backup        (admin) settings, next and last backup, whether the server key is there
//   PUT /backup {enabled, every, keep} (admin)
// Needs the server key (KINO_API_KEY in .env, or created in Administration › Clés et services).
// The server's backups folder is reached through the kino-config volume, mounted at /kino-config, only to
// delete the automatic backups that are no longer kept.
import { createServer, request } from "node:http";
import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { createReader, effectiveEnv } from "../keys/stored.mjs";
import { createAdminGate } from "../keys/auth.mjs";
import { HttpError } from "../keys/lib.mjs";
import { adoptable, backupView, failureMessage, isDue, localFile, parseSettings, settingsOf, toPrune } from "./lib.mjs";

const PORT = Number(process.env.BACKUP_PORT) || 8092;
const KINO_URL = (process.env.KINO_URL || "http://kino:8096").replace(/\/+$/, "");
const STATE_FILE = path.join(process.env.BACKUP_DIR || "/data", "backup.json");
const MOUNT_ROOT = process.env.KINO_CONFIG_MOUNT || "/kino-config";
const CHECK_EVERY_MS = 10 * 60_000;
const CREATE_TIMEOUT_MS = 60 * 60_000;   // a big library can take a while: the server answers only at the end
const HTTP_TIMEOUT_MS = 30_000;
const BODY_MAX = 4_096;

const readKeys = createReader();
const serverKey = () => effectiveEnv(process.env, readKeys()).KINO_API_KEY || "";
const admin = createAdminGate({ kinoUrl: KINO_URL, refused: "Seuls les administrateurs règlent les sauvegardes." });

// ---------- State: one JSON file, written whole, one write at a time ----------

let state = {};
let writing = Promise.resolve();

async function load() {
  let text = null;
  try {
    text = await readFile(STATE_FILE, "utf8");
    const raw = JSON.parse(text);
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("not an object");
    state = raw;
  } catch (err) {
    state = {};
    if (text !== null || err.code !== "ENOENT") {
      // Kept aside for a look; the owner is told the settings went back to the start.
      console.error(`backup: unreadable ${STATE_FILE} (${err.code || err.message}), kept as backup.json.bad`);
      await rename(STATE_FILE, `${STATE_FILE}.bad`).catch(() => {});
      state = { warning: "Les réglages de la sauvegarde automatique étaient illisibles : ils sont revenus à zéro. Vérifie-les et enregistre." };
      await save({ ...state, made: [] }).catch(() => {});
    }
  }
  state = { ...state, made: Array.isArray(state.made) ? state.made.filter((m) => m && typeof m.name === "string") : [] };
  if (settingsOf(state.settings).enabled && !state.lastSuccess && !state.enabledAt) {
    await save({ ...state, enabledAt: new Date().toISOString() }).catch(() => {});
  }
}

function save(next) {
  const data = JSON.stringify(next);
  writing = writing.catch(() => {}).then(async () => {
    const tmp = `${STATE_FILE}.tmp`;
    await writeFile(tmp, data, { mode: 0o600 });
    await rename(tmp, STATE_FILE);
    state = next;
  });
  return writing;
}

// ---------- The backup ----------

let running = false;

const auth = (key) => ({ Authorization: `MediaBrowser Token="${key}"` });

/**
 * POST with node:http, not fetch: the server sends nothing until the backup is written, and fetch gives up
 * after five minutes without headers. Resolves { status, body } or null when the server did not answer.
 */
function postJson(url, headers, body, timeoutMs) {
  return new Promise((resolve) => {
    const data = JSON.stringify(body);
    const req = request(url, { method: "POST", headers: { ...headers, "Content-Type": "application/json", "Content-Length": Buffer.byteLength(data) } }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => {
        let json = null;
        try { json = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { /* no body */ }
        resolve({ status: res.statusCode, body: json });
      });
      res.on("error", () => resolve(null));
    });
    req.setTimeout(timeoutMs, () => req.destroy());
    req.on("error", () => resolve(null));
    req.end(data);
  });
}

async function createBackup(key) {
  const res = await postJson(`${KINO_URL}/Backup/Create`, auth(key), { Database: true, Subtitles: true, Metadata: false, Trickplay: false }, CREATE_TIMEOUT_MS);
  if (!res) throw new Error(failureMessage(null));
  if (res.status < 200 || res.status >= 300) throw new Error(failureMessage(res.status));
  if (typeof res.body?.Path !== "string") throw new Error("Le serveur n’a pas dit où il a rangé la sauvegarde.");
  return { name: path.posix.basename(res.body.Path), path: res.body.Path, at: new Date().toISOString() };
}

const FIND_SLACK_MS = 5_000;

/** The backups the server made since `since` that are not tracked yet (see adoptable in lib.mjs). */
async function findMissed(key, since) {
  const list = await fetch(`${KINO_URL}/Backup`, { headers: auth(key), signal: AbortSignal.timeout(HTTP_TIMEOUT_MS) })
    .then((r) => (r.ok ? r.json() : null)).catch(() => null);
  return adoptable(list, state.made, Math.max(0, since - FIND_SLACK_MS));
}

/** Removes the automatic backups past `keep`; the ones it cannot remove stay listed for next time. */
async function prune(made, keep) {
  const gone = new Set();
  let stuck = false;
  for (const old of toPrune(made, keep)) {
    const file = localFile(old.path, { mountRoot: MOUNT_ROOT });
    if (!file) {
      // Not in the server's usual backups folder: never delete it, and say old ones will pile up.
      console.error(`backup: cannot remove ${old.name}, unexpected place ${old.path}`);
      stuck = true;
      gone.add(old.name);
      continue;
    }
    try {
      await unlink(file);
      gone.add(old.name);
    } catch (err) {
      if (err.code === "ENOENT") gone.add(old.name);
      else {
        console.error(`backup: could not remove ${old.name} (${err.code || err.message})`);
        stuck = true;
      }
    }
  }
  return { kept: made.filter((m) => !gone.has(m.name)), stuck };
}

const STUCK = "Kino n’arrive pas à effacer les anciennes sauvegardes automatiques : elles s’accumulent. Supprime-les toi-même de temps en temps, ou vérifie l’installation (dossier docker).";

async function run() {
  if (running) return;
  running = true;
  const attempt = new Date().toISOString();
  const key = serverKey();
  try {
    if (!key) throw new Error("La clé du serveur manque : crée-la dans « Clés et services ».");
    // Written first, so a restart of this service in the middle does not start a second backup (recover()).
    await save({ ...state, lastAttempt: attempt, pending: true });
    let made;
    try {
      made = [...state.made, await createBackup(key)];
    } catch (err) {
      // The answer may be lost while the server did make it: count it rather than make another one.
      const missed = await findMissed(key, Date.parse(attempt));
      if (!missed.length) throw err;
      made = [...state.made, ...missed];
    }
    await finish(made, attempt);
  } catch (err) {
    await save({ ...state, lastAttempt: attempt, lastError: err.message, pending: false }).catch(() => {});
    console.error(`backup: failed (${err.message})`);
  } finally {
    running = false;
  }
}

async function finish(made, attempt) {
  const { kept, stuck } = await prune(made, settingsOf(state.settings).keep);
  await save({ ...state, lastAttempt: attempt, lastSuccess: made[made.length - 1].at, lastError: null, pending: false, made: kept, warning: stuck ? STUCK : null });
  console.log(`backup: made ${made[made.length - 1].name}, ${made.length - kept.length} old one(s) removed`);
}

/** At start: a backup interrupted by a restart of this service is counted if the server made it. */
async function recover() {
  if (!state.pending) return;
  const key = serverKey();
  const missed = key ? await findMissed(key, Date.parse(state.lastAttempt) || 0) : [];
  if (missed.length) return finish([...state.made, ...missed], state.lastAttempt);
  return save({ ...state, pending: false, lastError: "La sauvegarde a été interrompue (redémarrage de Kino ?)." });
}

function tick() {
  if (!running && isDue(settingsOf(state.settings), state, Date.now())) run();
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

const view = () => backupView(settingsOf(state.settings), state, Date.now(), { keyReady: Boolean(serverKey()) });

async function route(req, url) {
  if (req.method === "GET" && url.pathname === "/health") return { up: true };
  if (url.pathname !== "/backup") throw new HttpError(404, "Adresse inconnue.");
  await admin(req);
  if (req.method === "GET") return view();
  if (req.method === "PUT") {
    const prev = settingsOf(state.settings);
    const settings = parseSettings(await readJson(req), prev);
    const enabledAt = !settings.enabled ? null : (!prev.enabled ? new Date().toISOString() : (state.enabledAt || new Date().toISOString()));
    // Saving the settings answers the « réglages illisibles » warning; a cleanup problem stays until it is solved.
    await save({ ...state, settings, enabledAt, warning: state.warning === STUCK ? STUCK : null });
    return view();
  }
  throw new HttpError(404, "Adresse inconnue.");
}

function send(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(body));
}

const server = createServer(async (req, res) => {
  try {
    send(res, 200, { ok: true, data: await route(req, new URL(req.url, "http://backup")) });
  } catch (err) {
    if (err instanceof HttpError) return send(res, err.status, { ok: false, error: err.message });
    console.error(`backup: ${req.method} ${req.url?.split("?")[0]}: ${err.message}`);
    send(res, 500, { ok: false, error: "Le service de sauvegarde a rencontré un problème. Réessaie dans un instant." });
  }
});

await mkdir(path.dirname(STATE_FILE), { recursive: true });
await load();
await recover().catch((err) => console.error(`backup: recovery failed (${err.message})`));
setInterval(tick, CHECK_EVERY_MS);
// A missed backup (computer off at night) runs a minute after start.
setTimeout(tick, Number(process.env.BACKUP_FIRST_CHECK_MS) || 60_000);
server.listen(PORT, () => console.log(`backup: listening on ${PORT}`));
