// Kino cleanup: which leftover files of the server's video conversions to remove. Pure, tested by
// cleanup.test.mjs. Each conversion writes many pieces named after one 32-character id
// (<id>.m3u8, <id>0.mp4, <id>1.mp4…). The server removes them when the viewer stops, but when that
// message never arrives (device asleep, connection cut) they stay a whole day. Here a conversion is
// over once none of its files changed for a while: then all of them go together.

const STREAM_ID = /^([0-9a-f]{32})/;

/**
 * @param {{ name: string, mtimeMs: number, size: number }[]} files the folder's plain files
 * @param {number} now ms
 * @param {number} idleMs how long without any change before a conversion counts as abandoned
 * @returns {{ names: string[], bytes: number, streams: number }} what to remove
 */
export function staleFiles(files, now, idleMs) {
  const groups = new Map();   // id (or the file's own name) → { files, latest }
  for (const f of files) {
    const key = f.name.match(STREAM_ID)?.[1] ?? f.name;
    let group = groups.get(key);
    if (!group) {
      group = { files: [], latest: -Infinity };
      groups.set(key, group);
    }
    group.files.push(f);
    if (f.mtimeMs > group.latest) group.latest = f.mtimeMs;
  }
  const names = [];
  let bytes = 0;
  let streams = 0;
  for (const group of groups.values()) {
    if (now - group.latest <= idleMs) continue;
    streams += 1;
    for (const f of group.files) {
      names.push(f.name);
      bytes += f.size || 0;
    }
  }
  return { names, bytes, streams };
}

/**
 * What the folder holds right now, for Administration › État du serveur.
 * @param {{ name: string, mtimeMs: number, size: number }[]} files
 * @param {number} idleMs
 * @param {{ at: number, bytes: number, streams: number } | null} lastSweep the last sweep that removed something
 * @returns {{ bytes: number, files: number, streams: number, idleMinutes: number, lastSweep: object | null }}
 */
export function folderView(files, idleMs, lastSweep) {
  const ids = new Set(files.map((f) => f.name.match(STREAM_ID)?.[1] ?? f.name));
  return {
    bytes: files.reduce((sum, f) => sum + (f.size || 0), 0),
    files: files.length,
    streams: ids.size,
    idleMinutes: Math.round(idleMs / 60_000),
    lastSweep: lastSweep ? { ...lastSweep, at: new Date(lastSweep.at).toISOString() } : null,
  };
}

const GB = 1e9;
const MB = 1e6;

/** « 7,4 Go » / « 120 Mo », for the log. */
export function sizeFR(bytes) {
  return bytes >= GB ? `${(bytes / GB).toFixed(1).replace(".", ",")} Go` : `${Math.round(bytes / MB)} Mo`;
}
