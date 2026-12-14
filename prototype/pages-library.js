// Kino prototype: the library page (all titles, filtered by category, decade, genre and format).
(function () {
  'use strict';

  const S = window.KinoStore;
  const UI = window.KinoUI;
  const { FORMAT_LABEL, esc } = window.KinoArt;
  const { mountShelf } = window.KinoShelf;
  const { t, n } = window.KinoI18n;
  const { state } = S;
  const openTitle = (f) => S.go(`#/film/${f.id}`);

  // Genre chips: the most common ones first; the rest behind « Plus de genres ».
  const TOP_GENRES = 8;          // shown on a wide screen
  const TOP_GENRES_NARROW = 4;   // shown on a phone (library.css hides the others)
  let genresExpanded = false;    // kept while the app is open, like the filters

  const decadeOf = (f) => Math.floor(f.year / 10) * 10;
  const pressed = (group, value) => String(state[group] ?? 'all') === String(value);

  const SORT_OPTIONS = [
    ['year', t('Année')],
    ['recent', t('Ajouts récents')],
    ['runtime', t('Durée')],
    ['title', t('Titre')],
  ];
  const QUICK_OPTIONS = [
    ['all', t('Tous')],
    ['unseen', t('Non vus')],
    ['short', t('Moins d’1 h 45')],
    ['hdr', 'HDR'],
  ];

  function chip(group, value, label, extraClass = '') {
    return `<button class="chip${extraClass}" type="button" data-group="${group}" data-value="${esc(value)}" aria-pressed="${pressed(group, value)}">${esc(label)}</button>`;
  }

  /** Genres present in the pool, the most common first (ties in alphabetical order). */
  function genresByCount(pool) {
    const counts = new Map();
    pool.forEach((f) => new Set(S.genresOf(f)).forEach((g) => counts.set(g, (counts.get(g) || 0) + 1)));
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], window.KinoI18n.locale))
      .map(([g]) => g);
  }

  function genreChips(genres) {
    if (!genres.length) return '';
    const chips = genres.map((g, i) => {
      const chosen = state.genre === g;
      if (i >= TOP_GENRES && !genresExpanded && !chosen) return '';
      const wideOnly = i >= TOP_GENRES_NARROW && !genresExpanded && !chosen;
      return chip('genre', g, g, wideOnly ? ' chip-wide-only' : '');
    }).join('');
    let toggle = '';
    if (genres.length > TOP_GENRES_NARROW) {
      // With 5 to 8 genres, everything fits on a wide screen: the toggle is only for phones.
      const narrowOnly = !genresExpanded && genres.length <= TOP_GENRES ? ' chip-narrow-only' : '';
      toggle = `<button class="chip chip-more${narrowOnly}" type="button" data-genre-toggle aria-expanded="${genresExpanded}">${genresExpanded ? t('Moins de genres') : t('Plus de genres')}</button>`;
    }
    return `<div class="chips genre-chips" role="group" aria-label="${t('Genre')}">${chip('genre', 'all', t('Tous'))}${chips}${toggle}</div>`;
  }

  function filterPool(pool) {
    const quick = state.libQuick || 'all';
    const sort = state.libSort || 'year';
    const list = pool
      .filter((f) => state.decade === 'all' || decadeOf(f) === Number(state.decade))
      .filter((f) => state.genre === 'all' || S.genresOf(f).includes(state.genre))
      .filter((f) => state.format === 'all' || f.format === state.format)
      .filter((f) => {
        if (quick === 'unseen') return !f.watched;
        if (quick === 'short') return f.runtime > 0 && f.runtime <= 105;
        if (quick === 'hdr') return Boolean(f.tech?.hdr);
        return true;
      });
    if (sort === 'recent') return list.sort((a, b) => (b.added || 0) - (a.added || 0) || b.year - a.year);
    if (sort === 'runtime') return list.sort((a, b) => (a.runtime || 9999) - (b.runtime || 9999) || a.title.localeCompare(b.title, window.KinoI18n.locale));
    if (sort === 'title') return list.sort((a, b) => a.title.localeCompare(b.title, window.KinoI18n.locale));
    return list.sort((a, b) => a.year - b.year);
  }

  function pageHTML(list, decades, genres, hasHdr) {
    if (!state.libQuick) state.libQuick = 'all';
    if (!state.libSort) state.libSort = 'year';
    const quickChoices = QUICK_OPTIONS.filter(([id]) => id !== 'hdr' || hasHdr);
    return `<div class="page">
      <header class="page-head">
        <div><h1 class="display">${t('Bibliothèque')}</h1><p class="muted" style="margin:6px 0 0">${n(list.length, '{n} titre', '{n} titres')}</p></div>
        <div class="chips" role="group" aria-label="${t('Affichage')}">${chip('libView', 'shelf', t('Étagère'))}${chip('libView', 'grid', t('Grille'))}</div>
      </header>
      <div class="toolbar">
        <div class="chips" role="group" aria-label="${t('Catégorie')}">${chip('kind', 'all', t('Tout'))}${S.KINDS.map((k) => chip('kind', k.id, k.label)).join('')}</div>
        <div class="chips" role="group" aria-label="${t('Filtre rapide')}">${quickChoices.map(([id, label]) => chip('libQuick', id, label)).join('')}</div>
        <div class="chips" role="group" aria-label="${t('Tri')}">${SORT_OPTIONS.map(([id, label]) => chip('libSort', id, label)).join('')}</div>
        <div class="chips" role="group" aria-label="${t('Décennie')}">${chip('decade', 'all', t('Toutes'))}${decades.map((d) => chip('decade', d, `${d}s`)).join('')}</div>
        <div class="chips" role="group" aria-label="${t('Format')}">${chip('format', 'all', t('Tous formats'))}${['4K', 'BD', 'DVD'].map((f) => chip('format', f, FORMAT_LABEL[f])).join('')}</div>
        ${genreChips(genres)}
      </div>
    </div>
    <div id="library-view"></div>`;
  }

  /** Re-renders, then puts the focus back on the control that was used (keyboard / TV remote). */
  function rerenderKeepingFocus(selector) {
    renderLibrary();
    document.querySelector(selector)?.focus({ preventScroll: true });
  }

  function bindToolbar() {
    document.querySelectorAll('#main [data-group]').forEach((b) => b.addEventListener('click', () => {
      const { group, value } = b.dataset;
      state[group] = value;
      if (group === 'libView') S.save();
      if (group === 'kind') S.go('#/library');
      rerenderKeepingFocus(`#main [data-group="${group}"][data-value="${CSS.escape(value)}"]`);
    }));
    document.querySelector('#main [data-genre-toggle]')?.addEventListener('click', () => {
      genresExpanded = !genresExpanded;
      rerenderKeepingFocus('#main [data-genre-toggle]');
    });
  }

  function mountView(list) {
    const view = document.getElementById('library-view');
    if (state.libView === 'grid') {
      view.className = 'page';
      view.innerHTML = list.length ? `<div class="cover-grid">${list.map(UI.gridItem).join('')}</div>` : `<p class="shelf-empty">${t('Aucun titre ne correspond.')}</p>`;
      return;
    }
    const key = `library:${state.kind}:${state.libQuick || 'all'}:${state.libSort || 'year'}:${state.decade}:${state.genre}:${state.format}`;
    mountShelf(view, list, {
      directors: S.dirById, onOpen: openTitle,
      label: t('Bibliothèque'), memory: (S.shelfMemory[key] ||= {}), onChange: (f) => S.setAmbient(f.color),
    });
  }

  function renderLibrary(kindArg) {
    if (kindArg && S.KINDS.some((k) => k.id === kindArg)) state.kind = kindArg;
    const pool = S.owned().filter((f) => state.kind === 'all' || S.kindOf(f) === state.kind);
    const decades = [...new Set(pool.filter((f) => f.year > 0).map(decadeOf))].sort((a, b) => a - b);
    if (state.decade !== 'all' && !decades.includes(Number(state.decade))) state.decade = 'all';
    const genres = genresByCount(pool);
    if (state.genre !== 'all' && !genres.includes(state.genre)) state.genre = 'all';
    const hasHdr = pool.some((f) => Boolean(f.tech?.hdr));
    if (state.libQuick === 'hdr' && !hasHdr) state.libQuick = 'all';
    const list = filterPool(pool);
    UI.page('library', pageHTML(list, decades, genres, hasHdr));
    bindToolbar();
    mountView(list);
  }

  window.KinoLibraryPage = { renderLibrary };
})();
