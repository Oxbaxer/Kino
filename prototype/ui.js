// Kino prototype: page shell (top bar, footer), icons, thumbnails and overlays (search, player).
(function () {
  'use strict';

  const S = window.KinoStore;
  const { esc, coverHTML, motif } = window.KinoArt;
  const { t } = window.KinoI18n;

  const stroke = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const ICONS = {
    search: stroke('<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>'),
    gear: stroke('<circle cx="12" cy="12" r="3"/><path d="M12 2.8v2.4M12 18.8v2.4M21.2 12h-2.4M5.2 12H2.8M18.5 5.5l-1.7 1.7M7.2 16.8l-1.7 1.7M18.5 18.5l-1.7-1.7M7.2 7.2L5.5 5.5"/>'),
    back: stroke('<path d="M15 5l-7 7 7 7"/>'),
    plus: stroke('<path d="M12 5v14M5 12h14"/>'),
    close: stroke('<path d="M6 6l12 12M18 6L6 18"/>'),
    up: stroke('<path d="M12 19V5M6 11l6-6 6 6"/>'),
    down: stroke('<path d="M12 5v14M6 13l6 6 6-6"/>'),
    shield: stroke('<path d="M12 3l7 3v5.5c0 4.4-3 8.2-7 9.5-4-1.3-7-5.1-7-9.5V6z"/><path d="M9 12l2 2 4-4"/>'),
    download: stroke('<path d="M12 4v11M7 10.5l5 5 5-5M5 19.5h14"/>'),
    play: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4.5v15l12-7.5z"/></svg>',
    pause: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="4.5" width="4" height="15"/><rect x="14" y="4.5" width="4" height="15"/></svg>',
  };

  function thumb(f) {
    return `<div class="thumb">${coverHTML(f, S.dirById[f.dir])}</div>`;
  }

  function gridItem(f) {
    return `<a class="grid-item${f.owned ? '' : ' is-missing'}" href="#/film/${f.id}">${thumb(f)}
      <h3>${esc(f.title)}</h3><span class="small">${S.years(f)} · ${esc(S.dirById[f.dir].name)}${f.owned ? '' : ` · ${t('absent')}`}</span></a>`;
  }

  /**
   * Kino's logo (brand/kino-logo.png: art/logo-kino-light.webp, transparent, trimmed to 200 px high).
   * @param {'small'|'big'} size small in the top bar, big on the welcome pages
   * @param {string} alt empty when the logo sits inside a link that already says "Kino"
   */
  function logo(size = 'small', alt = 'Kino') {
    return `<img class="brand-logo brand-logo--${size}" src="brand/kino-logo.png" alt="${alt}" width="555" height="200" decoding="async">`;
  }

  function avatarButton(p, active) {
    const imgUrl = window.KinoAvatars?.avatarUrl?.(p) || '';
    const cls = `avatar${p.server ? ' avatar--server' : ''}${imgUrl ? ' avatar--image' : ''}`;
    const inner = imgUrl ? `<img class="avatar-img" src="${esc(imgUrl)}" alt="" decoding="async">` : esc(p.name[0]);
    return `<a class="${cls}" href="#/settings" style="background:${p.color}" aria-label="${esc(t('Profil et réglages ({name})', { name: p.name }))}"${active === 'settings' ? ' aria-current="page"' : ''}>${inner}</a>`;
  }

  function topbar(active) {
    const p = S.profile();
    // A page the owner switched off (features.js) leaves the menu.
    const link = (hash, label, key, feature) => (feature && !featureOn(feature) ? ''
      : `<a href="${hash}"${active === key ? ' aria-current="page"' : ''}>${label}</a>`);
    return `<header class="topbar">
      <a class="brand" href="#/home" aria-label="${t('Kino, accueil')}">${logo('small', '')}<span class="brand-sub">${t('Vidéothèque')}</span></a>
      <nav class="mainnav" aria-label="${t('Navigation principale')}">
        ${link('#/home', t('Accueil'), 'home')}${link('#/library', t('Bibliothèque'), 'library')}${link('#/sagas', t('Sagas'), 'sagas', 'sagas')}${link('#/directors', t('Réalisateurs'), 'directors')}${link('#/tonight', t('Ce soir'), 'tonight', 'tonight')}${link('#/journal', t('Journal'), 'journal', 'journal')}${link('#/wishlist', `${t('Souhaits')}<span class="nav-count nav-count--inline" data-news-count hidden></span>`, 'wishlist', 'requests')}
      </nav>
      <div class="top-actions">
        <button class="icon-btn" type="button" data-action="search" aria-label="${t('Rechercher (raccourci /)')}">${ICONS.search}</button>
        ${downloadsLink(active)}
        ${S.isServer() && window.KinoServer.current()?.isAdmin
          ? `<a class="icon-btn icon-btn--count" href="#/admin" aria-label="${t('Administration')}"${active === 'admin' ? ' aria-current="page"' : ''}>${ICONS.shield}<span class="nav-count" data-pending-count hidden></span></a>` : ''}
        ${avatarButton(p, active)}
      </div>
    </header>`;
  }

  // ---------- Top bar fit ----------

  /** Width of `els` side by side, with `gap` between each. */
  const rowWidth = (els, gap) => els.reduce((sum, el) => sum + el.getBoundingClientRect().width, 0)
    + gap * Math.max(0, els.length - 1);

  /**
   * Puts the menu on its own row under the logo when it does not fit beside it (class `topbar--stacked`). Measured
   * from each piece's natural width, which neither layout changes, so the result never flips back and forth;
   * it follows every theme, font, screen width and number of buttons (administration, downloads…).
   */
  function fitTopbar() {
    const bar = document.querySelector('.topbar');
    const nav = bar?.querySelector('.mainnav');
    if (!nav) return;
    const css = getComputedStyle(bar);
    const px = (v) => parseFloat(v) || 0;
    const sides = [bar.querySelector('.brand'), bar.querySelector('.top-actions')].filter(Boolean);
    const need = rowWidth([...nav.children], px(getComputedStyle(nav).columnGap))
      + rowWidth(sides, 0) + px(css.columnGap) * sides.length;
    const room = bar.clientWidth - px(css.paddingLeft) - px(css.paddingRight);
    bar.classList.toggle('topbar--stacked', need > room);
    // What sticks under the top bar (administration menu, settings tabs) starts below its real height.
    document.documentElement.style.setProperty('--topbar-h', `${bar.offsetHeight}px`);
  }

  // The width, the theme's fonts and the light mode change what fits.
  window.addEventListener('resize', fitTopbar);
  document.fonts?.addEventListener?.('loadingdone', fitTopbar);
  new MutationObserver(fitTopbar).observe(document.documentElement, { attributes: true, attributeFilter: ['data-kino-theme', 'data-light'] });

  /** Is this feature on for this user (features.js)? Everything is, without that file. */
  const featureOn = (id) => !window.KinoFeatures || window.KinoFeatures.on(id);

  /** « Téléchargements », once this device keeps a film (or is downloading one). */
  function downloadsLink(active) {
    if (!S.isServer() || !window.KinoDownloads?.list().length) return '';
    return `<a class="icon-btn" href="#/downloads" aria-label="${t('Téléchargements')}"${active === 'downloads' ? ' aria-current="page"' : ''}>${ICONS.download}</a>`;
  }

  /** Without a connection (app.js): only the films kept on this device are shown. */
  const OFFLINE_BAND = `<div class="offline-band" role="status"><span><strong>${t('Hors connexion.')}</strong> ${t('Seuls les films téléchargés sur cet appareil sont disponibles.')}</span>
    <button class="btn" type="button" data-action="reconnect">${t('Réessayer')}</button></div>`;

  const DEMO_FOOTER = `<footer class="footer">${t('Prototype Kino · titres, réalisateurs et jaquettes fictifs, générés pour la démonstration.')}</footer>`;
  let badgeObserver = null;

  /** Renders a page inside the shell. `body` is HTML built with escaped values. */
  function page(active, body) {
    // A page that finishes loading later (sagas…) replaces <main>: keep the focus where the router put it.
    const hadFocus = document.activeElement?.id === 'main';
    const footer = S.isServer() ? '' : DEMO_FOOTER;
    document.getElementById('app').innerHTML = `${topbar(active)}${S.state.offline ? OFFLINE_BAND : ''}<main id="main" tabindex="-1">${body}</main>${footer}`;
    if (hadFocus) document.getElementById('main').focus({ preventScroll: true });
    fitTopbar();
    badgeObserver?.disconnect();
    const badges = [...document.querySelectorAll('[data-news-count], [data-pending-count]')];
    if (badges.length) {
      badgeObserver = new MutationObserver(fitTopbar);
      badges.forEach((el) => badgeObserver.observe(el, { attributes: true, attributeFilter: ['hidden'], childList: true, characterData: true, subtree: true }));
    }
    if (featureOn('requests')) window.KinoRequests?.paintBadges().catch(() => {});
    window.KinoHealthAlert?.paint();
  }

  // ---------- Dialogs ----------

  let dialogSeq = 0;

  /**
   * A modal <dialog> (journal, downloads): focus stays inside, Échap and a click outside close it, focus goes
   * back to the opener, and a page change closes it.
   * @param {(titleId: string) => string} inner its HTML (escaped values), given the id of its title
   * @returns {HTMLDialogElement}
   */
  function dialog(inner, className = '') {
    const opener = document.activeElement;
    const el = document.createElement('dialog');
    el.className = `dlg ${className}`.trim();
    const titleId = `dlg-${++dialogSeq}`;
    el.setAttribute('aria-labelledby', titleId);
    el.innerHTML = inner(titleId);
    const onRoute = () => el.close();
    el.addEventListener('close', () => {
      window.removeEventListener('hashchange', onRoute);
      el.remove();
      if (opener instanceof HTMLElement && document.contains(opener)) opener.focus();
    });
    // The page's own shortcuts (search, Escape → back) must not react behind the dialog.
    el.addEventListener('keydown', (e) => e.stopPropagation());
    el.addEventListener('click', (e) => { if (e.target === el) el.close(); });
    window.addEventListener('hashchange', onRoute);
    document.body.appendChild(el);
    el.showModal();
    return el;
  }

  // ---------- Overlays ----------

  /** Closes the open overlay. An overlay with its own close() (the real player) closes itself. */
  function closeOverlay() {
    if (!S.state.overlay) return;
    if (typeof S.state.overlay.close === 'function') { S.state.overlay.close(); return; }
    const { opener } = S.state.overlay;
    document.getElementById('overlay-root').innerHTML = '';
    const app = document.getElementById('app');
    if (app) app.inert = false;
    S.state.overlay = null;
    if (opener && document.contains(opener)) opener.focus();
  }

  function openSearch() {
    S.state.overlay = { type: 'search', opener: document.activeElement };
    const app = document.getElementById('app');
    if (app) app.inert = true;
    const root = document.getElementById('overlay-root');
    root.innerHTML = `<div class="overlay search" role="dialog" aria-modal="true" aria-label="${t('Recherche')}">
      <div class="search-top">
        <label class="visually-hidden" for="search-input">${t('Rechercher un titre ou un réalisateur')}</label>
        <input id="search-input" type="search" autocomplete="off" placeholder="${t('Titre, titre original, réalisateur…')}">
        <button class="icon-btn" type="button" data-close aria-label="${t('Fermer la recherche')}">${ICONS.close}</button>
      </div>
      <div class="search-results" aria-live="polite"></div>
    </div>`;
    const input = root.querySelector('input');
    const results = root.querySelector('.search-results');
    const update = () => {
      const q = S.normalize(input.value.trim());
      if (!q) { results.innerHTML = `<p class="muted">${t('Essaie « phare », « Arakawa », « Svart is » ou « série ».')}</p>`; return; }
      const fs = S.visible(S.films).filter((f) => S.normalize([f.title, f.original || '', f.script || '', S.dirById[f.dir].name, f.genre].join(' ')).includes(q));
      const ds = S.directors.filter((d) => S.normalize(d.name + ' ' + (d.original || '')).includes(q));
      results.innerHTML = (ds.length ? `<div class="search-dirs">${ds.map((d) => `<a class="pill" href="#/director/${d.id}">${esc(d.name)}</a>`).join('')}</div>` : '')
        + (fs.length ? `<div class="cover-grid small">${fs.map(gridItem).join('')}</div>` : '')
        + (!fs.length && !ds.length ? `<p class="muted">${t('Aucun résultat.')}</p>` : '');
    };
    input.addEventListener('input', update);
    results.addEventListener('click', (e) => { if (e.target.closest('a')) closeOverlay(); });
    root.querySelector('[data-close]').addEventListener('click', closeOverlay);
    update();
    input.focus();
    // « Chercher aussi hors de ma bibliothèque » (requests-search.js), on a server with requests turned on.
    if (featureOn('requests')) window.KinoRequestsSearch?.attach(root, input, closeOverlay);
  }

  /**
   * Plays a title. On a server, the real player (KinoPlayer); in the demo, a mock player.
   * @param {object} f the title
   * @param {{restart?: boolean, episode?: {season:number, episode:number}|null, sourceEl?: Element|null}} [options]
   *   episode: demo series only; sourceEl: the film page's cover, flown in by the real player's launch
   */
  function openPlayer(f, { restart = false, episode = null, sourceEl = null } = {}) {
    if (S.isServer() && window.KinoPlayer) { window.KinoPlayer.open(f, { restart, sourceEl }); return; }
    S.state.overlay = { type: 'player', opener: document.activeElement };
    const app = document.getElementById('app');
    if (app) app.inert = true;
    const d = S.dirById[f.dir];
    const at = restart ? 0 : (episode ? 0 : f.progress || 0);
    const tech = S.techInfo(f);
    const sub = episode ? t('Saison {season} · Épisode {episode}', episode) : `${esc(d.name)} · ${f.year}`;
    const root = document.getElementById('overlay-root');
    root.innerHTML = `<div class="overlay demo-player" role="dialog" aria-modal="true" aria-label="${esc(t('Lecteur : {title}', { title: f.title }))}">
      <div class="demo-player-screen" style="background:${f.color}">
        <svg viewBox="0 0 100 100" aria-hidden="true">${motif(f)}</svg>
      </div>
      <div class="demo-player-bar">
        <h2>${esc(f.title)}</h2>
        <p class="small" style="color:inherit;opacity:.75">${sub}</p>
        <div class="progress"><span style="width:${(at / f.runtime) * 100}%"></span></div>
        <div class="demo-player-times"><span>${S.duration(at)}</span><span>${S.duration(f.runtime)}</span></div>
        <div class="demo-player-controls">
          <button class="icon-btn" type="button" data-pause>${ICONS.pause}<span>${t('Pause')}</span></button>
          <button class="icon-btn" type="button">${esc(t('Audio : {audio}', { audio: tech.audio }))}</button>
          <button class="icon-btn" type="button">${t('Sous-titres : Français')}</button>
          <button class="icon-btn" type="button" data-close>${ICONS.close}<span>${t('Fermer')}</span></button>
        </div>
        <p class="demo-player-note">${t('Prototype : aucune vidéo n’est lue. <kbd>Échap</kbd> pour fermer.')}</p>
      </div>
    </div>`;
    const pause = root.querySelector('[data-pause]');
    pause.addEventListener('click', () => {
      const paused = pause.textContent.includes(t('Lecture'));
      pause.innerHTML = paused ? `${ICONS.pause}<span>${t('Pause')}</span>` : `${ICONS.play}<span>${t('Lecture')}</span>`;
    });
    root.querySelector('[data-close]').addEventListener('click', closeOverlay);
    pause.focus();
  }

  window.KinoUI = { ICONS, logo, thumb, gridItem, page, fitTopbar, dialog, closeOverlay, openSearch, openPlayer, featureOn };
})();
