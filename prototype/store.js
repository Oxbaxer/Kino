// Kino prototype: state, preferences and data helpers shared by every page.
(function () {
  'use strict';

  const { t } = window.KinoI18n;

  // The library on display: the demo data, or the signed-in server's library.
  let lib = { directors: [], films: [], filmById: {}, dirById: {} };
  function setLibrary({ directors, films }) {
    lib = {
      directors, films,
      filmById: Object.fromEntries(films.map((f) => [f.id, f])),
      dirById: Object.fromEntries(directors.map((d) => [d.id, d])),
    };
  }
  setLibrary(window.KINO_DATA);
  /** Merges details loaded later (a director's bio, dates…) into the library. */
  function updateDirector(id, details) {
    const d = { ...lib.dirById[id], ...details };
    setLibrary({ directors: lib.directors.map((x) => (x.id === id ? d : x)), films: lib.films });
    return d;
  }

  /** Replaces one title with a patched copy (watched, favourite…) and returns it. */
  function updateFilm(id, patch) {
    const f = { ...lib.filmById[id], ...patch };
    setLibrary({ directors: lib.directors, films: lib.films.map((x) => (x.id === id ? f : x)) });
    return f;
  }

  const KINDS = [
    { id: 'film', label: t('Films') },
    { id: 'serie', label: t('Séries') },
    { id: 'doc', label: t('Documentaires') },
    { id: 'anim', label: t('Animation') },
  ];

  // Home screen sections the user can show, hide and reorder in Réglages.
  const SECTIONS = [
    { id: 'kind:film', label: t('Films'), desc: t('Tous tes films, les derniers ajoutés en premier.') },
    { id: 'resume', label: t('Reprendre'), desc: t('Les films et épisodes commencés.') },
    { id: 'nextup', label: t('À suivre'), desc: t('Le prochain épisode de chaque série que tu as commencée.') },
    { id: 'top', label: t('Les plus vus chez toi'), desc: t('Les titres que tu as le plus regardés, du plus vu au moins vu.') },
    { id: 'kind:serie', label: t('Séries'), desc: t('Tes séries, en coffrets.') },
    { id: 'kind:doc', label: t('Documentaires'), desc: t('Tes documentaires.') },
    { id: 'kind:anim', label: t('Animation'), desc: t('Tes films d\'animation.') },
    { id: 'recent', label: t('Ajouts récents'), desc: t('Les 20 derniers titres ajoutés, toutes catégories confondues.') },
    { id: 'mood:week', label: t('Ajoutés cette semaine'), desc: t('Les titres arrivés dans ta collection ces 7 derniers jours.') },
    { id: 'mood:unseen', label: t('Jamais vus'), desc: t('Les films que tu n’as encore jamais regardés.') },
    { id: 'mood:short', label: t('Moins de 1 h 30'), desc: t('Des films courts, pour un soir où il est déjà tard.') },
    { id: 'mood:family', label: t('En famille'), desc: t('Des titres tous publics, à regarder avec les enfants.') },
  ];
  const DEFAULT_HOME = [
    { id: 'kind:film', on: true }, { id: 'resume', on: true }, { id: 'nextup', on: true }, { id: 'top', on: true }, { id: 'kind:serie', on: true },
    { id: 'kind:doc', on: true }, { id: 'kind:anim', on: true }, { id: 'recent', on: false },
    { id: 'mood:week', on: true }, { id: 'mood:unseen', on: true }, { id: 'mood:short', on: true }, { id: 'mood:family', on: true },
  ];

  // Each theme lives in themes/<id>.css (contract: docs/design/themes-contract.md).
  // bg, fg and accent mirror the theme file; bg also tints the browser bar (meta theme-color).
  const THEMES = [
    { id: 'palais', name: 'Palais', desc: t('Velours rouge, laiton et carton crème : un palais du cinéma des années 30, juste avant le noir.'), bg: '#1c080c', accent: '#c9a24a', fg: '#f2e4c9' },
    { id: 'console', name: 'Console', desc: t('Ardoise, ambre et cyan : ta collection sur l’écran de bord d’un vaisseau des années 70.'), bg: '#0a141b', accent: '#ffb000', fg: '#d6e4e6' },
    { id: 'cabine', name: 'Cabine', desc: t('Noir de cabine et faisceau du projecteur : la séance vue depuis la lucarne du projectionniste.'), bg: '#0c0b0a', accent: '#d8402a', fg: '#ece4d4' },
    { id: 'programme', name: 'Programme', desc: t('Papier journal, encre noire et rouge d’imprimerie : le programme du mois d’un cinéma de répertoire.'), bg: '#e8e2d1', accent: '#d3261c', fg: '#151311' },
  ];
  const DEFAULT_THEME = 'palais';
  /** Theme ids saved by earlier versions of the prototype. */
  const LEGACY_THEMES = { velours: 'palais', cobalt: 'console', salle: 'cabine', papier: 'programme' };

  const PROFILES = [
    { id: 'alex', name: 'Alex', color: '#c4543b' },
    { id: 'sam', name: 'Sam', color: '#2f5f8f' },
    { id: 'invites', name: t('Invités'), color: '#5d6e3a' },
    { id: 'enfants', name: t('Enfants'), color: '#a8742a', kids: true },
  ];

  const state = {
    source: 'demo',   // 'demo' or 'server'
    theme: DEFAULT_THEME, ambient: true, profile: null, home: DEFAULT_HOME,
    libView: 'shelf', kind: 'all', decade: 'all', genre: 'all', format: 'all', overlay: null,
  };
  const shelfMemory = {};   // position of each shelf, kept while the page is open

  // ---------- Persistence (one viewer's browser only) ----------

  /**
   * The saved home order, minus unknown sections, plus sections added since it was saved:
   * each new one goes right after the section that precedes it by default (or first).
   */
  function mergeHome(savedHome) {
    const known = savedHome
      .filter((h) => h && SECTIONS.some((s) => s.id === h.id))
      .map((h) => ({ id: h.id, on: Boolean(h.on) }));
    return DEFAULT_HOME.reduce((home, d, i) => {
      if (home.some((h) => h.id === d.id)) return home;
      const prev = i > 0 ? home.findIndex((h) => h.id === DEFAULT_HOME[i - 1].id) : -1;
      return [...home.slice(0, prev + 1), d, ...home.slice(prev + 1)];
    }, known);
  }

  function load() {
    try {
      const saved = JSON.parse(localStorage.getItem('kino-proto') || '{}');
      const theme = LEGACY_THEMES[saved.theme] || saved.theme;
      if (THEMES.some((t) => t.id === theme)) state.theme = theme;
      if (typeof saved.ambient === 'boolean') state.ambient = saved.ambient;
      if (PROFILES.some((p) => p.id === saved.profile)) state.profile = saved.profile;
      if (saved.libView === 'grid' || saved.libView === 'shelf') state.libView = saved.libView;
      if (Array.isArray(saved.home)) state.home = mergeHome(saved.home);
    } catch { /* storage unavailable: keep defaults */ }
  }

  function save() {
    try {
      const { theme, ambient, profile, libView, home } = state;
      localStorage.setItem('kino-proto', JSON.stringify({ theme, ambient, profile, libView, home }));
    } catch { /* storage unavailable */ }
  }

  // ---------- Data helpers ----------

  const kindOf = (f) => f.kind || 'film';
  const isServer = () => state.source === 'server';
  /** Current viewer: a demo profile, or the signed-in server user. */
  function profile() {
    if (isServer()) {
      const s = window.KinoServer.current();
      return s ? { id: s.userId, name: s.userName, color: 'var(--accent)', server: true } : undefined;
    }
    return PROFILES.find((p) => p.id === state.profile);
  }
  // On a server, parental controls are applied by the server itself.
  const allowed = (f) => isServer() || !profile()?.kids || f.rating === 'TP';
  const visible = (list) => list.filter(allowed);
  const owned = () => visible(lib.films.filter((f) => f.owned));
  const byAdded = (a, b) => b.added - a.added;
  const filmsOf = (dirId) => visible(lib.films.filter((f) => f.dir === dirId)).sort((a, b) => a.year - b.year);

  /** Every genre of a title: server titles carry a list, demo titles a single genre. */
  function genresOf(f) {
    if (Array.isArray(f.genres) && f.genres.length) return f.genres;
    return f.genre ? [f.genre] : [];
  }

  const TOP_LIMIT = 10;
  /** Demo titles have no viewing history: a stable, invented count (one title in two, 1 to 8 views). */
  function demoPlays(f) {
    const hash = [...String(f.id)].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7);
    return hash % 2 ? 0 : 1 + (hash >>> 1) % 8;
  }
  const playsOf = (f) => (isServer() ? f.playCount || 0 : f.playCount ?? demoPlays(f));
  /** "Les plus vus chez toi": the most watched first, then the most recently added. */
  function topItems() {
    return owned()
      .map((f) => ({ f, plays: playsOf(f) }))
      .filter((x) => x.plays > 0)
      .sort((a, b) => b.plays - a.plays || byAdded(a.f, b.f))
      .slice(0, TOP_LIMIT)
      .map((x) => x.f);
  }

  function sectionItems(id) {
    if (id === 'recent') return owned().sort(byAdded).slice(0, 20);
    if (id === 'top') return topItems();
    if (id.startsWith('kind:')) return owned().filter((f) => kindOf(f) === id.slice(5)).sort(byAdded);
    if (id.startsWith('mood:') && MOODS[id.slice(5)]) return owned().filter(MOODS[id.slice(5)]).sort(byAdded).slice(0, 20);
    return [];
  }

  // Mood shelves: built from the library's own data, no curation needed. Empty shelves are hidden.
  const WEEK_MS = 7 * 24 * 3600 * 1000;
  const SHORT_MINUTES = 90;
  const FAMILY_MAX_AGE = 10;
  const MOODS = {
    week: (f) => f.added > 0 && Date.now() - f.added < WEEK_MS,
    unseen: (f) => kindOf(f) !== 'serie' && !f.played && !f.playCount && !f.progress,
    short: (f) => kindOf(f) !== 'serie' && f.runtime > 0 && f.runtime < SHORT_MINUTES,
    family: (f) => {
      const label = ratingLabel(f);
      const age = label.match(/(\d+) ans/);
      return label === 'Tous publics' || Boolean(age && Number(age[1]) <= FAMILY_MAX_AGE);
    },
  };
  /** Titles left in the middle, the most recently watched first (a series: its episode in progress). */
  const lastWatched = (f) => f.resumeAt?.lastPlayed || f.lastPlayed || 0;
  const resumeItems = () => owned().filter((f) => f.progress || f.resumeAt)
    .sort((a, b) => lastWatched(b) - lastWatched(a));
  /** Series with a next episode to watch, the last watched first; those in « Reprendre » are already there. */
  const nextUpItems = () => owned().filter((f) => f.nextUp && !f.resumeAt).sort((a, b) => a.nextUp.rank - b.nextUp.rank);

  function duration(min) {
    const h = Math.floor(min / 60);
    const m = min % 60;
    return h ? t('{h} h {m}', { h, m: String(m).padStart(2, '0') }) : t('{m} min', { m });
  }
  function years(f) {
    if (!f.year) return '';
    return kindOf(f) === 'serie' ? `${f.year}–${f.yearEnd ?? ''}` : String(f.year);
  }
  function origLine(f) {
    if (f.original) return `${f.original}${f.script ? ' / ' + f.script : ''}`;
    return f.country || lib.dirById[f.dir]?.country || '';
  }
  /** "Tous publics", "−12 ans"… from demo ratings ("TP", "-12") and server ones ("FR-12", "PG-13"). */
  function ratingLabel(f) {
    if (!f.rating) return '';
    if (f.rating === 'TP' || /^(FR-)?(U|TP|0|ALL|G)$/i.test(f.rating)) return t('Tous publics');
    const age = f.rating.match(/(\d{1,2})$/);
    return age ? t('−{age} ans', { age: age[1] }) : f.rating;
  }
  /** "1950–2012", "né en 1970" or "" when the dates are unknown. */
  function lifespan(d) {
    if (!d.born) return '';
    return d.died ? `${d.born}–${d.died}` : t('né en {year}', { year: d.born });
  }
  function normalize(text) {
    return text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
  }
  function techInfo(f) {
    if (f.tech) return f.tech;
    const lang = lib.dirById[f.dir]?.lang || '';
    const subs = t('Français, anglais');
    if (f.format === '4K') {
      return { edition: `4K UHD · HDR10${f.year >= 2019 ? ' · Dolby Vision' : ''}`, audio: `${lang} Dolby Atmos (TrueHD 7.1)`, subs };
    }
    if (f.format === 'DVD') return { edition: 'DVD · 576p', audio: `${lang} Dolby Digital 2.0`, subs };
    return { edition: 'Blu-ray · 1080p', audio: `${lang} DTS-HD MA ${f.year < 1975 ? '1.0' : '2.0'}`, subs };
  }

  // ---------- Look ----------

  function applyLook() {
    const root = document.documentElement;
    root.dataset.kinoTheme = state.theme;
    root.dataset.ambient = state.ambient ? 'on' : 'off';
    const meta = document.querySelector('meta[name="theme-color"]');
    const theme = THEMES.find((t) => t.id === state.theme);
    if (meta && theme) meta.content = theme.bg;
  }
  /** Tints the page's ambient light with the colour of the title in focus. */
  function setAmbient(color) {
    document.documentElement.style.setProperty('--amb', color || 'var(--accent)');
  }

  // ---------- Navigation ----------

  const nav = { route: () => {} };
  function go(hash) {
    if (location.hash === hash) nav.route(); else location.hash = hash;
  }

  window.KinoStore = {
    get directors() { return lib.directors; },
    get films() { return lib.films; },
    get filmById() { return lib.filmById; },
    get dirById() { return lib.dirById; },
    setLibrary, updateDirector, updateFilm, isServer,
    KINDS, SECTIONS, THEMES, PROFILES,
    state, shelfMemory, load, save, kindOf, genresOf, profile, allowed, visible, owned, filmsOf,
    sectionItems, resumeItems, nextUpItems, duration, years, origLine, ratingLabel, lifespan, normalize, techInfo,
    applyLook, setAmbient, nav, go,
  };
})();
