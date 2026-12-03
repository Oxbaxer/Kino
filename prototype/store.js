// Kino prototype: state, preferences and data helpers shared by every page.
(function () {
  'use strict';

  const { directors, films } = window.KINO_DATA;
  const filmById = Object.fromEntries(films.map((f) => [f.id, f]));
  const dirById = Object.fromEntries(directors.map((d) => [d.id, d]));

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

  const THEMES = [
    { id: 'velours', name: 'Velours', desc: 'Bordeaux profond et or, comme les fauteuils d’une salle.', bg: '#2b0b12', accent: '#e9b44c', fg: '#f6e9d7' },
    { id: 'cobalt', name: 'Cobalt', desc: 'Bleu encre et orange vif, comme une affiche sérigraphiée.', bg: '#0c1a4d', accent: '#ff7a45', fg: '#f3ecdf' },
    { id: 'salle', name: 'Salle obscure', desc: 'Noir chaud et rouge signal, pour les séances de nuit.', bg: '#141110', accent: '#e8553f', fg: '#ede6dc' },
    { id: 'papier', name: 'Papier', desc: 'Papier crème et bleu cobalt, pour la journée.', bg: '#ece8e0', accent: '#1f3fb0', fg: '#141414' },
  ];

  const PROFILES = [
    { id: 'alex', name: 'Alex', color: '#c4543b' },
    { id: 'sam', name: 'Sam', color: '#2f5f8f' },
    { id: 'invites', name: 'Invités', color: '#5d6e3a' },
    { id: 'enfants', name: 'Enfants', color: '#a8742a', kids: true },
  ];

  const state = {
    theme: 'velours', ambient: true, profile: null, home: DEFAULT_HOME,
    libView: 'shelf', kind: 'all', decade: 'all', format: 'all', overlay: null,
  };
  const shelfMemory = {};   // position of each shelf, kept while the page is open

  // ---------- Persistence (one viewer's browser only) ----------

  function load() {
    try {
      const saved = JSON.parse(localStorage.getItem('kino-proto') || '{}');
      if (THEMES.some((t) => t.id === saved.theme)) state.theme = saved.theme;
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
  const profile = () => PROFILES.find((p) => p.id === state.profile);
  const allowed = (f) => !profile()?.kids || f.rating === 'TP';
  const visible = (list) => list.filter(allowed);
  const owned = () => visible(films.filter((f) => f.owned));
  const byAdded = (a, b) => b.added - a.added;
  const filmsOf = (dirId) => visible(films.filter((f) => f.dir === dirId)).sort((a, b) => a.year - b.year);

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
    return kindOf(f) === 'serie' ? `${f.year}–${f.yearEnd ?? ''}` : String(f.year);
  }
  function origLine(f) {
    return f.original ? `${f.original}${f.script ? ' / ' + f.script : ''}` : dirById[f.dir].country;
  }
  function ratingLabel(f) {
    return f.rating === 'TP' ? 'Tous publics' : `${f.rating.replace('-', '−')} ans`;
  }
  function normalize(text) {
    return text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
  }
  function techInfo(f) {
    const lang = dirById[f.dir].lang;
    if (f.format === '4K') {
      return { edition: `4K UHD · HDR10${f.year >= 2019 ? ' · Dolby Vision' : ''}`, audio: `${lang} Dolby Atmos (TrueHD 7.1)` };
    }
    if (f.format === 'DVD') return { edition: 'DVD · 576p', audio: `${lang} Dolby Digital 2.0` };
    return { edition: 'Blu-ray · 1080p', audio: `${lang} DTS-HD MA ${f.year < 1975 ? '1.0' : '2.0'}` };
  }

  // ---------- Look ----------

  function applyLook() {
    const root = document.documentElement;
    root.dataset.kinoTheme = state.theme;
    root.dataset.ambient = state.ambient ? 'on' : 'off';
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
    directors, films, filmById, dirById, KINDS, SECTIONS, THEMES, PROFILES,
    state, shelfMemory, load, save, kindOf, profile, allowed, visible, owned, filmsOf,
    sectionItems, resumeItems, duration, years, origLine, ratingLabel, normalize, techInfo,
    applyLook, setAmbient, nav, go,
  };
})();
