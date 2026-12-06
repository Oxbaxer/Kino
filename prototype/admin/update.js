// Kino administration: « Mise à jour », whether a newer Kino is out (update-check.js), what it brings, and the
// exact steps to install it, each command with its own « Copier » button. Read-only: Kino never updates itself,
// the owner runs the commands on the machine that hosts it.
(function () {
  'use strict';

  const U = window.KinoUpdate;
  const ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M5 19h14"/></svg>';
  const COMMANDS = ['docker compose pull', 'docker compose up -d', 'docker compose restart kino-web'];

  function statusCard(ui, s) {
    const installed = s.installed || 'antérieure au 6 décembre 2026';
    const badge = s.kind === 'current' ? ui.badge('À jour', 'good')
      : s.kind === 'behind' ? ui.badge(`Nouvelle version : ${s.latest}`, 'warn')
        : ui.badge('Impossible de vérifier', 'neutral');
    const text = s.kind === 'unknown'
      ? 'GitHub ne répond pas pour l’instant (pas de connexion Internet ?). Réessaie plus tard.'
      : s.kind === 'current' ? 'Tu as la dernière version de Kino.' : 'Une version plus récente de Kino est publiée : voici ce qu’elle apporte et comment l’installer.';
    return ui.card({
      title: 'Ta version',
      body: `<p>${badge}</p><dl class="adm-facts"><dt>Installée</dt><dd>${ui.esc(installed)}</dd>${s.latest ? `<dt>Dernière publiée</dt><dd>${ui.esc(s.latest)}</dd>` : ''}</dl><p class="adm-hint">${ui.esc(text)}</p>`,
      footer: ui.button({ label: 'Vérifier maintenant', action: 'update-check' }),
    });
  }

  function notesCard(ui, notes) {
    if (!notes.length) return '';
    const body = notes.map((n) => `<h4 class="adm-update-version">${ui.esc(n.version)}</h4><ul>${n.items.map((t) => `<li>${ui.esc(t)}</li>`).join('')}</ul>`).join('');
    return ui.card({ title: 'Les nouveautés', body });
  }

  function stepsCard(ui) {
    return ui.card({
      title: 'Comment mettre à jour',
      intro: 'Sur l’ordinateur où Kino est installé. Tes comptes, tes films vus, tes réglages et tes clés sont conservés.',
      body: `<ol class="adm-update-steps">
        <li>Par précaution, fais d’abord une <a href="#/admin/backup">sauvegarde</a>.</li>
        <li>Télécharge la dernière version : <a href="${ui.esc(U.ZIP)}" rel="noopener">Kino (fichier ZIP)</a>, puis extrais-la.</li>
        <li>Copie tout son contenu dans le dossier de Kino (<code>C:\\Kino</code> si tu as suivi le guide) et choisis <strong>Remplacer les fichiers</strong>. Ton fichier <code>.env</code> n’est pas touché.</li>
        <li>Ouvre PowerShell dans le dossier <code>docker</code> de Kino et lance ces trois commandes, l’une après l’autre :
          ${COMMANDS.map((c) => ui.command(c)).join('')}</li>
        <li>Recharge cette page : la nouvelle version s’affiche ici.</li>
      </ol>
      <p class="adm-hint">Installé avec git ? Remplace les étapes 1 et 2 par <code>git pull</code> dans le dossier de Kino. Tout le détail est dans <a href="${ui.esc(U.REPO)}#mettre-kino-à-jour" rel="noopener">le guide</a>.</p>`,
    });
  }

  async function render(view, ctx, force = false) {
    const { ui } = ctx;
    view.innerHTML = ui.loading('Vérification de la dernière version…');
    const s = await U.load({ force });
    if (!ctx.isCurrent()) return;
    view.innerHTML = `<div class="adm-update">${ui.header({
      title: 'Mise à jour',
      intro: 'Kino compare sa version à la dernière publiée sur GitHub, au plus toutes les six heures. Rien d’autre n’est envoyé.',
    })}${statusCard(ui, s)}${notesCard(ui, s.notes)}${stepsCard(ui)}</div>`;
    const root = view.firstElementChild;
    root.addEventListener('click', (e) => {
      const copyButton = e.target.closest('[data-copy]');
      if (copyButton) return ui.copyText(copyButton.dataset.copy);
      if (e.target.closest('[data-adm-action="update-check"]')) render(view, ctx, true);
      return undefined;
    });
  }

  if (U) window.KinoAdmin.register({ id: 'update', group: 'Serveur', label: 'Mise à jour', order: 8, icon: ICON, render: (view, ctx) => render(view, ctx) });
})();
