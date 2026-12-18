// Kino prototype: talks to the requests service (services/requests, reached at /requests-api/).
// Search outside the library (TMDb), « Demander le téléchargement », the user's requests.
// Every call carries the user's server token; the service asks the server who that is.
// The administrator's side: sources, approval, refusal, settings, and the count of pending requests.
// API: window.KinoRequests = { available, search, title, discover, genres, platforms, list, ask, cancel, importWishes, migrateWishes,
//   statusOf, inLibrary, mineFor, forget, sources, approve, refuse, settings, saveSettings, pendingCount,
//   paintAdminBadge, news, markNewsSeen, paintNewsBadge, paintBadges, setCategory, categories, createCategory,
//   updateCategory, deleteCategory, orderCategories, indexers, downloads }.
//   indexers = { list, catalog, form, add, test, setEnabled, remove }: the download sources (Prowlarr).
//   downloads = { list, pause, resume, remove }: the downloads under way and shared (qBittorrent).
(function () {
  'use strict';

  const S = window.KinoStore;
  const { t, n } = window.KinoI18n;
  const BASE = '/requests-api';
  const HEALTH_MS = 60_000;
  const PENDING_MS = 60_000;
  const NEWS_MS = 30_000;
  const BADGES_MS = 60_000;      // the menu numbers are read again every minute

  /** French labels of a request's state, for the Souhaits page and the title page. */
  const STATUS = {
    pending: { label: t('En attente'), hint: t('L’administrateur doit la valider.') },
    approved: { label: t('Validée'), hint: t('Le téléchargement va commencer.') },
    downloading: { label: t('En téléchargement'), hint: '' },
    incomplete: { label: t('Incomplète'), hint: t('Plus rien ne se télécharge et il manque quelque chose : tu peux la redemander.') },
    available: { label: t('Disponible'), hint: t('Il est dans ta bibliothèque.') },
    refused: { label: t('Refusée'), hint: '' },
  };

  let health = null;   // { at, ok }
  let mine = null;     // { owner, items } : the user's requests, once loaded
  let pending = null;  // { at, count } : requests waiting for the administrator
  let fresh = null;    // { owner, at, items } : what arrived for the user (« Nouveau »)

  const owner = () => (S.isServer() ? window.KinoServer.current().userId : '');

  async function call(method, path, body) {
    const session = window.KinoServer.current();
    if (!session?.token) throw new Error(t('Connecte-toi à ton serveur Kino.'));
    let res;
    try {
      res = await fetch(`${BASE}${path}`, {
        method,
        headers: { 'X-Kino-Token': session.token, ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch {
      throw new Error(t('Le service des demandes ne répond pas.'));
    }
    const json = await res.json().catch(() => null);
    if (!json) throw new Error(res.status === 502 ? t('Les demandes ne sont pas activées sur ce serveur.') : t('Le service des demandes ne répond pas.'));
    // The service answers in French: a sentence the dictionary knows is shown in the interface's language.
    if (!json.ok) throw new Error(json.error ? t(json.error) : t('La demande a échoué.'));
    return json.data;
  }

  /** Whether requests and search outside the library work here (a server with the service and a TMDb key). */
  async function available() {
    if (!S.isServer()) return false;
    if (health && Date.now() - health.at < HEALTH_MS) return health.ok;
    const ok = await fetch(`${BASE}/health`).then((r) => r.json()).then((j) => Boolean(j?.ok && j.data.tmdb)).catch(() => false);
    health = { at: Date.now(), ok };
    return ok;
  }

  const search = (q) => call('GET', `/search?q=${encodeURIComponent(q)}`);
  const title = (kind, tmdbId) => call('GET', `/titles/${encodeURIComponent(kind)}/${encodeURIComponent(tmdbId)}`);
  /** One page of a catalogue list (« Explorer »): { list, kind?, genre?, page? } → { results, more }. */
  const discover = ({ list, kind = '', genre = '', platform = '', sort = '', page = 1 }) =>
    call('GET', `/discover?${new URLSearchParams({ list, kind, genre: String(genre), platform, sort, page: String(page) })}`);
  let genreList = null;
  /** The genres of films and series, asked once per visit. */
  const genres = () => (genreList ||= call('GET', '/discover/genres').catch((err) => { genreList = null; throw err; }));
  let platformList = null;
  /** The streaming platforms to browse [{ key, name }], asked once per visit. */
  const platforms = () => (platformList ||= call('GET', '/discover/platforms').catch((err) => { platformList = null; throw err; }));

  /** The user's requests (all of them for an administrator with `all`), newest first. */
  async function list({ all = false } = {}) {
    const items = await call('GET', `/requests${all ? '?all=1' : ''}`);
    if (!all) mine = { owner: owner(), items };
    return items;
  }

  /** « Demander le téléchargement ». Resolves { request, created }. */
  async function ask(kind, tmdbId, seasons) {
    const out = await call('POST', '/requests', { kind, tmdbId, seasons });
    if (mine?.owner === owner()) mine = { ...mine, items: [out.request, ...mine.items.filter((r) => r.id !== out.request.id)] };
    return out;
  }

  async function cancel(id) {
    const out = await call('DELETE', `/requests/${encodeURIComponent(id)}`);
    if (mine?.owner === owner()) mine = { ...mine, items: mine.items.filter((r) => r.id !== id) };
    return out;
  }

  const importWishes = (wishes) => call('POST', '/requests/import', { wishes });

  /**
   * The old « Se procurer » list becomes requests, once: every wish is sent to the service, then
   * taken out of the old list. Resolves { created, notFound } or null when there was nothing to bring.
   */
  async function migrateWishes() {
    const W = window.KinoWishlist;
    if (!W || !S.isServer()) return null;
    const wishes = await W.load();
    if (!wishes.length) return null;
    const out = await importWishes(wishes.map((w) => ({
      title: w.title, year: w.year || undefined, imdbId: (w.filmId && S.filmById[w.filmId]?.imdbId) || undefined,
    })));
    for (const w of wishes) await W.remove(w.id);
    return out;
  }

  const statusOf = (request) => STATUS[request.status] || { label: request.status, hint: '' };

  /** The title of the library matching a TMDb result (same TMDb id, else same IMDb id), or null. */
  function inLibrary(result) {
    return S.owned().find((f) => (f.tmdbId && Number(f.tmdbId) === result.tmdbId && (S.kindOf(f) === 'serie') === (result.kind === 'tv'))
      || (result.imdbId && f.imdbId === result.imdbId)) || null;
  }

  /** The user's request for this title, from the last list() or ask(); null when unknown. */
  function mineFor(kind, tmdbId) {
    return mine?.owner === owner() ? mine.items.find((r) => r.kind === kind && r.tmdbId === tmdbId) || null : null;
  }

  // ---------- Administrator ----------

  const isAdmin = () => S.isServer() && Boolean(window.KinoServer.current()?.isAdmin);
  const path = (id, what) => `/requests/${encodeURIComponent(id)}/${what}`;

  /**
   * Ranked sources of a film, or of one season of a series: { seasons, seasonInfo, season, sources, allOnDisk,
   * indexerWarning, rateLimited }. A series already all on disk is not searched (allOnDisk) unless `force`.
   */
  function sources(id, season, { refresh = false, force = false } = {}) {
    const qs = new URLSearchParams();
    if (Number.isInteger(season)) qs.set('season', String(season));
    if (refresh) qs.set('refresh', '1');
    if (force) qs.set('force', '1');
    const suffix = qs.toString();
    return call('GET', path(id, 'sources') + (suffix ? `?${suffix}` : ''));
  }

  /** Multi-season / Intégrale packs from Prowlarr for a series: { packs }. */
  const packs = (id, { refresh = false } = {}) => call('GET', path(id, 'packs') + (refresh ? '?refresh=1' : ''));

  async function approve(id, picks, seasons, selectedPacks) {
    const body = { picks };
    if (Array.isArray(seasons)) body.seasons = seasons;
    if (Array.isArray(selectedPacks) && selectedPacks.length) body.packs = selectedPacks;
    const out = await call('POST', path(id, 'approve'), body);
    pending = null;
    return out;
  }

  async function refuse(id, reason) {
    const out = await call('POST', path(id, 'refuse'), { reason });
    pending = null;
    return out;
  }

  /** A series already all on disk: the request becomes available, nothing is downloaded. */
  async function close(id) {
    const out = await call('POST', path(id, 'close'));
    pending = null;
    return out;
  }

  const setCategory = (id, category) => call('PUT', path(id, 'category'), { category });

  // Categories (Administration › Catégories): { categories: [{ id, name, builtIn, kinds, rules, roots }], genres }
  const categories = () => call('GET', '/categories');
  const createCategory = (body) => call('POST', '/categories', body);
  const updateCategory = (id, body) => call('PUT', `/categories/${encodeURIComponent(id)}`, body);
  const deleteCategory = (id) => call('DELETE', `/categories/${encodeURIComponent(id)}`);
  const orderCategories = (ids) => call('PUT', '/categories/order', { ids });

  /** The download sources (Prowlarr's indexers), for Administration › Sources de téléchargement. */
  const indexers = Object.freeze({
    list: () => call('GET', '/indexers'),
    catalog: () => call('GET', '/indexers/catalog'),
    form: (definition) => call('GET', `/indexers/catalog/${encodeURIComponent(definition)}`),
    add: (definition, values) => call('POST', '/indexers', { definition, values }),
    test: (id) => call('POST', `/indexers/${encodeURIComponent(id)}/test`),
    setEnabled: (id, enabled) => call('PUT', `/indexers/${encodeURIComponent(id)}`, { enabled }),
    remove: (id) => call('DELETE', `/indexers/${encodeURIComponent(id)}`),
  });

  /** The downloads under way and the finished ones still shared, for Administration › Téléchargements. */
  const downloads = Object.freeze({
    list: () => call('GET', '/downloads'),
    pause: (id) => call('POST', `/downloads/${encodeURIComponent(id)}/pause`),
    resume: (id) => call('POST', `/downloads/${encodeURIComponent(id)}/resume`),
    top: (id) => call('POST', `/downloads/${encodeURIComponent(id)}/top`),
    reannounce: (id) => call('POST', `/downloads/${encodeURIComponent(id)}/reannounce`),
    remove: (id) => call('DELETE', `/downloads/${encodeURIComponent(id)}`),
    pauseAll: () => call('POST', '/downloads/pause-all'),
    resumeAll: () => call('POST', '/downloads/resume-all'),
    clearShared: () => call('POST', '/downloads/clear-shared'),
    toggleSpeedMode: () => call('POST', '/downloads/speed-mode'),
  });

  const settings = () => call('GET', '/settings');
  const saveSettings = (values) => call('PUT', '/settings', values);

  /** How many requests wait for the administrator (0 for anyone else, or when the service is off). */
  async function pendingCount({ fresh = false } = {}) {
    if (!isAdmin() || !(await available())) return 0;
    if (!fresh && pending && Date.now() - pending.at < PENDING_MS) return pending.count;
    const all = await call('GET', '/requests?all=1').catch(() => []);
    pending = { at: Date.now(), count: all.filter((r) => r.status === 'pending').length };
    return pending.count;
  }

  /** The same number beside « Demandes » in the administration's menu, so it is clear where it comes from. */
  function paintAdminMenu(count) {
    const link = document.querySelector('.adm-nav-link[href="#/admin/requests"]');
    if (!link) return;
    let badge = link.querySelector('.adm-nav-count');
    if (!count) { badge?.remove(); link.removeAttribute('aria-label'); return; }
    if (!badge) {
      badge = document.createElement('span');
      badge.className = 'nav-count adm-nav-count';
      badge.setAttribute('aria-hidden', 'true');
      link.append(badge);
    }
    badge.textContent = count > 99 ? '99+' : String(count);
    link.setAttribute('aria-label', t('Demandes : {count} en attente', { count }));
  }

  /** The number on the Administration button of the top bar, and beside « Demandes » in its menu. */
  async function paintAdminBadge(options) {
    const count = await pendingCount(options);
    paintAdminMenu(count);
    // The spoken name also tells the server's health news (admin/health-alert.js) when that file is there.
    paintCount('[data-pending-count]', count, (waiting) => window.KinoHealthAlert?.label(waiting)
      ?? (waiting ? n(waiting, 'Administration : {n} demande en attente', 'Administration : {n} demandes en attente') : t('Administration')));
  }

  // ---------- What arrived (« Nouveau ») ----------

  /** The user's titles that became available and new episodes of their series, since they last looked. */
  async function news({ fresh: again = false } = {}) {
    if (!S.isServer() || !(await available())) return [];
    if (!again && fresh?.owner === owner() && Date.now() - fresh.at < NEWS_MS) return fresh.items;
    const items = await call('GET', '/news');
    fresh = { owner: owner(), at: Date.now(), items };
    return items;
  }

  async function markNewsSeen() {
    await call('POST', '/news/seen');
    fresh = { owner: owner(), at: Date.now(), items: [] };
    paintNewsBadge();
  }

  function paintCount(selector, count, label) {
    const badge = document.querySelector(selector);
    if (!badge) return;
    badge.textContent = count > 99 ? '99+' : String(count);
    badge.hidden = !count;
    const link = badge.closest('a');
    if (link) link.setAttribute('aria-label', label(count));
  }

  /** The number on « Souhaits »: what arrived since the user last looked. */
  async function paintNewsBadge(options) {
    const count = (await news(options).catch(() => [])).length;
    paintCount('[data-news-count]', count, (arrived) => (arrived ? n(arrived, 'Souhaits : {n} nouveauté', 'Souhaits : {n} nouveautés') : t('Souhaits')));
  }

  function paintBadges(options) {
    return Promise.all([paintAdminBadge(options), paintNewsBadge(options)]);
  }

  setInterval(() => { if (S.isServer() && !document.hidden) paintBadges({ fresh: true }).catch(() => {}); }, BADGES_MS);

  /** Forgets what was loaded (sign out). */
  function forget() { mine = null; health = null; pending = null; fresh = null; }

  window.KinoRequests = {
    available, search, title, discover, genres, platforms, list, ask, cancel, importWishes, migrateWishes, statusOf, inLibrary, mineFor, forget,
    sources, packs, approve, refuse, close, settings, saveSettings, pendingCount, paintAdminBadge, news, markNewsSeen, paintNewsBadge, paintBadges,
    setCategory, categories, createCategory, updateCategory, deleteCategory, orderCategories, indexers, downloads,
  };
})();
