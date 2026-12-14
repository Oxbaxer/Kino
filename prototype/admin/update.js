// Kino administration: « Mise à jour », whether a newer Kino is out (update-check.js), what it brings, and a
// « Mettre à jour maintenant » button: services/updater (at /update-api/) fetches the new Kino from GitHub and
// starts it again, while this page follows its steps. Without that service (Kino older than the button), the
// page gives the steps to do by hand, each command with its own « Copier » button.
(function () {
  'use strict';

  const U = window.KinoUpdate;
  const ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M5 19h14"/></svg>';
  const COMMANDS = ['docker compose pull', 'docker compose up -d', 'docker compose restart kino-web'];
  const API = '/update-api/update';
  const VERSIONS = '/update-api/versions';
  const POLL_MS = 3000;
  const STEPS = {
    prepare: 'Préparation…',
    files: 'Téléchargement de Kino depuis GitHub…',
    pull: 'Téléchargement des nouveaux programmes (quelques minutes la première fois)…',
    start: 'Démarrage de la nouvelle version…',
    restart: 'Redémarrage des services de Kino…',
    save: 'Les versions actuelles des programmes sont mises de côté…',
  };
  const REASONS = {
    modified: 'Des fichiers de Kino ont été modifiés sur cet ordinateur : la mise à jour ne les écrase pas. Enregistre ou annule ces changements avec git, puis réessaie.',
    network: 'GitHub ne répond pas (pas de connexion Internet ?). Rien n’a été changé : réessaie plus tard.',
    archive: 'La nouvelle version est arrivée incomplète. Rien n’a été changé : réessaie.',
    copy: 'Les nouveaux fichiers n’ont pas pu être copiés dans le dossier de Kino.',
    git: 'git n’a pas pu récupérer la nouvelle version (ta copie a peut-être pris un autre chemin) : fais « git pull » dans le dossier de Kino.',
    pull: 'La nouvelle version est en place, mais ses programmes n’ont pas pu être téléchargés (connexion coupée ?). Relance la mise à jour pour finir.',
    start: 'La nouvelle version n’a pas pu démarrer. Regarde État du serveur, puis réessaie.',
    restart: 'Un service de Kino n’a pas redémarré. Regarde État du serveur.',
    save: 'Les versions actuelles des programmes n’ont pas pu être mises de côté (disque plein ?). Rien n’a changé.',
    prepare: 'La mise à jour n’a pas pu commencer (Docker ne répond pas ?). Réessaie dans un instant.',
    unknown: 'La mise à jour s’est arrêtée avant la fin. Réessaie ; si ça recommence, suis les étapes à la main plus bas.',
  };
  const PROGRAMS_PULL = 'Les nouvelles versions des programmes n’ont pas pu être téléchargées (connexion coupée ?). Rien n’a changé : réessaie plus tard.';
  const timeFR =new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long', timeStyle: 'short' });
  const when = (iso) => (Number.isFinite(Date.parse(iso)) ? timeFR.format(new Date(iso)) : '');

  /** The updater service; null when it is not installed, not started, or restarting during an update. */
  async function updater(method = 'GET', body = undefined, url = API) {
    let res;
    try {
      res = await fetch(url, {
        method,
        headers: { 'X-Kino-Token': window.KinoServer.current()?.token || '', ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch {
      return null;
    }
    const json = await res.json().catch(() => null);
    if (!json) return null;
    if (!json.ok) throw new Error(json.error || 'La demande a échoué.');
    return json.data;
  }

  /** « main · a1b2c3d », or « figée sur une version » when a git copy was taken back to an older one. */
  function gitLine(ui, installed) {
    if (!installed?.commit) return '';
    const where = installed.branch ? `branche ${installed.branch}` : 'version figée (revenue en arrière)';
    return `<dt>Copie git</dt><dd>${ui.esc(where)} · <code>${ui.esc(installed.commit)}</code></dd>`;
  }

  function statusCard(ui, s, up) {
    const installed = up?.installed?.version || s.installed || 'antérieure au 6 décembre 2026';
    const badge = s.kind === 'current' ? ui.badge('À jour', 'good')
      : s.kind === 'behind' ? ui.badge(`Nouvelle version : ${s.latest}`, 'warn')
        : ui.badge('Impossible de vérifier', 'neutral');
    const text = s.kind === 'unknown'
      ? 'GitHub ne répond pas pour l’instant (pas de connexion Internet ?). Réessaie plus tard.'
      : s.kind === 'current' ? 'Tu as la dernière version de Kino.' : 'Une version plus récente de Kino est publiée : voici ce qu’elle apporte.';
    return ui.card({
      title: 'Ta version',
      body: `<p>${badge}</p><dl class="adm-facts"><dt>Installée sur le serveur</dt><dd>${ui.esc(installed)}</dd>${gitLine(ui, up?.installed)}${s.latest ? `<dt>Dernière publiée sur GitHub</dt><dd>${ui.esc(s.latest)}</dd>` : ''}</dl><p class="adm-hint">${ui.esc(text)}</p>`,
      footer: ui.button({ label: 'Vérifier maintenant', action: 'update-check' }),
    });
  }

  function notesCard(ui, notes) {
    if (!notes.length) return '';
    const body = notes.map((n) => `<h4 class="adm-update-version">${ui.esc(n.version)}</h4><ul>${n.items.map((t) => `<li>${ui.esc(t)}</li>`).join('')}</ul>`).join('');
    return ui.card({ title: 'Les nouveautés', body });
  }

  /** The button, or where the update stands. */
  function buttonCard(ui, s, up) {
    const run = up.run || { state: 'idle' };
    let body;
    let footer = '';
    if (run.state === 'running') {
      const one = /^program:/.test(run.target || '');
      const target = run.target === 'programs' ? '<p><strong>Mise à jour des programmes</strong></p>'
        : one ? '<p><strong>Un programme est en cours de mise à jour</strong> : suis-le dans <a href="#/admin/programs">Programmes</a>.</p>'
        : run.target && run.target !== 'latest' ? `<p><strong>Installation de la version ${ui.esc(run.target)}</strong></p>` : '';
      body = one ? target : `${target}<p role="status" class="adm-update-progress">${ui.esc(STEPS[run.step] || 'Mise à jour en cours…')}</p>
        <p class="adm-hint">Kino sera indisponible quelques minutes pendant qu’il redémarre. Tu peux laisser cette page ouverte : elle suit la mise à jour.</p>`;
    } else if (run.state === 'failed' && !/^program:/.test(run.target || '')) {
      const reason = run.target === 'programs' && run.reason === 'pull' ? PROGRAMS_PULL : REASONS[run.reason] || REASONS.unknown;
      body = `<p class="form-error" role="alert">${ui.esc(reason)}</p>`;
      footer = ui.button({ label: 'Réessayer', action: 'update-run', variant: 'primary' });
    } else {
      const last = run.state === 'done' && run.finishedAt && !/^program:/.test(run.target || '') ? `<p class="adm-hint">Dernière mise à jour : ${ui.esc(when(run.finishedAt))}.</p>` : '';
      body = s.kind === 'current'
        ? `<p>Rien à installer pour l’instant.</p>${last}`
        : `<p>Un clic suffit : Kino télécharge la nouvelle version et redémarre. Tes comptes, tes films vus, tes réglages et tes clés sont conservés.</p>${last}`;
      if (s.kind !== 'current') footer = ui.button({ label: 'Mettre à jour maintenant', action: 'update-run', variant: 'primary' });
    }
    const via = up.install === 'git' ? '<p class="adm-hint">Ta copie de Kino vient de git : la mise à jour fait un « git pull ».</p>' : '';
    return ui.card({ title: 'Mettre à jour', body: body + via, footer });
  }

  /** The programs Kino installs (qBittorrent, Radarr…): their newer versions, even when Kino itself is up to date. */
  function programsCard(ui) {
    return ui.card({
      title: 'Programmes installés avec Kino',
      body: `<p>qBittorrent, Prowlarr, Radarr, Sonarr, le VPN, Caddy… sont mis à jour avec Kino. Si Kino n’a pas changé depuis longtemps, tu peux aller chercher leurs dernières versions maintenant.</p>
        <p class="adm-hint">Le serveur Kino garde sa version : il ne change qu’avec une nouvelle version de Kino. Avant de changer, chaque programme est gardé de côté : la page <a href="#/admin/programs">Programmes</a> montre leurs versions, les met à jour un par un et permet de revenir en arrière.</p>`,
      footer: ui.button({ label: 'Mettre à jour les programmes', action: 'update-programs' }),
    });
  }

  /** Going back: the versions published on GitHub, read when asked (GitHub limits how often one may ask). */
  function olderCard(ui, list, installed) {
    let body;
    let footer = '';
    if (!list) {
      body = '<p>Une version récente pose problème ? Tu peux réinstaller une version publiée plus tôt, puis revenir à la dernière quand tu veux.</p>';
      footer = ui.button({ label: 'Voir les versions publiées', action: 'update-versions' });
    } else {
      const others = list.filter((v) => v !== installed);
      if (!others.length) {
        body = '<p>Aucune autre version publiée pour l’instant.</p>';
      } else {
        const options = others.map((v) => ({ value: v, label: v === list[0] ? `${v} (la dernière)` : v }));
        body = `${ui.select({ id: 'update-version', label: 'Version à installer', options, value: others.find((v) => v !== list[0]) || others[0] })}
          <p class="adm-hint">Tes comptes, tes films vus, tes réglages et tes clés sont conservés. Fais une sauvegarde avant : si le serveur refuse de démarrer avec une version plus ancienne, reviens à la dernière.</p>`;
        footer = ui.button({ label: 'Installer cette version', action: 'update-version' });
      }
    }
    return ui.card({ title: 'Revenir à une version précédente', body, footer });
  }

  function stepsHTML(ui) {
    return `<ol class="adm-update-steps">
        <li>Par précaution, fais d’abord une <a href="#/admin/backup">sauvegarde</a>.</li>
        <li>Télécharge la dernière version : <a href="${ui.esc(U.ZIP)}" rel="noopener">Kino (fichier ZIP)</a>, puis extrais-la.</li>
        <li>Copie tout son contenu dans le dossier de Kino (<code>C:\\Kino</code> si tu as suivi le guide) et choisis <strong>Remplacer les fichiers</strong>. Ton fichier <code>.env</code> n’est pas touché.</li>
        <li>Ouvre PowerShell dans le dossier <code>docker</code> de Kino et lance ces trois commandes, l’une après l’autre :
          ${COMMANDS.map((c) => ui.command(c)).join('')}</li>
        <li>Recharge cette page : la nouvelle version s’affiche ici.</li>
      </ol>
      <p class="adm-hint">Installé avec git ? Remplace les étapes 2 et 3 par <code>git pull</code> dans le dossier de Kino. Tout le détail est dans <a href="${ui.esc(U.REPO)}#mettre-kino-à-jour" rel="noopener">le guide</a>.</p>`;
  }

  /** By hand: the only way before the button exists (the next update by hand brings it), else tucked away. */
  function stepsCard(ui, withButton) {
    if (withButton) {
      return ui.card({ title: 'À la main', body: `<details><summary>Si le bouton ne marche pas, les étapes à faire soi-même</summary>${stepsHTML(ui)}</details>` });
    }
    return ui.card({
      title: 'Comment mettre à jour',
      intro: 'Sur l’ordinateur où Kino est installé. Cette fois encore à la main : la nouvelle version ajoute un bouton qui fera tout ça pour toi.',
      body: stepsHTML(ui),
    });
  }

  let renderSeq = 0;
  let pollTimer = null;

  async function render(view, ctx, force = false) {
    const seq = ++renderSeq;
    clearTimeout(pollTimer);
    const { ui } = ctx;
    view.innerHTML = ui.loading('Vérification de la dernière version…');
    const [s, up] = await Promise.all([U.load({ force }), updater().catch(() => null)]);
    if (!ctx.isCurrent() || seq !== renderSeq) return;
    let state = { s, up, versions: null };

    const paint = () => {
      const card = view.querySelector('[data-update-card]');
      if (card && state.up) card.innerHTML = buttonCard(ui, state.s, state.up);
      const older = view.querySelector('[data-update-older]');
      const busy = state.up?.run?.state === 'running';
      if (older) older.innerHTML = busy ? '' : olderCard(ui, state.versions, state.up?.installed?.version || state.s.installed);
      const programs = view.querySelector('[data-update-programs]');
      if (programs) programs.innerHTML = busy ? '' : programsCard(ui);
    };
    view.innerHTML = `<div class="adm-update">${ui.header({
      title: 'Mise à jour',
      intro: 'Kino compare sa version à la dernière publiée sur GitHub, au plus toutes les six heures. Rien d’autre n’est envoyé.',
    })}${statusCard(ui, s, up)}${notesCard(ui, s.notes)}${up ? '<div data-update-card></div><div data-update-programs></div><div data-update-older></div>' : ''}${stepsCard(ui, Boolean(up))}</div>`;
    paint();

    let wasRunning = false;
    const follow = () => {
      clearTimeout(pollTimer);
      if (!ctx.isCurrent() || seq !== renderSeq) return;
      pollTimer = setTimeout(async () => {
        const next = await updater().catch(() => null);
        if (!ctx.isCurrent() || seq !== renderSeq) return;
        if (next) state = { ...state, up: next };   // nothing while Kino restarts: keep the last step shown
        paint();
        if (state.up.run?.state === 'running' || !next) {
          if (next) wasRunning = true;
          return follow();
        }
        if (wasRunning && state.up.run?.state === 'done') {
          ui.toast('Mise à jour terminée. La page se recharge.', 'good');
          setTimeout(() => window.location.reload(), 1500);
        }
        return undefined;
      }, POLL_MS);
    };
    if (up?.run?.state === 'running') { wasRunning = true; follow(); }

    async function launch(body) {
      try {
        const next = await updater('POST', body);
        if (!ctx.isCurrent() || seq !== renderSeq) return;
        if (!next) throw new Error('Le service de mise à jour ne répond pas. Réessaie dans un instant.');
        state = { ...state, up: next };
        wasRunning = true;
        paint();
        follow();
      } catch (err) {
        if (ctx.isCurrent() && seq === renderSeq) ui.toast(err.message, 'bad');
      }
    }

    const root = view.firstElementChild;
    root.addEventListener('click', async (e) => {
      const copyButton = e.target.closest('[data-copy]');
      if (copyButton) return ui.copyText(copyButton.dataset.copy);
      if (e.target.closest('[data-adm-action="update-check"]')) return render(view, ctx, true);
      if (e.target.closest('[data-adm-action="update-versions"]')) {
        try {
          const data = await updater('GET', undefined, VERSIONS);
          if (!ctx.isCurrent() || seq !== renderSeq) return undefined;
          if (!data) throw new Error('Le service de mise à jour ne répond pas. Réessaie dans un instant.');
          state = { ...state, versions: data.versions };
          paint();
        } catch (err) {
          if (ctx.isCurrent() && seq === renderSeq) ui.toast(err.message, 'bad');
        }
        return undefined;
      }
      const run = e.target.closest('[data-adm-action="update-run"], [data-adm-action="update-version"], [data-adm-action="update-programs"]');
      if (!run) return undefined;
      const retry = run.textContent.includes('Réessayer');
      const failedTarget = state.up?.run?.state === 'failed' && state.up.run.target !== 'latest' ? state.up.run.target : null;
      if (run.dataset.admAction === 'update-programs' || (retry && failedTarget === 'programs')) {
        const go = await ui.confirm({
          title: 'Mettre à jour les programmes ?',
          text: 'Kino télécharge les dernières versions de qBittorrent, Prowlarr, Radarr, Sonarr, du VPN… et les relance : les téléchargements s’arrêtent quelques minutes, puis reprennent seuls. Kino lui-même ne change pas.',
          confirmLabel: 'Mettre à jour',
        });
        if (go && ctx.isCurrent()) await launch({ programs: true });
        return undefined;
      }
      // « Réessayer » tries again what failed; the list installs the version chosen in it.
      const version = run.dataset.admAction === 'update-version' ? view.querySelector('#update-version')?.value || null
        : retry ? failedTarget : null;
      const yes = await ui.confirm(version ? {
        title: `Installer la version ${version} ?`,
        text: 'Kino télécharge cette version puis redémarre : il sera indisponible quelques minutes, et une lecture en cours s’arrêtera. Tes comptes, tes films vus, tes réglages et tes clés sont conservés. Fais une sauvegarde avant. Tu pourras revenir à la dernière version avec « Mettre à jour maintenant ».',
        confirmLabel: 'Installer',
        danger: true,
      } : {
        title: 'Mettre Kino à jour ?',
        text: 'Kino télécharge la nouvelle version puis redémarre : il sera indisponible quelques minutes, et une lecture en cours s’arrêtera. Les fichiers de Kino modifiés à la main sont remplacés (pas ton fichier .env). Une sauvegarde avant est une bonne précaution.',
        confirmLabel: 'Mettre à jour',
      });
      if (!yes || !ctx.isCurrent()) return undefined;
      await launch(version ? { version } : {});
      return undefined;
    });
  }

  if (U) window.KinoAdmin.register({ id: 'update', group: 'Serveur', label: 'Mise à jour', order: 8, icon: ICON, render: (view, ctx) => render(view, ctx) });
})();
