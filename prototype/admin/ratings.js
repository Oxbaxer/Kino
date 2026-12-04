// Kino admin: section "ratings" (Notes IMDb et Rotten Tomatoes). Read-only: shows what the
// collector wrote in ratings.json. The browser never sees or edits the keys.
(function () {
  'use strict';

  const ICON = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3.500l2.700 5.500 6 .9-4.400 4.200 1 6-5.300-2.800-5.300 2.800 1-6L3.300 9.900l6-.9z"/></svg>';
  const INTRO = 'Kino affiche la note IMDb, le Metascore et un lien vers Rotten Tomatoes sur les fiches (avec le pourcentage Rotten Tomatoes quand OMDb le fournit). Un petit service les collecte en tâche de fond, sans jamais dépasser le quota gratuit.';
  const TONES = { ok: 'good', quota: 'warn', 'no-key': 'bad', 'bad-key': 'bad', 'no-server-key': 'bad', 'server-error': 'bad' };
  const LABELS = {
    ok: 'Collecte en cours', quota: 'Quota du jour atteint', 'no-key': 'Clé OMDb manquante',
    'bad-key': 'Clé OMDb refusée', 'no-server-key': 'Clé du serveur manquante', 'server-error': 'Serveur injoignable',
  };
  const number = new Intl.NumberFormat('fr-FR');
  const hourFR = new Intl.DateTimeFormat('fr-FR', { hour: 'numeric', minute: '2-digit' });
  const dayFR = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', hour: 'numeric', minute: '2-digit' });
  const HOUR_MS = 3600000;
  const DAY_MS = 86400000;

  const STEPS = [
    'Crée une clé gratuite sur <strong>omdbapi.com</strong> (1 000 demandes par jour).',
    'Dans Administration › Clés API, crée une clé nommée « Notes ».',
    'Dans le fichier <code>docker/.env</code>, renseigne <code>OMDB_API_KEY</code> (la clé OMDb) et <code>KINO_API_KEY</code> (la clé « Notes »), puis lance <code>docker compose up -d</code>.',
  ];

  function setupCard(ui) {
    return ui.card({
      title: 'Pas encore installé',
      intro: 'Aucune note n’a été collectée pour l’instant. Pour activer la fonction, il faut trois étapes, une seule fois.',
      body: `<ol>${STEPS.map((s) => `<li>${s}</li>`).join('')}</ol>
        <p>Les clés restent sur ton serveur : le navigateur ne les voit jamais. Les premières notes arrivent au bout de quelques minutes.</p>`,
    });
  }

  /** "à 22 h", "à 22 h 30" or "demain à 22 h" in the user's language; empty when unknown. */
  function nextRunText(iso) {
    const date = new Date(iso);
    if (!iso || Number.isNaN(date.getTime())) return '';
    const delta = date.getTime() - Date.now();
    if (delta <= 0) return 'dans un instant';
    const time = `à ${hourFR.format(date).replace(':', ' h ').replace(/ h 00$/, ' h').trim()}`;
    if (delta < DAY_MS && new Date().getDate() === date.getDate()) return time;
    return delta < DAY_MS * 2 ? `demain ${time}` : `${dayFR.format(date)}`;
  }

  function coverageBlock(c) {
    const pct = c.withImdb ? Math.min(100, Math.round((c.rated / c.withImdb) * 100)) : 0;
    const text = `${number.format(c.rated)} titres notés sur ${number.format(c.withImdb)}`;
    return `<p><strong>${KinoAdmin.ui.esc(text)}</strong></p>
      <progress max="100" value="${pct}" style="width:100%;accent-color:var(--accent)" aria-label="${KinoAdmin.ui.esc(`${text} (${pct} %)`)}"></progress>
      <p class="adm-hint">${number.format(c.due)} en attente d’une première note ou d’une mise à jour. ${number.format(Math.max(0, c.total - c.withImdb))} sans identifiant IMDb.</p>`;
  }

  function statusCard(ui, s) {
    const next = nextRunText(s.nextRunAt);
    const lines = [
      s.today.budget ? `Aujourd’hui : ${number.format(s.today.used)} / ${number.format(s.today.budget)} demandes` : '',
      next ? `Prochaine collecte : ${next}` : '',
      s.refreshDays ? `Chaque film est revérifié tous les ${s.refreshDays} jours` : '',
    ].filter(Boolean);
    return ui.card({
      title: 'État de la collecte',
      body: `<p>${ui.badge(LABELS[s.status] || 'État inconnu', TONES[s.status] || 'neutral')}</p>
        ${s.message ? `<p>${ui.esc(s.message)}</p>` : ''}
        ${coverageBlock(s.coverage)}
        <ul>${lines.map((l) => `<li>${ui.esc(l)}</li>`).join('')}</ul>`,
    });
  }

  async function render(view, ctx) {
    const { ui } = ctx;
    view.innerHTML = ui.loading('Chargement…');
    await window.KinoRatings.load();
    if (!ctx.isCurrent()) return;
    const s = window.KinoRatings.status();
    view.innerHTML = ui.header({ title: 'Notes IMDb et Rotten Tomatoes', intro: INTRO }) + (s ? statusCard(ui, s) : setupCard(ui));
  }

  window.KinoAdmin.register({ id: 'ratings', group: 'Serveur', label: 'Notes', order: 40, icon: ICON, render });
})();
