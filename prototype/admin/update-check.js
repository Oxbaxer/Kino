// Kino administration: is a newer Kino out? Compares this copy's version.json with the one published on
// GitHub (read at most every 6 hours, nothing is sent), and lists what is new since this copy.
// version.json: { version: "YYYY.MM.DD[.N]", history: [{ version, items: ["French sentence", …] }] }, newest first.
// The pure part (isNewer, notesSince, state) works without a page, for the tests.
// API: window.KinoUpdate = { REPO, ZIP, isNewer, notesSince, state, load }.
(function (root) {
  'use strict';

  const REPO = 'https://github.com/Oxbaxer/Kino';
  const ZIP = `${REPO}/archive/refs/heads/main.zip`;
  const REMOTE = 'https://raw.githubusercontent.com/Oxbaxer/Kino/main/prototype/version.json';
  const CHECK_EVERY_MS = 6 * 3600000;
  const TIMEOUT_MS = 8000;
  const CACHE_KEY = 'kino-update-check';
  const VERSION = /^\d{4}\.\d{2}\.\d{2}(\.\d+)?$/;

  const parts = (v) => String(v).split('.').map(Number);

  /** Whether version `a` is newer than `b` ("2026.12.20" > "2026.12.06", "2026.12.06.2" > "2026.12.06"). */
  function isNewer(a, b) {
    if (!VERSION.test(String(a))) return false;
    if (!VERSION.test(String(b))) return true;
    const [x, y] = [parts(a), parts(b)];
    for (let i = 0; i < Math.max(x.length, y.length); i += 1) {
      const d = (x[i] || 0) - (y[i] || 0);
      if (d) return d > 0;
    }
    return false;
  }

  /** What the published history adds since `installed`, newest first: [{ version, items }]. */
  function notesSince(remote, installed) {
    const history = Array.isArray(remote?.history) ? remote.history : [];
    return history
      .filter((h) => h && isNewer(h.version, installed))
      .map((h) => ({ version: h.version, items: (Array.isArray(h.items) ? h.items : []).filter((t) => typeof t === 'string') }));
  }

  /** { kind: 'current' | 'behind' | 'unknown', installed, latest, notes }. */
  function state(local, remote) {
    const installed = VERSION.test(String(local?.version)) ? local.version : null;
    const latest = VERSION.test(String(remote?.version)) ? remote.version : null;
    if (!latest) return { kind: 'unknown', installed, latest: null, notes: [] };
    if (installed && !isNewer(latest, installed)) return { kind: 'current', installed, latest, notes: [] };
    return { kind: 'behind', installed, latest, notes: notesSince(remote, installed) };
  }

  async function getJson(url) {
    const res = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }

  function cached() {
    try {
      const c = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
      return c && Date.now() - c.at < CHECK_EVERY_MS ? c.remote : null;
    } catch {
      return null;
    }
  }

  /** This copy's version and the published one (from the 6-hour copy unless `force`). */
  async function load({ force = false } = {}) {
    const local = await getJson('version.json').catch(() => null);
    let remote = force ? null : cached();
    if (!remote) {
      remote = await getJson(REMOTE).catch(() => null);
      if (remote) {
        try { localStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), remote })); } catch { /* private mode: no copy kept */ }
      }
    }
    return state(local, remote);
  }

  root.KinoUpdate = { REPO, ZIP, isNewer, notesSince, state, load };
})(typeof window !== 'undefined' ? window : globalThis);
