// Kino admin: section "downloads" (Téléchargements).
// Live dashboard (speeds, free space, VPN & speed-limit mode), global controls (pause/resume all,
// clear finished shares), filter/search/sort, series grouping, priority & tracker retry, and direct
// "Changer de source" workflow back to Demandes.
// Talks to the requests service through window.KinoRequests.downloads (services/requests/downloads.mjs).
(function () {
  'use strict';

  const R = window.KinoRequests;
  const { t, n } = window.KinoI18n;
  const LOCALE = window.KinoI18n.locale;
  const ICON = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v10"/><path d="m8 10 4 4 4-4"/><path d="M4 18h16"/><path d="M4 21h10"/></svg>';
  const TITLE = t('Téléchargements');
  const INTRO = t('Pilote tes téléchargements en cours, mets un titre en priorité, relance un fichier bloqué ou gère tes partages terminés.');
  const SEEDING = [
    { value: 1, label: t('1 jour') }, { value: 2, label: t('2 jours') }, { value: 7, label: t('1 semaine') },
    { value: 14, label: t('2 semaines') }, { value: 30, label: t('1 mois') }, { value: 0, label: t('Sans limite') },
  ];
  const SEEDING_HINT = t('Le fichier partagé est le même que celui de ta bibliothèque : partager plus longtemps ne prend aucune place en plus, mais occupe l’envoi de ta connexion (celui qui sert aussi à regarder Kino hors de chez toi). Les sites privés demandent souvent de partager un minimum : regarde leur règlement.');
  const REFRESH_MS = 5000;
  const STATE = {
    downloading: [t('En cours'), 'good'], starting: [t('Démarrage'), 'neutral'], waiting: [t('En attente'), 'warn'],
    queued: [t('En file'), 'neutral'], paused: [t('En pause'), 'neutral'], checking: [t('Vérification'), 'neutral'],
    sharing: [t('Partagé'), 'neutral'], shared: [t('Partage arrêté'), 'neutral'], error: [t('Erreur'), 'bad'], other: [t('Inconnu'), 'neutral'],
  };
  const VPN_SHORT = {
    connected: [t('Connecté'), 'good'],
    firewalled: [t('Limité (sans port)'), 'warn'],
    disconnected: [t('Coupé'), 'bad'],
  };
  const FILTERS = [
    { id: 'all', label: t('Tout') },
    { id: 'active', label: t('En cours') },
    { id: 'stalled', label: t('Bloqués') },
    { id: 'shared', label: t('Partagés') },
  ];
  const SORTS = [
    { value: 'default', label: t('Par défaut') },
    { value: 'progress', label: t('Progression') },
    { value: 'speed', label: t('Vitesse') },
    { value: 'size', label: t('Taille') },
    { value: 'ratio', label: t('Ratio') },
  ];

  const sizeFR = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 1 });
  const ratioFR = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 2 });
  const intFR = new Intl.NumberFormat(LOCALE);

  // { items, vpn, speedMode, freeGb, summary, busy: Set, globalBusy, seedingDays, filter, sort, query, closedGroups: Set }
  let state = null;

  const ui = () => window.KinoAdmin.ui;
  const size = (bytes) => (bytes >= 1e9 ? t('{size} Go', { size: sizeFR.format(bytes / 1e9) })
    : bytes >= 1e6 ? t('{size} Mo', { size: sizeFR.format(bytes / 1e6) })
      : t('{size} Ko', { size: Math.max(0, Math.round(bytes / 1e3)) }));
  const speed = (bps) => (bps > 0 ? `${size(bps)}/s` : t('0 Ko/s'));

  /** « 12 min », « 2 h 05 », « 1 j 4 h ». */
  function duration(seconds) {
    const m = Math.max(1, Math.round(seconds / 60));
    if (m < 60) return t('{m} min', { m });
    const h = Math.floor(m / 60);
    if (h < 24) return t('{h} h {m}', { h, m: String(m % 60).padStart(2, '0') });
    return t('{d} j {h} h', { d: Math.floor(h / 24), h: h % 24 });
  }

  function norm(text) {
    return String(text || '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
  }

  function computeSummary(items) {
    if (state?.summary) return state.summary;
    const out = {
      dlSpeed: 0, upSpeed: 0, activeCount: 0, downloadingCount: 0, waitingCount: 0, pausedCount: 0, errorCount: 0,
      sharedCount: 0, totalLeftBytes: 0, totalSharedBytes: 0,
    };
    for (const d of items || []) {
      out.dlSpeed += Number(d.speed) || 0;
      out.upSpeed += Number(d.upSpeed) || 0;
      if (d.done) { out.sharedCount += 1; out.totalSharedBytes += Number(d.size) || 0; }
      else {
        out.activeCount += 1;
        out.totalLeftBytes += Number(d.left) || 0;
        if (d.state === 'waiting') out.waitingCount += 1;
        if (d.state === 'paused') out.pausedCount += 1;
        if (d.state === 'error') out.errorCount += 1;
      }
    }
    return out;
  }

  function isStalled(d) {
    return Boolean(d.stalled || (!d.done && (d.state === 'waiting' || d.state === 'error' || d.problem)));
  }

  function filterAndSort(items) {
    const q = norm(state.query.trim());
    let list = items.filter((d) => {
      if (state.filter === 'active' && d.done) return false;
      if (state.filter === 'shared' && !d.done) return false;
      if (state.filter === 'stalled' && !isStalled(d)) return false;
      if (q && !norm(`${d.title} ${d.release}`).includes(q)) return false;
      return true;
    });
    if (state.sort === 'progress') list = [...list].sort((a, b) => b.progress - a.progress || a.title.localeCompare(b.title, LOCALE));
    else if (state.sort === 'speed') list = [...list].sort((a, b) => (b.speed + b.upSpeed) - (a.speed + a.upSpeed) || a.title.localeCompare(b.title, LOCALE));
    else if (state.sort === 'size') list = [...list].sort((a, b) => b.size - a.size || a.title.localeCompare(b.title, LOCALE));
    else if (state.sort === 'ratio') list = [...list].sort((a, b) => (b.ratio || 0) - (a.ratio || 0) || a.title.localeCompare(b.title, LOCALE));
    return list;
  }

  /** Groups consecutive/shared-series items when 2+ episodes of the same series appear together. */
  function groupItems(items) {
    const counts = new Map();
    for (const d of items) {
      if (d.group) counts.set(d.group, (counts.get(d.group) || 0) + 1);
    }
    const entries = [];
    const bySeries = new Map();
    for (const d of items) {
      if (d.group && counts.get(d.group) > 1) {
        let g = bySeries.get(d.group);
        if (!g) {
          g = { kind: 'group', name: d.group, items: [] };
          bySeries.set(d.group, g);
          entries.push(g);
        }
        g.items.push(d);
      } else {
        entries.push({ kind: 'single', item: d });
      }
    }
    return entries;
  }

  // ---------- Rendering ----------

  function kpiHTML() {
    const u = ui();
    const s = computeSummary(state.items);
    const [vpnLabel, vpnTone] = VPN_SHORT[state.vpn] || [t('Inconnu'), 'neutral'];
    const limited = state.speedMode === 'limited';
    const speedBtn = state.speedMode
      ? u.button({ label: limited ? t('Débit réduit (soirée)') : t('Débit normal'), action: 'speed-mode', variant: limited ? 'primary' : 'default' })
      : '';
    const spaceText = state.freeGb != null ? t('{size} Go', { size: intFR.format(state.freeGb) }) : '—';
    const spaceTone = state.freeGb != null && state.freeGb < 30 ? 'bad' : state.freeGb != null && state.freeGb < 80 ? 'warn' : 'good';
    return `<div class="dl-kpis">
      <div class="dl-kpi">
        <span class="small muted">${t('Réception')}</span>
        <strong class="dl-kpi-val">${u.esc(speed(s.dlSpeed))}</strong>
        <span class="small muted">${s.activeCount ? t('Reste {size} · {count} en cours', { size: u.esc(size(s.totalLeftBytes)), count: s.activeCount }) : t('Aucun téléchargement actif')}</span>
      </div>
      <div class="dl-kpi">
        <span class="small muted">${t('Envoi')}</span>
        <strong class="dl-kpi-val">${u.esc(speed(s.upSpeed))}</strong>
        <span class="small muted">${n(s.sharedCount, '{n} fichier partagé', '{n} fichiers partagés')}</span>
      </div>
      <div class="dl-kpi">
        <span class="small muted">${t('Espace disque')}</span>
        <strong class="dl-kpi-val">${u.esc(spaceText)}</strong>
        <span class="small muted">${state.freeGb != null ? u.badge(spaceTone === 'good' ? t('Confortable') : spaceTone === 'warn' ? t('Surveille') : t('Presque plein'), spaceTone) : t('Non mesuré')}</span>
      </div>
      <div class="dl-kpi">
        <span class="small muted">${u.esc(t('VPN & débit'))}</span>
        <div class="dl-kpi-row">${u.badge(t('VPN : {state}', { state: vpnLabel }), vpnTone)}</div>
        ${speedBtn ? `<div class="dl-kpi-act">${speedBtn}</div>` : '<span class="small muted">qBittorrent</span>'}
      </div>
    </div>`;
  }

  function toolbarHTML() {
    const u = ui();
    const total = state.items.length;
    const active = state.items.filter((d) => !d.done).length;
    const stalled = state.items.filter(isStalled).length;
    const shared = state.items.filter((d) => d.done).length;
    const paused = state.items.filter((d) => !d.done && d.state === 'paused').length;
    const running = state.items.filter((d) => !d.done && d.state !== 'paused').length;
    const clearable = state.items.filter((d) => d.done && !d.inQueue).length;
    const counts = { all: total, active, stalled, shared };

    const chips = FILTERS.map((f) => {
      const count = counts[f.id];
      const warn = f.id === 'stalled' && count > 0 ? ' dl-chip--warn' : '';
      return `<button class="dl-chip${warn}" type="button" data-dl-filter="${f.id}" aria-pressed="${state.filter === f.id}">${u.esc(f.label)} <span class="dl-chip-n">${count}</span></button>`;
    }).join('');

    const sortOpts = SORTS.map((o) => `<option value="${o.value}"${state.sort === o.value ? ' selected' : ''}>${u.esc(o.label)}</option>`).join('');

    const bulk = [
      running > 0 ? u.button({ label: t('Tout en pause'), action: 'pause-all' }) : '',
      paused > 0 ? u.button({ label: t('Tout reprendre'), action: 'resume-all' }) : '',
      clearable > 0 ? u.button({ label: t('Arrêter les partages ({count})', { count: clearable }), action: 'clear-shared' }) : '',
      u.button({ label: t('Actualiser'), action: 'refresh' }),
    ].filter(Boolean).join('');

    return `<div class="dl-toolbar">
      <div class="dl-filters" role="group" aria-label="${u.esc(t('Filtrer les téléchargements'))}">${chips}</div>
      <div class="dl-controls">
        <input class="dl-search" type="search" placeholder="${u.esc(t('Filtrer par titre…'))}" value="${u.esc(state.query)}" data-dl-search aria-label="${u.esc(t('Filtrer par titre'))}">
        <select class="dl-sort" data-dl-sort aria-label="${u.esc(t('Trier par'))}">${sortOpts}</select>
      </div>
      <div class="dl-bulk">${state.globalBusy ? `<span class="small muted">${t('Action en cours…')}</span>` : bulk}</div>
    </div>`;
  }

  function statsLines(d) {
    const lines = [];
    if (d.done) {
      const parts = [size(d.size), t('partagé depuis {time}', { time: duration(d.sharedFor) })];
      if (d.eta && state.seedingDays !== 0) parts.push(t('fin dans {time}', { time: duration(d.eta) }));
      lines.push(parts.join(' · '));
    } else {
      const now = [`${sizeFR.format(d.progress)} %`, `${size(d.size - d.left)} / ${size(d.size)}`];
      if (d.speed > 0) now.push(speed(d.speed));
      if (d.eta) now.push(t('reste {time}', { time: duration(d.eta) }));
      lines.push(now.join(' · '));
    }
    const c = d.connected || { seeds: 0, peers: 0 };
    const net = [];
    if (d.uploaded > 0 || d.ratio > 0) net.push(t('Envoyé {size} (ratio {ratio})', { size: size(d.uploaded), ratio: ratioFR.format(d.ratio || 0) }));
    else net.push(t('Ratio {ratio}', { ratio: ratioFR.format(d.ratio || 0) }));
    if (d.upSpeed > 0) net.push(`↑ ${speed(d.upSpeed)}`);
    net.push(c.seeds + c.peers > 0 ? `${n(c.seeds, '{n} partageur', '{n} partageurs')}, ${n(c.peers, '{n} pair', '{n} pairs')}` : t('Aucun pair connecté'));
    lines.push(net.join(' · '));
    return lines;
  }

  function actionsHTML(d) {
    const u = ui();
    if (state.busy.has(d.id)) return `<span class="small muted">${t('Un instant…')}</span>`;
    if (d.done && d.inQueue) return `<span class="small muted">${t('Rangement dans la bibliothèque…')}</span>`;
    if (d.done) return u.button({ label: t('Arrêter le partage'), action: 'remove' });
    const btns = [];
    if (d.priority > 1 || d.state === 'queued' || d.state === 'waiting') {
      btns.push(u.button({ label: t('Prioritaire'), action: 'top' }));
    }
    if (isStalled(d)) {
      btns.push(u.button({ label: t('Relancer'), action: 'reannounce' }));
      btns.push(u.button({ label: t('Changer de source'), action: 'change-source', variant: 'primary' }));
    }
    btns.push(d.state === 'paused' ? u.button({ label: t('Reprendre'), action: 'resume' }) : u.button({ label: t('Pause'), action: 'pause' }));
    btns.push(u.button({ label: t('Retirer'), action: 'remove', variant: 'danger' }));
    return btns.join('');
  }

  function itemHTML(d) {
    const u = ui();
    const [label, tone] = STATE[d.state] || STATE.other;
    const bar = d.done ? '' : `<progress class="dl-progress" max="100" value="${u.esc(d.progress)}" aria-label="${t('Progression de {title}', { title: u.esc(d.title) })}">${u.esc(d.progress)} %</progress>`;
    const warn = d.problem
      ? `<p class="small dl-problem">${u.esc(d.problem)}</p>`
      : (isStalled(d) && !d.done ? `<p class="small dl-problem">${t('Bloqué : aucun partageur actif. Essaie « Relancer » ou « Changer de source ».')}</p>` : '');
    return `<li class="req-adm-item${isStalled(d) ? ' dl-item--stalled' : ''}" data-id="${u.esc(d.id)}">
      <div class="cat-head">
        <div class="dl-main">
          <h3 class="req-adm-title">${u.esc(d.title)} ${u.badge(label, tone)}</h3>
          ${bar}
          <ul class="dl-stats small">${statsLines(d).map((l) => `<li>${u.esc(l)}</li>`).join('')}</ul>
          ${warn}
          <p class="small muted dl-release">${u.esc(d.release)}</p>
        </div>
        <div class="req-adm-actions">${actionsHTML(d)}</div>
      </div>
    </li>`;
  }

  function groupHTML(g) {
    const u = ui();
    const totalSize = g.items.reduce((s, x) => s + x.size, 0);
    const totalLeft = g.items.reduce((s, x) => s + x.left, 0);
    const pct = totalSize > 0 ? Math.round(((totalSize - totalLeft) / totalSize) * 100) : 100;
    const dl = g.items.reduce((s, x) => s + (x.speed || 0), 0);
    const stalledCount = g.items.filter(isStalled).length;
    const open = !state.closedGroups.has(g.name) ? ' open' : '';
    const meta = [
      n(g.items.length, '{n} épisode', '{n} épisodes'),
      `${pct} %`,
      dl > 0 ? speed(dl) : '',
      stalledCount ? n(stalledCount, '{n} bloqué', '{n} bloqués') : '',
    ].filter(Boolean).join(' · ');
    return `<li class="dl-group-wrap">
      <details class="dl-group" data-dl-group="${u.esc(g.name)}"${open}>
        <summary class="dl-group-head">
          <strong>${u.esc(g.name)}</strong>
          <span class="small muted">${u.esc(meta)}</span>
        </summary>
        <ul class="req-adm-list dl-group-list">${g.items.map(itemHTML).join('')}</ul>
      </details>
    </li>`;
  }

  function listHTML(items) {
    if (!items.length) {
      const empty = state.items.length
        ? t('Aucun téléchargement ne correspond à ce filtre.')
        : t('Rien ne se télécharge ni ne se partage en ce moment.');
      return `<p class="adm-hint">${ui().esc(empty)}</p>`;
    }
    const entries = groupItems(items);
    return `<ul class="req-adm-list">${entries.map((e) => (e.kind === 'group' ? groupHTML(e) : itemHTML(e.item))).join('')}</ul>`;
  }

  function seedingCard() {
    const u = ui();
    if (state.seedingDays === null) return '';
    return u.card({
      title: t('Durée de partage automatique'),
      intro: t('Combien de temps un fichier terminé reste partagé avant que Kino l’arrête et fasse le ménage dans Téléchargements.'),
      body: `${u.select({ id: 'seeding-days', label: t('Partager pendant'), value: state.seedingDays, options: SEEDING, hint: SEEDING_HINT })}
        <div class="req-adm-actions">${u.button({ label: t('Enregistrer'), action: 'save-seeding' })}</div>`,
    });
  }

  function bodyHTML() {
    const filtered = filterAndSort(state.items);
    return kpiHTML() + ui().card({
      title: t('File et partages ({count})', { count: filtered.length }),
      body: toolbarHTML() + listHTML(filtered),
    });
  }

  function draw(view) {
    const body = view.querySelector('[data-dl-body]');
    if (body) {
      body.innerHTML = bodyHTML();
    } else {
      view.innerHTML = `${ui().header({ title: TITLE, intro: INTRO })}<div data-dl-body aria-live="off">${bodyHTML()}</div><div data-dl-seeding>${seedingCard()}</div>`;
    }
  }

  // ---------- Actions ----------

  async function refresh(view) {
    const out = await R.downloads.list();
    if (!view.isConnected) return;
    state.items = out.items || [];
    state.vpn = out.vpn;
    state.speedMode = out.speedMode ?? state.speedMode;
    state.freeGb = out.freeGb ?? state.freeGb;
    state.summary = out.summary || null;
    draw(view);
  }

  async function confirmRemove(d, changeSource) {
    if (d.done) {
      return ui().confirm({
        title: t('Arrêter le partage de {title} ?', { title: d.title }), confirmLabel: t('Arrêter le partage'),
        text: t('Le fichier reste dans ta bibliothèque : seule la copie partagée du dossier Téléchargements est enlevée.'),
      });
    }
    return ui().confirm({
      title: changeSource ? t('Changer de source pour {title} ?', { title: d.title }) : t('Retirer {title} ?', { title: d.title }),
      danger: !changeSource,
      confirmLabel: changeSource ? t('Retirer et choisir une source') : t('Retirer'),
      text: changeSource
        ? t('Ce téléchargement bloqué va être arrêté et mis de côté, puis Kino t’ouvre directement la page Demandes pour choisir une autre source.')
        : t('Le téléchargement s’arrête pour de bon et ce qui est déjà téléchargé est effacé. La demande revient « à valider » pour choisir une autre source ou la refuser.'),
    });
  }

  async function act(view, id, action) {
    const d = state.items.find((x) => x.id === id);
    if (!d || state.busy.has(id)) return;
    const changeSource = action === 'change-source';
    const apiAction = changeSource ? 'remove' : action;
    if ((apiAction === 'remove') && !(await confirmRemove(d, changeSource))) return;
    state.busy.add(id);
    draw(view);
    try {
      await R.downloads[apiAction](id);
      const named = { title: d.title };
      const done = {
        pause: t('{title} est en pause.', named),
        resume: t('{title} reprend.', named),
        top: t('{title} passe en priorité.', named),
        reannounce: t('{title} relance la recherche de partageurs.', named),
        remove: d.done ? t('{title} n’est plus partagé.', named) : t('{title} est retiré.', named),
      };
      ui().toast(done[apiAction], 'good');
      if (changeSource) {
        location.hash = '#/admin/requests';
        return;
      }
    } catch (err) {
      ui().toast(err.message, 'bad');
    } finally {
      state.busy.delete(id);
    }
    await refresh(view).catch(() => draw(view));
  }

  async function actGlobal(view, action) {
    if (state.globalBusy) return;
    if (action === 'refresh') {
      state.globalBusy = true;
      draw(view);
      try { await refresh(view); } catch (err) { ui().toast(err.message, 'bad'); }
      state.globalBusy = false;
      draw(view);
      return;
    }
    if (action === 'clear-shared') {
      const ok = await ui().confirm({
        title: t('Arrêter tous les partages terminés ?'),
        confirmLabel: t('Arrêter tous les partages'),
        text: t('Tous les fichiers déjà rangés dans ta bibliothèque seront retirés de la liste de partage. Ta bibliothèque n’est pas touchée.'),
      });
      if (!ok) return;
    }
    state.globalBusy = true;
    draw(view);
    try {
      if (action === 'pause-all') {
        const res = await R.downloads.pauseAll();
        ui().toast(res.count ? n(res.count, '{n} téléchargement mis en pause.', '{n} téléchargements mis en pause.') : t('Rien à mettre en pause.'), 'good');
      } else if (action === 'resume-all') {
        const res = await R.downloads.resumeAll();
        ui().toast(res.count ? n(res.count, '{n} téléchargement repris.', '{n} téléchargements repris.') : t('Rien à reprendre.'), 'good');
      } else if (action === 'clear-shared') {
        const res = await R.downloads.clearShared();
        ui().toast(res.count ? n(res.count, '{n} partage arrêté.', '{n} partages arrêtés.') : t('Aucun partage à arrêter.'), 'good');
      } else if (action === 'speed-mode') {
        const res = await R.downloads.toggleSpeedMode();
        state.speedMode = res.speedMode;
        ui().toast(res.speedMode === 'limited' ? t('Mode débit réduit activé (idéal en soirée).') : t('Mode débit normal rétabli.'), 'good');
      }
    } catch (err) {
      ui().toast(err.message, 'bad');
    } finally {
      state.globalBusy = false;
    }
    await refresh(view).catch(() => draw(view));
  }

  async function saveSeeding(view) {
    const days = Number(view.querySelector('#seeding-days')?.value);
    try {
      const out = await R.saveSettings({ seedingDays: days });
      state.seedingDays = out.seedingDays;
      ui().toast(out.notice || t('Durée de partage enregistrée : elle vaut aussi pour les fichiers déjà partagés.'), out.notice ? 'neutral' : 'good');
      await refresh(view).catch(() => draw(view));
    } catch (err) {
      ui().toast(err.message, 'bad');
    }
  }

  function onClick(view, e) {
    const filterBtn = e.target.closest('[data-dl-filter]');
    if (filterBtn) {
      state.filter = filterBtn.dataset.dlFilter;
      draw(view);
      return;
    }
    const btn = e.target.closest('[data-adm-action]');
    if (!btn) return;
    const action = btn.dataset.admAction;
    if (action === 'save-seeding') return saveSeeding(view);
    if (['pause-all', 'resume-all', 'clear-shared', 'speed-mode', 'refresh'].includes(action)) return actGlobal(view, action);
    const id = btn.closest('.req-adm-item')?.dataset.id;
    if (id && ['pause', 'resume', 'top', 'reannounce', 'change-source', 'remove'].includes(action)) act(view, id, action);
  }

  function keepFresh(view, ctx) {
    const timer = setInterval(() => {
      if (!ctx.isCurrent()) { clearInterval(timer); return; }
      const focused = view.querySelector('[data-dl-body]')?.contains(document.activeElement);
      if (document.hidden || state.busy.size || state.globalBusy || focused || document.querySelector('.adm-dialog[open], dialog[open]')) return;
      refresh(view).catch(() => {});
    }, REFRESH_MS);
  }

  async function render(view, ctx) {
    const u = ctx.ui;
    view.innerHTML = u.loading(t('Chargement des téléchargements…'));
    if (!(await R.available())) {
      if (ctx.isCurrent()) view.innerHTML = u.header({ title: TITLE, intro: INTRO }) + u.empty({ title: t('Les téléchargements ne sont pas activés'), text: t('Le service des demandes ne répond pas. Voir docker/README.md, « Requests and downloads ».') });
      return;
    }
    try {
      const [out, settings] = await Promise.all([R.downloads.list(), R.settings().catch(() => null)]);
      if (!ctx.isCurrent()) return;
      state = {
        items: out.items || [],
        vpn: out.vpn,
        speedMode: out.speedMode ?? null,
        freeGb: out.freeGb ?? settings?.freeGb ?? null,
        summary: out.summary || null,
        busy: new Set(),
        globalBusy: false,
        seedingDays: Number.isInteger(settings?.seedingDays) ? settings.seedingDays : null,
        filter: 'all',
        sort: 'default',
        query: '',
        closedGroups: new Set(),
      };
    } catch (err) {
      if (ctx.isCurrent()) view.innerHTML = u.error({ message: err.message, kind: 'requests' });
      return;
    }
    view.innerHTML = '';
    draw(view);
    view.addEventListener('click', (e) => onClick(view, e));
    view.addEventListener('input', (e) => {
      const input = e.target.closest('[data-dl-search]');
      if (!input) return;
      state.query = input.value;
      const list = view.querySelector('[data-dl-body] .adm-card .req-adm-list, [data-dl-body] .adm-card .adm-hint');
      const filtered = filterAndSort(state.items);
      if (list) list.outerHTML = listHTML(filtered);
    });
    view.addEventListener('change', (e) => {
      const sel = e.target.closest('[data-dl-sort]');
      if (!sel) return;
      state.sort = sel.value;
      draw(view);
    });
    view.addEventListener('toggle', (e) => {
      const g = e.target.closest('[data-dl-group]');
      if (!g) return;
      if (g.open) state.closedGroups.delete(g.dataset.dlGroup);
      else state.closedGroups.add(g.dataset.dlGroup);
    }, true);
    keepFresh(view, ctx);
  }

  window.KinoAdmin.register({ id: 'downloads', group: 'Gestion', label: t('Téléchargements'), order: 18, icon: ICON, render });
})();
