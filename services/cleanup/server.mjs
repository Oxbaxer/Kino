// Kino cleanup: every 15 minutes, removes what the server's video conversions left behind once nothing
// touched them for 2 hours (the server itself only clears them after a day). Zero dependencies, Node 24.
// Only plain files directly inside the conversions folder (the kino-cache volume's transcodes/) are
// ever removed; nothing is sent anywhere.
//   GET /health
//   GET /cleanup   (admin) what the folder holds now, and the last sweep that removed something
import { createServer } from "node:http";
import { readdir, stat, unlink } from "node:fs/promises";
import path from "node:path";
import { createAdminGate } from "../keys/auth.mjs";
import { HttpError } from "../keys/lib.mjs";
import { folderView, sizeFR, staleFiles } from "./lib.mjs";

const PORT = Number(process.env.CLEANUP_PORT) || 8093;
const KINO_URL = (process.env.KINO_URL || "http://kino:8096").replace(/\/+$/, "");
const DIR = process.env.CLEANUP_DIR || "/kino-cache/transcodes";
const rawIdle = Number(process.env.CLEANUP_IDLE_MINUTES);
const IDLE_MS = (Number.isFinite(rawIdle) && rawIdle >= 1 ? rawIdle : 120) * 60_000;
const EVERY_MS = 15 * 60_000;

const admin = createAdminGate({ kinoUrl: KINO_URL, refused: "Seuls les administrateurs voient les fichiers de lecture." });

async function listFiles() {
  let names;
  try {
    names = await readdir(DIR);
  } catch (err) {
    if (err.code !== "ENOENT") console.error(`cleanup: cannot read ${DIR} (${err.code || err.message})`);
    return [];
  }
  const files = await Promise.all(names.map(async (name) => {
    try {
      const s = await stat(path.join(DIR, name));
      return s.isFile() ? { name, mtimeMs: s.mtimeMs, size: s.size } : null;
    } catch {
      return null;   // removed meanwhile
    }
  }));
  return files.filter(Boolean);
}

let busy = false;
let lastSweep = null;   // { at, bytes, streams } of the last sweep that removed something (until a restart)

async function sweep() {
  if (busy) return;
  busy = true;
  try {
    const { names, bytes, streams } = staleFiles(await listFiles(), Date.now(), IDLE_MS);
    let removed = 0;
    for (const name of names) {
      try {
        await unlink(path.join(DIR, name));
        removed += 1;
      } catch (err) {
        if (err.code !== "ENOENT") console.error(`cleanup: could not remove ${name} (${err.code || err.message})`);
      }
    }
    if (removed) {
      lastSweep = { at: Date.now(), bytes, streams };
      console.log(`cleanup: ${streams} abandoned conversion(s), ${removed} file(s), ${sizeFR(bytes)} freed`);
    }
  } catch (err) {
    console.error(`cleanup: failed (${err.message})`);
  } finally {
    busy = false;
  }
}

async function route(req, url) {
  if (req.method === "GET" && url.pathname === "/health") return { up: true };
  if (req.method !== "GET" || url.pathname !== "/cleanup") throw new HttpError(404, "Adresse inconnue.");
  await admin(req);
  return folderView(await listFiles(), IDLE_MS, lastSweep);
}

function send(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(body));
}

const server = createServer(async (req, res) => {
  try {
    send(res, 200, { ok: true, data: await route(req, new URL(req.url, "http://cleanup")) });
  } catch (err) {
    if (err instanceof HttpError) return send(res, err.status, { ok: false, error: err.message });
    console.error(`cleanup: ${req.method} ${req.url?.split("?")[0]}: ${err.message}`);
    send(res, 500, { ok: false, error: "Le service de nettoyage a rencontré un problème. Réessaie dans un instant." });
  }
});

console.log(`cleanup: watching ${DIR}, conversions untouched for ${IDLE_MS / 60_000} min are removed`);
sweep();
setInterval(sweep, EVERY_MS);
server.listen(PORT, () => console.log(`cleanup: listening on ${PORT}`));
