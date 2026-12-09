// Kino prototype: one render function per page.
(function () {
  'use strict';

  const S = window.KinoStore;
  const UI = window.KinoUI;
  const { esc, spineHTML } = window.KinoArt;
  const { mountShelf } = window.KinoShelf;
  const { state } = S;
  const openTitle = (f) => S.go(`#/film/${f.id}`);
  const TICKS_PER_MINUTE = 600_000_000;

  function shelf(el, items, opts) {
    return mountShelf(el, items, { directors: S.dirById, onOpen: openTitle, ...opts });
  }

  // ---------- Profiles ----------

  function renderProfiles() {
    document.getElementById('app').innerHTML = `<main class="profiles" id="main" tabindex="-1">
      ${UI.logo('big')}
      <h1 class="display">Qui regarde ?</h1>
      <div class="profile-list">
        ${S.PROFILES.map((p) => {
          const img = window.KinoAvatars?.localUrl?.(p.id) || '';
          return `<button class="profile-btn" type="button" data-profile="${p.id}">
          <span class="profile-face${img ? ' avatar--image' : ''}" style="background:${p.color}" aria-hidden="true">${img ? `<img class="avatar-img" src="${esc(img)}" alt="" decoding="async">` : esc(p.name[0])}${p.kids ? '<span class="profile-tag">TP</span>' : ''}</span>
          <span class="profile-name">${esc(p.name)}</span>
        </button>`;
        }).join('')}
      </div>
      <p class="muted">Le profil Enfants n'affiche que les titres tous publics.</p>
      <p class="demo-note">Ces profils et ces titres sont une démonstration.
        <a class="btn" href="#/connect">Connecter mon serveur Kino</a></p>
    </main>`;
    document.querySelectorAll('[data-profile]').forEach((b) => b.addEventListener('click', () => {
      state.profile = b.dataset.profile;
      S.save();
      S.go('#/home');
    }));
  }

  // ---------- Home: one shelf per category chosen in Réglages ----------

  function resumeSection(items) {
    // Where a title stopped: { pct, left }. A server series knows its episode (« S2 É6 · reste 12 min »);
    // a demo series only its season and episode numbers.
    const where = (f) => {
      const at = S.kindOf(f) === 'serie' ? f.resumeAt : null;
      if (at?.episodeId) {
        const minutes = Math.round(Math.max(0, at.runtimeTicks - at.positionTicks) / TICKS_PER_MINUTE);
        return {
          pct: at.runtimeTicks ? (at.positionTicks / at.runtimeTicks) * 100 : 0,
          left: `${at.label} · reste ${S.duration(Math.max(1, minutes))}`,
        };
      }
      if (at && f.episodes) return { pct: (at.episode / f.episodes) * 100, left: `Saison ${at.season} · Épisode ${at.episode}` };
      return { pct: (f.progress / (f.runtime || f.progress)) * 100, left: `Reste ${S.duration(f.runtime - f.progress)}` };
    };
    const card = (f) => {
      const { pct, left } = where(f);
      // A server series resumes its episode straight away (bindResume); the link is the way without script.
      const ep = f.resumeAt?.episodeId ? ` data-resume-ep="${esc(f.resumeAt.episodeId)}" aria-label="Reprendre ${esc(f.title)}, ${esc(left)}"` : '';
      return `<a class="resume-card" href="#/film/${f.id}"${ep}>${UI.thumb(f)}
        <div><h3>${esc(f.title)}</h3>
          <div class="progress" role="progressbar" aria-label="Progression" aria-valuenow="${Math.round(pct)}" aria-valuemin="0" aria-valuemax="100"><span style="width:${pct}%"></span></div>
          <p class="small">${left}</p></div></a>`;
    };
    return `<section class="row page-pad" aria-labelledby="resume-title">
      <div class="row-head"><h2 id="resume-title">Reprendre</h2></div>
      <div class="resume-list">${items.map(card).join('')}</div>
    </section>`;
  }

  /** « À suivre »: the next episode of each series under way; a click plays it (bindResume). */
  function nextUpSection(items) {
    const card = (f) => {
      const next = f.nextUp;
      const what = `${next.label}${next.name ? ` · ${next.name}` : ''}`;
      return `<a class="resume-card" href="#/film/${f.id}" data-resume-ep="${esc(next.episodeId)}" aria-label="Regarder ${esc(f.title)}, ${esc(what)}">${UI.thumb(f)}
        <div><h3>${esc(f.title)}</h3>
          <p class="small">${esc(what)}</p>
          <p class="small muted">Épisode suivant${next.runtime ? ` · ${S.duration(next.runtime)}` : ''}</p></div></a>`;
    };
    return `<section class="row page-pad" aria-labelledby="nextup-title">
      <div class="row-head"><h2 id="nextup-title">À suivre</h2></div>
      <div class="resume-list">${items.map(card).join('')}</div>
    </section>`;
  }

  /** A click on a series in « Reprendre » or « À suivre » plays its episode, from where it stopped (pages-series.js). */
  function bindResume() {
    document.querySelectorAll('[data-resume-ep]').forEach((card) => card.addEventListener('click', (e) => {
      const series = S.films.find((f) => `#/film/${f.id}` === card.getAttribute('href'));
      if (!series || !window.KinoSeriesPage) return;
      e.preventDefault();
      card.setAttribute('aria-busy', 'true');
      window.KinoSeriesPage.resume(series, card.dataset.resumeEp)
        .catch(() => S.go(`#/film/${series.id}`))
        .finally(() => card.removeAttribute('aria-busy'));
    }));
  }

  function renderHome() {
    const mounts = [];
    let heroDone = false;
    const parts = state.home.filter((h) => h.on).map(({ id }) => {
      const def = S.SECTIONS.find((s) => s.id === id);
      if (id === 'resume') {
        const items = S.resumeItems();
        return items.length ? resumeSection(items) : '';
      }
      if (id === 'nextup') {
        const items = S.nextUpItems();
        return items.length ? nextUpSection(items) : '';
      }
      const items = S.sectionItems(id);
      if (!items.length) return '';
      const slot = `shelf-${id.replace(':', '-')}`;
      const more = id.startsWith('kind:') ? `<a class="small" href="#/library/${id.slice(5)}">Tout voir</a>` : '';
      if (!heroDone) {
        heroDone = true;
        mounts.push({ slot, items, id, label: def.label, mode: 'arc' });
        return `<section class="hero" aria-labelledby="${slot}-t">
          <div class="hero-word" aria-hidden="true">Kino</div>
          <div class="hero-head page-pad"><h2 class="eyebrow" id="${slot}-t">${esc(def.label)}</h2>${more}</div>
          <div id="${slot}"></div>
        </section>`;
      }
      mounts.push({ slot, items, id, label: def.label, mode: 'straight' });
      return `<section class="row" aria-labelledby="${slot}-t">
        <div class="row-head page-pad"><h2 id="${slot}-t">${esc(def.label)}</h2>${more}</div>
        <div id="${slot}"></div>
      </section>`;
    }).join('');

    UI.page('home', `<h1 class="visually-hidden">Accueil</h1>${parts || `<div class="page empty-home">
      <h2 class="display">Ton accueil est vide</h2>
      <p class="muted">Choisis les catégories à afficher dans les <a href="#/settings">Réglages</a>.</p></div>`}`);

    mounts.forEach((mt, i) => {
      const memory = (S.shelfMemory[`home:${mt.id}`] ||= {});
      shelf(document.getElementById(mt.slot), mt.items, {
        mode: mt.mode, label: mt.label, memory,
        onChange: i === 0 ? (f) => S.setAmbient(f.color) : undefined,
      });
    });
    if (!mounts.length) S.setAmbient(null);
    bindResume();
    if (S.isServer() && UI.featureOn('requests')) window.KinoRequestsNews?.mount(document.getElementById('main'));
  }

  // ---------- Directors ----------

  function directorCards() {
    const list = S.directors.filter((d) => d.id !== '_unknown' && S.filmsOf(d.id).length);
    if (!list.length) return '<p class="muted">Aucun réalisateur pour l’instant.</p>';
    return `<div class="dir-grid">${list.map((d) => {
      const fs = S.filmsOf(d.id);
      const mine = fs.filter((f) => f.owned).length;
      const eyebrow = [esc(d.country), S.lifespan(d)].filter(Boolean).join(' · ');
      return `<a class="dir-card" href="#/director/${esc(d.id)}">
        ${eyebrow ? `<span class="eyebrow">${eyebrow}</span>` : ''}
        <h3>${esc(d.name)}</h3>
        <span class="small">${mine} titre${mine > 1 ? 's' : ''} dans ta collection sur ${fs.length}</span>
        <div class="spine-strip" aria-hidden="true">${fs.map((f) => `<div class="mini-spine${f.owned ? '' : ' is-missing'}"><div class="spine-wrap">${spineHTML(f, d)}</div></div>`).join('')}</div>
      </a>`;
    }).join('')}</div>`;
  }

  function renderDirectors() {
    UI.page('directors', `<div class="page">
      <header class="page-head"><h1 class="display">Réalisateurs</h1></header>
      ${directorCards()}
    </div>`);
  }

  function directorHead(d, count, mine) {
    const meta = [esc(d.country), S.lifespan(d), S.isServer()
      ? `${count} titre${count > 1 ? 's' : ''} dans ta collection`
      : `${count} titres, ${mine} dans ta collection`].filter(Boolean).join(' · ');
    return `${d.original || d.country ? `<p class="eyebrow">${esc(d.original || d.country)}</p>` : ''}
      <h1 class="display">${esc(d.name)}</h1>
      <p class="meta">${meta}</p>
      ${d.bio ? `<p class="bio">${esc(d.bio)}</p>` : ''}`;
  }

  function renderDirector(id) {
    const d = S.dirById[id];
    if (!d || id === '_unknown') { renderNotFound(); return; }
    const fs = S.filmsOf(id);
    if (!fs.length) { renderNotFound(); return; }
    const mine = fs.filter((f) => f.owned).length;
    const dated = fs.filter((f) => f.year > 0);
    const years = dated.length ? dated.map((f) => f.year) : [new Date().getFullYear()];
    const start = Math.floor(Math.min(...years) / 5) * 5 - 5;
    const end = Math.ceil(Math.max(...years) / 5) * 5 + 5;
    const pct = (y) => ((y - start) / (end - start)) * 100;
    const ticks = [];
    for (let y = start; y <= end; y += 5) ticks.push(y);
    UI.page('directors', `<div class="page">
      <button class="back" type="button" data-action="back">${UI.ICONS.back} Retour</button>
      <header class="director-head" id="director-head" style="margin-top:24px">${directorHead(d, fs.length, mine)}</header>
      ${mine && UI.featureOn('map') ? `<a class="map-link" href="#/map/person/${esc(id)}"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="12" cy="12" r="3"/><circle cx="4.5" cy="5" r="2"/><circle cx="19.5" cy="5" r="2"/><circle cx="19" cy="19.5" r="2"/><path d="M6 6.4l3.8 3.8M18 6.4l-3.8 3.8M17.6 18l-3.5-3.7"/></svg>Carte de ses liens dans ta collection</a>` : ''}
    </div>
    <section class="row" aria-labelledby="filmo-title">
      <div class="row-head page-pad"><h2 id="filmo-title">Filmographie</h2></div>
      <div id="director-shelf"></div>
      <div class="page-pad">
        <div class="timeline" aria-label="Frise chronologique">
          <div class="timeline-axis"></div>
          ${ticks.map((y) => `<span class="tick" style="left:${pct(y)}%"></span>${y % 10 === 0 ? `<span class="tick-label" style="left:${pct(y)}%">${y}</span>` : ''}`).join('')}
          ${fs.filter((f) => f.year > 0).map((f) => {
            const i = fs.indexOf(f);
            return `<button class="tl-dot${f.owned ? '' : ' is-missing'}" type="button" data-dot="${i}" style="left:${pct(f.year)}%" aria-label="${esc(f.title)}, ${f.year}${f.owned ? '' : ', absent de ta collection'}"></button>`;
          }).join('')}
        </div>
        ${S.isServer() ? '' : '<div class="legend"><span>Dans ta collection</span><span class="l-missing">Absent</span></div>'}
      </div>
    </section>`);
    const dots = [...document.querySelectorAll('.tl-dot')];
    const memory = (S.shelfMemory[`director:${id}`] ||= {});
    const filmo = shelf(document.getElementById('director-shelf'), fs, {
      label: `Filmographie de ${d.name}`, memory,
      onChange: (f) => {
        S.setAmbient(f.color);
        const i = fs.indexOf(f);
        dots.forEach((dot, k) => dot.classList.toggle('is-active', k === i));
      },
    });
    dots.forEach((dot) => dot.addEventListener('click', () => filmo.goTo(Number(dot.dataset.dot))));

    // On a server, dates and biography are fetched the first time the page opens.
    if (S.isServer() && !d.detailsLoaded) {
      window.KinoServer.loadPerson(id).then((details) => {
        const full = S.updateDirector(id, { ...details, detailsLoaded: true });
        const head = document.getElementById('director-head');
        if (head && location.hash === `#/director/${id}`) head.innerHTML = directorHead(full, fs.length, mine);
      }).catch(() => { /* details are optional: keep the page as it is */ });
    }
  }

  // ---------- Settings ----------

  /**
   * Extra settings sections registered by feature modules (subtitles, light mode…):
   * window.KinoSettingsExtras.push({ id, order, mount(container) }). Each mount appends its own
   * <section class="section"> to the container and wires its own events.
   */
  window.KinoSettingsExtras = window.KinoSettingsExtras || [];
  function mountSettingsExtras(container) {
    [...window.KinoSettingsExtras].sort((a, b) => a.order - b.order).forEach((x) => {
      try { x.mount(container); } catch { /* a broken extra must not break the settings page */ }
    });
  }

  let settingsObserver = null;

  function settingsScrollBehavior() {
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      || document.documentElement.dataset.light === 'on';
    return calm ? 'auto' : 'smooth';
  }

  /** Give every settings section an id and a focusable heading; returns [{ section, heading, label }]. */
  function collectSettingsSections(content) {
    return [...content.querySelectorAll('section.section')].map((section, i) => {
      const heading = section.querySelector('h2');
      if (!section.id) section.id = `settings-sec-${i}`;
      if (heading) heading.tabIndex = -1;
      return { section, heading, label: heading ? heading.textContent.trim() : `Section ${i + 1}` };
    });
  }

  function highlightSettingsNav(entries, nav) {
    const visible = new Set();
    const observe = (list) => list.forEach((e) => { if (e.isIntersecting) visible.add(e.target.id); else visible.delete(e.target.id); });
    settingsObserver = new IntersectionObserver((changes) => {
      observe(changes);
      const current = entries.find((x) => visible.has(x.section.id) && !x.section.hidden);
      nav.querySelectorAll('[data-nav-target]').forEach((b) => {
        if (current && b.dataset.navTarget === current.section.id) b.setAttribute('aria-current', 'true');
        else b.removeAttribute('aria-current');
      });
    }, { rootMargin: '-15% 0px -65% 0px' });
    entries.forEach((x) => settingsObserver.observe(x.section));
  }

  function filterSettings(entries, nav, query, emptyEl) {
    const q = S.normalize(query.trim());
    let shown = 0;
    entries.forEach((x) => {
      const match = !q || S.normalize(x.section.textContent).includes(q);
      x.section.hidden = !match;
      const item = nav.querySelector(`[data-nav-target="${x.section.id}"]`)?.closest('li');
      if (item) item.hidden = !match;
      if (match) shown += 1;
    });
    emptyEl.hidden = shown > 0;
  }

  /** Section list (sticky column / chips) + search. Built after extras are mounted. */
  function mountSettingsNav() {
    const content = document.getElementById('settings-content');
    const nav = document.getElementById('settings-nav');
    const search = document.getElementById('settings-search');
    const emptyEl = document.getElementById('settings-empty');
    if (!content || !nav || !search || !emptyEl) return;
    settingsObserver?.disconnect();
    const entries = collectSettingsSections(content);
    nav.innerHTML = `<ul>${entries.map((x) => `<li><button class="settings-nav-btn" type="button" data-nav-target="${esc(x.section.id)}">${esc(x.label)}</button></li>`).join('')}</ul>`;
    nav.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-nav-target]');
      const target = btn && entries.find((x) => x.section.id === btn.dataset.navTarget);
      if (!target) return;
      target.section.scrollIntoView({ behavior: settingsScrollBehavior(), block: 'start' });
      (target.heading || target.section).focus({ preventScroll: true });
    });
    search.addEventListener('input', () => filterSettings(entries, nav, search.value, emptyEl));
    search.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || !search.value) return;
      e.preventDefault();
      e.stopPropagation();
      search.value = '';
      filterSettings(entries, nav, '', emptyEl);
    });
    if ('IntersectionObserver' in window) highlightSettingsNav(entries, nav);
  }

  function renderSettings() {
    const sections = state.home.map((h, i) => {
      const def = S.SECTIONS.find((s) => s.id === h.id);
      return `<li class="sec-item">
        <label class="sec-label"><input type="checkbox" data-sec-toggle="${h.id}"${h.on ? ' checked' : ''}>
          <span><strong>${esc(def.label)}</strong><span class="small">${esc(def.desc)}</span></span></label>
        <span class="sec-move">
          <button class="icon-btn" type="button" data-sec-move="${i}:-1" aria-label="Monter ${esc(def.label)}"${i === 0 ? ' disabled' : ''}>${UI.ICONS.up}</button>
          <button class="icon-btn" type="button" data-sec-move="${i}:1" aria-label="Descendre ${esc(def.label)}"${i === state.home.length - 1 ? ' disabled' : ''}>${UI.ICONS.down}</button>
        </span>
      </li>`;
    }).join('');
    const themes = S.THEMES.map((t) => `<button class="theme-card" type="button" role="radio" aria-checked="${state.theme === t.id}" data-theme-pick="${t.id}">
        <span class="theme-preview" data-kino-theme="${t.id}" aria-hidden="true">
          <span class="tp-word">Kino</span><span class="tp-pill">Lecture</span>
        </span>
        <span class="theme-name">${esc(t.name)}</span>
        <span class="small">${esc(t.desc)}</span>
      </button>`).join('');
    UI.page('settings', `<div class="page settings">
      <header class="page-head"><h1 class="display">Profil et réglages</h1></header>
      <div class="settings-search"><input id="settings-search" type="search" placeholder="Rechercher un réglage" aria-label="Rechercher un réglage" autocomplete="off"></div>
      <div class="settings-layout">
      <nav id="settings-nav" class="settings-nav" aria-label="Sections des réglages"></nav>
      <div id="settings-content" class="settings-content">
      <p id="settings-empty" class="muted" role="status" hidden>Aucun réglage ne correspond.</p>
      <div id="settings-profile-slot"></div>
      <section class="section" aria-labelledby="home-set">
        <div class="section-head"><h2 id="home-set">Écran d'accueil</h2></div>
        <p class="muted">Choisis les catégories affichées et leur ordre. La première étagère s'affiche en grand, en arc.</p>
        <ol class="sec-list">${sections}</ol>
      </section>
      <section class="section" aria-labelledby="server-set">
        <div class="section-head"><h2 id="server-set">Serveur</h2></div>
        ${S.isServer()
          ? `<p>Connecté à <strong>${esc(window.KinoServer.current().serverName)}</strong> (${esc(window.KinoServer.current().url)}) en tant que <strong>${esc(window.KinoServer.current().userName)}</strong>.</p>
             <button class="btn" type="button" data-action="signout">Se déconnecter</button>
             ${window.KinoServer.current().isAdmin ? `<a class="adm-entry" href="#/admin">${UI.ICONS.shield}
               <span class="adm-entry-text"><strong>Administrer le serveur</strong>
               <span class="small">Bibliothèques, utilisateurs, lecture et réglages du serveur, sans quitter Kino.</span></span></a>` : ''}`
          : `<p class="muted">Tu regardes la démonstration, avec des titres inventés.</p>
             <a class="btn btn-primary" href="#/connect">Connecter mon serveur Kino</a>`}
      </section>
      <section class="section" aria-labelledby="app-set" id="settings-app">
        <div class="section-head"><h2 id="app-set">Application Android &amp; TV</h2></div>
        ${window.KinoNative?.isNativePlayerAvailable?.()
          ? `<p>Application Kino <strong>${esc(window.KinoNative.getAppVersion?.() || '')}</strong> · lecteur natif ExoPlayer actif.</p>
             <div class="actions">
               <button class="btn btn-primary" type="button" data-native-update>Vérifier la mise à jour</button>
               ${window.KinoNative.isTv?.() ? '' : '<button class="btn" type="button" data-native-server>Changer de serveur</button>'}
             </div>`
          : `<p class="muted" id="settings-app-note">Regarde tes films sans saccades sur Android et Android TV grâce au lecteur natif ExoPlayer.</p>
             <div id="settings-app-download"></div>`}
      </section>
      <section class="section" aria-labelledby="look-set">
        <div class="section-head"><h2 id="look-set">Apparence</h2></div>
        <div class="theme-grid" role="radiogroup" aria-label="Thème">${themes}</div>
        <label class="switch"><input type="checkbox" data-ambient${state.ambient ? ' checked' : ''}>
          <span><strong>Lumière d'ambiance</strong><span class="small">Le fond se teinte de la couleur du titre sélectionné.</span></span></label>
      </section>
      <div id="settings-extras"></div>
      </div>
      </div>
    </div>`);
    S.setAmbient(null);
    window.KinoAvatars?.mountSettings(document.getElementById('settings-profile-slot'));
    mountSettingsExtras(document.getElementById('settings-extras'));
    mountSettingsNav();
    if (!window.KinoNative?.isNativePlayerAvailable?.() && S.isServer()) {
      fetch('/tv/version.json', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then((info) => {
        const box = document.getElementById('settings-app-download');
        if (!box) return;
        if (info?.apk) {
          box.innerHTML = `<a class="btn btn-primary" href="${esc(info.apk)}" download>Télécharger l’application (${esc(info.versionName || 'APK')})</a>`;
        } else {
          box.innerHTML = '<p class="small muted">L’application n’est pas encore compilée sur ce serveur (Administration › Mise à jour).</p>';
        }
      }).catch(() => {});
    }
    const main = document.getElementById('main');
    main.addEventListener('change', (e) => {
      const t = e.target;
      if (t.dataset.secToggle) {
        state.home = state.home.map((h) => (h.id === t.dataset.secToggle ? { ...h, on: t.checked } : h));
        S.save();
      }
      if (t.hasAttribute('data-ambient')) { state.ambient = t.checked; S.save(); S.applyLook(); }
    });
    main.addEventListener('click', (e) => {
      const move = e.target.closest('[data-sec-move]');
      if (move) {
        const [i, dir] = move.dataset.secMove.split(':').map(Number);
        const next = [...state.home];
        [next[i], next[i + dir]] = [next[i + dir], next[i]];
        state.home = next;
        S.save();
        renderSettings();
        document.querySelector(`[data-sec-move="${i + dir}:${dir}"]:not([disabled])`)?.focus()
          || document.querySelector(`[data-sec-move^="${i + dir}:"]`)?.focus();
        return;
      }
      if (e.target.closest('[data-native-update]')) { window.KinoNative?.checkUpdate?.(); return; }
      if (e.target.closest('[data-native-server]')) { window.KinoNative?.openServerSetup?.(); return; }
      const pick = e.target.closest('[data-theme-pick]');
      if (pick) {
        state.theme = pick.dataset.themePick;
        S.save(); S.applyLook();
        document.querySelectorAll('[data-theme-pick]').forEach((b) => b.setAttribute('aria-checked', String(b === pick)));
      }
    });
  }

  // ---------- Server sign-in ----------

  /**
   * Sign-in form. onSignedIn() loads the library once the server has accepted the user.
   * attachedUrl: the server found next to this page (app.js); its address is then folded away, and there is
   * no way back to the demo.
   */
  function renderConnect({ error = '', onSignedIn, attachedUrl = null }) {
    const saved = window.KinoServer.current();
    // The page's own address leads to the server at /server/ (docker/kino-web.conf): the same link
    // works at home and from outside (compose.remote.yaml).
    const sameMachine = /^https?:$/.test(location.protocol) && location.hostname
      ? `${location.origin}/server` : 'http://localhost:8096';
    const defaultUrl = saved?.url || attachedUrl || (location.port === '8096' ? location.origin : sameMachine);
    const urlField = `<label class="field"><span>Adresse du serveur</span>
          <input name="url" type="url" inputmode="url" autocomplete="url" value="${esc(defaultUrl)}" required></label>`;
    // Kino knows its own server: the address is only there for someone who wants another one.
    const urlBlock = attachedUrl && defaultUrl === attachedUrl
      ? `<details class="connect-other"><summary class="small">Autre serveur</summary>${urlField}</details>` : urlField;
    const demoLink = attachedUrl ? '' : '<a class="small" href="#/profiles">Revenir à la démonstration</a>';
    document.getElementById('app').innerHTML = `<main class="profiles connect" id="main" tabindex="-1">
      ${UI.logo('big')}
      <h1 class="display">Connexion</h1>
      <form class="connect-form" novalidate>
        <label class="field"><span>Nom d'utilisateur</span>
          <input name="user" type="text" autocomplete="username" autocapitalize="off" spellcheck="false" required></label>
        <label class="field"><span>Mot de passe</span>
          <input name="pw" type="password" autocomplete="current-password"></label>
        ${urlBlock}
        <p class="form-error" role="alert">${esc(error)}</p>
        <button class="btn btn-primary" type="submit">Se connecter</button>
        ${demoLink}
      </form>
    </main>`;
    const form = document.querySelector('.connect-form');
    const errorEl = form.querySelector('.form-error');
    form.querySelector(error ? '[name=pw]' : '[name=user]').focus();
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = form.querySelector('[type=submit]');
      btn.disabled = true;
      btn.textContent = 'Connexion…';
      errorEl.textContent = '';
      try {
        await window.KinoServer.signIn(form.url.value, form.user.value, form.pw.value);
        await onSignedIn();
      } catch (err) {
        errorEl.textContent = err.message || 'La connexion a échoué.';
        btn.disabled = false;
        btn.textContent = 'Se connecter';
      }
    });
  }

  function renderLoading(message) {
    document.getElementById('app').innerHTML = `<main class="profiles" id="main" tabindex="-1" aria-busy="true">
      ${UI.logo('big')}<p class="muted" role="status">${esc(message)}</p></main>`;
  }

  function renderNotFound() {
    UI.page('', '<div class="page"><h1 class="display">Introuvable</h1><p><a href="#/home">Retour à l\'accueil</a></p></div>');
  }

  const { renderFilm } = window.KinoFilmPage;
  const { renderLibrary } = window.KinoLibraryPage;

  /**
   * The home page again when its data changed behind it (a series synced after the player closed),
   * keeping the focus on the same card when it is still there.
   */
  function refreshHome() {
    if (location.hash !== '#/home' || state.overlay) return;
    const focused = document.activeElement?.closest?.('[data-resume-ep], a[href]');
    const href = focused?.getAttribute('href');
    renderHome();
    if (href) document.querySelector(`#main a[href="${CSS.escape(href)}"]`)?.focus({ preventScroll: true });
  }

  window.KinoPages = {
    refreshHome, renderProfiles, renderHome, renderLibrary, renderFilm, renderDirector, renderDirectors, renderSettings, renderNotFound,
    renderConnect, renderLoading,
  };
})();
