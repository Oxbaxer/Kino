// Kino prototype: one render function per page.
(function () {
  'use strict';

  const S = window.KinoStore;
  const UI = window.KinoUI;
  const { esc, spineHTML, FORMAT_LABEL } = window.KinoArt;
  const { mountShelf } = window.KinoShelf;
  const { state } = S;
  const openTitle = (f) => S.go(`#/film/${f.id}`);
  // Below this, a saved position is ignored (player-ux.md §2).
  const MIN_RESUME_MINUTES = 2;

  function shelf(el, items, opts) {
    return mountShelf(el, items, { directors: S.dirById, onOpen: openTitle, ...opts });
  }

  // ---------- Profiles ----------

  function renderProfiles() {
    document.getElementById('app').innerHTML = `<main class="profiles" id="main" tabindex="-1">
      <span class="brand-mark">Kino</span>
      <h1 class="display">Qui regarde ?</h1>
      <div class="profile-list">
        ${S.PROFILES.map((p) => `<button class="profile-btn" type="button" data-profile="${p.id}">
          <span class="profile-face" style="background:${p.color}" aria-hidden="true">${esc(p.name[0])}${p.kids ? '<span class="profile-tag">TP</span>' : ''}</span>
          <span class="profile-name">${esc(p.name)}</span>
        </button>`).join('')}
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
    const card = (f) => {
      const serie = S.kindOf(f) === 'serie' && f.resumeAt && f.episodes;
      const pct = serie ? (f.resumeAt.episode / f.episodes) * 100 : (f.progress / (f.runtime || f.progress)) * 100;
      const left = serie ? `Saison ${f.resumeAt.season} · Épisode ${f.resumeAt.episode}` : `Reste ${S.duration(f.runtime - f.progress)}`;
      return `<a class="resume-card" href="#/film/${f.id}">${UI.thumb(f)}
        <div><h3>${esc(f.title)}</h3>
          <div class="progress" role="progressbar" aria-label="Progression" aria-valuenow="${Math.round(pct)}" aria-valuemin="0" aria-valuemax="100"><span style="width:${pct}%"></span></div>
          <p class="small">${left}</p></div></a>`;
    };
    return `<section class="row page-pad" aria-labelledby="resume-title">
      <div class="row-head"><h2 id="resume-title">Reprendre</h2></div>
      <div class="resume-list">${items.map(card).join('')}</div>
    </section>`;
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
  }

  // ---------- Library ----------

  function renderLibrary(kindArg) {
    if (kindArg && S.KINDS.some((k) => k.id === kindArg)) state.kind = kindArg;
    const pool = S.owned().filter((f) => state.kind === 'all' || S.kindOf(f) === state.kind);
    const decades = [...new Set(pool.map((f) => Math.floor(f.year / 10) * 10))].sort();
    if (state.decade !== 'all' && !decades.includes(Number(state.decade))) state.decade = 'all';
    const list = pool
      .filter((f) => state.decade === 'all' || Math.floor(f.year / 10) * 10 === Number(state.decade))
      .filter((f) => state.format === 'all' || f.format === state.format)
      .sort((a, b) => a.year - b.year);
    const chip = (group, value, label) =>
      `<button class="chip" type="button" data-group="${group}" data-value="${value}" aria-pressed="${String(state[group]) === String(value)}">${label}</button>`;
    UI.page('library', `<div class="page">
      <header class="page-head">
        <div><h1 class="display">Bibliothèque</h1><p class="muted" style="margin:6px 0 0">${list.length} titre${list.length > 1 ? 's' : ''}</p></div>
        <div class="chips" role="group" aria-label="Affichage">${chip('libView', 'shelf', 'Étagère')}${chip('libView', 'grid', 'Grille')}</div>
      </header>
      <div class="toolbar">
        <div class="chips" role="group" aria-label="Catégorie">${chip('kind', 'all', 'Tout')}${S.KINDS.map((k) => chip('kind', k.id, k.label)).join('')}</div>
        <div class="chips" role="group" aria-label="Décennie">${chip('decade', 'all', 'Toutes')}${decades.map((d) => chip('decade', d, `${d}s`)).join('')}</div>
        <div class="chips" role="group" aria-label="Format">${chip('format', 'all', 'Tous formats')}${['4K', 'BD', 'DVD'].map((f) => chip('format', f, FORMAT_LABEL[f])).join('')}</div>
      </div>
    </div>
    <div id="library-view"></div>`);
    document.querySelectorAll('[data-group]').forEach((b) => b.addEventListener('click', () => {
      state[b.dataset.group] = b.dataset.value;
      if (b.dataset.group === 'libView') S.save();
      if (b.dataset.group === 'kind') S.go('#/library');
      renderLibrary();
    }));
    const view = document.getElementById('library-view');
    if (state.libView === 'grid') {
      view.className = 'page';
      view.innerHTML = list.length ? `<div class="cover-grid">${list.map(UI.gridItem).join('')}</div>` : '<p class="shelf-empty">Aucun titre ne correspond.</p>';
      return;
    }
    const key = `library:${state.kind}:${state.decade}:${state.format}`;
    shelf(view, list, { label: 'Bibliothèque', memory: (S.shelfMemory[key] ||= {}), onChange: (f) => S.setAmbient(f.color) });
  }

  // ---------- Title page (film, series, documentary, animation) ----------

  function seasonsHTML(f, season) {
    const tabs = Array.from({ length: f.seasons }, (_, i) =>
      `<button class="chip" type="button" data-season="${i + 1}" aria-pressed="${season === i + 1}">Saison ${i + 1}</button>`).join('');
    const eps = Array.from({ length: f.episodes }, (_, i) => {
      const current = f.resumeAt && f.resumeAt.season === season && f.resumeAt.episode === i + 1;
      return `<li><button class="episode${current ? ' is-current' : ''}" type="button" data-episode="${i + 1}">
        <span class="ep-num">${String(i + 1).padStart(2, '0')}</span>
        <span class="ep-title">Épisode ${i + 1}${current ? ' · en cours' : ''}</span>
        <span class="ep-time">${S.duration(f.runtime)}</span></button></li>`;
    }).join('');
    return `<div class="chips" role="group" aria-label="Saisons">${tabs}</div><ol class="episodes">${eps}</ol>`;
  }

  /** "▶ Reprendre à 1 h 12" + "Depuis le début" when there is a resume point, else "▶ Lecture". */
  function resumeActions(minutes) {
    if (!minutes) return `<button class="btn btn-primary" type="button" data-play>${UI.ICONS.play} Lecture</button>`;
    return `<button class="btn btn-primary" type="button" data-play>${UI.ICONS.play} Reprendre à ${S.duration(minutes)}</button>
        <button class="btn" type="button" data-play data-restart>Depuis le début</button>`;
  }

  function renderFilm(id) {
    const f = S.filmById[id];
    if (!f || !S.allowed(f)) { renderNotFound(); return; }
    const d = S.dirById[f.dir];
    const knownDir = d.id !== '_unknown';
    const kind = S.kindOf(f);
    const serie = kind === 'serie';
    const tech = S.techInfo(f);
    const others = knownDir ? S.filmsOf(d.id).filter((o) => o.id !== f.id) : [];
    const server = S.isServer();
    let actions;
    if (server && serie) {
      // Episodes are not loaded from the server yet: a series still opens in the server's web interface.
      actions = `<a class="btn btn-primary" href="${esc(window.KinoServer.webUrl(f.id))}" target="_blank" rel="noopener">${UI.ICONS.play} Lecture</a>`;
    } else if (server) {
      actions = resumeActions(f.progress >= MIN_RESUME_MINUTES ? f.progress : 0);
    } else if (!f.owned) {
      actions = `<button class="btn btn-primary" type="button" data-wish="Dans ta liste de souhaits">${UI.ICONS.plus} Liste de souhaits</button>`;
    } else if (serie && f.resumeAt) {
      actions = `<button class="btn btn-primary" type="button" data-play-ep="${f.resumeAt.season}:${f.resumeAt.episode}">${UI.ICONS.play} Reprendre · S${f.resumeAt.season} É${f.resumeAt.episode}</button>`;
    } else if (serie) {
      actions = `<button class="btn btn-primary" type="button" data-play-ep="1:1">${UI.ICONS.play} Regarder · S1 É1</button>`;
    } else {
      actions = resumeActions(f.progress || 0);
    }
    if (f.owned && !server) actions += `<button class="btn" type="button" data-wish="Dans ma liste">${UI.ICONS.plus} Ma liste</button>`;
    const seasonsText = f.seasons ? `${f.seasons} saison${f.seasons > 1 ? 's' : ''}${f.episodes ? ` · ${f.seasons * f.episodes} épisodes` : ''}` : '';
    const meta = (serie
      ? [S.years(f), esc(f.genre), seasonsText, S.ratingLabel(f)]
      : [S.years(f), esc(f.genre), f.runtime ? S.duration(f.runtime) : '', S.ratingLabel(f)]
    ).filter(Boolean).join(' / ');
    const role = serie ? 'Créée par' : 'Réalisé par';
    const cast = f.cast || d.regulars || [];
    const byline = [
      knownDir ? `${role} <a href="#/director/${esc(d.id)}">${esc(d.name)}</a>.` : '',
      cast.length ? `Avec ${esc(cast.join(', '))}.` : '',
    ].filter(Boolean).join(' ');
    let season = f.resumeAt ? f.resumeAt.season : 1;

    UI.page('library', `<div class="page">
      <button class="back" type="button" data-action="back">${UI.ICONS.back} Retour</button>
      <article class="film" aria-labelledby="film-title">
        <div>
          <p class="eyebrow">${esc(S.origLine(f))}</p>
          <h1 class="display film-title" id="film-title">${esc(f.title)}</h1>
          <p class="meta">${meta}</p>
          <p class="synopsis">${esc(f.synopsis)}</p>
          ${byline ? `<p class="byline">${byline}</p>` : ''}
          ${f.owned ? '' : `<p class="missing-note">Ce titre n'est pas dans ta collection. Kino le connaît grâce à la filmographie de ${esc(d.name)}.</p>`}
          <div class="actions">${actions}</div>
          ${f.owned ? `<dl class="tech">
            <div><dt>Édition</dt><dd>${esc(tech.edition)}</dd></div>
            <div><dt>Audio</dt><dd>${esc(tech.audio)}</dd></div>
            <div><dt>Sous-titres</dt><dd>${esc(tech.subs)}</dd></div>
          </dl>` : ''}
        </div>
        <div class="film-cover">${UI.thumb(f)}</div>
      </article>
      ${serie && f.owned && f.episodes ? `<section class="section" aria-labelledby="eps-title">
        <div class="section-head"><h2 id="eps-title">Épisodes</h2></div>
        <div id="seasons">${seasonsHTML(f, season)}</div>
      </section>` : ''}
      ${others.length ? `<section class="section" aria-labelledby="more-title">
        <div class="section-head"><h2 id="more-title">Du même auteur</h2><a class="small" href="#/director/${esc(d.id)}">Filmographie</a></div>
        <div class="cover-grid small">${others.map(UI.gridItem).join('')}</div>
      </section>` : ''}
    </div>`);
    S.setAmbient(f.color);

    const main = document.getElementById('main');
    main.addEventListener('click', (e) => {
      const btn = e.target.closest('button');
      if (!btn) return;
      if (btn.hasAttribute('data-play')) {
        UI.openPlayer(f, { restart: btn.hasAttribute('data-restart'), sourceEl: document.querySelector('.film-cover .thumb') });
      }
      if (btn.dataset.playEp) {
        const [se, ep] = btn.dataset.playEp.split(':').map(Number);
        UI.openPlayer(f, { episode: { season: se, episode: ep } });
      }
      if (btn.dataset.episode) UI.openPlayer(f, { episode: { season, episode: Number(btn.dataset.episode) } });
      if (btn.dataset.season) {
        season = Number(btn.dataset.season);
        document.getElementById('seasons').innerHTML = seasonsHTML(f, season);
      }
      if (btn.dataset.wish) { btn.innerHTML = `${UI.ICONS.plus} ${esc(btn.dataset.wish)}`; btn.disabled = true; }
    });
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
    const start = Math.floor(Math.min(...fs.map((f) => f.year)) / 5) * 5 - 5;
    const end = Math.ceil(Math.max(...fs.map((f) => f.year)) / 5) * 5 + 5;
    const pct = (y) => ((y - start) / (end - start)) * 100;
    const ticks = [];
    for (let y = start; y <= end; y += 5) ticks.push(y);
    UI.page('directors', `<div class="page">
      <button class="back" type="button" data-action="back">${UI.ICONS.back} Retour</button>
      <header class="director-head" id="director-head" style="margin-top:24px">${directorHead(d, fs.length, mine)}</header>
    </div>
    <section class="row" aria-labelledby="filmo-title">
      <div class="row-head page-pad"><h2 id="filmo-title">Filmographie</h2></div>
      <div id="director-shelf"></div>
      <div class="page-pad">
        <div class="timeline" aria-label="Frise chronologique">
          <div class="timeline-axis"></div>
          ${ticks.map((y) => `<span class="tick" style="left:${pct(y)}%"></span>${y % 10 === 0 ? `<span class="tick-label" style="left:${pct(y)}%">${y}</span>` : ''}`).join('')}
          ${fs.map((f, i) => `<button class="tl-dot${f.owned ? '' : ' is-missing'}" type="button" data-dot="${i}" style="left:${pct(f.year)}%" aria-label="${esc(f.title)}, ${f.year}${f.owned ? '' : ', absent de ta collection'}"></button>`).join('')}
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
      <header class="page-head"><h1 class="display">Réglages</h1></header>
      <section class="section" aria-labelledby="home-set">
        <div class="section-head"><h2 id="home-set">Écran d'accueil</h2></div>
        <p class="muted">Choisis les catégories affichées et leur ordre. La première étagère s'affiche en grand, en arc.</p>
        <ol class="sec-list">${sections}</ol>
      </section>
      <section class="section" aria-labelledby="server-set">
        <div class="section-head"><h2 id="server-set">Serveur</h2></div>
        ${S.isServer()
          ? `<p>Connecté à <strong>${esc(window.KinoServer.current().serverName)}</strong> (${esc(window.KinoServer.current().url)}) en tant que <strong>${esc(window.KinoServer.current().userName)}</strong>.</p>
             <button class="btn" type="button" data-action="signout">Se déconnecter</button>`
          : `<p class="muted">Tu regardes la démonstration, avec des titres inventés.</p>
             <a class="btn btn-primary" href="#/connect">Connecter mon serveur Kino</a>`}
      </section>
      <section class="section" aria-labelledby="look-set">
        <div class="section-head"><h2 id="look-set">Apparence</h2></div>
        <div class="theme-grid" role="radiogroup" aria-label="Thème">${themes}</div>
        <label class="switch"><input type="checkbox" data-ambient${state.ambient ? ' checked' : ''}>
          <span><strong>Lumière d'ambiance</strong><span class="small">Le fond se teinte de la couleur du titre sélectionné.</span></span></label>
      </section>
    </div>`);
    S.setAmbient(null);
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
      const pick = e.target.closest('[data-theme-pick]');
      if (pick) {
        state.theme = pick.dataset.themePick;
        S.save(); S.applyLook();
        document.querySelectorAll('[data-theme-pick]').forEach((b) => b.setAttribute('aria-checked', String(b === pick)));
      }
    });
  }

  // ---------- Server sign-in ----------

  /** Sign-in form. onSignedIn() loads the library once the server has accepted the user. */
  function renderConnect({ error = '', onSignedIn }) {
    const saved = window.KinoServer.current();
    // The Kino server usually runs on the machine that serves this page (docker/compose.yaml).
    const sameMachine = /^https?:$/.test(location.protocol) && location.hostname
      ? `${location.protocol}//${location.hostname}:8096` : 'http://localhost:8096';
    const defaultUrl = saved?.url || (location.port === '8096' ? location.origin : sameMachine);
    document.getElementById('app').innerHTML = `<main class="profiles connect" id="main" tabindex="-1">
      <span class="brand-mark">Kino</span>
      <h1 class="display">Connexion</h1>
      <form class="connect-form" novalidate>
        <label class="field"><span>Adresse du serveur</span>
          <input name="url" type="url" inputmode="url" autocomplete="url" value="${esc(defaultUrl)}" required></label>
        <label class="field"><span>Nom d'utilisateur</span>
          <input name="user" type="text" autocomplete="username" autocapitalize="off" spellcheck="false" required></label>
        <label class="field"><span>Mot de passe</span>
          <input name="pw" type="password" autocomplete="current-password"></label>
        <p class="form-error" role="alert">${esc(error)}</p>
        <button class="btn btn-primary" type="submit">Se connecter</button>
        <a class="small" href="#/profiles">Revenir à la démonstration</a>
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
      <span class="brand-mark">Kino</span><p class="muted" role="status">${esc(message)}</p></main>`;
  }

  function renderNotFound() {
    UI.page('', '<div class="page"><h1 class="display">Introuvable</h1><p><a href="#/home">Retour à l\'accueil</a></p></div>');
  }

  window.KinoPages = {
    renderProfiles, renderHome, renderLibrary, renderFilm, renderDirector, renderDirectors, renderSettings, renderNotFound,
    renderConnect, renderLoading,
  };
})();
