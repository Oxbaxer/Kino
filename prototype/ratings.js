// Kino prototype: IMDb / Rotten Tomatoes ratings, read from the collector's ratings.json
// (same origin, served at ratings/ratings.json). See docs/design/ratings-contract.md.
(function () {
  'use strict';

  const URL_PATH = 'ratings/ratings.json';
  const STATUSES = ['ok', 'quota', 'no-key', 'bad-key', 'no-server-key', 'server-error'];
  let pending = null;
  let data = null;

  const inRange = (v, min, max) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
  const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

  /** Keeps only the valid numbers of one entry; null when nothing usable remains. */
  function cleanItem(raw) {
    if (!isObject(raw)) return null;
    const item = {};
    if (inRange(raw.imdb, 0, 10)) item.imdb = raw.imdb;
    if (inRange(raw.imdbVotes, 0, 1e10)) item.imdbVotes = Math.round(raw.imdbVotes);
    if (inRange(raw.rt, 0, 100)) item.rt = Math.round(raw.rt);
    if (inRange(raw.meta, 0, 100)) item.meta = Math.round(raw.meta);
    if (typeof raw.rtUrl === 'string' && /^https:\/\/www\.rottentomatoes\.com\/[\w\-/]+$/.test(raw.rtUrl)) item.rtUrl = raw.rtUrl;
    return Object.keys(item).length ? item : null;
  }

  const cleanCount = (v) => (inRange(v, 0, 1e9) ? Math.round(v) : 0);

  /** Returns a sanitized copy of the file, or null if it is not a ratings file. */
  function validate(raw) {
    if (!isObject(raw) || raw.version !== 1) return null;
    const items = {};
    Object.entries(isObject(raw.items) ? raw.items : {}).forEach(([id, value]) => {
      const item = cleanItem(value);
      if (item) items[id] = item;
    });
    const today = isObject(raw.today) ? raw.today : {};
    const cov = isObject(raw.coverage) ? raw.coverage : {};
    return {
      status: STATUSES.includes(raw.status) ? raw.status : 'ok',
      message: typeof raw.message === 'string' ? raw.message : '',
      nextRunAt: typeof raw.nextRunAt === 'string' ? raw.nextRunAt : '',
      refreshDays: cleanCount(raw.refreshDays),
      today: { used: cleanCount(today.used), budget: cleanCount(today.budget) },
      coverage: { total: cleanCount(cov.total), withImdb: cleanCount(cov.withImdb), rated: cleanCount(cov.rated), due: cleanCount(cov.due) },
      items,
    };
  }

  async function fetchFile() {
    try {
      const res = await fetch(URL_PATH, { cache: 'no-cache' });
      if (!res.ok) return null;
      return validate(await res.json());
    } catch {
      return null;
    }
  }

  /** Loads the file once per page session. Resolves null on any failure; never throws. */
  function load() {
    if (!pending) pending = fetchFile().then((result) => { data = result; return result; });
    return pending;
  }

  /** The ratings of one IMDb id ({ imdb, imdbVotes, rt, meta }), or null. Needs load() to have resolved. */
  function get(imdbId) {
    return (data && imdbId && data.items[imdbId]) || null;
  }

  // ---------- Compact ratings in the top-right corner of a cover ----------

  const FRESH_MIN = 60;   // Rotten Tomatoes: "fresh" from 60 %
  const decimalFR = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const IMDB_MARK = '<span class="cr-imdb" aria-hidden="true">IMDb</span>';
  // Own simple drawings (not the trademark logos): a round red tomato, a green splat.
  const TOMATO = {
    fresh: '<svg class="cr-tomato is-fresh" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="13.5" r="8"/><path class="leaf" d="M12 7.5L7.5 4.5L10 8.5ZM12 7.5L16.5 4.5L14 8.5Z"/></svg>',
    rotten: '<svg class="cr-tomato is-rotten" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5c1.8 0 2.5 2 4 2.5s4.5-.5 4.5 2.5-2.5 3-2 5 1.5 4.5-1 5.5-3.5-1-5.5-1-3.5 2-5.5 1-2-3.5-1.5-5.5-2.5-2.5-2-5 2.5-2 4-2.5S10.2 3.5 12 3.5z"/></svg>',
  };

  /** IMDb mark + score and tomato + %, for a cover's top-right corner; '' when there is nothing to show. */
  function coverChipHTML(imdbId) {
    const r = get(imdbId);
    if (!r) return '';
    const parts = [];
    const labels = [];
    if (r.imdb != null) {
      const v = decimalFR.format(r.imdb);
      parts.push(`<span class="cr-item">${IMDB_MARK}<span class="cr-val">${v}</span></span>`);
      labels.push(`IMDb ${v} sur 10`);
    }
    if (r.rt != null) {
      parts.push(`<span class="cr-item">${TOMATO[r.rt >= FRESH_MIN ? 'fresh' : 'rotten']}<span class="cr-val">${r.rt} %</span></span>`);
      labels.push(`Rotten Tomatoes ${r.rt} %`);
    }
    if (!parts.length) return '';
    return `<span class="cover-ratings" role="img" aria-label="${labels.join(', ')}">${parts.join('')}</span>`;
  }

  /** The collector's status block (without the items), or null. */
  function status() {
    if (!data) return null;
    const { items, ...rest } = data;
    return rest;
  }

  window.KinoRatings = { load, get, status, coverChipHTML };
})();
