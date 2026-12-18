// Kino admin: server settings, part 1.
// Sections "general" and "network", plus the small shared kit (window.KinoAdminSettings) used by
// settings-playback.js and settings-system.js. Load this file before those two.
(function () {
  'use strict';

  const { t } = window.KinoI18n;
  const DEVICE_KEY = 'kino-device';
  const PORT_MIN = 1;
  const PORT_MAX = 65535;
  const SLOW_MS_MIN = 100;
  const CONCURRENCY_MAX = 64;
  const MBIT = 1000000;
  const REMOTE_MBIT_MAX = 1000;
  // An address, subnet or host name, optionally excluded with a leading "!" (accepted by the server).
  // Only clearly malformed entries are refused: a lone or misplaced "!", quotes, angle brackets.
  const LIST_ENTRY = /^!?[^\s!<>"'`]+$/;
  const ICON = (d) => `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;

  // ---------- Shared kit ----------

  const handlersByView = new WeakMap();

  // Delegated clicks on [data-adm-action="name" | "name:arg"]. One listener per view, replaced on re-render.
  function bindActions(view, ctx, handlers) {
    const previous = handlersByView.get(view);
    if (previous) view.removeEventListener('click', previous);
    const listener = (event) => {
      const button = event.target.closest('[data-adm-action]');
      if (!button || !view.contains(button)) return;
      const raw = button.getAttribute('data-adm-action');
      const cut = raw.indexOf(':');
      const name = cut < 0 ? raw : raw.slice(0, cut);
      const handler = handlers[name];
      if (!handler) return;
      event.preventDefault();
      runBusy(button, ctx, () => handler(cut < 0 ? '' : raw.slice(cut + 1), button));
    };
    handlersByView.set(view, listener);
    view.addEventListener('click', listener);
  }

  async function runBusy(button, ctx, task) {
    if (button.disabled) return;
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    try {
      await task();
    } catch (err) {
      ctx.ui.toast(err?.message || t('Action impossible pour le moment.'), 'bad');
    } finally {
      button.disabled = false;
      button.removeAttribute('aria-busy');
    }
  }

  // The kit's "Réessayer" button (data-adm-action="retry") is handled by the admin shell.
  function showError(view, ctx, err) {
    view.innerHTML = ctx.ui.error(err);
    bindActions(view, ctx, {});
  }

  // Loads data, renders a form, and wires ui.saveBar with the read-before-write rule:
  // GET the full object again at save time, change only the fields this form owns, POST it whole.
  async function mountConfigForm(view, ctx, spec) {
    const { ui, api } = ctx;
    view.innerHTML = ui.loading(t('Chargement des réglages…'));
    let data;
    try {
      data = await spec.load(api);
    } catch (err) {
      if (ctx.isCurrent()) showError(view, ctx, err);
      return;
    }
    if (!ctx.isCurrent()) return;
    view.innerHTML = ui.header({ title: spec.title, intro: spec.intro })
      + `<form class="adm-form" novalidate>${spec.body(ui, data)}</form>`;
    const form = view.querySelector('form');
    bindActions(view, ctx, {});
    const sync = spec.enhance ? spec.enhance(form, data) : null;
    ui.saveBar(form, {
      onSave: async (values) => {
        const fresh = await api(spec.path);
        const next = spec.apply(fresh, values, data);
        if (spec.beforeSave && !(await spec.beforeSave(ui, fresh, next))) {
          throw new Error(t('Enregistrement annulé : rien n’a changé sur le serveur.'));
        }
        await api(spec.path, { method: 'POST', body: next });
        // A page may hold a setting kept elsewhere (Kino's own settings, in the server's branding).
        if (spec.alsoSave) await spec.alsoSave(api, values, data);
        if (spec.afterSave) spec.afterSave(ui, fresh, next);
      },
      // The kit restores the fields itself; re-sync anything derived from them.
      onReset: () => { if (typeof sync === 'function') sync(); },
    });
  }

  function advanced(innerHtml, summary = t('Options avancées')) {
    return `<details class="adm-advanced"><summary>${escText(summary)}</summary>${innerHtml}</details>`;
  }

  // Read-only values (server paths…): shown, never part of the form values.
  function readOnly(ui, rows) {
    const items = rows.map((row) => `<div class="adm-readonly">
        <dt>${ui.esc(row.label)}</dt>
        <dd><code>${ui.esc(row.value || t('Non défini'))}</code>${row.hint ? `<p class="adm-hint">${ui.esc(row.hint)}</p>` : ''}</dd>
      </div>`).join('');
    return `<dl class="adm-readonly-list">${items}</dl>`;
  }

  function note(ui, text, tone = 'warn') {
    return `<p class="adm-note adm-note-${tone}" role="note">${ui.esc(text)}</p>`;
  }

  function escText(value) {
    return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function listToText(list) {
    return Array.isArray(list) ? list.join(', ') : '';
  }

  function textToList(text, label) {
    const entries = String(text ?? '').split(/[\s,;]+/).map((s) => s.trim()).filter(Boolean);
    const bad = entries.find((entry) => !LIST_ENTRY.test(entry));
    if (bad) throw new Error(t('« {bad} » n\'est pas une adresse valable pour {label}.', { bad, label }));
    return entries;
  }

  function checkInteger(value, { label, min, max }) {
    const num = Number(value);
    if (!Number.isInteger(num) || num < min || num > max) {
      throw new Error(t('{label} : indique un nombre entier entre {min} et {max}.', { label, min, max }));
    }
    return num;
  }

  function formatDate(iso) {
    const date = iso ? new Date(iso) : null;
    if (!date || Number.isNaN(date.getTime()) || date.getFullYear() < 2000) return t('Inconnue');
    return date.toLocaleDateString(window.KinoI18n.locale, { day: 'numeric', month: 'long', year: 'numeric' });
  }

  function formatSince(iso) {
    const date = iso ? new Date(iso) : null;
    if (!date || Number.isNaN(date.getTime()) || date.getFullYear() < 2000) return t('Jamais');
    const minutes = Math.round((Date.now() - date.getTime()) / 60000);
    const rtf = new Intl.RelativeTimeFormat(window.KinoI18n.locale, { numeric: 'auto' });
    if (minutes < 60) return minutes < 2 ? t('À l’instant') : rtf.format(-minutes, 'minute');
    if (minutes < 60 * 24) return rtf.format(-Math.round(minutes / 60), 'hour');
    if (minutes < 60 * 24 * 30) return rtf.format(-Math.round(minutes / 1440), 'day');
    return formatDate(iso);
  }

  async function copyText(text) {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return;
    }
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    if (!ok) throw new Error(t('Copie impossible : sélectionne le texte et copie-le à la main.'));
  }

  function currentDeviceId() {
    try {
      const saved = JSON.parse(localStorage.getItem(DEVICE_KEY) || 'null');
      return typeof saved === 'string' ? saved : '';
    } catch {
      return '';
    }
  }

  window.KinoAdminSettings = Object.freeze({
    ICON, bindActions, showError, mountConfigForm, advanced, readOnly, note, listToText, textToList,
    checkInteger, formatDate, formatSince, copyText, currentDeviceId,
  });

  // ---------- Général ----------

  function displayName(code, type, fallback) {
    try {
      const name = new Intl.DisplayNames([window.KinoI18n.locale], { type }).of(code);
      if (name && name !== code) return name.charAt(0).toUpperCase() + name.slice(1);
    } catch { /* unknown code: keep the server's own name */ }
    return fallback || code;
  }

  function withCurrent(options, value) {
    if (!value || options.some((o) => o.value === value)) return options;
    return [{ value, label: value }, ...options];
  }

  function sortedOptions(list) {
    return list.filter((o) => o.value).sort((a, b) => a.label.localeCompare(b.label, window.KinoI18n.locale));
  }

  function languageOptions(cultures) {
    const seen = new Set();
    const options = cultures.map((c) => ({
      value: c.TwoLetterISOLanguageName,
      label: displayName(c.TwoLetterISOLanguageName, 'language', c.DisplayName),
    })).filter((o) => !seen.has(o.value) && seen.add(o.value));
    return sortedOptions(options);
  }

  function countryOptions(countries) {
    return sortedOptions(countries.map((c) => ({
      value: c.TwoLetterISORegionName,
      label: displayName(c.TwoLetterISORegionName, 'region', c.DisplayName),
    })));
  }

  async function loadGeneral(api) {
    const [config, uiCultures, cultures, countries, info] = await Promise.all([
      api('/System/Configuration'), api('/Localization/Options'), api('/Localization/Cultures'),
      api('/Localization/Countries'), api('/System/Info').catch(() => null),
    ]);
    return { config, uiCultures: uiCultures || [], cultures: cultures || [], countries: countries || [], info };
  }

  function generalIdentity(ui, { config, uiCultures, cultures, countries }) {
    const uiOptions = withCurrent(uiCultures.map((o) => ({ value: o.Value, label: o.Name })), config.UICulture);
    return ui.card({
      title: t('Identité et langues'),
      intro: t('Comment ton serveur se présente, et dans quelle langue il récupère les fiches de films.'),
      body: ui.field({ id: 'serverName', label: t('Nom du serveur'), hint: t('Le nom que voient les applications et les appareils de ta maison.'), type: 'text', value: config.ServerName || '', required: true, placeholder: 'Kino' })
        + ui.select({ id: 'uiCulture', label: t('Langue du serveur'), hint: t('Langue des messages envoyés par le serveur lui-même (notifications, noms par défaut).'), value: config.UICulture, options: uiOptions })
        + ui.select({ id: 'metadataLanguage', label: t('Langue des fiches de films'), hint: t('Langue préférée pour les résumés, titres et affiches téléchargés.'), value: config.PreferredMetadataLanguage, options: withCurrent(languageOptions(cultures), config.PreferredMetadataLanguage) })
        + ui.select({ id: 'metadataCountry', label: t('Pays des fiches'), hint: t('Sert aux classifications d’âge et aux dates de sortie de ce pays.'), value: config.MetadataCountryCode, options: withCurrent(countryOptions(countries), config.MetadataCountryCode) }),
    });
  }

  function generalRemote(ui, { config }) {
    const mbit = Math.round((config.RemoteClientBitrateLimit || 0) / MBIT);
    return ui.card({
      title: t('Lecture hors de la maison'),
      intro: t('Ce que le serveur envoie au plus à quelqu’un qui regarde depuis l’extérieur (adresse en .duckdns.org). Le film est converti en temps réel quand il dépasse. Chaque profil peut avoir sa propre limite (Utilisateurs), et chacun peut choisir une qualité plus basse dans le lecteur.'),
      body: ui.field({ id: 'remoteBitrate', label: t('Débit maximum hors de la maison (Mbit/s)'), hint: t('0 = pas de limite. 20 donne une très bonne image en 1080p ; ne dépasse pas le débit montant de ta box, partagé entre tous ceux qui regardent.'), type: 'number', value: mbit, min: 0, max: REMOTE_MBIT_MAX }),
    });
  }

  function generalAdvanced(ui, { config, info }) {
    const paths = readOnly(ui, [
      { label: t('Dossier du cache'), value: info?.CachePath || config.CachePath, hint: t('Vignettes et fichiers temporaires. Se change dans la configuration Docker, pas ici.') },
      { label: t('Dossier des métadonnées'), value: info?.InternalMetadataPath || config.MetadataPath, hint: t('Affiches et fiches téléchargées. Se change dans la configuration Docker, pas ici.') },
    ]);
    const fields = ui.toggle({ id: 'slowWarning', label: t('Signaler les réponses lentes'), hint: t('Note dans le journal les requêtes qui traînent : utile pour comprendre un serveur qui rame.'), checked: !!config.EnableSlowResponseWarning })
      + ui.field({ id: 'slowThreshold', label: t('Seuil de lenteur (millisecondes)'), hint: t('Au-delà de cette durée, une réponse est jugée lente. 500 est une bonne valeur.'), type: 'number', value: config.SlowResponseThresholdMs ?? 500, min: SLOW_MS_MIN, max: 60000 })
      + ui.field({ id: 'scanConcurrency', label: t('Analyses de bibliothèque en parallèle'), hint: t('0 = automatique. Plus haut va plus vite mais sollicite davantage le disque et le processeur.'), type: 'number', value: config.LibraryScanFanoutConcurrency ?? 0, min: 0, max: CONCURRENCY_MAX })
      + ui.field({ id: 'refreshConcurrency', label: t('Mises à jour de fiches en parallèle'), hint: t('0 = automatique. Nombre de films dont les fiches sont actualisées en même temps.'), type: 'number', value: config.LibraryMetadataRefreshConcurrency ?? 0, min: 0, max: CONCURRENCY_MAX });
    return ui.card({ title: t('Pour aller plus loin'), body: advanced(paths + fields) });
  }

  function applyGeneral(fresh, values) {
    const name = String(values.serverName ?? '').trim();
    if (!name) throw new Error(t('Donne un nom à ton serveur.'));
    return {
      ...fresh,
      ServerName: name,
      UICulture: values.uiCulture || fresh.UICulture,
      PreferredMetadataLanguage: values.metadataLanguage || fresh.PreferredMetadataLanguage,
      MetadataCountryCode: values.metadataCountry || fresh.MetadataCountryCode,
      EnableSlowResponseWarning: !!values.slowWarning,
      SlowResponseThresholdMs: checkInteger(values.slowThreshold, { label: t('Seuil de lenteur'), min: SLOW_MS_MIN, max: 60000 }),
      LibraryScanFanoutConcurrency: checkInteger(values.scanConcurrency, { label: t('Analyses en parallèle'), min: 0, max: CONCURRENCY_MAX }),
      LibraryMetadataRefreshConcurrency: checkInteger(values.refreshConcurrency, { label: t('Mises à jour en parallèle'), min: 0, max: CONCURRENCY_MAX }),
      RemoteClientBitrateLimit: checkInteger(values.remoteBitrate, { label: t('Débit hors de la maison'), min: 0, max: REMOTE_MBIT_MAX }) * MBIT,
    };
  }

  window.KinoAdmin.register({
    id: 'general',
    group: 'Serveur',
    label: t('Général'),
    order: 10,
    icon: ICON('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'),
    render: (view, ctx) => mountConfigForm(view, ctx, {
      path: '/System/Configuration',
      title: t('Général'),
      intro: t('Le nom de ton serveur et la langue dans laquelle il parle et décrit tes films.'),
      load: loadGeneral,
      body: (ui, data) => generalIdentity(ui, data) + generalRemote(ui, data) + generalAdvanced(ui, data),
      apply: applyGeneral,
    }),
  });

  // ---------- Réseau ----------

  function normalizeBaseUrl(value) {
    const raw = String(value ?? '').trim().replace(/\/+$/, '');
    if (!raw) return '';
    if (!/^\/?[\w\-./]+$/.test(raw)) throw new Error(t('Préfixe d’adresse : utilise seulement des lettres, chiffres, tirets et « / », par exemple /kino.'));
    return raw.startsWith('/') ? raw : `/${raw}`;
  }

  function networkPorts(ui, config) {
    const warning = note(ui, t('Changer un port demande de redémarrer le serveur. Avec Docker, modifie aussi la redirection de ports dans docker/compose.yaml (le nombre à droite des deux-points, par ex. "8096:8096"), puis relance « docker compose up -d ». Sinon, plus personne ne pourra se connecter.'));
    return ui.card({
      title: t('Adresses et ports'),
      intro: t('Par où les applications joignent le serveur. Ne change rien ici sans raison précise.'),
      body: warning
        + ui.field({ id: 'httpPort', label: t('Port HTTP local'), hint: t('Port d’écoute du serveur à l’intérieur du conteneur (8096 par défaut).'), type: 'number', value: config.InternalHttpPort ?? 8096, min: PORT_MIN, max: PORT_MAX, required: true })
        + ui.field({ id: 'httpsPort', label: t('Port HTTPS local'), hint: t('Port sécurisé, utilisé seulement si un certificat est configuré (8920 par défaut).'), type: 'number', value: config.InternalHttpsPort ?? 8920, min: PORT_MIN, max: PORT_MAX, required: true })
        + ui.field({ id: 'baseUrl', label: t('Préfixe d’adresse'), hint: t('Seulement si le serveur est derrière un proxy dans un sous-dossier, ex. /kino. Sinon, laisse vide.'), type: 'text', value: config.BaseUrl || '', placeholder: '/kino' }),
    });
  }

  function networkAccess(ui, config) {
    const lists = ui.field({ id: 'knownProxies', label: t('Proxys de confiance'), hint: t('Adresses de ton reverse proxy (Nginx, Traefik, Caddy…), séparées par des virgules.'), type: 'text', value: listToText(config.KnownProxies), placeholder: '172.18.0.1' })
      + ui.field({ id: 'lanNetworks', label: t('Réseaux de ta maison'), hint: t('Ex. 192.168.1.0/24. Vide = détection automatique. Ces appareils sont considérés comme locaux.'), type: 'text', value: listToText(config.LocalNetworkSubnets), placeholder: '192.168.1.0/24' });
    return ui.card({
      title: t('Accès'),
      intro: t('Qui a le droit de se connecter, depuis où.'),
      body: ui.toggle({ id: 'remoteAccess', label: t('Autoriser l’accès depuis Internet'), hint: t('Désactivé, seuls les appareils de ton réseau local peuvent se connecter.'), checked: !!config.EnableRemoteAccess })
        + advanced(lists),
    });
  }

  function applyNetwork(fresh, values) {
    const httpPort = checkInteger(values.httpPort, { label: t('Port HTTP'), min: PORT_MIN, max: PORT_MAX });
    const httpsPort = checkInteger(values.httpsPort, { label: t('Port HTTPS'), min: PORT_MIN, max: PORT_MAX });
    if (httpPort === httpsPort) throw new Error(t('Les ports HTTP et HTTPS doivent être différents.'));
    return {
      ...fresh,
      InternalHttpPort: httpPort,
      InternalHttpsPort: httpsPort,
      BaseUrl: normalizeBaseUrl(values.baseUrl),
      EnableRemoteAccess: !!values.remoteAccess,
      KnownProxies: textToList(values.knownProxies, t('les proxys de confiance')),
      LocalNetworkSubnets: textToList(values.lanNetworks, t('les réseaux de ta maison')),
    };
  }

  // Changes that can cut the administrator off: confirmed (danger) before anything is sent.
  function riskyNetworkChanges(before, after) {
    const changes = [];
    if (before.InternalHttpPort !== after.InternalHttpPort) changes.push(t('le port HTTP passe de {from} à {to}', { from: before.InternalHttpPort, to: after.InternalHttpPort }));
    if (before.InternalHttpsPort !== after.InternalHttpsPort) changes.push(t('le port HTTPS passe de {from} à {to}', { from: before.InternalHttpsPort, to: after.InternalHttpsPort }));
    if ((before.BaseUrl || '') !== (after.BaseUrl || '')) changes.push(t('le préfixe d’adresse devient « {prefix} »', { prefix: after.BaseUrl || t('(aucun)') }));
    if (before.EnableRemoteAccess && !after.EnableRemoteAccess) changes.push(t('l’accès depuis Internet est coupé'));
    return changes;
  }

  function confirmNetworkSave(ui, before, after) {
    const changes = riskyNetworkChanges(before, after);
    if (!changes.length) return true;
    return ui.confirm({
      title: t('Changer l’accès au serveur ?'),
      text: t('Attention : {changes}. L’adresse du serveur va changer et il faudra le redémarrer. Avec Docker, mets aussi à jour la redirection de ports dans docker/compose.yaml. Tu pourrais perdre l’accès à cette page (et les autres appareils aussi) tant que ce n’est pas fait.', { changes: changes.join(', ') }),
      confirmLabel: t('Enregistrer quand même'),
      danger: true,
    });
  }

  function afterNetworkSave(ui, before, after) {
    const portsChanged = before.InternalHttpPort !== after.InternalHttpPort || before.InternalHttpsPort !== after.InternalHttpsPort;
    const baseChanged = (before.BaseUrl || '') !== (after.BaseUrl || '');
    if (portsChanged || baseChanged) {
      ui.toast(t('Redémarre le serveur pour appliquer, et pense à mettre à jour la redirection de ports Docker.'), 'warn');
    }
  }

  window.KinoAdmin.register({
    id: 'network',
    group: 'Avancé',
    label: t('Réseau'),
    order: 10,
    icon: ICON('<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>'),
    render: (view, ctx) => mountConfigForm(view, ctx, {
      path: '/System/Configuration/network',
      title: t('Réseau'),
      intro: t('Ports, accès à distance et proxy. Des réglages sensibles : en cas de doute, ne touche à rien.'),
      load: (api) => api('/System/Configuration/network'),
      body: (ui, config) => networkPorts(ui, config) + networkAccess(ui, config),
      apply: applyNetwork,
      beforeSave: confirmNetworkSave,
      afterSave: afterNetworkSave,
    }),
  });
})();
