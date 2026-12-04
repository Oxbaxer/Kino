// Kino admin: server settings, part 3. Sections "devices", "apikeys" and "plugins".
// Uses window.KinoAdminSettings from settings.js (load settings.js first).
(function () {
  'use strict';

  const KEY_PREVIEW = 6;
  const kit = () => window.KinoAdminSettings;

  function svg(d) {
    return `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  }

  // Shared loader: shows the loading state, fetches, guards navigation, shows errors with "Réessayer".
  async function loadInto(view, ctx, loader) {
    view.innerHTML = ctx.ui.loading('Chargement…');
    try {
      const data = await loader(ctx.api);
      return ctx.isCurrent() ? data : null;
    } catch (err) {
      if (ctx.isCurrent()) kit().showError(view, ctx, err);
      return null;
    }
  }

  // ---------- Appareils ----------

  function deviceRow(ui, device, mine) {
    const name = device.CustomName || device.Name || 'Appareil sans nom';
    const app = [device.AppName, device.AppVersion].filter(Boolean).join(' ');
    const action = mine
      ? ui.badge('Cet appareil', 'good')
      : ui.button({ label: 'Oublier cet appareil', action: `forget:${device.Id}`, variant: 'ghost' });
    return [`<strong>${ui.esc(name)}</strong>`, ui.esc(app || 'Inconnue'), ui.esc(device.LastUserName || '—'),
      ui.esc(kit().formatSince(device.DateLastActivity)), action];
  }

  async function forgetDevice(view, ctx, devices, id) {
    const device = devices.find((d) => d.Id === id);
    if (!device) return;
    const name = device.CustomName || device.Name || 'cet appareil';
    const ok = await ctx.ui.confirm({
      title: `Oublier « ${name} » ?`,
      text: 'L’appareil sera déconnecté tout de suite. Pour revenir, il faudra se reconnecter avec un nom d’utilisateur et un mot de passe.',
      confirmLabel: 'Oublier l’appareil',
      danger: true,
    });
    if (!ok) return;
    await ctx.api('/Devices', { method: 'DELETE', query: { id } });
    ctx.ui.toast(`« ${name} » a été oublié.`, 'good');
    if (ctx.isCurrent()) renderDevices(view, ctx);
  }

  async function renderDevices(view, ctx) {
    const { ui } = ctx;
    const result = await loadInto(view, ctx, (api) => api('/Devices'));
    if (!result) return;
    const devices = [...(result.Items || [])].sort((a, b) => String(b.DateLastActivity).localeCompare(String(a.DateLastActivity)));
    const mine = kit().currentDeviceId();
    view.innerHTML = ui.header({ title: 'Appareils', intro: 'Les téléphones, télés et navigateurs qui se sont connectés à ton serveur.' })
      + ui.table({
        columns: [{ label: 'Appareil' }, { label: 'Application' }, { label: 'Utilisateur' }, { label: 'Dernière activité' }, { label: 'Actions', className: 'adm-col-actions' }],
        rows: devices.map((d) => deviceRow(ui, d, d.Id === mine)),
        empty: 'Aucun appareil ne s’est encore connecté.',
      });
    kit().bindActions(view, ctx, { forget: (id) => forgetDevice(view, ctx, devices, id) });
  }

  window.KinoAdmin.register({
    id: 'devices',
    group: 'Avancé',
    label: 'Appareils',
    order: 20,
    icon: svg('<rect x="2" y="4" width="14" height="10" rx="1.5"/><path d="M6 18h6"/><rect x="17" y="8" width="5" height="12" rx="1"/>'),
    render: renderDevices,
  });

  // ---------- Clés d'API ----------

  function keyRow(ui, key, index) {
    const preview = `${String(key.AccessToken || '').slice(0, KEY_PREVIEW)}…`;
    return [
      `<strong>${ui.esc(key.AppName || 'Sans nom')}</strong>`,
      ui.esc(kit().formatDate(key.DateCreated)),
      `<code>${ui.esc(preview)}</code> ${ui.button({ label: 'Copier', action: `copy:${index}`, variant: 'ghost' })}`,
      ui.button({ label: 'Révoquer', action: `revoke:${index}`, variant: 'danger' }),
    ];
  }

  function newKeyCard(ui, created) {
    if (!created) return '';
    return ui.card({
      title: `Nouvelle clé pour « ${created.AppName} »`,
      intro: 'Copie-la maintenant et colle-la dans l’application : elle ne sera plus affichée en entier.',
      body: `<p><code class="adm-secret">${ui.esc(created.AccessToken)}</code></p>`,
      footer: ui.button({ label: 'Copier', action: 'copy-new', variant: 'primary' }),
    });
  }

  async function createKey(view, ctx, keys) {
    const name = await ctx.ui.prompt({ title: 'Nouvelle clé d’API', label: 'Nom de l’application qui l’utilisera', value: '', type: 'text' });
    const app = String(name ?? '').trim();
    if (!app) return;
    const before = new Set(keys.map((k) => k.AccessToken));
    await ctx.api('/Auth/Keys', { method: 'POST', query: { app } });
    const result = await ctx.api('/Auth/Keys');
    const created = (result?.Items || []).find((k) => !before.has(k.AccessToken) && k.AppName === app) || null;
    ctx.ui.toast(`Clé créée pour « ${app} ».`, 'good');
    if (ctx.isCurrent()) renderKeys(view, ctx, created);
  }

  async function revokeKey(view, ctx, key) {
    const ok = await ctx.ui.confirm({
      title: `Révoquer la clé de « ${key.AppName || 'Sans nom'} » ?`,
      text: 'Les applications qui l’utilisent perdront immédiatement l’accès au serveur. C’est définitif : il faudra créer une nouvelle clé.',
      confirmLabel: 'Révoquer la clé',
      danger: true,
    });
    if (!ok) return;
    await ctx.api(`/Auth/Keys/${encodeURIComponent(key.AccessToken)}`, { method: 'DELETE' });
    ctx.ui.toast('Clé révoquée.', 'good');
    if (ctx.isCurrent()) renderKeys(view, ctx, null);
  }

  async function copySecret(ctx, secret) {
    if (!secret) return;
    await kit().copyText(secret);
    ctx.ui.toast('Clé copiée dans le presse-papiers.', 'good');
  }

  async function renderKeys(view, ctx, created = null) {
    const { ui } = ctx;
    const result = await loadInto(view, ctx, (api) => api('/Auth/Keys'));
    if (!result) return;
    const keys = result.Items || [];
    view.innerHTML = ui.header({
      title: 'Clés d’API',
      intro: 'Des laissez-passer pour les applications externes (domotique, outils de gestion…). Une clé par application.',
      actions: ui.button({ label: 'Nouvelle clé', action: 'create', variant: 'primary' }),
    }) + newKeyCard(ui, created) + ui.table({
      columns: [{ label: 'Application' }, { label: 'Créée le' }, { label: 'Clé' }, { label: 'Actions', className: 'adm-col-actions' }],
      rows: keys.map((k, i) => keyRow(ui, k, i)),
      empty: 'Aucune clé pour l’instant. Crée-en une quand une application te la demande.',
    });
    kit().bindActions(view, ctx, {
      create: () => createKey(view, ctx, keys),
      copy: (i) => copySecret(ctx, keys[Number(i)]?.AccessToken),
      'copy-new': () => copySecret(ctx, created?.AccessToken),
      revoke: (i) => (keys[Number(i)] ? revokeKey(view, ctx, keys[Number(i)]) : null),
    });
  }

  window.KinoAdmin.register({
    id: 'apikeys',
    group: 'Avancé',
    label: 'Clés d’API',
    order: 30,
    icon: svg('<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M17 6l3 3M15 8l2 2"/>'),
    render: (view, ctx) => renderKeys(view, ctx, null),
  });

  // ---------- Extensions ----------

  const STATUS = {
    Active: ['Activée', 'good'], Disabled: ['Désactivée', 'neutral'], Restart: ['Redémarrage requis', 'warn'],
    Deleted: ['Supprimée au redémarrage', 'warn'], Malfunctioned: ['En panne', 'bad'], NotSupported: ['Incompatible', 'bad'],
    Superseded: ['Remplacée', 'neutral'], Superceded: ['Remplacée', 'neutral'],
  };

  function tabs(ui, current) {
    const link = (hash, label, active) => `<a class="adm-tab" href="${hash}"${active ? ' aria-current="page"' : ''}>${ui.esc(label)}</a>`;
    return `<nav class="adm-tabs" aria-label="Extensions">${link('#/admin/plugins', 'Installées', current !== 'catalog')}${link('#/admin/plugins/catalog', 'Catalogue', current === 'catalog')}</nav>`;
  }

  function restartBanner(ui) {
    return ui.card({
      title: 'Redémarrage nécessaire',
      intro: 'Des changements d’extensions attendent un redémarrage du serveur pour s’appliquer.',
      body: kit().note(ui, 'Redémarre le serveur depuis la vue d’ensemble quand personne ne regarde de film.'),
      footer: ui.button({ label: 'Aller à la vue d’ensemble', action: 'overview', variant: 'primary' }),
    });
  }

  function pluginActions(ui, plugin, index) {
    const buttons = [];
    if (plugin.Status === 'Active') buttons.push(ui.button({ label: 'Désactiver', action: `disable:${index}`, variant: 'ghost' }));
    if (plugin.Status === 'Disabled') buttons.push(ui.button({ label: 'Activer', action: `enable:${index}`, variant: 'ghost' }));
    if (plugin.CanUninstall && plugin.Status !== 'Deleted') buttons.push(ui.button({ label: 'Désinstaller', action: `uninstall:${index}`, variant: 'danger' }));
    return buttons.join(' ');
  }

  function pluginRow(ui, plugin, index) {
    const [label, tone] = STATUS[plugin.Status] || [plugin.Status || 'Inconnu', 'neutral'];
    const desc = plugin.Description ? `<p class="adm-hint">${ui.esc(plugin.Description)}</p>` : '';
    return [`<strong>${ui.esc(plugin.Name)}</strong>${desc}`, ui.esc(plugin.Version || '—'), ui.badge(label, tone), pluginActions(ui, plugin, index)];
  }

  async function togglePlugin(view, ctx, plugin, enable) {
    const verb = enable ? 'Enable' : 'Disable';
    await ctx.api(`/Plugins/${encodeURIComponent(plugin.Id)}/${encodeURIComponent(plugin.Version)}/${verb}`, { method: 'POST' });
    ctx.ui.toast(`« ${plugin.Name} » ${enable ? 'activée' : 'désactivée'}. Redémarre le serveur pour appliquer.`, 'good');
    if (ctx.isCurrent()) renderPlugins(view, ctx);
  }

  async function uninstallPlugin(view, ctx, plugin) {
    const ok = await ctx.ui.confirm({
      title: `Désinstaller « ${plugin.Name} » ?`,
      text: 'L’extension sera supprimée au prochain redémarrage du serveur, avec tous ses réglages. Tu pourras la réinstaller depuis le catalogue.',
      confirmLabel: 'Désinstaller',
      danger: true,
    });
    if (!ok) return;
    await ctx.api(`/Plugins/${encodeURIComponent(plugin.Id)}/${encodeURIComponent(plugin.Version)}`, { method: 'DELETE' });
    ctx.ui.toast(`« ${plugin.Name} » sera supprimée au prochain redémarrage.`, 'good');
    if (ctx.isCurrent()) renderPlugins(view, ctx);
  }

  async function renderInstalled(view, ctx) {
    const { ui } = ctx;
    const load = (api) => Promise.all([api('/Plugins'), api('/System/Info').catch(() => null)]);
    const data = await loadInto(view, ctx, load);
    if (!data) return;
    const plugins = [...(data[0] || [])].sort((a, b) => String(a.Name).localeCompare(String(b.Name), 'fr'));
    const pending = data[1]?.HasPendingRestart || plugins.some((p) => p.Status === 'Restart' || p.Status === 'Deleted');
    view.innerHTML = pluginsHeader(ui) + tabs(ui, '') + (pending ? restartBanner(ui) : '') + ui.table({
      columns: [{ label: 'Extension' }, { label: 'Version' }, { label: 'État' }, { label: 'Actions', className: 'adm-col-actions' }],
      rows: plugins.map((p, i) => pluginRow(ui, p, i)),
      empty: 'Aucune extension installée. Parcours le catalogue pour en ajouter.',
    });
    const at = (i) => plugins[Number(i)];
    kit().bindActions(view, ctx, {
      enable: (i) => at(i) && togglePlugin(view, ctx, at(i), true),
      disable: (i) => at(i) && togglePlugin(view, ctx, at(i), false),
      uninstall: (i) => at(i) && uninstallPlugin(view, ctx, at(i)),
      overview: () => ctx.go('#/admin'),
    });
  }

  function pluginsHeader(ui) {
    return ui.header({ title: 'Extensions', intro: 'Ajoute des fonctions au serveur : sous-titres, fiches de films, notifications…' });
  }

  // ---------- Catalogue ----------

  const normalizeId = (id) => String(id || '').replace(/-/g, '').toLowerCase();

  function compareVersions(a, b) {
    const pa = String(a).split('.').map(Number);
    const pb = String(b).split('.').map(Number);
    for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
      const diff = (pa[i] || 0) - (pb[i] || 0);
      if (diff) return diff;
    }
    return 0;
  }

  function latestVersion(pkg) {
    return [...(pkg.versions || [])].sort((a, b) => compareVersions(b.version, a.version))[0] || null;
  }

  function packageRow(ui, pkg, index, installed) {
    const latest = latestVersion(pkg);
    const about = pkg.overview || pkg.description;
    const action = installed.has(normalizeId(pkg.guid))
      ? ui.badge('Installée', 'good')
      : (latest ? ui.button({ label: 'Installer', action: `install:${index}`, variant: 'primary' }) : ui.badge('Indisponible', 'neutral'));
    return [`<strong>${ui.esc(pkg.name)}</strong>${about ? `<p class="adm-hint">${ui.esc(about)}</p>` : ''}`,
      ui.esc(latest?.version || '—'), action];
  }

  function groupByCategory(packages) {
    const groups = new Map();
    packages.forEach((pkg, index) => {
      const category = pkg.category || 'Autres';
      groups.set(category, [...(groups.get(category) || []), { pkg, index }]);
    });
    return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b, 'fr'));
  }

  async function installPackage(view, ctx, pkg) {
    const latest = latestVersion(pkg);
    if (!latest) return;
    const ok = await ctx.ui.confirm({
      title: `Installer « ${pkg.name} » ?`,
      text: `La version ${latest.version} sera téléchargée depuis le dépôt « ${latest.repositoryName || 'inconnu'} ». Les extensions sont écrites par des tiers ; il faudra redémarrer le serveur ensuite.`,
      confirmLabel: 'Installer',
    });
    if (!ok) return;
    const query = { assemblyGuid: pkg.guid, version: latest.version, repositoryUrl: latest.repositoryUrl };
    await ctx.api(`/Packages/Installed/${encodeURIComponent(pkg.name)}`, { method: 'POST', query });
    ctx.ui.toast(`Installation de « ${pkg.name} » lancée. Redémarre le serveur une fois terminée.`, 'good');
  }

  async function renderCatalog(view, ctx) {
    const { ui } = ctx;
    const load = (api) => Promise.all([api('/Packages'), api('/Plugins')]);
    const data = await loadInto(view, ctx, load);
    if (!data) return;
    const packages = (data[0] || []).filter((p) => p && p.name);
    const installed = new Set((data[1] || []).map((p) => normalizeId(p.Id)));
    const cards = groupByCategory(packages).map(([category, items]) => ui.card({
      title: category,
      body: ui.table({ columns: [{ label: 'Extension' }, { label: 'Version' }, { label: 'Actions', className: 'adm-col-actions' }], rows: items.map(({ pkg, index }) => packageRow(ui, pkg, index, installed)) }),
    })).join('');
    view.innerHTML = pluginsHeader(ui) + tabs(ui, 'catalog')
      + (cards || ui.empty({ title: 'Catalogue vide', text: 'Aucun dépôt d’extensions n’est configuré sur le serveur.' }));
    kit().bindActions(view, ctx, { install: (i) => packages[Number(i)] && installPackage(view, ctx, packages[Number(i)]) });
  }

  function renderPlugins(view, ctx) {
    return ctx.arg === 'catalog' ? renderCatalog(view, ctx) : renderInstalled(view, ctx);
  }

  window.KinoAdmin.register({
    id: 'plugins',
    group: 'Avancé',
    label: 'Extensions',
    order: 40,
    icon: svg('<path d="M9 3h6v4a2 2 0 1 0 4 0h2v6h-2a2 2 0 1 0 0 4h2v4H3V3h6z"/>'),
    render: renderPlugins,
  });
})();
