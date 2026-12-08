// Kino: writes a download to the device, away from the page (downloads.js drives it).
// The film goes into the browser's private storage (Origin Private File System, folder "kino-downloads"),
// chunk by chunk as it arrives, so a film of several gigabytes never sits in memory.
// Messages in:  { type: 'start', id, url, file }   { type: 'cancel', id }
// Messages out: { type: 'progress', id, bytes }   { type: 'done', id, bytes }   { type: 'error', id, message }
'use strict';

const FOLDER = 'kino-downloads';
const PROGRESS_EVERY_MS = 500;
const SAFE_NAME = /^[\w.-]{1,120}$/;
const jobs = new Map(); // id -> AbortController

async function folder() {
  const root = await navigator.storage.getDirectory();
  return root.getDirectoryHandle(FOLDER, { create: true });
}

function failure(err, res) {
  if (res && res.status === 401) return 'Le serveur a refusé le téléchargement : reconnecte-toi.';
  if (res && res.status === 403) return 'Ce compte n’a pas le droit de télécharger ce titre.';
  if (res && !res.ok) return `Le serveur a répondu par une erreur (${res.status}).`;
  if (err && err.name === 'QuotaExceededError') return 'Plus assez de place sur cet appareil.';
  return 'La connexion au serveur a été perdue pendant le téléchargement.';
}

async function download({ id, url, file }) {
  if (!SAFE_NAME.test(file)) throw new Error('bad file name');
  const controller = new AbortController();
  jobs.set(id, controller);
  let dir = null;
  let access = null;
  let res = null;
  let bytes = 0;
  try {
    dir = await folder();
    const handle = await dir.getFileHandle(file, { create: true });
    access = await handle.createSyncAccessHandle();
    access.truncate(0);
    res = await fetch(url, { signal: controller.signal, cache: 'no-store' });
    if (!res.ok || !res.body) throw new Error('http');
    const reader = res.body.getReader();
    let last = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      access.write(value, { at: bytes });
      bytes += value.byteLength;
      const now = Date.now();
      if (now - last > PROGRESS_EVERY_MS) { last = now; postMessage({ type: 'progress', id, bytes }); }
    }
    access.flush();
    access.close();
    access = null;
    postMessage({ type: 'done', id, bytes });
  } catch (err) {
    if (access) { try { access.close(); } catch { /* already closed */ } access = null; }
    if (dir) await dir.removeEntry(file).catch(() => {});
    if (controller.signal.aborted) { postMessage({ type: 'cancelled', id }); return; }
    postMessage({ type: 'error', id, message: failure(err, res) });
  } finally {
    jobs.delete(id);
  }
}

self.addEventListener('message', (event) => {
  const msg = event.data || {};
  if (msg.type === 'start') {
    download(msg).catch(() => postMessage({ type: 'error', id: msg.id, message: 'Cet appareil ne peut pas enregistrer de film (stockage indisponible).' }));
  }
  if (msg.type === 'cancel') jobs.get(msg.id)?.abort();
});
