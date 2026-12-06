// Kino cleanup: every 15 minutes, removes what the server's video conversions left behind once nothing
// touched them for 2 hours (the server itself only clears them after a day). Zero dependencies, Node 24.
// Only plain files directly inside the conversions folder (the kino-cache volume's transcodes/) are
// ever removed; nothing is sent anywhere.
import { readdir, stat, unlink } from "node:fs/promises";
import path from "node:path";
import { sizeFR, staleFiles } from "./lib.mjs";

const DIR = process.env.CLEANUP_DIR || "/kino-cache/transcodes";
const IDLE_MS = (Number(process.env.CLEANUP_IDLE_MINUTES) || 120) * 60_000;
const EVERY_MS = 15 * 60_000;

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
    if (removed) console.log(`cleanup: ${streams} abandoned conversion(s), ${removed} file(s), ${sizeFR(bytes)} freed`);
  } catch (err) {
    console.error(`cleanup: failed (${err.message})`);
  } finally {
    busy = false;
  }
}

console.log(`cleanup: watching ${DIR}, conversions untouched for ${IDLE_MS / 60_000} min are removed`);
sweep();
setInterval(sweep, EVERY_MS);
