// Kino administration: the judgement behind « État du serveur » (admin/health.js). Each check turns what the
// server and Kino's services say into one line: a state (ok, warn, bad, off, unknown), a plain French
// sentence, and where to fix it. Pure: no page, no network, so the tests can run it.
// API: window.KinoHealthChecks = { server, libraries, storage, tasks, secure, keys, ratings, downloads, remote, update, backup, temporary, summary,
//   seenKeys, alertOf }.
(function (root) {
  'use strict';

  const GB = 1e9;
  const MEDIA_LOW_GB = 50;       // films are big: below this, new ones soon will not fit
  const MEDIA_FULL_GB = 10;
  const DATA_LOW_GB = 5;         // the server's own data (database, pictures)
  const DATA_FULL_GB = 2;
  const BACKUP_OLD_DAYS = 30;
  const TEMP_HIGH_GB = 20;       // a few films at once stay well under this with a minute kept each side    // past a month, a backup misses too much
  const DAY_MS = 86400000;
  const gbFR = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });
  const dateFR = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });

  const check = (id, title, state, text, action) => ({ id, title, state, text, ...(action ? { action } : {}) });
  const go = (label, href) => ({ label, href });
  const gb = (bytes) => `${gbFR.format(Math.floor(bytes / GB))} Go`;
  const sizeText = (bytes) => (bytes >= GB ? `${(bytes / GB).toFixed(1).replace('.', ',')} Go` : `${Math.max(1, Math.round(bytes / 1e6))} Mo`);
  const plural = (n, one, many) => `${n} ${n > 1 ? many : one}`;

  function server(info) {
    if (!info) return check('server', 'Serveur Kino', 'bad', 'Le serveur ne répond pas.');
    const name = `${info.ProductName || 'Serveur'} ${info.Version || ''}`.trim();
    if (info.HasPendingRestart) {
      return check('server', 'Serveur Kino', 'warn', `${name} attend un redémarrage pour appliquer des changements.`, go('Redémarrer', '#/admin/overview'));
    }
    if (info.HasUpdateAvailable) return check('server', 'Serveur Kino', 'warn', `${name} fonctionne ; une mise à jour est disponible.`);
    return check('server', 'Serveur Kino', 'ok', `${name} fonctionne.`);
  }

  function libraries(folders) {
    if (!Array.isArray(folders)) return check('libraries', 'Bibliothèques', 'unknown', 'Impossible de lire les bibliothèques.');
    if (!folders.length) return check('libraries', 'Bibliothèques', 'bad', 'Aucune bibliothèque : le serveur ne montre aucun film.', go('Ajouter une bibliothèque', '#/admin/libraries'));
    const empty = folders.filter((f) => !Array.isArray(f.Locations) || !f.Locations.length).map((f) => f.Name);
    if (empty.length) return check('libraries', 'Bibliothèques', 'warn', `Sans dossier : ${empty.join(', ')}.`, go('Choisir un dossier', '#/admin/libraries'));
    return check('libraries', 'Bibliothèques', 'ok', `${plural(folders.length, 'bibliothèque', 'bibliothèques')}, chacune avec son dossier.`);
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
      const free = tight.FreeSpace;
      const state = free < MEDIA_FULL_GB * GB ? 'bad' : free < MEDIA_LOW_GB * GB ? 'warn' : 'ok';
      const where = folders.length > 1 ? ` (le plus rempli : ${tight.library})` : '';
      out.push(check('disk', 'Espace pour les films', state, `${gb(free)} libres${where}.${state === 'ok' ? '' : ' Libère de la place ou ajoute un disque.'}`));
    }
    const data = info.ProgramDataFolder;
    if (data && Number.isFinite(data.FreeSpace)) {
      const state = data.FreeSpace < DATA_FULL_GB * GB ? 'bad' : data.FreeSpace < DATA_LOW_GB * GB ? 'warn' : 'ok';
      out.push(check('data-disk', 'Espace pour le serveur', state, `${gb(data.FreeSpace)} libres pour la base et les images du serveur.`));
    }
    return out;
  }

  function tasks(list) {
    if (!Array.isArray(list)) return check('tasks', 'Tâches planifiées', 'unknown', 'Impossible de lire les tâches.');
    const failed = list.filter((t) => t?.LastExecutionResult?.Status === 'Failed').map((t) => t.Name);
    if (failed.length) return check('tasks', 'Tâches planifiées', 'warn', `En échec la dernière fois : ${failed.join(', ')}.`, go('Voir les tâches', '#/admin/tasks'));
    return check('tasks', 'Tâches planifiées', 'ok', 'Les dernières tâches se sont bien passées.');
  }

  /** https (or this very machine) is needed to install Kino as an app and to keep films offline. */
  function secure(location) {
    const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
    if (location.protocol === 'https:' || local) return check('secure', 'Adresse sécurisée', 'ok', 'Kino peut s’installer comme une appli et garder des films hors connexion.');
    return check('secure', 'Adresse sécurisée', 'warn', 'Cette adresse n’est pas en https : installer Kino comme une appli et garder des films hors connexion ne marchent pas ici. Passe par l’adresse de l’accès à distance.');
  }

  /** The keys the switched-on features need. `data` is null when the keys service is not running. */
  function keys(data, { ratingsOn, requestsInstalled }) {
    const to = go('Régler les clés', '#/admin/keys');
    if (!data) return [check('keys', 'Clés des services', 'warn', 'Le service des clés n’est pas lancé : mets Kino à jour, puis relance-le (docker compose up -d).')];
    const has = Object.fromEntries(data.keys.map((k) => [k.id, Boolean(k.source)]));
    const out = [];
    if (ratingsOn && !has.omdb) out.push(check('key-omdb', 'Clé OMDb', 'warn', 'Manquante : les notes IMDb ne sont pas collectées.', to));
    if (requestsInstalled && !has.tmdb) out.push(check('key-tmdb', 'Clé TMDb', 'warn', 'Manquante : la recherche hors bibliothèque ne marche pas.', to));
    if ((ratingsOn || requestsInstalled) && !has.kino) out.push(check('key-kino', 'Clé du serveur Kino', 'warn', 'Manquante : les services de Kino ne lisent pas ta bibliothèque.', to));
    return out.length ? out : [check('keys', 'Clés des services', 'ok', 'Les clés nécessaires sont là.')];
  }

  function ratings(status, { ratingsOn }) {
    if (!ratingsOn) return check('ratings', 'Notes des critiques', 'off', 'Coupées dans Fonctionnalités.');
    if (!status) return check('ratings', 'Notes des critiques', 'warn', 'Aucune note collectée pour l’instant.', go('Voir les notes', '#/admin/ratings'));
    if (status.status === 'ok' || status.status === 'quota') return check('ratings', 'Notes des critiques', 'ok', status.status === 'quota' ? 'Quota du jour atteint, la collecte reprend demain.' : 'La collecte fonctionne.');
    return check('ratings', 'Notes des critiques', 'bad', status.message || 'La collecte est arrêtée.', go('Voir les notes', '#/admin/ratings'));
  }

  const APP_NAMES = { radarr: 'Radarr (films)', sonarr: 'Sonarr (séries)' };
  /** Radarr / Sonarr say what is wrong in English; the usual problems get a French sentence. */
  const KNOWN = [
    [/^DownloadClient/, 'ne joint pas qBittorrent, le programme qui télécharge.'],
    [/^Indexer/, 'ne trouve aucun site de recherche qui réponde : regarde Prowlarr.'],
    [/^RootFolder/, 'ne trouve pas son dossier de rangement.'],
    [/^AllowedHosts/, 'répond à n’importe quelle adresse : la mise à jour de Kino le limite aux siennes.'],
  ];
  /** Problems the next Kino update fixes (docker/compose.downloads.yaml): a link to « Mise à jour ». */
  const BY_UPDATE = /^AllowedHosts/;
  const capital = (t) => `${t.charAt(0).toUpperCase()}${t.slice(1)}`;

  function appCheck(id, issues) {
    const title = APP_NAMES[id];
    if (issues === null) return check(id, title, 'bad', 'Ne répond pas : il est arrêté ou pas encore démarré.');
    const real = (Array.isArray(issues) ? issues : []).filter((i) => i && (i.type === 'error' || i.type === 'warning'));
    if (!real.length) return check(id, title, 'ok', 'Fonctionne.');
    const texts = [...new Set(real.map((i) => KNOWN.find(([re]) => re.test(String(i.source || '')))?.[1] || `signale : ${i.message}`))];
    const byUpdate = real.some((i) => BY_UPDATE.test(String(i.source || '')));
    return check(id, title, real.some((i) => i.type === 'error') ? 'bad' : 'warn', texts.map(capital).join(' '), byUpdate ? go('Voir la mise à jour', '#/admin/update') : undefined);
  }

  const VPN = {
    connected: ['ok', 'Connecté : les téléchargements passent par le VPN.'],
    firewalled: ['ok', 'Connecté, mais il ne laisse personne te contacter : tu échanges avec moins de monde et tu envoies très peu (le ratio des sites privés en souffre).'],
    disconnected: ['bad', 'Pas de connexion : rien ne se télécharge. Vérifie la clé VPN dans le fichier .env.'],
  };

  function spaceCheck(details) {
    const low = Number.isFinite(details.minFreeGb) && details.freeGb < details.minFreeGb;
    const text = low
      ? `${gbFR.format(details.freeGb)} Go libres, sous ta limite de ${gbFR.format(details.minFreeGb)} Go : les nouveaux téléchargements attendent.`
      : `${gbFR.format(details.freeGb)} Go libres.`;
    return check('downloads-space', 'Place pour télécharger', low ? 'warn' : 'ok', text, low ? go('Régler la limite', '#/admin/requests') : undefined);
  }

  /** The downloads module: off when not installed; otherwise free space, Radarr, Sonarr and the VPN. */
  function downloads(health, details) {
    if (!health) return [check('downloads', 'Téléchargements', 'off', 'Module pas installé (facultatif).')];
    if (!details) return [check('downloads', 'Téléchargements', 'unknown', 'Le service des demandes ne donne pas le détail : mets Kino à jour.')];
    const out = Number.isFinite(details.freeGb) ? [spaceCheck(details)] : [];
    out.push(appCheck('radarr', details.apps?.radarr ?? null), appCheck('sonarr', details.apps?.sonarr ?? null));
    const [state, text] = VPN[details.vpn] || ['unknown', 'Impossible de savoir si le VPN est connecté (qBittorrent ne répond pas).'];
    out.push(check('vpn', 'VPN', state, text));
    return out;
  }

  /** Remote access: `reachable` is true, false, or null when it was not tried. */
  function remote(data, reachable) {
    if (!data?.remote?.set || !data.remote.name) return check('remote', 'Accès à distance', 'off', 'Pas réglé (facultatif).');
    const host = `${data.remote.name}.duckdns.org`;
    if (reachable) return check('remote', 'Accès à distance', 'ok', `Kino répond à https://${host}.`);
    return check('remote', 'Accès à distance', 'unknown', `https://${host} ne répond pas depuis ici. C’est souvent normal à la maison : essaie depuis ton téléphone, Wi-Fi coupé.`);
  }

  /** Kino's own version against the one published (update-check.js state). */
  function update(s) {
    const to = go('Voir la mise à jour', '#/admin/update');
    if (!s || s.kind === 'unknown') return check('update', 'Version de Kino', 'unknown', 'Impossible de joindre GitHub pour comparer les versions.');
    if (s.kind === 'behind') return check('update', 'Version de Kino', 'warn', `Une nouvelle version est publiée (${s.latest}).`, to);
    return check('update', 'Version de Kino', 'ok', `À jour (${s.installed}).`);
  }

  /**
   * The server's backups (GET /Backup: [{ DateCreated, … }]) and the automatic ones (services/backup, or null):
   * a failed automatic backup, none at all, or the newest older than a month, is worth a look.
   */
  function backup(list, now = Date.now(), auto = null) {
    const to = go('Faire une sauvegarde', '#/admin/backup');
    if (auto?.lastError) return check('backup', 'Sauvegarde', 'warn', `La sauvegarde automatique a échoué : ${auto.lastError}`, go('Voir la sauvegarde', '#/admin/backup'));
    if (!Array.isArray(list)) return check('backup', 'Sauvegarde', 'unknown', 'Le serveur ne dit pas s’il a des sauvegardes.');
    const times = list.map((b) => Date.parse(b?.DateCreated)).filter(Number.isFinite);
    if (!times.length) return check('backup', 'Sauvegarde', 'warn', 'Aucune sauvegarde pour l’instant : en cas de souci, comptes et réglages seraient perdus.', to);
    const newest = Math.max(...times);
    const days = Math.floor((now - newest) / DAY_MS);
    const when = dateFR.format(new Date(newest));
    if (days > BACKUP_OLD_DAYS) return check('backup', 'Sauvegarde', 'warn', `La dernière sauvegarde date du ${when} (il y a ${days} jours).`, to);
    return check('backup', 'Sauvegarde', 'ok', `Dernière sauvegarde le ${when}${auto?.settings?.enabled ? ', puis automatiquement' : ''}.`);
  }

  /** The line at the top of the page. */
  /**
   * The video conversions' files (services/cleanup, GET /cleanup: { bytes, streams, idleMinutes, lastSweep }, or
   * null when that service is not there): a lot of them is worth a look, they are removed on their own anyway.
   */
  function temporary(data) {
    const title = 'Fichiers de lecture';
    if (!data || !Number.isFinite(data.bytes)) {
      return check('temporary', title, 'unknown', 'Le service qui fait le ménage dans les fichiers de lecture ne répond pas.', go('Voir la mise à jour', '#/admin/update'));
    }
    const hours = Math.max(1, Math.round((data.idleMinutes || 120) / 60));
    const last = data.lastSweep && Number.isFinite(Date.parse(data.lastSweep.at))
      ? ` Dernier ménage : ${sizeText(data.lastSweep.bytes)} libérés le ${dateFR.format(new Date(data.lastSweep.at))}.` : '';
    if (!data.bytes) return check('temporary', title, 'ok', `Aucun fichier de lecture en ce moment.${last}`);
    const what = `${sizeText(data.bytes)} pour ${plural(data.streams || 1, 'lecture en cours ou récente', 'lectures en cours ou récentes')}`;
    if (data.bytes > TEMP_HIGH_GB * GB) {
      return check('temporary', title, 'warn', `${what} : c’est beaucoup. Tout est effacé ${hours} h après la fin de chaque lecture.${last}`);
    }
    return check('temporary', title, 'ok', `${what}, effacés au plus tard ${hours} h après.${last}`);
  }

  function summary(list) {
    const bad = list.filter((c) => c.state === 'bad').length;
    const warn = list.filter((c) => c.state === 'warn').length;
    if (bad) return { state: 'bad', text: `${plural(bad, 'problème', 'problèmes')} à régler${warn ? `, et ${plural(warn, 'point', 'points')} à regarder` : ''}.` };
    if (warn) return { state: 'warn', text: `Tout fonctionne, ${plural(warn, 'point', 'points')} à regarder.` };
    return { state: 'ok', text: 'Tout va bien.' };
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
