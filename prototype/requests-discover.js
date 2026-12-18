// Kino prototype: « Explorer », the catalogue to browse inside Souhaits (#/wishlist/explorer).
// A tile per streaming platform (its page #/wishlist/explorer/<key>: its films or series, a grid that keeps filling),
// the week's trending titles, and one row per genre on demand. A title already in the library opens its page; the others open
// #/decouvrir, to be requested.
// Each row loads its next titles as it is scrolled near its end (endless rows, up to the service's limit).
// With a mouse, a row is dragged like the home page's shelves (click held, left or right, with a glide on release),
// and ‹ › buttons on its sides move it by a screen (the scrollbar is hidden there).
// API: window.KinoRequestsDiscover = { ROWS, cardHTML, rowHTML, genreChipsHTML, nearEnd, onlyNew, navState, isDrag,
//   glideDistance, sameGenre, withAnime, genreQuery,
//   platformTileHTML, platformFiltersHTML, genreFor, mount(root),
//   mountPlatform(root, key) }.
(function () {
  'use strict';

  const { esc } = window.KinoArt;
  const { t, n } = window.KinoI18n;
  const R = () => window.KinoRequests;

  /** The rows, in the order shown: the service knows these list names only. */
  const ROWS = [
    { list: 'trending', title: 'Tendances de la semaine' },
  ];

  /**
   * One title: its poster, name, kind and year, and where the user stands with it.
   * @param {{ kind: string, tmdbId: number, title: string, year?: number, poster?: string }} result
   * @param {{ id: string } | null} owned the library item, when the title is already there
   * @param {{ status: string } | null} request the user's request for it
   * @param {string} [requestLabel] the words of that request's state
   */
  function cardHTML(result, owned, request, requestLabel = '') {
    const href = owned ? `#/film/${encodeURIComponent(owned.id)}` : `#/decouvrir/${result.kind}/${result.tmdbId}`;
    const badge = owned ? `<span class="req-badge req-badge--available">${t('Dans ta bibliothèque')}</span>`
      : request && request.status !== 'refused' ? `<span class="req-badge req-badge--${esc(request.status)}">${esc(requestLabel)}</span>` : '';
    const poster = result.poster
      ? `<img src="${esc(result.poster)}" alt="" loading="lazy" decoding="async">`
      : `<span class="req-poster-blank" aria-hidden="true">${esc(result.title.slice(0, 1).toUpperCase())}</span>`;
    return `<a class="req-result" href="${esc(href)}">
      <span class="req-result-poster">${poster}</span>
      <span class="req-result-title">${esc(result.title)}</span>
      <span class="small muted">${[result.kind === 'tv' ? t('Série') : t('Film'), result.year].filter(Boolean).join(' · ')}</span>
      ${badge}
    </a>`;
  }

  /** A card with what the library and the user's requests say about it. */
  function card(result) {
    const request = R().mineFor(result.kind, result.tmdbId);
    return cardHTML(result, R().inLibrary(result), request, request ? R().statusOf(request).label : '');
  }

  const itemsHTML = (results) => results.map((r) => `<div role="listitem">${card(r)}</div>`).join('');

  /** One row: its title and the titles in a line that scrolls sideways. */
  function rowHTML(title, results) {
    // The buttons are for the mouse: out of the Tab order (the arrows and the remote already move along the row).
    const nav = (step, label, sign) => `<button type="button" class="req-row-nav req-row-nav--${step < 0 ? 'prev' : 'next'}" data-row-step="${step}" tabindex="-1" aria-label="${label}">${sign}</button>`;
    const body = results.length ? `<div class="req-row-wrap">${nav(-1, t('Titres précédents'), '‹')}<div class="req-row" role="list">${itemsHTML(results)}</div>${nav(1, t('Titres suivants'), '›')}</div>`
      : `<p class="muted small">${t('Rien à montrer pour l’instant.')}</p>`;
    return `<h2 class="eyebrow req-row-head">${esc(title)}</h2>${body}`;
  }

  /** The genres of films or series, as buttons (the one shown pressed). */
  function genreChipsHTML(genres, kind, chosen) {
    const kinds = [['movie', t('Films')], ['tv', t('Séries')], ['anime', t('Animés')]]
      .map(([k, label]) => `<button type="button" class="req-genre" data-genre-kind="${k}" aria-pressed="${k === kind}">${label}</button>`).join('');
    const list = (genres[kind] || [])
      .map((g) => `<button type="button" class="req-genre" data-genre="${g.id}" aria-pressed="${g.id === chosen}">${esc(g.name)}</button>`).join('');
    return `<div class="req-genres" role="group" aria-label="${t('Films, séries ou animés')}">${kinds}</div>
      <div class="req-genres" role="group" aria-label="${t('Genres')}">${list}</div>`;
  }

  const DRAG_START_PX = 6;      // a smaller move is a click on the title
  const GLIDE_MS = 320;         // how far the row keeps going after a quick drag: speed × this
  const GLIDE_MAX_PX = 1600;

  /** Whether the mouse moved far enough, button held, to drag the row instead of clicking a title. */
  const isDrag = (dx) => Math.abs(dx) >= DRAG_START_PX;

  /** How far a row glides on after a drag released at `velocity` (px/ms, + towards the end); 0 for a slow release. */
  function glideDistance(velocity) {
    if (!Number.isFinite(velocity) || Math.abs(velocity) < 0.3) return 0;
    return Math.max(-GLIDE_MAX_PX, Math.min(GLIDE_MAX_PX, Math.round(velocity * GLIDE_MS)));
  }

  /** Click held and moved left or right drags the row (mouse only: fingers already swipe it). */
  function dragToScroll(row) {
    let start = null;   // { x, left, id } while the button is held
    let dragging = false;
    let justDragged = false;
    let last = { x: 0, at: 0, velocity: 0 };
    row.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      start = { x: e.clientX, left: row.scrollLeft, id: e.pointerId };
      dragging = false;
      last = { x: e.clientX, at: e.timeStamp, velocity: 0 };
    });
    row.addEventListener('pointermove', (e) => {
      if (!start || e.pointerId !== start.id) return;
      const dx = e.clientX - start.x;
      if (!dragging) {
        if (!isDrag(dx)) return;
        dragging = true;
        row.setPointerCapture(e.pointerId);
        row.classList.add('is-dragging');
      }
      row.scrollLeft = start.left - dx;
      const dt = e.timeStamp - last.at;
      if (dt > 0) last = { x: e.clientX, at: e.timeStamp, velocity: 0.8 * ((last.x - e.clientX) / dt) + 0.2 * last.velocity };
    });
    const release = (e) => {
      if (!start || e.pointerId !== start.id) return;
      start = null;
      if (!dragging) return;
      dragging = false;
      justDragged = true;   // the click that follows the release is not a click on a title
      setTimeout(() => { justDragged = false; }, 0);
      row.classList.remove('is-dragging');
      const still = e.timeStamp - last.at > 90;   // held still before letting go: no glide
      const glide = still ? 0 : glideDistance(last.velocity);
      if (glide) row.scrollBy({ left: glide, behavior: 'smooth' });
    };
    row.addEventListener('pointerup', release);
    row.addEventListener('pointercancel', release);
    row.addEventListener('click', (e) => { if (justDragged) { e.preventDefault(); e.stopPropagation(); } }, true);
    row.addEventListener('dragstart', (e) => e.preventDefault());   // no ghost image of a poster or link
  }

  /** Which of the ‹ › buttons a row needs: back unless at its start, forward unless at its end with nothing more. */
  const navState = (scrollLeft, clientWidth, scrollWidth, more) => ({
    prev: scrollLeft > 4,
    next: more || scrollLeft + clientWidth < scrollWidth - 4,
  });

  /** Whether a row is scrolled to within one screen of its end (time to load the next titles). */
  const nearEnd = (scrollLeft, clientWidth, scrollWidth) => scrollLeft + 2 * clientWidth >= scrollWidth;

  /** The titles not shown yet (TMDb's pages can repeat one as the list moves); remembers them in `seen`. */
  function onlyNew(seen, results) {
    return results.filter((r) => {
      const key = `${r.kind}:${r.tmdbId}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  // Series genres that make no sense among anime (animation itself, kids, news, reality, soap, talk, politics).
  const NOT_ANIME = [16, 10762, 10763, 10764, 10766, 10767, 10768];

  /** The genres to browse: films, series, and anime (« Tous », then the series genres that fit; id 0 = all anime). */
  function withAnime(genres) {
    const anime = [{ id: 0, name: t('Tous') }, ...(genres.tv || []).filter((g) => !NOT_ANIME.includes(g.id))];
    return { movie: genres.movie || [], tv: genres.tv || [], anime };
  }

  /** The service's list for a kind and a genre, and the row's title. */
  function genreQuery(kind, genre, name) {
    if (kind === 'anime') {
      return { query: { list: 'anime', genre: genre || '' }, title: genre ? t('Animés · {genre}', { genre: name }) : t('Animés') };
    }
    const title = kind === 'tv' ? t('Séries · {genre}', { genre: name }) : t('Films · {genre}', { genre: name });
    return { query: { list: 'genre', kind, genre }, title };
  }

  const PLATFORM_HASH = '#/wishlist/explorer/';

  /** A platform's tile: its logo, its name and how many films and series it has; it opens the platform's page. */
  function platformTileHTML(platform) {
    const { locale } = window.KinoI18n;
    const count = Number.isFinite(platform.count) ? n(platform.count, '{count} film ou série', '{count} films et séries',
      { count: platform.count.toLocaleString(locale) }) : '';
    const logo = platform.logo ? `<img src="${esc(platform.logo)}" alt="" loading="lazy" decoding="async">`
      : `<span class="req-poster-blank" aria-hidden="true">${esc(platform.name.slice(0, 1))}</span>`;
    return `<a class="req-platform" role="listitem" href="${PLATFORM_HASH}${encodeURIComponent(platform.key)}">
      <span class="req-platform-logo">${logo}</span>
      <span class="req-platform-name">${esc(platform.name)}</span>
      ${count ? `<span class="small muted">${esc(count)}</span>` : ''}
    </a>`;
  }

  /** « Plateformes de streaming »: a tile per platform. */
  async function mountPlatforms(section, alive) {
    const tiles = section.querySelector('[data-platform-tiles]');
    try {
      const platforms = await R().platforms();
      if (alive()) tiles.innerHTML = `<div class="req-platforms" role="list">${platforms.map(platformTileHTML).join('')}</div>`;
    } catch (err) {
      if (alive()) tiles.innerHTML = `<p class="muted small" role="alert">${esc(err.message)}</p>`;
    }
  }

  /** A grid of titles that adds the next page as its end comes near (one platform's catalogue). */
  function fillGrid(slot, query, alive) {
    const fillTicket = (slot.dataset.ticket = String(Number(slot.dataset.ticket || 0) + 1));
    const current = () => alive() && slot.dataset.ticket === fillTicket;
    if (slot.offsetHeight) slot.style.minHeight = `${slot.offsetHeight}px`;
    slot.innerHTML = '<div class="req-results" role="list"></div><div class="req-grid-end"></div>';
    const grid = slot.firstElementChild;
    const end = slot.lastElementChild;
    const seen = new Set();
    let page = 0;
    let more = true;
    let busy = false;
    const watcher = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) next(); }, { rootMargin: '0px 0px 800px 0px' });
    async function next() {
      if (!current()) { watcher.disconnect(); return; }
      if (!more || busy) return;
      busy = true;
      end.innerHTML = `<p class="muted small" role="status">${t('Chargement…')}</p>`;
      try {
        const out = await R().discover({ ...query, page: page + 1 });
        if (!current()) return;
        page += 1;
        more = out.more;
        grid.insertAdjacentHTML('beforeend', itemsHTML(onlyNew(seen, out.results)));
        slot.style.minHeight = '';
        end.innerHTML = !more && !grid.children.length ? `<p class="muted">${t('Rien à montrer pour l’instant.')}</p>` : '';
        if (!more) watcher.disconnect();
      } catch (err) {
        end.innerHTML = `<p class="muted small" role="alert">${esc(err.message)}</p>
          <button type="button" class="req-genre" data-grid-retry>${t('Réessayer')}</button>`;
        end.querySelector('[data-grid-retry]').addEventListener('click', next);
      } finally {
        busy = false;
      }
      // Still at the bottom (a tall screen): the observer only fires on a change, so ask again.
      if (current() && more && end.getBoundingClientRect().top < innerHeight + 800 && !end.querySelector('[data-grid-retry]')) next();
    }
    watcher.observe(end);
    next();
  }

  /** One platform's page: its films or its series, as a grid that keeps filling as the page scrolls. */
  const PLATFORM_SORTS = [['popular', 'Populaires'], ['newest', 'Plus récents'], ['oldest', 'Plus anciens'], ['rated', 'Mieux notés']];

  /** A labelled row of choices, the chosen one pressed. */
  const choicesHTML = (label, name, options, chosen) => `<div class="req-filter">
      <span class="req-filter-label small muted">${label}</span>
      <div class="req-genres" role="group" aria-label="${label}">${options
        .map(([value, text]) => `<button type="button" class="req-genre" data-${name}="${esc(value)}" aria-pressed="${String(value) === String(chosen)}">${esc(text)}</button>`)
        .join('')}</div></div>`;

  /** A platform page's filters: films or series, the order (popular, newest…) and a genre among that kind's. */
  function platformFiltersHTML({ kind, sort, genre }, genres) {
    const genreList = genres?.[kind] || [];
    return choicesHTML(t('Afficher'), 'platform-kind', [['movie', t('Films')], ['tv', t('Séries')]], kind)
      + choicesHTML(t('Trier par'), 'platform-sort', PLATFORM_SORTS.map(([v, text]) => [v, t(text)]), sort)
      + (genreList.length ? choicesHTML(t('Genre'), 'platform-genre', [['', t('Tous')], ...genreList.map((g) => [g.id, g.name])], genre) : '');
  }

  /** The genre kept when switching films ↔ series: the same name if the other kind has it, else all genres (''). */
  function genreFor(genres, fromKind, genre, toKind) {
    if (genre === '' || genre === null || genre === undefined) return '';
    const name = (genres?.[fromKind] || []).find((g) => String(g.id) === String(genre))?.name;
    const same = (genres?.[toKind] || []).find((g) => g.name === name);
    return same ? String(same.id) : '';
  }

  async function mountPlatform(root, key) {
    const alive = () => document.contains(root);
    root.innerHTML = `<p class="muted small" role="status">${t('Chargement…')}</p>`;
    let platform = null;
    try {
      platform = (await R().platforms()).find((p) => p.key === key) || null;
    } catch (err) {
      if (alive()) root.innerHTML = `<p class="muted" role="alert">${esc(err.message)}</p>`;
      return;
    }
    if (!alive()) return;
    if (!platform) {
      root.innerHTML = `<p class="muted" role="alert">${t('Cette plateforme n’existe pas.')}</p>
        <p><a class="btn" href="#/wishlist/explorer">${t('Toutes les plateformes')}</a></p>`;
      return;
    }
    let filters = { kind: 'movie', sort: 'popular', genre: '' };
    let genres = null;
    root.innerHTML = `<p class="small"><a href="#/wishlist/explorer">‹ ${t('Toutes les plateformes')}</a></p>
      <header class="req-platform-head">
        <span class="req-platform-logo">${platform.logo ? `<img src="${esc(platform.logo)}" alt="">` : ''}</span>
        <h2 class="display req-platform-title">${esc(platform.name)}</h2></header>
      <div class="req-filters" data-platform-filters>${platformFiltersHTML(filters, genres)}</div>
      <div data-platform-grid></div>`;
    const bar = root.querySelector('[data-platform-filters]');
    const grid = root.querySelector('[data-platform-grid]');
    const show = () => fillGrid(grid, { list: 'platform', platform: key, ...filters }, alive);
    const draw = (focus) => {
      bar.innerHTML = platformFiltersHTML(filters, genres);
      if (focus) bar.querySelector(`[data-${focus}][aria-pressed="true"]`)?.focus({ preventScroll: true });
    };
    bar.addEventListener('click', (e) => {
      const button = e.target.closest('button');
      if (!button) return;
      const { platformKind, platformSort, platformGenre } = button.dataset;
      let next = filters;
      if (platformKind !== undefined && platformKind !== filters.kind) {
        // A genre shared by films and series stays chosen (Drame → Drame); otherwise all genres.
        next = { ...filters, kind: platformKind, genre: genreFor(genres, filters.kind, filters.genre, platformKind) };
      } else if (platformSort !== undefined && platformSort !== filters.sort) next = { ...filters, sort: platformSort };
      else if (platformGenre !== undefined && platformGenre !== String(filters.genre)) next = { ...filters, genre: platformGenre };
      if (next === filters) return;
      const focus = platformKind !== undefined ? 'platform-kind' : platformSort !== undefined ? 'platform-sort' : 'platform-genre';
      filters = next;
      draw(focus);
      show();
    });
    show();
    try {
      genres = await R().genres();
      if (alive()) draw();
    } catch { /* no genre choice then: the rest works */ }
  }

  /** The same genre among the other kind's (« Drame » films → « Drame » series), else that kind's first; null if none. */
  function sameGenre(genres, fromKind, id, toKind) {
    const name = (genres[fromKind] || []).find((g) => g.id === id)?.name;
    const list = genres[toKind] || [];
    return (list.find((g) => g.name === name) || list[0])?.id ?? null;
  }

  /** Fills one row, then adds the next titles as it is scrolled near its end; says plainly what failed. */
  async function fill(slot, title, query, alive) {
    // A row refilled (another genre) keeps its height while it loads: the page shrinking under a reader at the bottom
    // would scroll it back up.
    if (slot.offsetHeight) slot.style.minHeight = `${slot.offsetHeight}px`;
    slot.innerHTML = `<h2 class="eyebrow req-row-head">${esc(title)}</h2><p class="muted small" role="status">${t('Chargement…')}</p>`;
    const fillTicket = (slot.dataset.ticket = String(Number(slot.dataset.ticket || 0) + 1));
    const current = () => alive() && slot.dataset.ticket === fillTicket;   // a newer genre replaces this one
    const settle = () => { slot.style.minHeight = ''; };
    const seen = new Set();
    let page = 1;
    let more = false;
    try {
      const out = await R().discover({ ...query, page });
      if (!current()) return;
      more = out.more;
      slot.innerHTML = rowHTML(title, onlyNew(seen, out.results));
      settle();
    } catch (err) {
      if (current()) { slot.innerHTML = `<h2 class="eyebrow req-row-head">${esc(title)}</h2><p class="muted small" role="alert">${esc(err.message)}</p>`; settle(); }
      return;
    }
    const row = slot.querySelector('.req-row');
    if (!row) return;
    let busy = false;
    const prevButton = slot.querySelector('[data-row-step="-1"]');
    const nextButton = slot.querySelector('[data-row-step="1"]');
    const paintNav = () => {
      const state = navState(row.scrollLeft, row.clientWidth, row.scrollWidth, more);
      prevButton.hidden = !state.prev;
      nextButton.hidden = !state.next;
    };
    row.parentElement.addEventListener('click', (e) => {   // the row's own wrapper: a refilled genre row starts afresh
      const step = Number(e.target.closest('[data-row-step]')?.dataset.rowStep);
      if (step) row.scrollBy({ left: step * row.clientWidth * 0.9, behavior: 'smooth' });
    });
    const loadMore = async () => {
      if (!more || busy || !current() || !nearEnd(row.scrollLeft, row.clientWidth, row.scrollWidth)) return;
      busy = true;
      row.querySelector('.req-row-more')?.remove();
      row.insertAdjacentHTML('beforeend', `<div class="req-row-more" role="listitem"><span class="muted small" role="status">${t('Chargement…')}</span></div>`);
      let failed = false;
      try {
        const out = await R().discover({ ...query, page: page + 1 });
        if (!current()) return;
        page += 1;
        more = out.more;
        row.querySelector('.req-row-more')?.remove();
        row.insertAdjacentHTML('beforeend', itemsHTML(onlyNew(seen, out.results)));
        paintNav();
      } catch {
        failed = true;
        // Stays at the end of the row: a click (or OK on the remote) tries again.
        const end = row.querySelector('.req-row-more');
        if (end) end.innerHTML = `<button type="button" class="req-genre" data-more-retry>${t('Réessayer')}</button>`;
      } finally {
        busy = false;
      }
      if (!failed) loadMore();   // a wide screen can still show the end of the row
    };
    dragToScroll(row);
    row.addEventListener('scroll', () => { paintNav(); loadMore(); }, { passive: true });
    paintNav();
    row.addEventListener('click', (e) => { if (e.target.closest('[data-more-retry]')) loadMore(); });
    loadMore();
  }

  /** Draws the catalogue in `root`; stops filling it once the user has left the page. */
  async function mount(root) {
    const alive = () => document.contains(root);
    // The platforms first, then what is trending, then by genre (the owner's order).
    root.innerHTML = `<section class="req-discover-row req-discover-platforms" aria-label="${t('Plateformes de streaming')}">
        <h2 class="eyebrow req-row-head">${t('Plateformes de streaming')}</h2><div data-platform-tiles></div></section>
      ${ROWS.map((row) => `<section class="req-discover-row" data-row="${row.list}"></section>`).join('')}
      <section class="req-discover-row req-discover-genres" aria-label="${t('Par genre')}">
        <h2 class="eyebrow req-row-head">${t('Par genre')}</h2><div data-genre-chips></div><div data-genre-row></div></section>`;
    R().list().catch(() => []);   // the states of the user's requests, for the badges
    for (const row of ROWS) fill(root.querySelector(`[data-row="${row.list}"]`), t(row.title), { list: row.list }, alive);
    mountPlatforms(root.querySelector('.req-discover-platforms'), alive);

    const chips = root.querySelector('[data-genre-chips]');
    const genreRow = root.querySelector('[data-genre-row]');
    let genres = { movie: [], tv: [] };
    let kind = 'movie';
    let chosen = null;
    const draw = () => { chips.innerHTML = genreChipsHTML(genres, kind, chosen); };
    try {
      genres = withAnime(await R().genres());
      if (!alive()) return;
      draw();
    } catch (err) {
      if (alive()) chips.innerHTML = `<p class="muted small" role="alert">${esc(err.message)}</p>`;
      return;
    }
    chips.addEventListener('click', (e) => {
      const button = e.target.closest('button');
      if (!button) return;
      if (button.dataset.genreKind) {
        if (button.dataset.genreKind === kind) return;
        // A genre already shown follows to films or series, so the row stays (and the page does not jump).
        const to = button.dataset.genreKind;
        // Anime shows all of them at once; otherwise a genre already shown follows.
        const next = chosen === null ? (to === 'anime' ? 0 : null) : sameGenre(genres, kind, chosen, to);
        kind = button.dataset.genreKind;
        chosen = next;
      } else {
        chosen = Number(button.dataset.genre);
      }
      draw();
      if (chosen !== null) {
        const name = genres[kind].find((g) => g.id === chosen)?.name || '';
        const { query, title } = genreQuery(kind, chosen, name);
        fill(genreRow, title, query, alive);
      }
      chips.querySelector(button.dataset.genreKind ? `[data-genre-kind="${kind}"]` : `[data-genre="${chosen}"]`)?.focus({ preventScroll: true });
    });
  }

  window.KinoRequestsDiscover = { ROWS, cardHTML, rowHTML, genreChipsHTML, nearEnd, onlyNew, navState, isDrag, glideDistance, sameGenre, withAnime, genreQuery, platformTileHTML, platformFiltersHTML, genreFor, mount, mountPlatform };
})();
