// Kino: the viewing journal. Every film seen goes in it with its date, a rating out of 5 stars, where it
// was seen (Kino, a disc, the cinema, elsewhere) and a short note; the journal page draws statistics from it.
// Server: stored per user in the server's display preferences (id "kino-journal", client "kino"), one custom
// preference per entry ("kino.log.<id>" -> JSON), so it follows the user on every device.
// Demo: stored in this browser, per demo profile.
// The pure part (cleanEntry, stats, monthGroups…) works without a page, for the tests.
// API: window.KinoJournal = { load, add, edit, remove, recordViewing, entriesFor, cached, importable, importPast,
//   cleanEntry, entryFromFilm, sortEntries, yearsOf, inYear, rewatchIds, stats, monthGroups, today, WHERE, MAX_NOTE }.
(function (root) {
  'use strict';

  const { t } = root.KinoI18n;
  const PREFS_PATH = (userId) => `/DisplayPreferences/kino-journal?userId=${encodeURIComponent(userId)}&client=kino`;
  const KEY_PREFIX = 'kino.log.';
  const DEMO_KEY = 'kino-journal';
  /** Where a film was seen, with its French label. */
  const WHERE = { kino: t('Sur Kino'), disc: t('Blu-ray ou DVD'), cinema: t('Au cinéma'), other: t('Ailleurs') };
  const MAX_TITLE = 200;
  const MAX_NAME = 120;
  const MAX_NOTE = 1000;
  const MAX_ENTRIES = 3000;
  const MAX_STARS = 5;
  const TOP_DIRECTORS = 5;
  const ID = /^[\w-]{1,64}$/;
  const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

  const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  const cleanText = (v, max) => (typeof v === 'string' ? v.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, max) : '');
  const cleanLine = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
  const pad = (n) => String(n).padStart(2, '0');

  /** Today in the viewer's own time zone, as YYYY-MM-DD. */
  function today(now = new Date()) {
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  }

  /** A real calendar day between 1900 and 2100, or ''. */
  function cleanDay(v) {
    const m = typeof v === 'string' ? DAY.exec(v) : null;
    if (!m) return '';
    const [y, mo, d] = m.slice(1).map(Number);
    const date = new Date(Date.UTC(y, mo - 1, d));
    const real = date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d;
    return real && y >= 1900 && y <= 2100 ? v : '';
  }

  /** A valid entry, or null. Every field read from storage is checked: it may have been edited elsewhere. */
  function cleanEntry(raw) {
    if (!isObject(raw)) return null;
    const id = typeof raw.id === 'string' && ID.test(raw.id) ? raw.id : '';
    const title = cleanLine(raw.title, MAX_TITLE);
    const date = cleanDay(raw.date);
    if (!id || !title || !date) return null;
    const year = Number.isInteger(raw.year) && raw.year >= 1880 && raw.year <= 2100 ? raw.year : null;
    const runtime = Number.isInteger(raw.runtime) && raw.runtime > 0 && raw.runtime < 2000 ? raw.runtime : 0;
    const rating = Number.isInteger(raw.rating) && raw.rating >= 0 && raw.rating <= MAX_STARS ? raw.rating : 0;
    return {
      id, title, date, year, runtime, rating,
      filmId: typeof raw.filmId === 'string' && ID.test(raw.filmId) ? raw.filmId : '',
      dirId: typeof raw.dirId === 'string' && ID.test(raw.dirId) ? raw.dirId : '',
      dirName: cleanLine(raw.dirName, MAX_NAME),
      where: Object.hasOwn(WHERE, raw.where) ? raw.where : 'other',
      note: cleanText(raw.note, MAX_NOTE),
      addedAt: typeof raw.addedAt === 'string' && !Number.isNaN(Date.parse(raw.addedAt)) ? raw.addedAt : '',
    };
  }

  const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

  /**
   * A new entry for a title of the library. The title, year, director and length are copied in, so the
   * journal keeps them even if the film leaves the library.
   * @param {object} film a Kino title; @param {object|null} director its director ({ id, name })
   * @param {{date?: string, rating?: number, where?: string, note?: string}} fields
   */
  function entryFromFilm(film, director, fields = {}) {
    return cleanEntry({
      id: newId(), filmId: film.id, title: film.title, year: film.year, runtime: film.runtime,
      dirId: director && director.id !== '_unknown' ? director.id : '', dirName: director && director.id !== '_unknown' ? director.name : '',
      date: today(), where: 'kino', rating: 0, note: '', ...fields, addedAt: new Date().toISOString(),
    });
  }

  /** Newest viewing first; on the same day, the one written last first. */
  const byNewest = (a, b) => b.date.localeCompare(a.date) || (b.addedAt || '').localeCompare(a.addedAt || '');
  const sortEntries = (entries) => [...entries].sort(byNewest);

  /** The same work: same library title, or same title and year for entries made outside the library. */
  const workKey = (e) => (e.filmId ? `id:${e.filmId}` : `t:${e.title.toLowerCase()}|${e.year || ''}`);

  /** The years with at least one viewing, newest first. */
  function yearsOf(entries) {
    return [...new Set(entries.map((e) => Number(e.date.slice(0, 4))))].sort((a, b) => b - a);
  }

  const inYear = (entries, year) => (year ? entries.filter((e) => e.date.startsWith(`${year}-`)) : entries);

  /** Ids of the entries that are not the first viewing of their film (over the whole journal). */
  function rewatchIds(entries) {
    const seen = new Set();
    const ids = new Set();
    [...entries].sort((a, b) => -byNewest(a, b)).forEach((e) => {
      const key = workKey(e);
      if (seen.has(key)) ids.add(e.id); else seen.add(key);
    });
    return ids;
  }

  function countBy(list, keyOf) {
    const counts = new Map();
    list.forEach((item) => {
      const key = keyOf(item);
      if (key != null) counts.set(key, (counts.get(key) || 0) + 1);
    });
    return counts;
  }

  /**
   * Figures for the journal page.
   * @param {object[]} entries the viewings to count (one year, or all)
   * @param {object[]} [all] the whole journal, to tell a first viewing from a rewatch
   * @param {number|null} [year] the year shown: months then, else years
   */
  function stats(entries, all = entries, year = null) {
    const again = rewatchIds(all);
    const rated = entries.filter((e) => e.rating > 0);
    const byDirector = countBy(entries.filter((e) => e.dirName), (e) => e.dirId || e.dirName);
    const names = new Map(entries.map((e) => [e.dirId || e.dirName, { id: e.dirId, name: e.dirName }]));
    const directors = [...byDirector.entries()]
      .map(([key, count]) => ({ ...names.get(key), count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, root.KinoI18n.locale))
      .slice(0, TOP_DIRECTORS);
    const decades = [...countBy(entries.filter((e) => e.year), (e) => Math.floor(e.year / 10) * 10).entries()]
      .map(([decade, count]) => ({ decade, count })).sort((a, b) => a.decade - b.decade);
    const where = Object.fromEntries(Object.keys(WHERE).map((k) => [k, 0]));
    entries.forEach((e) => { where[e.where] += 1; });
    const months = Array(12).fill(0);
    if (year) entries.forEach((e) => { months[Number(e.date.slice(5, 7)) - 1] += 1; });
    const years = year ? [] : [...countBy(entries, (e) => Number(e.date.slice(0, 4))).entries()]
      .map(([y, count]) => ({ year: y, count })).sort((a, b) => a.year - b.year);
    return {
      count: entries.length,
      rewatches: entries.filter((e) => again.has(e.id)).length,
      minutes: entries.reduce((sum, e) => sum + e.runtime, 0),
      average: rated.length ? Math.round((rated.reduce((sum, e) => sum + e.rating, 0) / rated.length) * 10) / 10 : null,
      rated: rated.length,
      directors, decades, where, months, years,
    };
  }

  const monthName = new Intl.DateTimeFormat(root.KinoI18n.locale, { month: 'long', timeZone: 'UTC' });

  /** The entries by month, newest first: [{ key: '2026-12', label: 'décembre 2026', entries }]. */
  function monthGroups(entries) {
    const groups = [];
    sortEntries(entries).forEach((e) => {
      const key = e.date.slice(0, 7);
      let group = groups[groups.length - 1];
      if (!group || group.key !== key) {
        group = { key, label: `${monthName.format(new Date(Date.UTC(2000, Number(key.slice(5)) - 1, 1)))} ${key.slice(0, 4)}`, entries: [] };
        groups.push(group);
      }
      group.entries.push(e);
    });
    return groups;
  }

  /** Films marked as seen on the server, with a date, and not yet in the journal: they can be brought in. */
  function importable(films, entries) {
    const inJournal = new Set(entries.map((e) => e.filmId).filter(Boolean));
    return films.filter((f) => f.played && f.lastPlayed > 0 && f.kind !== 'serie' && !inJournal.has(f.id));
  }

  // ---------- Storage (browser only) ----------

  let cache = null;   // { owner, items }
  let pending = null; // the load in flight, shared by callers

  const S = () => root.KinoStore;
  const owner = () => `${S().isServer() ? 'server' : 'demo'}:${S().profile()?.id || ''}`;

  async function readPrefs() {
    return root.KinoServer.api(PREFS_PATH(root.KinoServer.current().userId));
  }

  /** Writes the preferences back. Every other key (the server's own settings) is sent back unchanged. */
  async function writePrefs(prefs, customPrefs) {
    await root.KinoServer.api(PREFS_PATH(root.KinoServer.current().userId), {
      method: 'POST', body: { ...prefs, CustomPrefs: customPrefs },
    });
  }

  function entriesOf(customPrefs) {
    return Object.entries(isObject(customPrefs) ? customPrefs : {})
      .filter(([key]) => key.startsWith(KEY_PREFIX))
      .map(([, value]) => { try { return cleanEntry(JSON.parse(value)); } catch { return null; } })
      .filter(Boolean);
  }

  function readDemo() {
    try {
      const all = JSON.parse(localStorage.getItem(DEMO_KEY) || '{}');
      const mine = isObject(all) ? all[S().profile()?.id || ''] : null;
      return Array.isArray(mine) ? mine.map(cleanEntry).filter(Boolean) : [];
    } catch { return []; }
  }

  function writeDemo(items) {
    let all = {};
    try { const saved = JSON.parse(localStorage.getItem(DEMO_KEY) || '{}'); if (isObject(saved)) all = saved; } catch { /* start again */ }
    try {
      localStorage.setItem(DEMO_KEY, JSON.stringify({ ...all, [S().profile()?.id || '']: items }));
    } catch {
      throw new Error(t('Ce navigateur refuse d’enregistrer le journal (stockage plein ou bloqué).'));
    }
  }

  async function fetchItems() {
    if (!S().isServer()) return readDemo();
    return entriesOf((await readPrefs()).CustomPrefs);
  }

  /** The journal, newest first; loaded once per user and session. Rejects when the server cannot be read. */
  function load() {
    const who = owner();
    if (cache && cache.owner === who) return Promise.resolve(cache.items);
    if (pending && pending.owner === who) return pending.promise;
    const promise = fetchItems()
      .then((items) => { const sorted = sortEntries(items); cache = { owner: who, items: sorted }; return sorted; })
      .finally(() => { if (pending?.promise === promise) pending = null; });
    pending = { owner: who, promise };
    return promise;
  }

  /** The journal if already loaded for this user, else null (for pages that draw before it loads). */
  const cached = () => (cache && cache.owner === owner() ? cache.items : null);

  /**
   * Applies one change to the stored journal. On a server the preferences are read again just before
   * writing, so an entry added from another device in the meantime is kept.
   * @param {(items: object[]) => object[]} change returns the new list
   */
  async function update(change) {
    const who = owner();
    if (!S().isServer()) {
      const items = sortEntries(change(readDemo()));
      writeDemo(items);
      cache = { owner: who, items };
      return items;
    }
    const prefs = await readPrefs();
    const others = Object.fromEntries(Object.entries(isObject(prefs.CustomPrefs) ? prefs.CustomPrefs : {})
      .filter(([key, value]) => !key.startsWith(KEY_PREFIX) && value !== null));
    const items = sortEntries(change(entriesOf(prefs.CustomPrefs)));
    const kept = Object.fromEntries(items.map((e) => [`${KEY_PREFIX}${e.id}`, JSON.stringify(e)]));
    await writePrefs(prefs, { ...others, ...kept });
    cache = { owner: who, items };
    return items;
  }

  function addAll(list, entries) {
    if (list.length + entries.length > MAX_ENTRIES) throw new Error(t('Ton journal est plein ({max} séances).', { max: MAX_ENTRIES }));
    return [...list, ...entries];
  }

  /** Adds an entry built by entryFromFilm. Resolves the new journal. */
  async function add(entry) {
    const clean = cleanEntry(entry);
    if (!clean) throw new Error(t('Il manque le titre ou la date.'));
    return update((list) => addAll(list, [clean]));
  }

  /** Changes an entry (date, rating, where, note). Resolves the new journal. */
  async function edit(id, fields) {
    return update((list) => list.map((e) => {
      if (e.id !== id) return e;
      return cleanEntry({ ...e, date: fields.date, rating: fields.rating, where: fields.where, note: fields.note }) || e;
    }));
  }

  async function remove(id) {
    return update((list) => list.filter((e) => e.id !== id));
  }

  /** The viewings of one library title, newest first; needs load() to have resolved. */
  function entriesFor(filmId) {
    return (cached() || []).filter((e) => e.filmId === filmId);
  }

  /**
   * A film watched to the end in Kino's player goes in the journal by itself (once a day).
   * Resolves the new entry, or null when it was already there.
   */
  async function recordViewing(film) {
    if (!film || film.episode || film.kind === 'serie') return null;
    const day = today();
    const entry = entryFromFilm(film, S().dirById[film.dir] || null, { date: day, where: 'kino' });
    let added = null;
    await update((list) => {
      if (list.some((e) => e.filmId === film.id && e.date === day)) return list;
      added = entry;
      return addAll(list, [entry]);
    });
    return added;
  }

  /** Brings in the films already marked as seen, each at the date the server recorded. Resolves how many. */
  async function importPast(films) {
    let count = 0;
    await update((list) => {
      const entries = importable(films, list).map((f) => entryFromFilm(f, S().dirById[f.dir] || null, {
        date: today(new Date(f.lastPlayed)), where: 'kino',
      })).filter(Boolean);
      count = entries.length;
      return addAll(list, entries);
    });
    return count;
  }

  root.KinoJournal = {
    load, add, edit, remove, recordViewing, entriesFor, cached, importable, importPast,
    cleanEntry, entryFromFilm, sortEntries, yearsOf, inYear, rewatchIds, stats, monthGroups, today, WHERE, MAX_NOTE, MAX_STARS,
  };
})(typeof window !== 'undefined' ? window : globalThis);
