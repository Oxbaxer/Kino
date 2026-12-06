// Kino admin: section "downloads" (Téléchargements). What is downloading now (progress, speed, time left),
// with « Pause », « Reprendre » and « Retirer », and the finished files still shared for 2 days, with
// « Arrêter le partage ». Refreshed every few seconds while the page is open. Only Kino's downloads show.
// Talks to the requests service through window.KinoRequests.downloads (services/requests/downloads.mjs).
(function () {
  'use strict';

  const R = window.KinoRequests;
  const ICON = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v10"/><path d="m8 10 4 4 4-4"/><path d="M4 18h16"/><path d="M4 21h10"/></svg>';
  const TITLE = 'Téléchargements';
  const INTRO = 'Ce qui se télécharge en ce moment, et les fichiers terminés que Kino partage encore deux jours avant de les arrêter tout seul. Ils sont déjà dans ta bibliothèque.';
  const REFRESH_MS = 5000;
  const STATE = {
    downloading: ['En cours', 'good'], starting: ['Démarrage', 'neutral'], waiting: ['En attente de partageurs', 'warn'],
    queued: ['En file', 'neutral'], paused: ['En pause', 'neutral'], checking: ['Vérification', 'neutral'],
    sharing: ['Partagé', 'neutral'], shared: ['Partage arrêté', 'neutral'], error: ['Erreur', 'bad'], other: ['Inconnu', 'neutral'],
  };
  const VPN = {
    connected: ['connecté.', 'good'],
    firewalled: ['connecté, mais les autres ne peuvent pas te joindre : les téléchargements sont plus lents.', 'neutral'],
    disconnected: ['coupé : rien ne se télécharge. Regarde État du serveur.', 'bad'],
  };
  const sizeFR = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 });

  let state = null;   // { items, vpn, busy: Set(id) }

  const ui = () => window.KinoAdmin.ui;
  const size = (bytes) => (bytes >= 1e9 ? `${sizeFR.format(bytes / 1e9)} Go` : `${Math.max(1, Math.round(bytes / 1e6))} Mo`);

  /** « 12 min », « 2 h 05 », « 1 j 4 h ». */
  function duration(seconds) {
    const m = Math.max(1, Math.round(seconds / 60));
    if (m < 60) return `${m} min`;
    const h = Math.floor(m / 60);
    if (h < 24) return `${h} h ${String(m % 60).padStart(2, '0')}`;
    return `${Math.floor(h / 24)} j ${h % 24} h`;
  }

  function detailText(d) {
    if (d.done) return [size(d.size), d.eta ? `partagé encore ${duration(d.eta)}` : ''].filter(Boolean).join(' · ');
    const parts = [`${sizeFR.format(d.progress)} %`, `${size(d.size - d.left)} sur ${size(d.size)}`];
    if (d.state === 'downloading' && d.speed) parts.push(`${size(d.speed)}/s`);
    if (d.state === 'downloading' && d.eta) parts.push(`reste ${duration(d.eta)}`);
    if (d.state === 'waiting') parts.push(`${d.seeds} partageur${d.seeds > 1 ? 's' : ''} joignable${d.seeds > 1 ? 's' : ''}`);
    return parts.join(' · ');
  }

  function actionsHTML(d) {
    const u = ui();
    if (state.busy.has(d.id)) return `<span class="small muted">Un instant…</span>`;
    if (d.done && d.inQueue) return `<span class="small muted">Rangement dans la bibliothèque…</span>`;
    if (d.done) return u.button({ label: 'Arrêter le partage', action: 'remove' });
    const toggle = d.state === 'paused' ? u.button({ label: 'Reprendre', action: 'resume' }) : u.button({ label: 'Pause', action: 'pause' });
    return `${toggle}${u.button({ label: 'Retirer', action: 'remove', variant: 'danger' })}`;
  }

  function itemHTML(d) {
    const u = ui();
    const [label, tone] = STATE[d.state] || STATE.other;
    const bar = d.done ? '' : `<progress class="dl-progress" max="100" value="${u.esc(d.progress)}" aria-label="Progression de ${u.esc(d.title)}">${u.esc(d.progress)} %</progress>`;
    return `<li class="req-adm-item" data-id="${u.esc(d.id)}">
      <div class="cat-head">
        <div class="dl-main">
          <h3 class="req-adm-title">${u.esc(d.title)} ${u.badge(label, tone)}</h3>
          ${bar}
          <p class="small">${u.esc(detailText(d))}</p>
          ${d.problem ? `<p class="small dl-problem">${u.esc(d.problem)}</p>` : ''}
          <p class="small muted dl-release">${u.esc(d.release)}</p>
        </div>
        <div class="req-adm-actions">${actionsHTML(d)}</div>
      </div>
    </li>`;
  }

  function listHTML(items, empty) {
    return items.length ? `<ul class="req-adm-list">${items.map(itemHTML).join('')}</ul>` : `<p class="adm-hint">${ui().esc(empty)}</p>`;
  }

  function bodyHTML() {
    const u = ui();
    const [vpnText, vpnTone] = VPN[state.vpn] || ['impossible de savoir s’il est connecté.', 'neutral'];
    const running = state.items.filter((d) => !d.done);
    const shared = state.items.filter((d) => d.done);
    return `<p class="small" role="status">${u.badge('VPN', vpnTone)} ${u.esc(vpnText)}</p>`
      + u.card({ title: running.length ? `En cours (${running.length})` : 'En cours', body: listHTML(running, 'Rien ne se télécharge en ce moment.') })
      + u.card({ title: 'Terminés, encore partagés', intro: shared.length ? 'Le partage s’arrête tout seul au bout de deux jours ; le fichier reste dans ta bibliothèque.' : '', body: listHTML(shared, 'Aucun fichier en partage.') });
  }

  function draw(view) {
    const body = view.querySelector('[data-dl-body]');
    if (body) body.innerHTML = bodyHTML();
    else view.innerHTML = `${ui().header({ title: TITLE, intro: INTRO })}<div data-dl-body aria-live="off">${bodyHTML()}</div>`;
  }

  // ---------- Actions ----------

  async function refresh(view) {
    const out = await R.downloads.list();
    state.items = out.items;
    state.vpn = out.vpn;
    draw(view);
  }

  async function confirmRemove(d) {
    if (d.done) {
      return ui().confirm({
        title: `Arrêter le partage de ${d.title} ?`, confirmLabel: 'Arrêter le partage',
        text: 'Le fichier reste dans ta bibliothèque : seule la copie partagée du dossier Téléchargements est enlevée.',
      });
    }
    return ui().confirm({
      title: `Retirer ${d.title} ?`, danger: true, confirmLabel: 'Retirer',
      text: 'Le téléchargement s’arrête et ce qui est déjà téléchargé est effacé. Cette source est écartée : Radarr ou Sonarr pourra en chercher une autre. Pour ne plus du tout vouloir ce titre, refuse la demande ou retire le titre.',
    });
  }

  async function act(view, id, action) {
    const d = state.items.find((x) => x.id === id);
    if (!d || state.busy.has(id)) return;
    if (action === 'remove' && !(await confirmRemove(d))) return;
    state.busy.add(id);
    draw(view);
    try {
      await R.downloads[action](id);
      const done = { pause: 'est en pause.', resume: 'reprend.', remove: d.done ? 'n’est plus partagé.' : 'est retiré.' };
      ui().toast(`${d.title} ${done[action]}`, 'good');
    } catch (err) {
      ui().toast(err.message, 'bad');
    } finally {
      state.busy.delete(id);
    }
    await refresh(view).catch(() => draw(view));
  }

  function onClick(view, e) {
    const btn = e.target.closest('[data-adm-action]');
    const id = btn?.closest('.req-adm-item')?.dataset.id;
    if (!btn || !id) return;
    const action = btn.dataset.admAction;
    if (['pause', 'resume', 'remove'].includes(action)) act(view, id, action);
  }

  /** Reads the list again every few seconds while this page is shown and the tab is visible. */
  function keepFresh(view, ctx) {
    const timer = setInterval(() => {
      if (!ctx.isCurrent()) { clearInterval(timer); return; }
      // Not while something is being done, a dialog is open, or the focus is on a download (keyboard, TV remote).
      const focused = view.querySelector('[data-dl-body]')?.contains(document.activeElement);
      if (document.hidden || state.busy.size || focused || document.querySelector('.adm-dialog[open], dialog[open]')) return;
      refresh(view).catch(() => {});
    }, REFRESH_MS);
  }

  async function render(view, ctx) {
    const u = ctx.ui;
    view.innerHTML = u.loading('Chargement des téléchargements…');
    if (!(await R.available())) {
      if (ctx.isCurrent()) view.innerHTML = u.header({ title: TITLE, intro: INTRO }) + u.empty({ title: 'Les téléchargements ne sont pas activés', text: 'Le service des demandes ne répond pas. Voir docker/README.md, « Requests and downloads ».' });
      return;
    }
    try {
      const out = await R.downloads.list();
      if (!ctx.isCurrent()) return;
      state = { items: out.items, vpn: out.vpn, busy: new Set() };
    } catch (err) {
      if (ctx.isCurrent()) view.innerHTML = u.error({ message: err.message, kind: 'requests' });
      return;
    }
    view.innerHTML = '';
    draw(view);
    view.addEventListener('click', (e) => onClick(view, e));
    keepFresh(view, ctx);
  }

  window.KinoAdmin.register({ id: 'downloads', group: 'Gestion', label: 'Téléchargements', order: 18, icon: ICON, render });
})();
