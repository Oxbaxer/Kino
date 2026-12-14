// Kino prototype: the old « Se procurer » list (titles to buy). Kept only so that requests.js can bring
// it into the requests once (migrateWishes): the « buy » notion is gone, only requests remain.
// Server: stored per user in the server's display preferences (id "kino-wishlist", client "kino"),
// one custom preference per wish ("kino.wish.<id>" -> JSON), so it follows the user on every device.
// Demo: stored in this browser, per demo profile.
(function () {
  'use strict';

  const S = window.KinoStore;
  const { t } = window.KinoI18n;

  const PREFS_PATH = (userId) => `/DisplayPreferences/kino-wishlist?userId=${encodeURIComponent(userId)}&client=kino`;
  const KEY_PREFIX = 'kino.wish.';
  const DEMO_KEY = 'kino-wishlist';
  const FORMATS = ['4K', 'BD', 'DVD'];
  const FORMAT_RANK = { DVD: 1, BD: 2, '4K': 3 };
  const MAX_TITLE = 200;
  const MAX_NOTE = 300;
  const MAX_ITEMS = 500;

  let cache = null;   // { owner, items }
  let pending = null; // the load in flight, shared by callers

  const owner = () => `${S.isServer() ? 'server' : 'demo'}:${S.profile()?.id || ''}`;
  const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  const cleanText = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

  /** A valid wish, or null. Every field read from storage is checked: it may have been edited elsewhere. */
  function cleanWish(raw) {
    if (!isObject(raw)) return null;
    const title = cleanText(raw.title, MAX_TITLE);
    const id = typeof raw.id === 'string' && /^[\w-]{1,64}$/.test(raw.id) ? raw.id : '';
    if (!title || !id) return null;
    const year = Number.isInteger(raw.year) && raw.year >= 1880 && raw.year <= 2100 ? raw.year : null;
    const format = FORMATS.includes(raw.format) ? raw.format : '';
    const filmId = typeof raw.filmId === 'string' && /^[\w-]{1,64}$/.test(raw.filmId) ? raw.filmId : '';
    const addedAt = typeof raw.addedAt === 'string' && !Number.isNaN(Date.parse(raw.addedAt)) ? raw.addedAt : '';
    return { id, title, year, format, note: cleanText(raw.note, MAX_NOTE), filmId, addedAt };
  }

  const newest = (a, b) => (b.addedAt || '').localeCompare(a.addedAt || '');

  // ---------- Storage ----------

  async function readPrefs() {
    return window.KinoServer.api(PREFS_PATH(window.KinoServer.current().userId));
  }

  /** Writes the preferences back. Every other key (the server's own settings) is sent back unchanged. */
  async function writePrefs(prefs, customPrefs) {
    await window.KinoServer.api(PREFS_PATH(window.KinoServer.current().userId), {
      method: 'POST', body: { ...prefs, CustomPrefs: customPrefs },
    });
  }

  function wishesOf(customPrefs) {
    return Object.entries(isObject(customPrefs) ? customPrefs : {})
      .filter(([key]) => key.startsWith(KEY_PREFIX))
      .map(([, value]) => { try { return cleanWish(JSON.parse(value)); } catch { return null; } })
      .filter(Boolean);
  }

  function readDemo() {
    try {
      const all = JSON.parse(localStorage.getItem(DEMO_KEY) || '{}');
      const mine = isObject(all) ? all[S.profile()?.id || ''] : null;
      return Array.isArray(mine) ? mine.map(cleanWish).filter(Boolean) : [];
    } catch { return []; }
  }

  function writeDemo(items) {
    let all = {};
    try { const saved = JSON.parse(localStorage.getItem(DEMO_KEY) || '{}'); if (isObject(saved)) all = saved; } catch { /* start again */ }
    try { localStorage.setItem(DEMO_KEY, JSON.stringify({ ...all, [S.profile()?.id || '']: items })); } catch { /* storage full or blocked: kept for this visit */ }
  }

  async function fetchItems() {
    if (!S.isServer()) return readDemo();
    return wishesOf((await readPrefs()).CustomPrefs);
  }

  /** The list, newest first; loaded once per user and session. Rejects when the server cannot be read. */
  function load() {
    const who = owner();
    if (cache && cache.owner === who) return Promise.resolve(cache.items);
    if (pending && pending.owner === who) return pending.promise;
    const promise = fetchItems()
      .then((items) => { const sorted = [...items].sort(newest); cache = { owner: who, items: sorted }; return sorted; })
      .finally(() => { if (pending?.promise === promise) pending = null; });
    pending = { owner: who, promise };
    return promise;
  }

  /**
   * Applies one change to the stored list. On a server the preferences are read again just before
   * writing, so a wish added from another device in the meantime is kept.
   * @param {(items: object[]) => object[]} change returns the new list
   */
  async function update(change) {
    const who = owner();
    if (!S.isServer()) {
      const items = change(readDemo()).sort(newest);
      writeDemo(items);
      cache = { owner: who, items };
      return items;
    }
    const prefs = await readPrefs();
    const others = Object.fromEntries(Object.entries(isObject(prefs.CustomPrefs) ? prefs.CustomPrefs : {})
      .filter(([key, value]) => !key.startsWith(KEY_PREFIX) && value !== null));
    const items = change(wishesOf(prefs.CustomPrefs)).sort(newest);
    const wishes = Object.fromEntries(items.map((w) => [`${KEY_PREFIX}${w.id}`, JSON.stringify(w)]));
    await writePrefs(prefs, { ...others, ...wishes });
    cache = { owner: who, items };
    return items;
  }

  // ---------- Public operations ----------

  const simplify = (text) => S.normalize(text).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const sameTitle = (a, b) => simplify(a) === simplify(b);

  /** The wish already in the list for this title, year and edition, if any. */
  function duplicateOf(items, wish) {
    return items.find((w) => (wish.filmId && w.filmId === wish.filmId && w.format === wish.format)
      || (sameTitle(w.title, wish.title) && (w.year || null) === (wish.year || null) && w.format === wish.format));
  }

  /**
   * Adds a wish. Resolves { items, added } (added is false when it was already in the list).
   * @param {{title: string, year?: number|null, format?: string, note?: string, filmId?: string}} input
   */
  async function add(input) {
    const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    const wish = cleanWish({ ...input, id, addedAt: new Date().toISOString() });
    if (!wish) throw new Error(t('Indique au moins un titre.'));
    let added = false;
    const items = await update((list) => {
      if (duplicateOf(list, wish)) return list;
      if (list.length >= MAX_ITEMS) throw new Error(t('Ta liste est pleine ({max} titres) : retires-en quelques-uns.', { max: MAX_ITEMS }));
      added = true;
      return [...list, wish];
    });
    return { items, added };
  }

  async function remove(id) {
    return update((list) => list.filter((w) => w.id !== id));
  }

  /** The wish for a title of the library (by its id), if any; needs load() to have resolved. */
  function forFilm(filmId) {
    return cache && cache.owner === owner() ? cache.items.find((w) => w.filmId === filmId) || null : null;
  }

  /**
   * The owned title that fulfils a wish: same title (and year when given), in the wished edition
   * or a better one. Lets the page say « Tu l'as maintenant ».
   */
  function ownedMatch(wish) {
    const want = FORMAT_RANK[wish.format] || 0;
    return S.owned().find((f) => {
      const same = (wish.filmId && f.id === wish.filmId) || (sameTitle(f.title, wish.title) && (!wish.year || f.year === wish.year));
      return same && (FORMAT_RANK[f.format] || 0) >= want;
    }) || null;
  }

  window.KinoWishlist = { load, add, remove, forFilm, ownedMatch, FORMATS };
})();
