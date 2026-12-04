// Kino prototype: state, preferences and data helpers shared by every page.
(function () {
  'use strict';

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

  const KINDS = [
    { id: 'film', label: 'Films' },
    { id: 'serie', label: 'Séries' },
    { id: 'doc', label: 'Documentaires' },
    { id: 'anim', label: 'Animation' },
  ];

  // Home screen sections the user can show, hide and reorder in Réglages.
  const SECTIONS = [
    { id: 'kind:film', label: 'Films', desc: 'Tous tes films, les derniers ajoutés en premier.' },
    { id: 'resume', label: 'Reprendre', desc: 'Les films et épisodes commencés.' },
    { id: 'kind:serie', label: 'Séries', desc: 'Tes séries, en coffrets.' },
    { id: 'kind:doc', label: 'Documentaires', desc: 'Tes documentaires.' },
    { id: 'kind:anim', label: 'Animation', desc: "Tes films d'animation." },
    { id: 'recent', label: 'Ajouts récents', desc: 'Les 20 derniers titres ajoutés, toutes catégories confondues.' },
  ];
  const DEFAULT_HOME = [
    { id: 'kind:film', on: true }, { id: 'resume', on: true }, { id: 'kind:serie', on: true },
    { id: 'kind:doc', on: true }, { id: 'kind:anim', on: true }, { id: 'recent', on: false },
  ];

  // Each theme lives in themes/<id>.css (contract: docs/design/themes-contract.md).
  // bg, fg and accent mirror the theme file; bg also tints the browser bar (meta theme-color).
  const THEMES = [
    { id: 'palais', name: 'Palais', desc: 'Velours rouge, laiton et carton crème : un palais du cinéma des années 30, juste avant le noir.', bg: '#1c080c', accent: '#c9a24a', fg: '#f2e4c9' },
    { id: 'console', name: 'Console', desc: 'Ardoise, ambre et cyan : ta collection sur l’écran de bord d’un vaisseau des années 70.', bg: '#0a141b', accent: '#ffb000', fg: '#d6e4e6' },
    { id: 'cabine', name: 'Cabine', desc: 'Noir de cabine et faisceau du projecteur : la séance vue depuis la lucarne du projectionniste.', bg: '#0c0b0a', accent: '#d8402a', fg: '#ece4d4' },
    { id: 'programme', name: 'Programme', desc: 'Papier journal, encre noire et rouge d’imprimerie : le programme du mois d’un cinéma de répertoire.', bg: '#e8e2d1', accent: '#d3261c', fg: '#151311' },
  ];
  const DEFAULT_THEME = 'palais';
  /** Theme ids saved by earlier versions of the prototype. */
  const LEGACY_THEMES = { velours: 'palais', cobalt: 'console', salle: 'cabine', papier: 'programme' };

  const PROFILES = [
    { id: 'alex', name: 'Alex', color: '#c4543b' },
    { id: 'sam', name: 'Sam', color: '#2f5f8f' },
    { id: 'invites', name: 'Invités', color: '#5d6e3a' },
    { id: 'enfants', name: 'Enfants', color: '#a8742a', kids: true },
  ];

  const state = {
    source: 'demo',   // 'demo' or 'server'
    theme: DEFAULT_THEME, ambient: true, profile: null, home: DEFAULT_HOME,
    libView: 'shelf', kind: 'all', decade: 'all', format: 'all', overlay: null,
  };
  const shelfMemory = {};   // position of each shelf, kept while the page is open

  // ---------- Persistence (one viewer's browser only) ----------

  function load() {
    try {
      const saved = JSON.parse(localStorage.getItem('kino-proto') || '{}');
      const theme = LEGACY_THEMES[saved.theme] || saved.theme;
      if (THEMES.some((t) => t.id === theme)) state.theme = theme;
      if (typeof saved.ambient === 'boolean') state.ambient = saved.ambient;
      if (PROFILES.some((p) => p.id === saved.profile)) state.profile = saved.profile;
      if (saved.libView === 'grid' || saved.libView === 'shelf') state.libView = saved.libView;
      if (Array.isArray(saved.home)) {
        const known = saved.home.filter((h) => SECTIONS.some((s) => s.id === h.id));
        const missing = DEFAULT_HOME.filter((d) => !known.some((h) => h.id === d.id));
        state.home = [...known.map((h) => ({ id: h.id, on: Boolean(h.on) })), ...missing];
      }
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

  function sectionItems(id) {
    if (id === 'recent') return owned().sort(byAdded).slice(0, 20);
    if (id.startsWith('kind:')) return owned().filter((f) => kindOf(f) === id.slice(5)).sort(byAdded);
    return [];
  }
  const resumeItems = () => owned().filter((f) => f.progress || f.resumeAt);

  function duration(min) {
    const h = Math.floor(min / 60);
    const m = min % 60;
    return h ? `${h} h ${String(m).padStart(2, '0')}` : `${m} min`;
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
    if (f.rating === 'TP' || /^(FR-)?(U|TP|0|ALL|G)$/i.test(f.rating)) return 'Tous publics';
    const age = f.rating.match(/(\d{1,2})$/);
    return age ? `−${age[1]} ans` : f.rating;
  }
  /** "1950–2012", "né en 1970" or "" when the dates are unknown. */
  function lifespan(d) {
    if (!d.born) return '';
    return d.died ? `${d.born}–${d.died}` : `né en ${d.born}`;
  }
  function normalize(text) {
    return text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
  }
  function techInfo(f) {
    if (f.tech) return f.tech;
    const lang = lib.dirById[f.dir].lang;
    const subs = 'Français, anglais';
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
    setLibrary, updateDirector, isServer,
    KINDS, SECTIONS, THEMES, PROFILES,
    state, shelfMemory, load, save, kindOf, profile, allowed, visible, owned, filmsOf,
    sectionItems, resumeItems, duration, years, origLine, ratingLabel, lifespan, normalize, techInfo,
    applyLook, setAmbient, nav, go,
  };
})();
