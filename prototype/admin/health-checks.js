// Kino administration: the judgement behind « État du serveur » (admin/health.js). Each check turns what the
// server and Kino's services say into one line: a state (ok, warn, bad, off, unknown), a plain French
// sentence, and where to fix it. Pure: no page, no network, so the tests can run it.
// API: window.KinoHealthChecks = { server, libraries, storage, tasks, secure, keys, ratings, downloads, remote, update, backup, temporary, summary,
//   seenKeys, alertOf }.
(function (root) {
  'use strict';

  const { t, n } = root.KinoI18n;
  const GB = 1e9;
  const MEDIA_LOW_GB = 50;       // films are big: below this, new ones soon will not fit
  const MEDIA_FULL_GB = 10;
  const DATA_LOW_GB = 5;         // the server's own data (database, pictures)
  const DATA_FULL_GB = 2;
  const BACKUP_OLD_DAYS = 30;
  const TEMP_HIGH_GB = 20;       // a few films at once stay well under this with a minute kept each side    // past a month, a backup misses too much
  const DAY_MS = 86400000;
  const gbFR = { format: (x) => new Intl.NumberFormat(root.KinoI18n.locale, { maximumFractionDigits: 0 }).format(x) };
  const dateFR = { format: (d) => new Intl.DateTimeFormat(root.KinoI18n.locale, { day: 'numeric', month: 'long', year: 'numeric' }).format(d) };
  const oneDecimal = (x) => new Intl.NumberFormat(root.KinoI18n.locale, { minimumFractionDigits: 1, maximumFractionDigits: 1, useGrouping: false }).format(x);

  const check = (id, title, state, text, action) => ({ id, title, state, text, ...(action ? { action } : {}) });
  const go = (label, href) => ({ label, href });
  const gb = (bytes) => `${gbFR.format(Math.floor(bytes / GB))} ${t('Go')}`;
  const sizeText = (bytes) => (bytes >= GB ? `${oneDecimal(Number((bytes / GB).toFixed(1)))} ${t('Go')}` : `${Math.max(1, Math.round(bytes / 1e6))} ${t('Mo')}`);

  function server(info) {
    const title = t('Serveur Kino');
    if (!info) return check('server', title, 'bad', t('Le serveur ne répond pas.'));
    const name = `${info.ProductName || t('Serveur')} ${info.Version || ''}`.trim();
    if (info.HasPendingRestart) {
      return check('server', title, 'warn', t('{name} attend un redémarrage pour appliquer des changements.', { name }), go(t('Redémarrer'), '#/admin/overview'));
    }
    if (info.HasUpdateAvailable) return check('server', title, 'warn', t('{name} fonctionne ; une mise à jour est disponible.', { name }));
    return check('server', title, 'ok', t('{name} fonctionne.', { name }));
  }

  function libraries(folders) {
    const title = t('Bibliothèques');
    if (!Array.isArray(folders)) return check('libraries', title, 'unknown', t('Impossible de lire les bibliothèques.'));
    if (!folders.length) return check('libraries', title, 'bad', t('Aucune bibliothèque : le serveur ne montre aucun film.'), go(t('Ajouter une bibliothèque'), '#/admin/libraries'));
    const empty = folders.filter((f) => !Array.isArray(f.Locations) || !f.Locations.length).map((f) => f.Name);
    if (empty.length) return check('libraries', title, 'warn', t('Sans dossier : {names}.', { names: empty.join(', ') }), go(t('Choisir un dossier'), '#/admin/libraries'));
    return check('libraries', title, 'ok', t('{count}, chacune avec son dossier.', { count: n(folders.length, '{n} bibliothèque', '{n} bibliothèques') }));
  }

  /** The tightest disk among the libraries' folders, and the server's own data, from /System/Info/Storage. */
  function storage(info) {
    if (!info || typeof info !== 'object') return [];
    const folders = (Array.isArray(info.Libraries) ? info.Libraries : [])
      .flatMap((l) => (Array.isArray(l.Folders) ? l.Folders : []).map((f) => ({ ...f, library: l.Name })))
      .filter((f) => Number.isFinite(f.FreeSpace) && f.FreeSpace >= 0);
    const out = [];
    if (folders.length) {
      const tight = folders.reduce((a, b) => (b.FreeSpace < a.FreeSpace ? b : a));
      const free = gb(tight.FreeSpace);
      const state = tight.FreeSpace < MEDIA_FULL_GB * GB ? 'bad' : tight.FreeSpace < MEDIA_LOW_GB * GB ? 'warn' : 'ok';
      const base = folders.length > 1
        ? t('{free} libres (le plus rempli : {library}).', { free, library: tight.library })
        : t('{free} libres.', { free });
      out.push(check('disk', t('Espace pour les films'), state, `${base}${state === 'ok' ? '' : ` ${t('Libère de la place ou ajoute un disque.')}`}`));
    }
    const data = info.ProgramDataFolder;
    if (data && Number.isFinite(data.FreeSpace)) {
      const state = data.FreeSpace < DATA_FULL_GB * GB ? 'bad' : data.FreeSpace < DATA_LOW_GB * GB ? 'warn' : 'ok';
      out.push(check('data-disk', t('Espace pour le serveur'), state, t('{free} libres pour la base et les images du serveur.', { free: gb(data.FreeSpace) })));
    }
    return out;
  }

  function tasks(list) {
    const title = t('Tâches planifiées');
    if (!Array.isArray(list)) return check('tasks', title, 'unknown', t('Impossible de lire les tâches.'));
    const failed = list.filter((task) => task?.LastExecutionResult?.Status === 'Failed').map((task) => task.Name);
    if (failed.length) return check('tasks', title, 'warn', t('En échec la dernière fois : {names}.', { names: failed.join(', ') }), go(t('Voir les tâches'), '#/admin/tasks'));
    return check('tasks', title, 'ok', t('Les dernières tâches se sont bien passées.'));
  }

  /** https (or this very machine) is needed to install Kino as an app and to keep films offline. */
  function secure(location) {
    const title = t('Adresse sécurisée');
    const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
    if (location.protocol === 'https:' || local) return check('secure', title, 'ok', t('Kino peut s’installer comme une appli et garder des films hors connexion.'));
    return check('secure', title, 'warn', t('Cette adresse n’est pas en https : installer Kino comme une appli et garder des films hors connexion ne marchent pas ici. Passe par l’adresse de l’accès à distance.'));
  }

  /** The keys the switched-on features need. `data` is null when the keys service is not running. */
  function keys(data, { ratingsOn, requestsInstalled }) {
    const to = go(t('Régler les clés'), '#/admin/keys');
    if (!data) return [check('keys', t('Clés des services'), 'warn', t('Le service des clés n’est pas lancé : mets Kino à jour, puis relance-le (docker compose up -d).'))];
    const has = Object.fromEntries(data.keys.map((k) => [k.id, Boolean(k.source)]));
    const out = [];
    if (ratingsOn && !has.omdb) out.push(check('key-omdb', t('Clé OMDb'), 'warn', t('Manquante : les notes IMDb ne sont pas collectées.'), to));
    if (requestsInstalled && !has.tmdb) out.push(check('key-tmdb', t('Clé TMDb'), 'warn', t('Manquante : la recherche hors bibliothèque ne marche pas.'), to));
    if ((ratingsOn || requestsInstalled) && !has.kino) out.push(check('key-kino', t('Clé du serveur Kino'), 'warn', t('Manquante : les services de Kino ne lisent pas ta bibliothèque.'), to));
    return out.length ? out : [check('keys', t('Clés des services'), 'ok', t('Les clés nécessaires sont là.'))];
  }

  function ratings(status, { ratingsOn }) {
    const title = t('Notes des critiques');
    if (!ratingsOn) return check('ratings', title, 'off', t('Coupées dans Fonctionnalités.'));
    if (!status) return check('ratings', title, 'warn', t('Aucune note collectée pour l’instant.'), go(t('Voir les notes'), '#/admin/ratings'));
    if (status.status === 'ok' || status.status === 'quota') return check('ratings', title, 'ok', status.status === 'quota' ? t('Quota du jour atteint, la collecte reprend demain.') : t('La collecte fonctionne.'));
    return check('ratings', title, 'bad', status.message || t('La collecte est arrêtée.'), go(t('Voir les notes'), '#/admin/ratings'));
  }

  const appName = (id) => (id === 'radarr' ? t('Radarr (films)') : t('Sonarr (séries)'));
  /** Radarr / Sonarr say what is wrong in English; the usual problems get a sentence in the interface's language. */
  const known = () => [
    [/^DownloadClient/, t('ne joint pas qBittorrent, le programme qui télécharge.')],
    [/^Indexer/, t('ne trouve aucun site de recherche qui réponde : regarde Prowlarr.')],
    [/^RootFolder/, t('ne trouve pas son dossier de rangement.')],
    [/^AllowedHosts/, t('répond à n’importe quelle adresse : la mise à jour de Kino le limite aux siennes.')],
  ];
  /** Problems the next Kino update fixes (docker/compose.downloads.yaml): a link to « Mise à jour ». */
  const BY_UPDATE = /^AllowedHosts/;
  const capital = (text) => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;

  function appCheck(id, issues) {
    const title = appName(id);
    if (issues === null) return check(id, title, 'bad', t('Ne répond pas : il est arrêté ou pas encore démarré.'));
    const real = (Array.isArray(issues) ? issues : []).filter((i) => i && (i.type === 'error' || i.type === 'warning'));
    if (!real.length) return check(id, title, 'ok', t('Fonctionne.'));
    const table = known();
    const texts = [...new Set(real.map((i) => table.find(([re]) => re.test(String(i.source || '')))?.[1] || t('signale : {message}', { message: i.message })))];
    const byUpdate = real.some((i) => BY_UPDATE.test(String(i.source || '')));
    return check(id, title, real.some((i) => i.type === 'error') ? 'bad' : 'warn', texts.map(capital).join(' '), byUpdate ? go(t('Voir la mise à jour'), '#/admin/update') : undefined);
  }

  const vpnState = (name) => ({
    connected: ['ok', t('Connecté : les téléchargements passent par le VPN.')],
    firewalled: ['ok', t('Connecté, mais il ne laisse personne te contacter : tu échanges avec moins de monde et tu envoies très peu (le ratio des sites privés en souffre).')],
    disconnected: ['bad', t('Pas de connexion : rien ne se télécharge. Vérifie la clé VPN dans le fichier .env.')],
  })[name];

  function spaceCheck(details) {
    const low = Number.isFinite(details.minFreeGb) && details.freeGb < details.minFreeGb;
    const text = low
      ? t('{free} Go libres, sous ta limite de {min} Go : les nouveaux téléchargements attendent.', { free: gbFR.format(details.freeGb), min: gbFR.format(details.minFreeGb) })
      : t('{free} Go libres.', { free: gbFR.format(details.freeGb) });
    return check('downloads-space', t('Place pour télécharger'), low ? 'warn' : 'ok', text, low ? go(t('Régler la limite'), '#/admin/requests') : undefined);
  }

  /** The downloads module: off when not installed; otherwise free space, Radarr, Sonarr and the VPN. */
  function downloads(health, details) {
    const title = t('Téléchargements');
    if (!health) return [check('downloads', title, 'off', t('Module pas installé (facultatif).'))];
    if (!details) return [check('downloads', title, 'unknown', t('Le service des demandes ne donne pas le détail : mets Kino à jour.'))];
    const out = Number.isFinite(details.freeGb) ? [spaceCheck(details)] : [];
    out.push(appCheck('radarr', details.apps?.radarr ?? null), appCheck('sonarr', details.apps?.sonarr ?? null));
    const [state, text] = vpnState(details.vpn) || ['unknown', t('Impossible de savoir si le VPN est connecté (qBittorrent ne répond pas).')];
    out.push(check('vpn', t('VPN'), state, text));
    return out;
  }

  /** Remote access: `reachable` is true, false, or null when it was not tried. */
  function remote(data, reachable) {
    const title = t('Accès à distance');
    if (!data?.remote?.set || !data.remote.name) return check('remote', title, 'off', t('Pas réglé (facultatif).'));
    const host = `${data.remote.name}.duckdns.org`;
    if (reachable) return check('remote', title, 'ok', t('Kino répond à https://{host}.', { host }));
    return check('remote', title, 'unknown', t('https://{host} ne répond pas depuis ici. C’est souvent normal à la maison : essaie depuis ton téléphone, Wi-Fi coupé.', { host }));
  }

  /** Kino's own version against the one published (update-check.js state). */
  function update(s) {
    const title = t('Version de Kino');
    const to = go(t('Voir la mise à jour'), '#/admin/update');
    if (!s || s.kind === 'unknown') return check('update', title, 'unknown', t('Impossible de joindre GitHub pour comparer les versions.'));
    if (s.kind === 'behind') return check('update', title, 'warn', t('Une nouvelle version est publiée ({version}).', { version: s.latest }), to);
    return check('update', title, 'ok', t('À jour ({version}).', { version: s.installed }));
  }

  /**
   * The server's backups (GET /Backup: [{ DateCreated, … }]) and the automatic ones (services/backup, or null):
   * a failed automatic backup, none at all, or the newest older than a month, is worth a look.
   */
  function backup(list, now = Date.now(), auto = null) {
    const title = t('Sauvegarde');
    const to = go(t('Faire une sauvegarde'), '#/admin/backup');
    if (auto?.lastError) return check('backup', title, 'warn', t('La sauvegarde automatique a échoué : {error}', { error: auto.lastError }), go(t('Voir la sauvegarde'), '#/admin/backup'));
    if (!Array.isArray(list)) return check('backup', title, 'unknown', t('Le serveur ne dit pas s’il a des sauvegardes.'));
    const times = list.map((b) => Date.parse(b?.DateCreated)).filter(Number.isFinite);
    if (!times.length) return check('backup', title, 'warn', t('Aucune sauvegarde pour l’instant : en cas de souci, comptes et réglages seraient perdus.'), to);
    const newest = Math.max(...times);
    const days = Math.floor((now - newest) / DAY_MS);
    const when = dateFR.format(new Date(newest));
    if (days > BACKUP_OLD_DAYS) return check('backup', title, 'warn', n(days, 'La dernière sauvegarde date du {when} (il y a {n} jour).', 'La dernière sauvegarde date du {when} (il y a {n} jours).', { when }), to);
    return check('backup', title, 'ok', auto?.settings?.enabled
      ? t('Dernière sauvegarde le {when}, puis automatiquement.', { when })
      : t('Dernière sauvegarde le {when}.', { when }));
  }

  /** The line at the top of the page. */
  /**
   * The video conversions' files (services/cleanup, GET /cleanup: { bytes, streams, idleMinutes, lastSweep }, or
   * null when that service is not there): a lot of them is worth a look, they are removed on their own anyway.
   */
  function temporary(data) {
    const title = t('Fichiers de lecture');
    if (!data || !Number.isFinite(data.bytes)) {
      return check('temporary', title, 'unknown', t('Le service qui fait le ménage dans les fichiers de lecture ne répond pas.'), go(t('Voir la mise à jour'), '#/admin/update'));
    }
    const hours = Math.max(1, Math.round((data.idleMinutes || 120) / 60));
    const last = data.lastSweep && Number.isFinite(Date.parse(data.lastSweep.at))
      ? ` ${t('Dernier ménage : {size} libérés le {date}.', { size: sizeText(data.lastSweep.bytes), date: dateFR.format(new Date(data.lastSweep.at)) })}` : '';
    if (!data.bytes) return check('temporary', title, 'ok', `${t('Aucun fichier de lecture en ce moment.')}${last}`);
    const what = t('{size} pour {reads}', {
      size: sizeText(data.bytes),
      reads: n(data.streams || 1, '{n} lecture en cours ou récente', '{n} lectures en cours ou récentes'),
    });
    if (data.bytes > TEMP_HIGH_GB * GB) {
      return check('temporary', title, 'warn', `${t('{what} : c’est beaucoup. Tout est effacé {hours} h après la fin de chaque lecture.', { what, hours })}${last}`);
    }
    return check('temporary', title, 'ok', `${t('{what}, effacés au plus tard {hours} h après.', { what, hours })}${last}`);
  }

  function summary(list) {
    const bad = list.filter((c) => c.state === 'bad').length;
    const warn = list.filter((c) => c.state === 'warn').length;
    const badText = n(bad, '{n} problème', '{n} problèmes');
    const warnText = n(warn, '{n} point', '{n} points');
    if (bad) return { state: 'bad', text: warn ? t('{bad} à régler, et {warn} à regarder.', { bad: badText, warn: warnText }) : t('{bad} à régler.', { bad: badText }) };
    if (warn) return { state: 'warn', text: t('Tout fonctionne, {warn} à regarder.', { warn: warnText }) };
    return { state: 'ok', text: t('Tout va bien.') };
  }

  // ---------- The dot on the Administration button (health-alert.js) ----------

  const ALERTING = ['bad', 'warn'];

  /** What the owner has seen: one "id:state" per point to look at, when « État du serveur » was opened. */
  function seenKeys(list) {
    return list.filter((c) => ALERTING.includes(c.state)).map((c) => `${c.id}:${c.state}`);
  }

  /**
   * The dot: only for points that appeared since the owner last opened « État du serveur », so a known,
   * accepted warning (plain http at home…) does not stay lit. { level: 'bad' | 'warn' | null, count }.
   */
  function alertOf(list, seen = []) {
    const fresh = list.filter((c) => ALERTING.includes(c.state) && !seen.includes(`${c.id}:${c.state}`));
    if (!fresh.length) return { level: null, count: 0 };
    return { level: fresh.some((c) => c.state === 'bad') ? 'bad' : 'warn', count: fresh.length };
  }

  root.KinoHealthChecks = { server, libraries, storage, tasks, secure, keys, ratings, downloads, remote, update, backup, temporary, summary, seenKeys, alertOf };
})(typeof window !== 'undefined' ? window : globalThis);
