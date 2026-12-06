// Kino admin: section "downloads" (Téléchargements). What is downloading now (progress, speed, time left),
// with « Pause », « Reprendre » and « Retirer », and the finished files still shared for 2 days, with
// « Arrêter le partage », and how long finished files are shared (requests settings: seedingDays).
// Refreshed every few seconds while the page is open. Only Kino's downloads show.
// Talks to the requests service through window.KinoRequests.downloads (services/requests/downloads.mjs).
(function () {
  'use strict';

  const R = window.KinoRequests;
  const ICON = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v10"/><path d="m8 10 4 4 4-4"/><path d="M4 18h16"/><path d="M4 21h10"/></svg>';
  const TITLE = 'Téléchargements';
  const INTRO = 'Ce qui se télécharge en ce moment, et les fichiers terminés que Kino partage encore un moment avant de les arrêter tout seul. Ils sont déjà dans ta bibliothèque.';
  const SEEDING = [
    { value: 1, label: '1 jour' }, { value: 2, label: '2 jours' }, { value: 7, label: '1 semaine' },
    { value: 14, label: '2 semaines' }, { value: 30, label: '1 mois' }, { value: 0, label: 'Sans limite' },
  ];
  const SEEDING_HINT = 'Le fichier partagé est le même que celui de ta bibliothèque : partager plus longtemps ne prend aucune place en plus, mais occupe l’envoi de ta connexion (celui qui sert aussi à regarder Kino hors de chez toi). Les sites privés demandent souvent de partager un minimum : regarde leur règlement.';
  const REFRESH_MS = 5000;
  const STATE = {
    downloading: ['En cours', 'good'], starting: ['Démarrage', 'neutral'], waiting: ['En attente de partageurs', 'warn'],
    queued: ['En file', 'neutral'], paused: ['En pause', 'neutral'], checking: ['Vérification', 'neutral'],
    sharing: ['Partagé', 'neutral'], shared: ['Partage arrêté', 'neutral'], error: ['Erreur', 'bad'], other: ['Inconnu', 'neutral'],
  };
  const VPN = {
    connected: ['connecté.', 'good'],
    firewalled: ['connecté, mais il ne laisse personne te contacter : tu échanges avec moins de monde et tu envoies très peu (le ratio des sites privés en souffre). Seul un VPN qui propose la « redirection de port » change ça.', 'neutral'],
    disconnected: ['coupé : rien ne se télécharge. Regarde État du serveur.', 'bad'],
  };
  const sizeFR = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 });
  const ratioFR = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 });

  let state = null;   // { items, vpn, busy: Set(id), seedingDays: number | null }

  const ui = () => window.KinoAdmin.ui;
  const size = (bytes) => (bytes >= 1e9 ? `${sizeFR.format(bytes / 1e9)} Go` : bytes >= 1e6 ? `${Math.round(bytes / 1e6)} Mo` : `${Math.max(1, Math.round(bytes / 1e3))} Ko`);

  /** « 12 min », « 2 h 05 », « 1 j 4 h ». */
  function duration(seconds) {
    const m = Math.max(1, Math.round(seconds / 60));
    if (m < 60) return `${m} min`;
    const h = Math.floor(m / 60);
    if (h < 24) return `${h} h ${String(m % 60).padStart(2, '0')}`;
    return `${Math.floor(h / 24)} j ${h % 24} h`;
  }

  const count = new Intl.NumberFormat('fr-FR');
  const people = (n, one, many) => `${count.format(n)} ${n > 1 ? many : one}`;

  /** The figures of one download, one per line: where it stands, what was sent, who is there. */
  function stats(d) {
    const lines = [];
    if (d.done) {
      lines.push(`${size(d.size)} · partagé depuis ${duration(d.sharedFor)}`);
      if (d.eta && state.seedingDays !== 0) lines.push(`Le partage s’arrête dans ${duration(d.eta)}`);
    } else {
      const now = [`${sizeFR.format(d.progress)} %`, `${size(d.size - d.left)} sur ${size(d.size)}`];
      if (d.state === 'downloading' && d.speed) now.push(`${size(d.speed)}/s`);
      if (d.state === 'downloading' && d.eta) now.push(`reste ${duration(d.eta)}`);
      lines.push(now.join(' · '));
    }
    const sent = d.uploaded ? size(d.uploaded) : 'rien';
    lines.push(`Envoyé : ${sent} · ratio ${ratioFR.format(d.ratio || 0)}${d.upSpeed ? ` · en ce moment ${size(d.upSpeed)}/s` : ''}`);
    const c = d.connected || { seeds: 0, peers: 0 };
    lines.push(c.seeds + c.peers === 0 ? 'Connectés : personne pour l’instant'
      : `Connectés : ${people(c.seeds + c.peers, 'personne', 'personnes')} (${c.seeds} qui ${c.seeds > 1 ? 'ont' : 'a'} le fichier, ${c.peers} qui le ${c.peers > 1 ? 'téléchargent' : 'télécharge'})`);
    if (d.swarm) lines.push(`Sur le réseau : ${people(d.swarm.seeds, 'personne a', 'personnes ont')} le fichier, ${people(d.swarm.peers, 'le télécharge', 'le téléchargent')}`);
    return lines;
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
          <ul class="dl-stats small">${stats(d).map((l) => `<li>${u.esc(l)}</li>`).join('')}</ul>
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

  function seedingCard() {
    const u = ui();
    if (state.seedingDays === null) return '';
    return u.card({
      title: 'Durée de partage',
      intro: 'Combien de temps un fichier terminé reste partagé avant que Kino l’arrête et fasse le ménage dans Téléchargements.',
      body: `${u.select({ id: 'seeding-days', label: 'Partager pendant', value: state.seedingDays, options: SEEDING, hint: SEEDING_HINT })}
        <div class="req-adm-actions">${u.button({ label: 'Enregistrer', action: 'save-seeding' })}</div>`,
    });
  }

  function bodyHTML() {
    const u = ui();
    const [vpnText, vpnTone] = VPN[state.vpn] || ['impossible de savoir s’il est connecté.', 'neutral'];
    const running = state.items.filter((d) => !d.done);
    const shared = state.items.filter((d) => d.done);
    const sharedIntro = state.seedingDays === 0 ? 'Le partage continue jusqu’à ce que tu l’arrêtes.'
      : 'Le partage s’arrête tout seul au bout de la durée choisie plus bas ; le fichier reste dans ta bibliothèque.';
    return `<p class="small" role="status">${u.badge('VPN', vpnTone)} ${u.esc(vpnText)}</p>`
      + u.card({ title: running.length ? `En cours (${running.length})` : 'En cours', body: listHTML(running, 'Rien ne se télécharge en ce moment.') })
      + u.card({ title: 'Terminés, encore partagés', intro: shared.length ? sharedIntro : '', body: listHTML(shared, 'Aucun fichier en partage.') });
  }

  function draw(view) {
    const body = view.querySelector('[data-dl-body]');
    if (body) body.innerHTML = bodyHTML();
    else view.innerHTML = `${ui().header({ title: TITLE, intro: INTRO })}<div data-dl-body aria-live="off">${bodyHTML()}</div><div data-dl-seeding>${seedingCard()}</div>`;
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

  async function saveSeeding(view) {
    const days = Number(view.querySelector('#seeding-days')?.value);
    try {
      const out = await R.saveSettings({ seedingDays: days });
      state.seedingDays = out.seedingDays;
      ui().toast(out.notice || 'Durée de partage enregistrée : elle vaut aussi pour les fichiers déjà partagés.', out.notice ? 'neutral' : 'good');
      await refresh(view).catch(() => draw(view));
    } catch (err) {
      ui().toast(err.message, 'bad');
    }
  }

  function onClick(view, e) {
    const btn = e.target.closest('[data-adm-action]');
    if (btn?.dataset.admAction === 'save-seeding') return saveSeeding(view);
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
      const [out, settings] = await Promise.all([R.downloads.list(), R.settings().catch(() => null)]);
      if (!ctx.isCurrent()) return;
      state = { items: out.items, vpn: out.vpn, busy: new Set(), seedingDays: Number.isInteger(settings?.seedingDays) ? settings.seedingDays : null };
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
