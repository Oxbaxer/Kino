// Kino: the dot on the Administration button (and on « État du serveur » in its menu) when the server's health
// checks (health.js) find something the owner has not seen yet. Administrators only, server mode only. The
// checks run in the background at most every 30 minutes, while the page is visible; opening « État du serveur »
// marks everything seen (per server and user, in this browser), so a known warning does not stay lit.
// API: window.KinoHealthAlert = { paint, acknowledge, label, refresh }.
(function () {
  'use strict';

  const { t, n } = window.KinoI18n;
  const H = window.KinoHealthChecks;
  const SEEN_KEY = 'kino-health-seen';
  const EVERY_MS = 30 * 60000;
  const TICK_MS = 60000;
  const FIRST_DELAY_MS = 5000;

  let checks = null;     // the last results, for this owner
  let owner = '';
  let lastRun = 0;
  let running = null;
  let scheduled = false;  // the first run after sign-in is on its way

  const session = () => window.KinoServer?.current?.();
  const ownerKey = () => { const s = session(); return s ? `${s.url}|${s.userId}` : ''; };
  const isAdminHere = () => Boolean(window.KinoStore?.isServer?.() && session()?.isAdmin && !window.KinoStore?.state?.offline);

  function readSeen() {
    try {
      const all = JSON.parse(localStorage.getItem(SEEN_KEY) || '{}');
      return Array.isArray(all?.[ownerKey()]) ? all[ownerKey()] : [];
    } catch {
      return [];
    }
  }

  function writeSeen(keys) {
    try {
      const all = JSON.parse(localStorage.getItem(SEEN_KEY) || '{}');
      localStorage.setItem(SEEN_KEY, JSON.stringify({ ...(all && typeof all === 'object' ? all : {}), [ownerKey()]: keys }));
    } catch { /* private mode: the dot simply comes back next time */ }
  }

  function current() {
    if (!H || !checks || owner !== ownerKey() || !isAdminHere()) return { level: null, count: 0 };
    return H.alertOf(checks, readSeen());
  }

  /** The Administration button's spoken name: pending requests (requests.js), then the health news. */
  function label(pending = Number(document.querySelector('[data-pending-count]:not([hidden])')?.textContent) || 0) {
    const { count } = current();
    const parts = [
      pending ? n(pending, '{n} demande en attente', '{n} demandes en attente') : '',
      count ? n(count, '{n} point à regarder sur le serveur', '{n} points à regarder sur le serveur') : '',
    ].filter(Boolean);
    return parts.length ? t('Administration : {parts}', { parts: parts.join(', ') }) : t('Administration');
  }

  function dot(el, level) {
    if (!el) return;
    let mark = el.querySelector('.nav-alert');
    if (!level) { mark?.remove(); return; }
    if (!mark) {
      mark = document.createElement('span');
      mark.setAttribute('aria-hidden', 'true');
      el.append(mark);
    }
    mark.className = `nav-alert nav-alert--${level}`;
  }

  /** Draws the dots from the last results (no network). Called by every page (ui.js). */
  function paint() {
    const { level } = current();
    const button = document.querySelector('a.icon-btn[href="#/admin"]');
    dot(button, level);
    if (button) button.setAttribute('aria-label', label());
    dot(document.querySelector('.adm-nav-link[href="#/admin/health"]'), level);
    if (!checks && !scheduled && isAdminHere()) {
      scheduled = true;
      setTimeout(() => { scheduled = false; if (!checks) refresh().catch(() => {}); }, FIRST_DELAY_MS);
    }
  }

  /** Runs every check again (at most one run at a time). */
  async function refresh() {
    if (!isAdminHere() || !window.KinoHealth || running) return running;
    running = (async () => {
      const key = ownerKey();
      const result = await window.KinoHealth.run(window.KinoAdmin.api);
      if (key === ownerKey()) { checks = result; owner = key; lastRun = Date.now(); }
    })().finally(() => { running = null; paint(); });
    return running;
  }

  /** « État du serveur » was opened: what it shows is seen. */
  function acknowledge(list) {
    checks = list;
    owner = ownerKey();
    lastRun = Date.now();
    writeSeen(H.seenKeys(list));
    paint();
  }

  setInterval(() => {
    if (!document.hidden && isAdminHere() && Date.now() - lastRun > EVERY_MS) refresh().catch(() => {});
  }, TICK_MS);

  if (H) window.KinoHealthAlert = { paint, acknowledge, label, refresh };
})();
