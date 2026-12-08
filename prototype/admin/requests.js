// Kino admin: section "requests" (Demandes). The queue of download requests: for each, who asked,
// the best source Kino found (quality, language, seeders), « Valider », « Voir les autres sources »,
// « Refuser » with an optional reason; the minimum free disk space; the legal reminder.
// Talks to the requests service through window.KinoRequests (docs/design/requests-contract.md).
// #/admin/requests/<id> opens the sources of that request at once (an administrator's own request).
(function () {
  'use strict';

  const R = window.KinoRequests;
  const ICON = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/></svg>';
  const INTRO = 'Les films et séries que les profils ont demandés. Kino propose la meilleure source trouvée : tu valides, tu en choisis une autre, ou tu refuses.';
  const LEGAL = 'Télécharger une œuvre sans en avoir les droits est interdit dans de nombreux pays. C’est la personne qui gère ce serveur qui en est responsable : ne valide que ce que tu as le droit de télécharger.';
  const RECENT_MAX = 20;
  const dateFR = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long' });

  let state = null;   // { items, settings, categories, open: Map(id → panel) }

  const ui = () => window.KinoAdmin.ui;
  const asError = (err) => ({ message: err?.message || 'Le service des demandes ne répond pas.', kind: 'requests' });
  const fallback = (r) => (r.kind === 'movie' ? 'films' : 'series');

  /** The category of a request, changeable in one click while it is pending. */
  function categoryHTML(r) {
    const u = ui();
    const fits = (state.categories || []).filter((c) => c.kinds.includes(r.kind));
    const current = fits.some((c) => c.id === r.category) ? r.category : fallback(r);
    if (fits.length < 2) return `<p class="small">Catégorie : ${u.badge(fits[0]?.name || (r.kind === 'movie' ? 'Films' : 'Séries'))}</p>`;
    const options = fits.map((c) => `<option value="${u.esc(c.id)}"${c.id === current ? ' selected' : ''}>${u.esc(c.name)}</option>`).join('');
    return `<label class="small req-adm-category">Catégorie <select class="adm-input adm-select" data-category>${options}</select></label>`;
  }
  const blankPanel = () => ({ sources: new Map(), picks: new Map(), season: null, showAll: false });

  function seasonsText(r) {
    if (r.kind !== 'tv') return '';
    if (r.seasons === 'all') return r.airing ? 'Toute la série, et les prochains épisodes' : 'Toute la série';
    return r.seasons.length === 1 ? `Saison ${r.seasons[0]}` : `Saisons ${r.seasons.join(', ')}`;
  }

  const askersText = (r) => `Demandé par ${r.requesters.map((x) => x.name).join(', ')}, le ${dateFR.format(new Date(r.createdAt))}`;

  // ---------- Sources panel ----------

  /** The source chosen for a season (or the film): the one ticked, else the best. */
  function chosen(panel, season) {
    const list = panel.sources.get(season) || [];
    return list.find((s) => s.guid === panel.picks.get(season)) || list[0] || null;
  }

  function sourceRow(s, season, checked, name) {
    const u = ui();
    const warn = s.rejected ? ` · ${u.esc(s.rejections[0] || 'ne correspond pas au profil de qualité')}` : '';
    return `<label class="req-adm-source${checked ? ' is-chosen' : ''}">
      <input type="radio" name="${u.esc(name)}" value="${u.esc(s.guid)}" data-pick${checked ? ' checked' : ''}>
      <span><strong>${u.esc(s.why)}</strong><span class="adm-hint">${u.esc(s.title)} · ${u.esc(s.indexer)}${warn}</span></span>
    </label>`;
  }

  function sourcesBlock(r, panel) {
    const u = ui();
    const season = panel.season;
    const list = panel.sources.get(season);
    if (panel.loading) return u.loading('Recherche des sources sur tes sites… (jusqu’à deux minutes)');
    if (panel.error) return `<p class="req-adm-error" role="alert">${u.esc(panel.error)}</p>`;
    if (!list) return '';
    if (!list.length) {
      return `<p>Aucune source trouvée${season !== null ? ` pour la saison ${season}` : ''}.</p>
        <p class="adm-hint">Ajoute des sites dans Prowlarr (<a href="http://localhost:9696" target="_blank" rel="noopener">localhost:9696</a>, Indexers › Add Indexer), ou valide quand même : ${r.kind === 'movie' ? 'Radarr' : 'Sonarr'} cherchera de lui-même et téléchargera dès qu’une source apparaîtra.</p>`;
    }
    const best = chosen(panel, season);
    const name = `src-${r.id}-${season ?? 'film'}`;
    const rows = panel.showAll
      ? `<div class="req-adm-sources">${list.map((s) => sourceRow(s, season, s.guid === best.guid, name)).join('')}</div>`
      : `<div class="req-adm-sources">${sourceRow(best, season, true, name)}</div>
        ${list.length > 1 ? `<button class="btn btn-ghost" type="button" data-adm-action="all">Voir les autres sources (${list.length - 1})</button>` : ''}`;
    return `<p class="eyebrow">${best === list[0] ? 'Meilleure source' : 'Source choisie'}</p>${rows}`;
  }

  function seasonPicker(panel) {
    if (!panel.seasons || panel.seasons.length < 2) return '';
    const options = panel.seasons.map((n) => {
      const done = panel.sources.has(n) ? (panel.sources.get(n).length ? ' ✓' : ' (aucune source)') : '';
      return `<option value="${n}"${n === panel.season ? ' selected' : ''}>Saison ${n}${done}</option>`;
    }).join('');
    return `<label class="req-adm-season">Saison <select class="adm-input adm-select" data-season>${options}</select></label>
      <p class="adm-hint">Les saisons sans source choisie seront cherchées automatiquement par Sonarr.</p>`;
  }

  function refuseForm(r) {
    const u = ui();
    const who = r.requesters.length > 1 ? 'les demandeurs' : r.requesters[0]?.name || 'le demandeur';
    return `<div class="req-adm-panel">
      <label class="adm-label" for="why-${u.esc(r.id)}">Raison du refus (facultatif, visible par ${u.esc(who)})</label>
      <textarea class="adm-input" id="why-${u.esc(r.id)}" rows="2" maxlength="300"></textarea>
      <div class="req-adm-actions">
        ${u.button({ label: 'Confirmer le refus', action: 'refuse-yes', variant: 'danger' })}
        ${u.button({ label: 'Annuler', action: 'refuse-no' })}
      </div>
    </div>`;
  }

  function panelHTML(r, panel) {
    const u = ui();
    if (panel.refusing) return refuseForm(r);
    const withSource = [...panel.sources.values()].some((list) => list.length);
    const label = panel.busy ? 'Validation…' : withSource ? 'Valider et télécharger' : 'Valider : chercher automatiquement';
    return `<div class="req-adm-panel">
      ${seasonPicker(panel)}
      ${sourcesBlock(r, panel)}
      <div class="req-adm-actions">
        ${panel.loading || panel.busy ? '' : u.button({ label, action: 'approve', variant: 'primary' })}
        ${panel.busy ? `<span class="muted">${label}</span>` : u.button({ label: 'Refuser', action: 'refuse' })}
      </div>
    </div>`;
  }

  // ---------- Queue ----------

  function itemHTML(r) {
    const u = ui();
    const panel = state.open.get(r.id);
    const poster = r.poster ? `<img class="req-item-poster" src="${u.esc(r.poster)}" alt="" loading="lazy">`
      : `<span class="req-poster-blank" aria-hidden="true">${u.esc(r.title.slice(0, 1))}</span>`;
    const meta = [r.kind === 'movie' ? 'Film' : 'Série', r.year, seasonsText(r)].filter(Boolean).join(' · ');
    const actions = panel ? '' : `<div class="req-adm-actions">${u.button({ label: 'Choisir la source', action: 'open', variant: 'primary' })}${u.button({ label: 'Refuser', action: 'refuse' })}</div>`;
    return `<li class="req-adm-item" data-id="${u.esc(r.id)}">
      <div class="req-adm-head">
        <span class="req-item-cover">${poster}</span>
        <div class="req-adm-main">
          <h3 class="req-adm-title">${u.esc(r.title)}</h3>
          <p class="small muted">${u.esc(meta)}</p>
          <p class="small">${u.esc(askersText(r))}</p>
          ${categoryHTML(r)}
        </div>
        ${actions}
      </div>
      ${panel ? panelHTML(r, panel) : ''}
    </li>`;
  }

  function recentHTML(items) {
    const u = ui();
    const done = items.filter((r) => r.status !== 'pending').slice(0, RECENT_MAX);
    const tone = { approved: 'good', downloading: 'good', incomplete: 'warn', available: 'good', refused: 'bad' };
    const shown = (r) => ['downloading', 'incomplete'].includes(r.status) && r.progress ? ` · ${Math.round(r.progress)} %` : '';
    // Nothing downloads any more and something is missing: asked again, it comes back to « Choisir la source ».
    const reask = (r) => (r.status === 'incomplete'
      ? `<span class="adm-hint">Plus rien ne se télécharge.</span><span data-reask-id="${u.esc(r.id)}">${u.button({ label: 'Redemander', action: 'reask' })}</span>` : '');
    return u.card({
      title: 'Déjà traitées',
      body: u.table({
        columns: [{ label: 'Titre' }, { label: 'Demandé par' }, { label: 'État' }],
        rows: done.map((r) => [
          u.esc(r.title) + (r.reason ? `<span class="adm-hint">« ${u.esc(r.reason)} »</span>` : ''),
          u.esc(r.requesters.map((x) => x.name).join(', ')),
          u.badge(R.statusOf(r).label + shown(r), r.problem ? 'warn' : tone[r.status] || 'neutral')
            + (r.problem ? `<span class="adm-hint">${u.esc(r.problem)} (voir Radarr / Sonarr, Activité)</span>` : '') + reask(r),
        ]),
        empty: 'Aucune demande traitée pour l’instant.',
      }),
    });
  }

  function settingsHTML() {
    const u = ui();
    const s = state.settings;
    const free = s && Number.isInteger(s.freeGb) ? ` Aujourd’hui : ${s.freeGb.toLocaleString('fr-FR')} Go libres.` : '';
    return u.card({
      title: 'Espace disque',
      body: `${u.field({ id: 'minFreeGb', label: 'Garder au moins (Go libres)', type: 'number', min: 0, value: s?.minFreeGb ?? 50,
        hint: `Un téléchargement qui ferait passer le disque sous ce seuil est refusé.${free}` })}
        <div class="req-adm-actions">${u.button({ label: 'Enregistrer', action: 'save-space' })}</div>`,
    });
  }

  const RESOLUTIONS = [
    { value: 720, label: '720p : léger' },
    { value: 1080, label: '1080p : le bon équilibre (conseillé)' },
    { value: 2160, label: '4K quand elle existe, sinon 1080p' },
  ];
  const MAX_SIZES = [10, 20, 40, 60, 100, 0].map((n) => ({ value: n, label: n ? `${n} Go` : 'Pas de limite' }));

  /** The wanted quality: it orders the sources Kino proposes, and is what Sonarr looks for by itself. */
  function qualityHTML() {
    const u = ui();
    const s = state.settings;
    if (!s?.quality) return '';
    return u.card({
      title: 'Qualité voulue',
      intro: 'Kino propose d’abord les sources de cette qualité. Pour une série, c’est aussi celle que Sonarr cherche tout seul pour les épisodes suivants. Les titres déjà ajoutés gardent leur qualité.',
      body: `${u.select({ id: 'quality-movie', label: 'Films', value: s.quality.movie, options: RESOLUTIONS,
          hint: 'Pour un film, compte environ 2 à 4 Go en 720p, 5 à 15 Go en 1080p, 15 à 60 Go en 4K.' })}
        ${u.select({ id: 'quality-tv', label: 'Séries', value: s.quality.tv, options: RESOLUTIONS })}
        ${u.select({ id: 'max-movie-gb', label: 'Taille maximale d’un film', value: s.maxMovieGb, options: MAX_SIZES,
          hint: 'Un film plus gros est proposé en dernier : tu peux toujours le choisir toi-même.' })}
        <div class="req-adm-actions">${u.button({ label: 'Enregistrer', action: 'save-quality' })}</div>`,
    });
  }

  function draw(view) {
    const u = ui();
    const waiting = state.items.filter((r) => r.status === 'pending');
    view.innerHTML = u.header({ title: 'Demandes', intro: INTRO })
      + `<p class="req-adm-legal" role="note">${u.esc(LEGAL)}</p>`
      + u.card({
        title: waiting.length ? `En attente (${waiting.length})` : 'En attente',
        body: waiting.length ? `<ul class="req-adm-list">${waiting.map(itemHTML).join('')}</ul>`
          : u.empty({ title: 'Aucune demande en attente', text: 'Quand un profil demande un film ou une série, la demande arrive ici.' }),
      })
      + recentHTML(state.items) + qualityHTML() + settingsHTML();
  }

  function redraw(view, id) {
    const r = state.items.find((x) => x.id === id);
    const li = view.querySelector(`.req-adm-item[data-id="${CSS.escape(id)}"]`);
    if (r && li) li.outerHTML = itemHTML(r);
    else draw(view);
  }

  const setPanel = (view, id, change) => {
    state.open.set(id, { ...(state.open.get(id) || blankPanel()), ...change });
    redraw(view, id);
  };

  // ---------- Actions ----------

  async function load(view, id, season) {
    setPanel(view, id, { loading: true, error: '' });
    try {
      const out = await R.sources(id, season);
      const current = state.open.get(id);
      if (!current) return;
      const sources = new Map(current.sources).set(out.season, out.sources);
      setPanel(view, id, { loading: false, seasons: out.seasons, season: out.season, sources });
    } catch (err) {
      if (state.open.has(id)) setPanel(view, id, { loading: false, error: err.message });
    }
  }

  async function approve(view, id) {
    const panel = state.open.get(id) || blankPanel();
    const picks = [...panel.sources.keys()].map((season) => chosen(panel, season)).filter(Boolean)
      .map((s) => ({ guid: s.guid, indexerId: s.indexerId, season: s.season }));
    setPanel(view, id, { busy: true });
    try {
      const updated = await R.approve(id, picks);
      state.items = state.items.map((r) => (r.id === id ? updated : r));
      state.open.delete(id);
      ui().toast(`« ${updated.title} » est validé : le téléchargement commence.`, 'good');
      draw(view);
      R.paintAdminBadge({ fresh: true }).catch(() => {});
    } catch (err) {
      setPanel(view, id, { busy: false });
      ui().toast(err.message, 'bad');
    }
  }

  async function refuse(view, id, reason) {
    try {
      const updated = await R.refuse(id, reason);
      state.items = state.items.map((r) => (r.id === id ? updated : r));
      state.open.delete(id);
      ui().toast(`La demande « ${updated.title} » est refusée.`, 'neutral');
      draw(view);
      R.paintAdminBadge({ fresh: true }).catch(() => {});
    } catch (err) {
      ui().toast(err.message, 'bad');
    }
  }

  async function saveSpace(view) {
    const raw = (view.querySelector('#minFreeGb')?.value ?? '').trim();
    const value = Number(raw);
    if (!raw || !Number.isFinite(value) || value < 0) {
      ui().toast('Indique un nombre de Go libres (0 ou plus).', 'bad');
      return;
    }
    try {
      state.settings = await R.saveSettings({ minFreeGb: Math.round(value) });
      if (!view.isConnected) return;
      ui().toast('Seuil d’espace disque enregistré.', 'good');
      draw(view);
    } catch (err) {
      if (view.isConnected) ui().toast(err.message, 'bad');
    }
  }

  async function saveQuality(view) {
    const pick = (id) => Number(view.querySelector(`#${id}`)?.value);
    try {
      state.settings = await R.saveSettings({ quality: { movie: pick('quality-movie'), tv: pick('quality-tv') }, maxMovieGb: pick('max-movie-gb') });
      // Sources already shown were ranked with the old choice.
      state.open = new Map();
      ui().toast('Qualité voulue enregistrée.', 'good');
      draw(view);
    } catch (err) {
      ui().toast(err.message, 'bad');
    }
  }

  function onClick(view, e) {
    const btn = e.target.closest('[data-adm-action]');
    if (!btn) return;
    const action = btn.dataset.admAction;
    if (action === 'save-space') return saveSpace(view);
    if (action === 'save-quality') return saveQuality(view);
    if (action === 'reask') return reask(view, btn.closest('[data-reask-id]')?.dataset.reaskId);
    const id = btn.closest('.req-adm-item')?.dataset.id;
    if (!id) return;
    const panel = state.open.get(id) || blankPanel();
    if (action === 'open') return load(view, id, null);
    if (action === 'approve') return approve(view, id);
    if (action === 'all') return setPanel(view, id, { showAll: true });
    if (action === 'refuse') {
      setPanel(view, id, { refusing: true });
      return view.querySelector(`#why-${CSS.escape(id)}`)?.focus();
    }
    if (action === 'refuse-no') {
      if (!panel.sources.size && !panel.loading) { state.open.delete(id); return redraw(view, id); }
      return setPanel(view, id, { refusing: false });
    }
    if (action === 'refuse-yes') return refuse(view, id, view.querySelector(`#why-${CSS.escape(id)}`)?.value || '');
  }

  /** An incomplete request asked again: back among those to approve, its sources opened. */
  async function reask(view, id) {
    const r = state.items.find((x) => x.id === id);
    if (!r) return;
    try {
      const { request } = await R.ask(r.kind, r.tmdbId, r.kind === 'tv' ? r.seasons : null);
      state.items = state.items.map((x) => (x.id === request.id ? request : x));
      draw(view);
      ui().toast(`« ${request.title} » est redemandé : choisis une source.`, 'good');
      if (request.status === 'pending') {
        load(view, request.id, null);
        view.querySelector(`.req-adm-item[data-id="${CSS.escape(request.id)}"]`)?.scrollIntoView({ block: 'start' });
      }
    } catch (err) {
      ui().toast(err.message, 'bad');
    }
  }

  async function recategorize(view, id, category) {
    try {
      const updated = await R.setCategory(id, category);
      state.items = state.items.map((r) => (r.id === id ? updated : r));
      const name = state.categories.find((c) => c.id === category)?.name || category;
      ui().toast(`« ${updated.title} » ira dans ${name}.`, 'good');
    } catch (err) {
      ui().toast(err.message, 'bad');
    }
    redraw(view, id);
  }

  function onChange(view, e) {
    const id = e.target.closest('.req-adm-item')?.dataset.id;
    if (id && e.target.matches('[data-category]')) return recategorize(view, id, e.target.value);
    const panel = id && state.open.get(id);
    if (!panel) return;
    if (e.target.matches('[data-season]')) {
      const season = Number(e.target.value);
      if (panel.sources.has(season)) setPanel(view, id, { season });
      else load(view, id, season);
    } else if (e.target.matches('[data-pick]')) {
      setPanel(view, id, { picks: new Map(panel.picks).set(panel.season, e.target.value) });
    }
  }

  async function render(view, ctx) {
    const u = ctx.ui;
    view.innerHTML = u.loading('Chargement des demandes…');
    if (!(await R.available())) {
      if (!ctx.isCurrent()) return;
      view.innerHTML = u.header({ title: 'Demandes', intro: INTRO }) + u.empty({
        title: 'Les demandes ne sont pas activées',
        text: 'Le service des demandes ne répond pas, ou il manque la clé TMDb. Voir docker/README.md, « Requests and downloads ».',
      });
      return;
    }
    try {
      const [items, settings, cats] = await Promise.all([
        R.list({ all: true }), R.settings().catch(() => null), R.categories().catch(() => null),
      ]);
      if (!ctx.isCurrent()) return;
      state = { items, settings, categories: cats?.categories || [], open: new Map() };
    } catch (err) {
      if (ctx.isCurrent()) view.innerHTML = u.error(asError(err));
      return;
    }
    draw(view);
    view.addEventListener('click', (e) => onClick(view, e));
    view.addEventListener('change', (e) => onChange(view, e));
    R.paintAdminBadge({ fresh: true }).catch(() => {});
    const target = state.items.find((r) => r.id === ctx.arg && r.status === 'pending');
    if (target) {
      load(view, target.id, null);
      view.querySelector(`.req-adm-item[data-id="${CSS.escape(target.id)}"]`)?.scrollIntoView({ block: 'start' });
    }
  }

  window.KinoAdmin.register({ id: 'requests', group: 'Gestion', label: 'Demandes', order: 15, icon: ICON, render });
})();
