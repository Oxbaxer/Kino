// Kino administration: « Programmes », each program Kino installs (Jellyfin, Radarr, qBittorrent…) with its
// version, a button to update that one program, and the versions kept aside to go back to when an update
// causes trouble. services/updater does the work (GET /programs, POST /programs/:key/update|rollback, at
// /update-api/); this page only shows and asks. The parts without a page are published as window.KinoPrograms
// for the tests (prototype/tests/admin-programs.test.mjs).
(function () {
  'use strict';

  const root = globalThis;
  const API = '/update-api';
  const POLL_MS = 3000;
  const ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="6" rx="1.5"/><rect x="3" y="14" width="18" height="6" rx="1.5"/><path d="M7 7h.01M7 17h.01"/></svg>';
  const TARGET = /^program:([a-z]+):(update|rollback)$/;
  const PINNED = 'jellyfin';   // the server: its version comes with Kino's (docker/compose.yaml), never « latest »
  const STEPS = {
    prepare: 'préparation…',
    pull: 'téléchargement de sa dernière version…',
    save: 'la version actuelle et ses réglages sont mis de côté…',
    rollback: 'remise en place de la version gardée de côté…',
    start: 'redémarrage…',
    clean: 'rangement des anciennes versions…',
  };
  const REASONS = {
    pull: 'sa nouvelle version n’a pas pu être téléchargée (pas de connexion Internet ?). Rien n’a changé : réessaie plus tard.',
    save: 'la version actuelle n’a pas pu être mise de côté (disque plein ?). Rien n’a changé.',
    missing: 'cette version n’est plus gardée de côté. Rien n’a changé.',
    rollback: 'la version gardée n’a pas pu être remise en place. Regarde État du serveur.',
    start: 'le programme n’a pas pu redémarrer. Regarde État du serveur ; tu peux revenir à la version gardée de côté.',
    prepare: 'l’opération n’a pas pu commencer (Docker ne répond pas ?). Réessaie dans un instant.',
    network: 'l’outil de mise à jour n’a pas pu être téléchargé (pas de connexion Internet ?). Rien n’a changé.',
    unknown: 'l’opération s’est arrêtée avant la fin. Regarde État du serveur.',
  };

  /** Which program a run changes ({ key, action }), null for Kino's own updates. */
  function targetOf(run) {
    const m = TARGET.exec(String(run?.target || ''));
    return m ? { key: m[1], action: m[2] } : null;
  }

  /** « 6.9.0 · gardée le 14 décembre 2026 à 12:45 »: the stamp is the server's UTC clock. */
  function savedLabel(saved, timeZone) {
    const date = new Date(`${saved.savedAt}Z`);
    const fmt = (opts) => new Intl.DateTimeFormat('fr-FR', { timeZone, ...opts }).format(date);
    const when = `le ${fmt({ day: 'numeric', month: 'long', year: 'numeric' })} à ${fmt({ hour: '2-digit', minute: '2-digit' })}`;
    return saved.version ? `${saved.version} · gardée ${when}` : `Version gardée ${when}`;
  }

  /**
   * What to say about the current run: { tone: 'busy'|'good'|'bad', text }, or null when there is nothing to say
   * (no run, or a finished update of Kino itself, which Mise à jour reports).
   */
  function runMessage(run, programs) {
    if (!run || run.state === 'idle') return null;
    const target = targetOf(run);
    if (!target) return run.state === 'running' ? { tone: 'busy', text: 'Une mise à jour de Kino est en cours : attends qu’elle se termine.' } : null;
    const program = (programs || []).find((p) => p.key === target.key);
    const name = program?.label || target.key;
    if (run.state === 'running') return { tone: 'busy', text: `${name} : ${STEPS[run.step] || 'en cours…'}` };
    if (run.state === 'failed') return { tone: 'bad', text: `${name} : ${REASONS[run.reason] || REASONS.unknown}` };
    if (target.action === 'rollback') {
      const version = program?.version ? ` (${program.version})` : '';
      return { tone: 'good', text: `${name} est revenu à la version gardée de côté${version}.` };
    }
    if (run.same) return { tone: 'good', text: `${name} avait déjà sa dernière version : rien n’a changé.` };
    return { tone: 'good', text: `${name} est à jour${program?.version ? ` : version ${program.version}` : ''}. L’ancienne version est gardée de côté.` };
  }

  /** Whether a newer version is out and its number ({ tone, text } for a badge), null when not known. */
  function freshness(program) {
    if (program?.newer === true) {
      // The same number means the package was rebuilt (security fixes of its system): still worth installing.
      const next = program.newVersion && program.newVersion !== program.version ? program.newVersion : '';
      return { tone: 'warn', text: next ? `Nouvelle version : ${next}` : 'Mise à jour disponible' };
    }
    if (program?.newer === false) return { tone: 'good', text: 'À jour' };
    return null;
  }

  /** How many programs have a newer version out. */
  const newerCount = (programs) => (programs || []).filter((p) => p.newer === true).length;

  root.KinoPrograms = { targetOf, savedLabel, runMessage, freshness, newerCount };
  if (!root.KinoAdmin) return;

  /** The updater service: its data, null when it does not answer (not installed, or restarting). */
  async function call(method, path, body) {
    let res;
    try {
      res = await fetch(API + path, {
        method,
        headers: { 'X-Kino-Token': root.KinoServer.current()?.token || '', ...(body ? { 'Content-Type': 'application/json' } : {}) },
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

  const dateFR = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long' });
  const day = (iso) => (Number.isFinite(Date.parse(iso)) ? dateFR.format(new Date(iso)) : '');

  function actionButton(ui, { label, action, key, stamp = '', variant = 'ghost', disabled }) {
    const cls = { danger: 'adm-btn--danger', primary: 'btn-primary adm-btn--primary' }[variant] || 'adm-btn--ghost';
    return `<button class="btn adm-btn ${cls}" type="button" data-adm-action="${action}" data-key="${ui.esc(key)}"${stamp ? ` data-stamp="${ui.esc(stamp)}"` : ''}${disabled ? ' disabled' : ''}><span>${ui.esc(label)}</span></button>`;
  }

  function programHTML(ui, p, busy) {
    const built = day(p.created);
    const fresh = freshness(p);
    const saved = p.saved.length
      ? `<details class="adm-program-saved"><summary>${p.saved.length === 1 ? '1 version gardée de côté' : `${p.saved.length} versions gardées de côté`}</summary><ul>${p.saved.map((s) => `<li><span>${ui.esc(savedLabel(s))}</span>${actionButton(ui, { label: 'Revenir à celle-ci', action: 'program-rollback', key: p.key, stamp: s.stamp, variant: 'danger', disabled: busy })}</li>`).join('')}</ul></details>`
      : '<p class="adm-hint">Aucune version gardée de côté pour l’instant : la prochaine mise à jour gardera celle-ci.</p>';
    return `<li class="adm-program">
      <div class="adm-program-head">
        <div><h4 class="adm-program-name">${ui.esc(p.label)}</h4><p class="adm-hint">${ui.esc(p.what)}</p></div>
        <div class="adm-program-version"><strong>${ui.esc(p.version || 'version inconnue')}</strong>${fresh ? ui.badge(fresh.text, fresh.tone) : ''}${built ? `<span class="adm-hint">publiée le ${ui.esc(built)}</span>` : ''}</div>
        ${p.key === PINNED ? '<span class="adm-hint">Version choisie par Kino</span>' : actionButton(ui, { label: 'Mettre à jour', action: 'program-update', key: p.key, variant: p.newer ? 'primary' : 'ghost', disabled: busy })}
      </div>
      ${saved}
    </li>`;
  }

  function statusHTML(ui, data) {
    const message = runMessage(data.run, data.programs);
    if (!message) return '';
    const cls = message.tone === 'bad' ? 'form-error' : message.tone === 'busy' ? 'adm-update-progress' : '';
    const role = message.tone === 'bad' ? 'alert' : 'status';
    return ui.card({ title: message.tone === 'busy' ? 'En cours' : 'Dernière opération', body: `<p role="${role}" class="${cls}">${ui.esc(message.text)}</p>` });
  }

  /** When the registries were last asked, and what they said. */
  function checkHTML(ui, programs) {
    const at = programs.find((p) => p.checkedAt)?.checkedAt;
    if (!at) return '<p class="adm-hint">Kino vérifie toutes les 12 heures si de nouvelles versions sont sorties. Première vérification dans quelques minutes.</p>';
    const count = newerCount(programs);
    const what = count ? (count === 1 ? '1 programme a une mise à jour disponible.' : `${count} programmes ont une mise à jour disponible.`) : 'Tous les programmes sont à jour.';
    const when = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long', timeStyle: 'short' }).format(new Date(at));
    return `<p>${ui.esc(what)}</p><p class="adm-hint">Dernière vérification le ${ui.esc(when)} ; Kino revérifie toutes les 12 heures.</p>`;
  }

  function listHTML(ui, data) {
    const busy = data.run?.state === 'running';
    return ui.card({
      title: 'Programmes installés',
      intro: 'Avant chaque mise à jour, Kino garde de côté la version actuelle et ses réglages (les 3 dernières). Si un programme pose problème après une mise à jour, reviens à une version gardée.',
      body: `${checkHTML(ui, data.programs)}<ul class="adm-programs">${data.programs.map((p) => programHTML(ui, p, busy)).join('')}</ul>
        <p class="adm-hint">Le serveur Kino (Jellyfin) garde la version choisie par Kino : il change avec une nouvelle version de Kino (page Mise à jour). Node.js fait tourner plusieurs services de Kino : ils sont tous relancés ensemble.</p>`,
    });
  }

  let renderSeq = 0;
  let pollTimer = null;

  async function render(view, ctx) {
    const seq = ++renderSeq;
    clearTimeout(pollTimer);
    const { ui } = ctx;
    const live = () => ctx.isCurrent() && seq === renderSeq;
    view.innerHTML = ui.loading('Lecture des programmes installés…');
    let data;
    try {
      data = await call('GET', '/programs');
    } catch (err) {
      if (live()) view.innerHTML = ui.error(err);
      return;
    }
    if (!live()) return;
    if (!data) {
      view.innerHTML = `${ui.header({ title: 'Programmes' })}${ui.empty({ title: 'Le service de mise à jour ne répond pas', text: 'Il arrive avec une version récente de Kino. Réessaie dans un instant, ou regarde État du serveur.' })}`;
      return;
    }
    view.innerHTML = `<div class="adm-programs-page">${ui.header({
      title: 'Programmes',
      intro: 'Les programmes que Kino installe, leur version, et le retour en arrière en cas de problème.',
    })}<div data-programs-status></div><div data-programs-list></div></div>`;
    const paint = () => {
      view.querySelector('[data-programs-status]').innerHTML = statusHTML(ui, data);
      view.querySelector('[data-programs-list]').innerHTML = listHTML(ui, data);
    };
    paint();

    const follow = () => {
      clearTimeout(pollTimer);
      pollTimer = setTimeout(async () => {
        if (!live()) return;
        const next = await call('GET', '/programs').catch(() => null);
        if (!live()) return;
        if (next) { data = next; paint(); }   // nothing while a program restarts: keep the last step shown
        if (!next || data.run?.state === 'running') follow();
        else if (data.run?.state === 'done') ui.toast(runMessage(data.run, data.programs)?.text || 'Terminé.', 'good');
      }, POLL_MS);
    };
    if (data.run?.state === 'running') follow();

    view.firstElementChild.addEventListener('click', async (e) => {
      const button = e.target.closest('[data-adm-action="program-update"], [data-adm-action="program-rollback"]');
      if (!button || button.disabled) return;
      const program = data.programs.find((p) => p.key === button.dataset.key);
      if (!program) return;
      const back = button.dataset.admAction === 'program-rollback';
      const saved = back ? program.saved.find((s) => s.stamp === button.dataset.stamp) : null;
      const yes = await ui.confirm(back ? {
        title: `Revenir à une version précédente de ${program.label} ?`,
        text: `${program.label} revient à la version ${savedLabel(saved)}, avec les réglages qu’il avait à ce moment-là : ce qui a été changé dans ${program.label} depuis est perdu. La version actuelle est gardée de côté, pour pouvoir y revenir. ${program.label} s’arrête une minute.`,
        confirmLabel: 'Revenir en arrière',
        danger: true,
      } : {
        title: `Mettre à jour ${program.label} ?`,
        text: `Kino télécharge la dernière version de ${program.label} et le relance : il s’arrête une minute. La version actuelle et ses réglages sont gardés de côté, pour pouvoir revenir en arrière.`,
        confirmLabel: 'Mettre à jour',
      });
      if (!yes || !live()) return;
      try {
        const next = await call('POST', `/programs/${encodeURIComponent(program.key)}/${back ? 'rollback' : 'update'}`, back ? { to: saved.stamp } : {});
        if (!live()) return;
        if (!next) throw new Error('Le service de mise à jour ne répond pas. Réessaie dans un instant.');
        data = { ...data, run: next.run };
        paint();
        follow();
      } catch (err) {
        if (live()) ui.toast(err.message, 'bad');
      }
    });
  }

  root.KinoAdmin.register({ id: 'programs', group: 'Serveur', label: 'Programmes', order: 8.5, icon: ICON, render });
})();
