// Kino prototype: « Ce soir… » picks one or three films to watch tonight from the user's own library.
(function () {
  'use strict';

  const S = window.KinoStore;
  const UI = window.KinoUI;
  const { esc } = window.KinoArt;
  const { t, n } = window.KinoI18n;

  const SHORT_MAX = 90;   // « Moins de 1 h 30 »
  const MEDIUM_MAX = 120; // « Moins de 2 h »
  const SYNOPSIS_MAX = 220;
  const DURATIONS = [
    { id: 'any', label: t('Peu importe'), max: Infinity },
    { id: 'short', label: t('Moins de 1 h 30'), max: SHORT_MAX },
    { id: 'medium', label: t('Moins de 2 h'), max: MEDIUM_MAX },
  ];
  const DEFAULT_FILTERS = Object.freeze({ unseen: true, genre: 'all', duration: 'any', decade: 'all', only4k: false });
  const FILTER_NAMES = { unseen: t('« Pas encore vu »'), genre: t('le genre'), duration: t('la durée'), decade: t('l\'époque'), only4k: t('« 4K seulement »') };

  // In memory only: filters, number of films, and the last draw (to avoid repeating it).
  let filters = { ...DEFAULT_FILTERS };
  let count = 1;
  let lastDraw = [];
  let hasDrawn = false;

  const decadeOf = (f) => Math.floor(f.year / 10) * 10;
  const isMovie = (f) => S.kindOf(f) !== 'serie';
  const isUnseen = (f) => !f.played && !f.playCount;
  const moviePool = () => S.owned().filter(isMovie);

  const matchers = {
    unseen: (f, v) => !v || isUnseen(f),
    genre: (f, v) => v === 'all' || S.genresOf(f).includes(v),
    // An unknown runtime never counts as "short".
    duration: (f, v) => v === 'any' || (f.runtime > 0 && (DURATIONS.find((d) => d.id === v)?.max ?? Infinity) > f.runtime),
    decade: (f, v) => v === 'all' || decadeOf(f) === Number(v),
    only4k: (f, v) => !v || f.format === '4K',
  };

  function matching(pool, active) {
    return pool.filter((f) => Object.keys(matchers).every((k) => matchers[k](f, active[k])));
  }

  /** Names of the active filters that, once removed alone, would give at least one film. */
  function looseningHints(pool) {
    return Object.keys(DEFAULT_FILTERS)
      .filter((k) => filters[k] !== (k === 'unseen' ? false : DEFAULT_FILTERS[k]))
      .filter((k) => matching(pool, { ...filters, [k]: k === 'unseen' ? false : DEFAULT_FILTERS[k] }).length > 0)
      .map((k) => FILTER_NAMES[k]);
  }

  function shuffled(list) {
    const copy = [...list];
    for (let i = copy.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  /** Picks `n` films, avoiding the previous draw whenever other choices exist. */
  function pick(pool, n, previous) {
    const fresh = shuffled(pool.filter((f) => !previous.includes(f.id)));
    const repeats = shuffled(pool.filter((f) => previous.includes(f.id)));
    return [...fresh, ...repeats].slice(0, n);
  }

  // ---------- Rendering ----------

  function chip(group, value, label) {
    const on = String(filters[group]) === String(value);
    return `<button class="chip" type="button" data-group="${group}" data-value="${esc(value)}" aria-pressed="${on}">${esc(label)}</button>`;
  }

  function toggle(group, label) {
    return `<div class="chips" role="group" aria-label="${esc(label)}"><button class="chip" type="button" data-toggle="${group}" aria-pressed="${filters[group]}">${esc(label)}</button></div>`;
  }

  function group(label, chips) {
    return `<div class="tonight-group"><span class="tonight-label">${esc(label)}</span><div class="chips" role="group" aria-label="${esc(label)}">${chips}</div></div>`;
  }

  function filtersHTML(pool) {
    const genres = [...new Set(pool.flatMap((f) => S.genresOf(f)))].sort((a, b) => a.localeCompare(b, window.KinoI18n.locale));
    const decades = [...new Set(pool.filter((f) => f.year).map(decadeOf))].sort();
    return `<div class="tonight-filters">
      <div class="tonight-group">${toggle('unseen', t('Pas encore vu'))}${toggle('only4k', t('4K seulement'))}</div>
      ${group(t('Genre'), chip('genre', 'all', t('Tous')) + genres.map((g) => chip('genre', g, g)).join(''))}
      ${group(t('Durée'), DURATIONS.map((d) => chip('duration', d.id, d.label)).join(''))}
      ${group(t('Époque'), chip('decade', 'all', t('Toutes')) + decades.map((d) => chip('decade', d, `${d}s`)).join(''))}
      ${group(t('Combien'), [1, 3].map((num) => `<button class="chip" type="button" data-count="${num}" aria-pressed="${count === num}">${n(num, '{n} film', '{n} films')}</button>`).join(''))}
    </div>`;
  }

  function cardHTML(f) {
    const dir = S.dirById[f.dir]?.name;
    const meta = [S.years(f), f.runtime ? S.duration(f.runtime) : '', dir].filter(Boolean).map(esc).join(' · ');
    const synopsis = (f.synopsis || '').length > SYNOPSIS_MAX ? `${f.synopsis.slice(0, SYNOPSIS_MAX).trimEnd()}…` : f.synopsis || '';
    const badges = window.KinoBadges ? window.KinoBadges.html(f, { max: 3 }) : '';
    return `<article class="tonight-card">
      <a class="tonight-cover" href="#/film/${esc(f.id)}" aria-label="${esc(t('{title}, voir la fiche', { title: f.title }))}" tabindex="-1">${UI.thumb(f)}</a>
      <div class="tonight-body">
        <h3 class="display tonight-title">${esc(f.title)}</h3>
        <p class="meta">${meta}</p>
        ${badges}
        ${synopsis ? `<p class="tonight-synopsis">${esc(synopsis)}</p>` : ''}
        <div class="actions">
          ${S.isServer() ? `<button class="btn btn-primary" type="button" data-play="${esc(f.id)}">${UI.ICONS.play}${t('Lecture')}</button>` : ''}
          <a class="btn" href="#/film/${esc(f.id)}">${t('Voir la fiche')}</a>
        </div>
      </div>
    </article>`;
  }

  function emptyHTML(pool) {
    const hints = looseningHints(pool);
    const advice = hints.length
      ? t('Essaie de relâcher {filters}.', { filters: hints.join(` ${t('ou')} `) })
      : t('Assouplis un ou plusieurs filtres pour élargir le choix.');
    return `<div class="tonight-empty" role="status"><p><strong>${t('Rien ne correspond pour ce soir.')}</strong></p><p class="muted">${esc(advice)}</p></div>`;
  }

  function resultHTML(films, pool) {
    if (!hasDrawn) return '';
    if (!films.length) return emptyHTML(pool);
    const title = films.length > 1 ? t('Voilà tes films pour ce soir') : t('Voilà ton film pour ce soir');
    return `<h2 class="tonight-result-title display" tabindex="-1">${title}</h2>
      <div class="tonight-cards" data-count="${films.length}">${films.map(cardHTML).join('')}</div>
      <p class="tonight-again"><button class="btn" type="button" data-draw>${t('Relancer')}</button></p>`;
  }

  function currentFilms() {
    return lastDraw.map((id) => S.filmById[id]).filter(Boolean);
  }

  function pageHTML(pool) {
    const total = matching(pool, filters).length;
    return `<div class="page tonight">
      <header class="page-head"><div><h1 class="display">${t('Ce soir…')}</h1>
        <p class="muted" style="margin:6px 0 0">${t('Dis-nous ce que tu as envie de voir, on tire au sort dans ta collection.')}</p></div></header>
      ${filtersHTML(pool)}
      <p class="tonight-count muted" aria-live="polite">${n(total, '{n} film possible', '{n} films possibles')}</p>
      <p><button class="btn btn-primary tonight-draw" type="button" data-draw>${t('Tirer au sort')}</button></p>
      <div id="tonight-result" class="tonight-result" tabindex="-1">${resultHTML(currentFilms(), pool)}</div>
    </div>`;
  }

  // ---------- Behaviour ----------

  function draw(pool) {
    const films = pick(matching(pool, filters), count, lastDraw);
    lastDraw = films.map((f) => f.id);
    hasDrawn = true;
  }

  function showResult(pool) {
    const box = document.getElementById('tonight-result');
    box.innerHTML = resultHTML(currentFilms(), pool);
    box.classList.remove('is-revealed');
    void box.offsetWidth; // restart the reveal animation
    box.classList.add('is-revealed');
    box.querySelector('.tonight-result-title, [role="status"]')?.focus({ preventScroll: false });
    bindResult(box);
  }

  function bindResult(box) {
    box.querySelectorAll('[data-play]').forEach((b) => b.addEventListener('click', () => {
      const film = S.filmById[b.dataset.play];
      if (film) UI.openPlayer(film, { sourceEl: b.closest('.tonight-card')?.querySelector('.thumb') });
    }));
    box.querySelectorAll('[data-draw]').forEach((b) => b.addEventListener('click', () => {
      draw(moviePool());
      showResult(moviePool());
    }));
  }

  /** A filter changed: the old draw no longer reflects the choices, so it is cleared. */
  function changeFilters(next, selector) {
    filters = next;
    lastDraw = [];
    hasDrawn = false;
    render();
    document.querySelector(selector)?.focus({ preventScroll: true });
  }

  function bindFilters() {
    const root = document.getElementById('main');
    root.querySelectorAll('[data-group]').forEach((b) => b.addEventListener('click', () => {
      const { group: g, value } = b.dataset;
      changeFilters({ ...filters, [g]: value }, `#main [data-group="${g}"][data-value="${CSS.escape(value)}"]`);
    }));
    root.querySelectorAll('[data-toggle]').forEach((b) => b.addEventListener('click', () => {
      const key = b.dataset.toggle;
      changeFilters({ ...filters, [key]: !filters[key] }, `#main [data-toggle="${key}"]`);
    }));
    root.querySelectorAll('[data-count]').forEach((b) => b.addEventListener('click', () => {
      count = Number(b.dataset.count);
      changeFilters(filters, `#main [data-count="${count}"]`);
    }));
    root.querySelector('.tonight-draw')?.addEventListener('click', () => {
      draw(moviePool());
      showResult(moviePool());
    });
  }

  function render() {
    const pool = moviePool();
    if (!pool.length) {
      UI.page('tonight', `<div class="page"><header class="page-head"><h1 class="display">${t('Ce soir…')}</h1></header><p class="shelf-empty">${t('Ta bibliothèque ne contient pas encore de film à tirer au sort.')}</p></div>`);
      return;
    }
    UI.page('tonight', pageHTML(pool));
    bindFilters();
    bindResult(document.getElementById('tonight-result'));
  }

  window.KinoTonightPage = { render };
})();
