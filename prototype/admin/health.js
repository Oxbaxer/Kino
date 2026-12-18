// Kino administration: « État du serveur », everything that keeps Kino working, checked at once: the server,
// its libraries and disks, its tasks, Kino's own services and keys, the downloads module and remote access.
// Gathers what each part says (in parallel, each failure kept apart), then lets health-checks.js judge it.
// Read-only: nothing is changed from here, each problem links to the page that fixes it.
(function () {
  'use strict';

  const { t } = window.KinoI18n;
  const H = window.KinoHealthChecks;
  const ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12h4l2-5 4 10 2-5h6"/></svg>';
  const REMOTE_TIMEOUT_MS = 6000;
  const BADGES = {
    ok: [t('OK'), 'good'], warn: [t('À regarder|santé'), 'warn'], bad: [t('Problème'), 'bad'], off: [t('Désactivé'), 'neutral'], unknown: [t('Inconnu'), 'neutral'],
  };
  const GROUPS = [
    [t('Le serveur'), ['server', 'update', 'libraries', 'disk', 'data-disk', 'tasks', 'backup', 'temporary']],
    [t('Les services de Kino'), ['keys', 'key-omdb', 'key-tmdb', 'key-kino', 'ratings']],
    [t('Téléchargements'), ['downloads', 'downloads-space', 'radarr', 'sonarr', 'vpn']],
    [t('Accès'), ['secure', 'remote']],
  ];

  /** A call to one of Kino's own services with the session's token; null when it is not there or fails. */
  async function service(path) {
    try {
      const res = await fetch(path, { headers: { 'X-Kino-Token': window.KinoServer.current()?.token || '' } });
      const json = await res.json();
      return json?.ok ? json.data : null;
    } catch {
      return null;
    }
  }

  /** Whether the remote address answers from here (an opaque answer is enough: only reachability counts). */
  async function reachable(name) {
    const host = `${name}.duckdns.org`;
    if (location.hostname === host) return true;
    try {
      await fetch(`https://${host}/server/System/Info/Public`, { mode: 'no-cors', cache: 'no-store', signal: AbortSignal.timeout(REMOTE_TIMEOUT_MS) });
      return true;
    } catch {
      return false;
    }
  }

  async function gather(api) {
    const value = (r) => (r.status === 'fulfilled' ? r.value : null);
    const [info, folders, storage, tasks, keys, health, details, update, , backups, autoBackup, temporary] = (await Promise.allSettled([
      api('/System/Info'), api('/Library/VirtualFolders'), api('/System/Info/Storage'),
      api('/ScheduledTasks', { query: { isHidden: false } }),
      service('/keys-api/keys'), service('/requests-api/health'), service('/requests-api/health/details'),
      window.KinoUpdate?.load?.(), window.KinoRatings?.load?.(), api('/Backup'), service('/backup-api/backup'),
      service('/cleanup-api/cleanup'),
    ])).map(value);
    const remoteOk = keys?.remote?.set && keys.remote.name ? await reachable(keys.remote.name) : null;
    return { info, folders, storage, tasks, keys, health, details, update, backups, autoBackup, temporary, remoteOk };
  }

  function judge(d) {
    const ratingsOn = window.KinoFeatures ? window.KinoFeatures.on('ratings') : true;
    return [
      H.server(d.info), H.update(d.update), H.libraries(d.folders), ...H.storage(d.storage), H.tasks(d.tasks), H.backup(d.backups, Date.now(), d.autoBackup), H.temporary(d.temporary),
      ...H.keys(d.keys, { ratingsOn, requestsInstalled: Boolean(d.health) }),
      H.ratings(window.KinoRatings?.status?.() || null, { ratingsOn }),
      ...H.downloads(d.health, d.details),
      H.secure(location), H.remote(d.keys, d.remoteOk),
    ];
  }

  function rowHTML(ui, c) {
    const [label, tone] = BADGES[c.state] || BADGES.unknown;
    const action = c.action ? `<a class="adm-health-link" href="${ui.esc(c.action.href)}">${ui.esc(c.action.label)}</a>` : '';
    return `<li class="adm-health-row adm-health-row--${ui.esc(c.state)}">
      <span class="adm-health-state">${ui.badge(label, tone)}</span>
      <span class="adm-health-text"><strong>${ui.esc(c.title)}</strong><span>${ui.esc(c.text)}</span>${action}</span>
    </li>`;
  }

  function pageHTML(ui, checks) {
    const sum = H.summary(checks);
    const groups = GROUPS.map(([title, ids]) => {
      const rows = checks.filter((c) => ids.includes(c.id));
      return rows.length ? ui.card({ title, body: `<ul class="adm-health-list">${rows.map((c) => rowHTML(ui, c)).join('')}</ul>` }) : '';
    }).join('');
    return ui.header({
      title: t('État du serveur'),
      intro: t('Tout ce qui fait marcher Kino, vérifié d’un coup. Chaque point à régler mène à la page qui le corrige.'),
      actions: ui.button({ label: t('Revérifier'), action: 'health-again' }),
    }) + `<p class="adm-health-summary adm-health-summary--${sum.state}" role="status">${ui.esc(sum.text)}</p>${groups}`;
  }

  async function render(view, ctx) {
    const { ui, api } = ctx;
    view.innerHTML = ui.loading(t('Vérification en cours…'));
    const checks = judge(await gather(api));
    if (!ctx.isCurrent()) return;
    view.innerHTML = `<div class="adm-health">${pageHTML(ui, checks)}</div>`;
    // The owner has now seen every point: the dot on the Administration button goes out until something new.
    window.KinoHealthAlert?.acknowledge(checks);
    view.querySelector('[data-adm-action="health-again"]').addEventListener('click', () => render(view, ctx));
  }

  if (H) window.KinoAdmin.register({ id: 'health', group: 'Serveur', label: t('État du serveur'), order: 5, icon: ICON, render });

  /** Every check, for the dot on the Administration button (health-alert.js). */
  window.KinoHealth = { run: async (api) => judge(await gather(api)) };
})();
