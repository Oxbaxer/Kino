// Kino administration: « Sauvegarde », the server's own backups (GET /Backup, POST /Backup/Create,
// POST /Backup/Restore). A backup holds the accounts, the settings, what was watched and the journal (the
// database), optionally the posters and summaries. Going back to one restarts the server, so the page waits for
// it to answer again. The backups sit on the same disk as Kino: the last card gives the command that copies
// them elsewhere. Health (health-checks.js `backup`) reminds the owner when there is none or the newest is old.
// « Sauvegarde automatique » talks to services/backup (at /backup-api/), which makes one every day, week or
// month at night and keeps only its newest few.
(function () {
  'use strict';

  const { t } = window.KinoI18n;
  const ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3z"/><path d="M4 7v10c0 1.7 3.6 3 8 3s8-1.3 8-3V7M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/></svg>';
  // Inside the server's container: its data folder is /config/data, backups go to its « backups » folder.
  const COPY_OUT = 'docker cp kino:/config/data/backups/. ./sauvegardes';
  const COPY_IN = 'docker cp ./sauvegardes/. kino:/config/data/backups/';
  const RESTART_POLL_MS = 2000;
  const ASK_TIMEOUT_MS = 5000;      // a server going down can leave a request hanging
  const STOP_LIMIT_MS = 90000;      // time for the server to stop before restoring
  const BACK_LIMIT_MS = 5 * 60000;  // time for it to come back
  const dateFR = { format: (d) => new Intl.DateTimeFormat(window.KinoI18n.locale, { dateStyle: 'full', timeStyle: 'short' }).format(d) };
  const AUTO = '/backup-api/backup';
  const EVERY = [{ value: 'day', label: t('Chaque nuit') }, { value: 'week', label: t('Chaque semaine') }, { value: 'month', label: t('Chaque mois') }];
  const KEEP = [2, 4, 8, 12];
  const SOON_MS = 60000;

  const fileName = (path) => String(path || '').split(/[\\/]/).pop();
  const whenOf = (b) => {
    const time = Date.parse(b?.DateCreated);
    return Number.isFinite(time) ? dateFR.format(new Date(time)) : t('Date inconnue');
  };
  const newestFirst = (list) => [...list].sort((a, b) => (Date.parse(b.DateCreated) || 0) - (Date.parse(a.DateCreated) || 0));

  function contents(options = {}) {
    const parts = [t('comptes, réglages, films vus et journal')];
    if (options.Metadata) parts.push(t('affiches et résumés'));
    if (options.Subtitles) parts.push(t('sous-titres téléchargés'));
    if (options.Trickplay) parts.push(t('vignettes de la barre de lecture'));
    return parts.join(', ');
  }

  function makeCard(ui) {
    return ui.card({
      title: t('Faire une sauvegarde'),
      intro: t('Une copie de tes comptes, de tes réglages, de ce que chacun a vu et du journal. Tes films eux-mêmes ne sont pas copiés : ils restent où ils sont.'),
      body: ui.toggle({
        id: 'backup-metadata',
        label: t('Inclure les affiches et les résumés'),
        hint: t('Plus long et beaucoup plus gros. Sans eux, Kino les retélécharge tout seul après un retour en arrière.'),
      }),
      footer: ui.button({ label: t('Sauvegarder maintenant'), action: 'backup-create', variant: 'primary' }),
    });
  }

  function listCard(ui, list, made = []) {
    const rows = newestFirst(list).map((b) => `<li class="adm-backup-row">
        <span class="adm-backup-text"><strong>${ui.esc(whenOf(b))}${made.includes(fileName(b.Path)) ? ` ${ui.badge(t('automatique'), 'neutral')}` : ''}</strong>
          <span class="small muted">${ui.esc(contents(b.Options))}${b.ServerVersion ? ` · ${ui.esc(t('serveur {version}', { version: b.ServerVersion }))}` : ''}</span></span>
        <button class="btn adm-btn adm-btn--ghost" type="button" data-restore="${ui.esc(fileName(b.Path))}" data-when="${ui.esc(whenOf(b))}">${t('Revenir à cette sauvegarde')}</button>
      </li>`).join('');
    return ui.card({
      title: t('Tes sauvegardes'),
      body: rows ? `<ul class="adm-backup-list">${rows}</ul>`
        : ui.empty({ title: t('Aucune sauvegarde pour l’instant'), text: t('Fais-en une maintenant : ça prend une minute, et ça évite de tout refaire si quelque chose tourne mal.') }),
    });
  }

  function elsewhereCard(ui) {
    return ui.card({
      title: t('Garder une copie ailleurs'),
      intro: t('Les sauvegardes restent sur le même disque que Kino : si ce disque tombe en panne, elles disparaissent avec lui. De temps en temps, copie-les sur un disque externe ou un autre ordinateur.'),
      body: `<ol class="adm-update-steps">
        <li>${t('Sur l’ordinateur où Kino est installé, ouvre PowerShell dans le dossier <code>docker</code> de Kino et lance :')}${ui.command(COPY_OUT)}
          ${t('Un dossier <code>sauvegardes</code> apparaît à côté : copie-le où tu veux.')}</li>
        <li>${t('Pour remettre ces sauvegardes dans un Kino tout neuf, place ce dossier <code>sauvegardes</code> au même endroit, lance :')}${ui.command(COPY_IN)}
          ${t('puis reviens sur cette page.')}</li>
      </ol>
      <p class="adm-hint">${t('Les clés saisies dans « Clés et services » ne font pas partie de la sauvegarde : garde-les de ton côté.')}</p>`,
    });
  }

  /** A call to the automatic backups service; null when it is not installed or not started yet. */
  async function autoCall(method, body) {
    let res;
    try {
      res = await fetch(AUTO, {
        method,
        headers: { 'X-Kino-Token': window.KinoServer.current()?.token || '', ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch {
      return null;
    }
    const json = await res.json().catch(() => null);
    if (!json) return null;
    if (!json.ok) throw Object.assign(new Error(json.error || t('La demande a échoué.')), { kind: 'server' });
    return json.data;
  }

  const dateOf = (iso) => {
    const time = Date.parse(iso);
    return Number.isFinite(time) ? dateFR.format(new Date(time)) : '';
  };

  function autoStatus(ui, auto) {
    const lines = [];
    if (auto.warning) lines.push(`<p class="form-error" role="alert">${ui.esc(auto.warning)}</p>`);
    if (auto.lastError) lines.push(`<p class="form-error" role="alert">${t('La dernière sauvegarde automatique a échoué : {error} Kino réessaie dans une heure.', { error: ui.esc(auto.lastError) })}</p>`);
    const next = Date.parse(auto.next);
    if (auto.settings.enabled && Number.isFinite(next)) {
      lines.push(`<p>${t('Prochaine : {when}.', { when: `<strong>${next - Date.now() < SOON_MS ? t('dans quelques minutes') : ui.esc(dateOf(auto.next))}</strong>` })}</p>`);
    }
    if (dateOf(auto.lastSuccess)) lines.push(`<p class="small muted">${t('Dernière réussie : {date}.', { date: ui.esc(dateOf(auto.lastSuccess)) })}</p>`);
    return lines.join('');
  }

  function autoCard(ui, auto) {
    if (auto?.failed) {
      return ui.card({ title: t('Sauvegarde automatique'), body: `<p class="form-error" role="alert">${ui.esc(auto.failed.message || t('Le service de sauvegarde ne répond pas.'))}</p>` });
    }
    if (!auto) {
      return ui.card({
        title: t('Sauvegarde automatique'),
        body: `<p>${t('Pour que Kino sauvegarde tout seul, son service de sauvegarde doit tourner. Sur l’ordinateur de Kino, ouvre PowerShell dans le dossier <code>docker</code> et lance :')}${ui.command('docker compose up -d')}${t('puis recharge cette page.')}</p>`,
      });
    }
    const { settings } = auto;
    const keep = KEEP.includes(settings.keep) ? KEEP : [...KEEP, settings.keep].sort((a, b) => a - b);
    const noKey = auto.keyReady ? '' : `<p class="form-error" role="alert">${t('Il manque la clé du serveur : crée-la en un clic dans {link}, sinon la sauvegarde automatique ne peut pas se faire.', { link: `<a href="#/admin/keys">${t('Clés et services')}</a>` })}</p>`;
    return ui.card({
      title: t('Sauvegarde automatique'),
      intro: t('Kino fait une sauvegarde tout seul, la nuit, et ne garde que les plus récentes. Celles que tu fais toi-même ne sont jamais effacées.'),
      body: `${noKey}${ui.toggle({ id: 'auto-enabled', label: t('Sauvegarder automatiquement'), checked: settings.enabled })}
        <div class="adm-backup-auto-fields">${ui.select({ id: 'auto-every', label: t('Quand'), value: settings.every, options: EVERY })}
        ${ui.select({ id: 'auto-keep', label: t('En garder'), value: settings.keep, options: keep.map((count) => ({ value: count, label: t('Les {n} dernières', { n: count }) })) })}</div>
        <div class="adm-backup-auto-status" aria-live="polite">${autoStatus(ui, auto)}</div>`,
      footer: ui.button({ label: t('Enregistrer'), action: 'auto-save' }),
    });
  }

  async function saveAuto(view, ctx, button) {
    const { ui } = ctx;
    const body = {
      enabled: Boolean(view.querySelector('#auto-enabled')?.checked),
      every: view.querySelector('#auto-every')?.value,
      keep: Number(view.querySelector('#auto-keep')?.value),
    };
    button.disabled = true;
    try {
      const auto = await autoCall('PUT', body);
      if (!auto) throw new Error(t('Le service de sauvegarde ne répond pas.'));
      ui.toast(auto.settings.enabled ? t('Sauvegarde automatique enregistrée.') : t('Sauvegarde automatique arrêtée.'), 'good');
      if (ctx.isCurrent()) {
        const status = view.querySelector('.adm-backup-auto-status');
        if (status) status.innerHTML = autoStatus(ui, auto);
      }
    } catch (err) {
      ui.toast(err?.message || t('L’enregistrement a échoué.'), 'bad');
    } finally {
      button.disabled = false;
    }
  }

  function tooOldHTML(ui) {
    return ui.card({
      title: t('Sauvegarde indisponible'),
      body: `<p>${t('Ce serveur est trop ancien pour faire des sauvegardes. Mets Kino à jour (page « Mise à jour »), puis reviens ici.')}</p>`,
      footer: `<a class="btn adm-btn adm-btn--ghost" href="#/admin/update">${t('Voir la mise à jour')}</a>`,
    });
  }

  const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

  /** Whether the server answers right now (a hanging request counts as no). */
  async function answers(url) {
    try {
      const res = await fetch(`${url}/System/Info/Public`, { cache: 'no-store', signal: AbortSignal.timeout(ASK_TIMEOUT_MS) });
      return res.ok;
    } catch {
      return false;
    }
  }

  /** Polls until answers(url) === wanted; false when the time is up. */
  async function until(url, wanted, limitMs) {
    const end = Date.now() + limitMs;
    while (Date.now() < end) {
      if (await answers(url) === wanted) return true;
      await pause(RESTART_POLL_MS);
    }
    return false;
  }

  /**
   * After a restore, the server stops, applies the backup, then starts again. 'back' once it went down and
   * answers again, 'no-restart' if it never stopped, 'late' if it did not come back in five minutes.
   */
  async function waitForRestart() {
    const url = window.KinoServer.current()?.url;
    if (!url) return 'late';
    if (!(await until(url, false, STOP_LIMIT_MS))) return 'no-restart';
    return (await until(url, true, BACK_LIMIT_MS)) ? 'back' : 'late';
  }

  function restartingHTML(ui, when) {
    return `<div class="adm-backup">${ui.header({ title: t('Sauvegarde') })}${ui.card({
      title: t('Retour en arrière en cours'),
      body: `${ui.loading(t('Le serveur redémarre avec la sauvegarde du {when}… Ça peut prendre quelques minutes, ne ferme pas cette page.', { when }))}`,
    })}</div>`;
  }

  const OUTCOMES = {
    back: [() => t('C’est fait'), (when) => t('Le serveur est revenu à la sauvegarde du {when}. Recharge Kino ; s’il te demande de te reconnecter, c’est normal.', { when })],
    'no-restart': [() => t('Pas de redémarrage'), () => t('Le serveur n’a pas redémarré : le retour en arrière n’a sans doute pas eu lieu. Recharge la page et regarde « État du serveur ».')],
    late: [() => t('Le serveur tarde'), () => t('Le serveur ne répond toujours pas. Vérifie sur l’ordinateur de Kino qu’il est bien démarré (Docker Desktop), puis recharge cette page.')],
  };

  function restartedHTML(ui, outcome, when) {
    const [titleOf, say] = OUTCOMES[outcome] || OUTCOMES.late;
    const title = titleOf();
    const good = outcome === 'back';
    return `<div class="adm-backup">${ui.header({ title: t('Sauvegarde') })}${ui.card({
      title,
      body: `<p${good ? '' : ' class="form-error" role="alert"'}>${ui.esc(say(when))}</p>`,
      footer: `<button class="btn btn-primary adm-btn adm-btn--primary" type="button" data-reload>${t('Recharger Kino')}</button>`,
    })}</div>`;
  }

  let restoring = false;

  async function restore(view, ctx, name, when) {
    if (restoring) return;
    restoring = true;
    try {
      await restoreNow(view, ctx, name, when);
    } finally {
      restoring = false;
    }
  }

  async function restoreNow(view, ctx, name, when) {
    const { ui, api } = ctx;
    const yes = await ui.confirm({
      title: t('Revenir à cette sauvegarde ?'),
      text: t('Le serveur va redémarrer et revenir à son état du {when}. Tout ce qui a changé depuis (comptes, réglages, films vus, journal) sera perdu, pour tout le monde. Pendant quelques minutes, personne ne pourra regarder.', { when }),
      confirmLabel: t('Revenir en arrière'),
      danger: true,
    });
    if (!yes || !ctx.isCurrent()) return;
    try {
      await api('/Backup/Restore', { method: 'POST', body: { ArchiveFileName: name } });
    } catch (err) {
      ui.toast(err?.message || t('Le retour en arrière n’a pas pu commencer.'), 'bad');
      return;
    }
    if (ctx.isCurrent()) view.innerHTML = restartingHTML(ui, when);
    const outcome = await waitForRestart();
    if (!ctx.isCurrent()) {
      ui.toast(outcome === 'back' ? t('Le serveur est revenu à la sauvegarde : recharge Kino.') : OUTCOMES[outcome][1](when), outcome === 'back' ? 'good' : 'warn');
      return;
    }
    view.innerHTML = restartedHTML(ui, outcome, when);
    view.querySelector('[data-reload]')?.addEventListener('click', () => window.location.reload());
  }

  async function create(view, ctx, button) {
    const { ui, api } = ctx;
    const metadata = Boolean(view.querySelector('#backup-metadata')?.checked);
    view.querySelectorAll('button').forEach((b) => { b.disabled = true; });
    const label = button.querySelector('span');
    if (label) label.textContent = t('Sauvegarde en cours…');
    try {
      await api('/Backup/Create', { method: 'POST', body: { Database: true, Subtitles: true, Metadata: metadata, Trickplay: false } });
      ui.toast(t('Sauvegarde faite.'), 'good');
    } catch (err) {
      ui.toast(err?.message || t('La sauvegarde a échoué.'), 'bad');
    }
    if (ctx.isCurrent()) render(view, ctx);
  }

  async function render(view, ctx) {
    const { ui, api } = ctx;
    view.innerHTML = ui.loading(t('Recherche des sauvegardes…'));
    let list;
    const autoLoad = autoCall('GET').catch((err) => ({ failed: err }));
    try {
      list = await api('/Backup');
    } catch (err) {
      if (!ctx.isCurrent()) return;
      if (err?.status !== 404) throw err;
      view.innerHTML = `<div class="adm-backup">${ui.header({ title: t('Sauvegarde') })}${tooOldHTML(ui)}</div>`;
      return;
    }
    const auto = await autoLoad;
    if (!ctx.isCurrent()) return;
    view.innerHTML = `<div class="adm-backup">${ui.header({
      title: t('Sauvegarde'),
      intro: t('Si une mise à jour ou une fausse manipulation tourne mal, Kino peut revenir à une sauvegarde.'),
    })}${makeCard(ui)}${autoCard(ui, auto)}${listCard(ui, Array.isArray(list) ? list : [], auto?.made || [])}${elsewhereCard(ui)}</div>`;
    const root = view.firstElementChild;
    root.addEventListener('click', (e) => {
      const copyButton = e.target.closest('[data-copy]');
      if (copyButton) return ui.copyText(copyButton.dataset.copy);
      const restoreButton = e.target.closest('[data-restore]');
      if (restoreButton) return restore(view, ctx, restoreButton.dataset.restore, restoreButton.dataset.when);
      const createButton = e.target.closest('[data-adm-action="backup-create"]');
      if (createButton) return create(view, ctx, createButton);
      const saveButton = e.target.closest('[data-adm-action="auto-save"]');
      if (saveButton) return saveAuto(view, ctx, saveButton);
      return undefined;
    });
  }

  window.KinoAdmin.register({ id: 'backup', group: 'Serveur', label: t('Sauvegarde'), order: 9, icon: ICON, render });
})();
