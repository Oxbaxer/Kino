// Kino: the first-time setup of a brand-new server, in Kino itself (no detour through the upstream wizard).
// app.js shows it when the server next to this page (kino-web, /server) says StartupWizardCompleted: false.
// Four screens: the main account; the films and series folders (found in /media, their kind guessed); the
// installation, step by step (each step can be run again); then « C'est prêt », with what to do next.
// Server calls (no session yet; the server allows them only until its setup is complete):
//   POST /Startup/Configuration, GET+POST /Startup/User, GET /Environment/DirectoryContents, GET+POST
//   /Library/VirtualFolders (admin/libraries.js createForCategory), POST /Startup/RemoteAccess, POST /Startup/Complete,
//   then the normal sign-in, and POST /Library/Refresh.
// The pure part (guessKind, libraryPlan, checkAccount) works without a page, for the tests.
// API: window.KinoSetup = { guessKind, libraryPlan, checkAccount, LIGHT_ENCODING, render }.
(function (root) {
  'use strict';

  const { t } = root.KinoI18n;
  const MEDIA = '/media';
  const KIND_LABELS = { movies: t('Films'), tvshows: t('Séries') };
  const MOVIES = /^(films?|movies?|cin[ée]ma)$/i;
  const SERIES = /^(s[ée]ries?|shows?|tv|tv ?shows?|t[ée]l[ée])$/i;
  const SKIP = /^(telechargements|téléchargements|downloads?|\..*|@eadir|#recycle|lost\+found)$/i;
  const PASSWORD_MIN = 4;
  // Video conversions: one minute ahead, one minute kept behind, so a viewer takes about 80 MB of disk
  // instead of a quarter of an hour of film (the server's own defaults).
  const LIGHT_ENCODING = Object.freeze({ EnableThrottling: true, ThrottleDelaySeconds: 60, EnableSegmentDeletion: true, SegmentKeepSeconds: 60 });

  /** The kind a folder name suggests: 'movies', 'tvshows', or '' (not added unless chosen). */
  function guessKind(name) {
    const n = String(name || '').trim();
    if (SKIP.test(n)) return '';
    if (MOVIES.test(n)) return 'movies';
    if (SERIES.test(n)) return 'tvshows';
    return '';
  }

  /** The libraries to create from the choices [{ path, name, kind }]: « Films » / « Séries » alone, else the folder's name. */
  function libraryPlan(choices) {
    const chosen = choices.filter((c) => KIND_LABELS[c.kind]);
    return chosen.map((c) => {
      const sameKind = chosen.filter((o) => o.kind === c.kind).length;
      return { name: sameKind === 1 ? KIND_LABELS[c.kind] : c.name, type: c.kind, path: c.path };
    });
  }

  /** The account's problem in plain words, or '' when it is fine. */
  function checkAccount({ name, password, again }) {
    if (!String(name || '').trim()) return t('Choisis un nom d’utilisateur (ton prénom, par exemple).');
    if (/[<>"'\\/]/.test(name)) return t('Le nom ne peut pas contenir < > " \' / ou \\.');
    if (String(password || '').length < PASSWORD_MIN) return t('Choisis un mot de passe d’au moins {min} caractères.', { min: PASSWORD_MIN });
    if (password !== again) return t('Les deux mots de passe ne sont pas pareils.');
    return '';
  }

  const pure = { guessKind, libraryPlan, checkAccount, LIGHT_ENCODING };
  if (typeof document === 'undefined') { root.KinoSetup = pure; return; }

  // ---------- The screens ----------

  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const state = { step: 'welcome', account: { name: '', password: '' }, folders: null, choices: [], done: [] };
  let base = '';
  let onDone = () => {};

  const call = (path, options) => window.KinoServer.requestAt(base, path, options);
  const withQuery = (path, query) => `${path}?${new URLSearchParams(query)}`;
  /** The api shape admin/libraries.js expects ({ method, query, body }), without a session. */
  const setupApi = (path, { method = 'GET', query, body } = {}) => call(query ? withQuery(path, query) : path, { method, body });

  function screen(title, body) {
    document.getElementById('app').innerHTML = `<main class="profiles connect setup" id="main" tabindex="-1">
      ${window.KinoUI.logo('big')}<h1 class="display">${esc(title)}</h1>${body}</main>`;
    const main = document.getElementById('main');
    (main.querySelector('[autofocus]') || main.querySelector('input, select, button') || main).focus();
    return main;
  }

  function welcome() {
    const main = screen(t('Bienvenue dans Kino'), `<div class="setup-body">
      <p>${t('Ton serveur est prêt à être installé. Trois petites étapes et ta vidéothèque s’ouvre :')}</p>
      <ol class="setup-steps"><li>${t('ton compte principal ;')}</li><li>${t('tes dossiers de films et de séries ;')}</li><li>${t('on installe, tu regardes.')}</li></ol>
      <button class="btn btn-primary" type="button" data-go="account" autofocus>${t('Commencer')}</button></div>`);
    main.querySelector('[data-go]').addEventListener('click', () => show('account'));
  }

  function account() {
    const a = state.account;
    const main = screen(t('Ton compte'), `<form class="connect-form setup-body" novalidate>
      <p class="muted">${t('C’est le compte principal : il peut tout régler. Note bien son nom et son mot de passe.')}</p>
      <label class="field"><span>${t('Nom d’utilisateur')}</span><input name="name" type="text" autocomplete="username" autocapitalize="off" spellcheck="false" value="${esc(a.name)}" autofocus></label>
      <label class="field"><span>${t('Mot de passe')}</span><input name="password" type="password" autocomplete="new-password"></label>
      <label class="field"><span>${t('Le même mot de passe, encore une fois')}</span><input name="again" type="password" autocomplete="new-password"></label>
      <p class="form-error" role="alert"></p>
      <button class="btn btn-primary" type="submit">${t('Continuer')}</button></form>`);
    const form = main.querySelector('form');
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const values = { name: form.name.value.trim(), password: form.password.value, again: form.again.value };
      const problem = checkAccount(values);
      if (problem) { form.querySelector('.form-error').textContent = problem; return; }
      state.account = { name: values.name, password: values.password };
      show('folders');
    });
  }

  async function loadFolders() {
    const list = await call(withQuery('/Environment/DirectoryContents', { path: MEDIA, includeDirectories: true, includeFiles: false }));
    return (Array.isArray(list) ? list : []).filter((f) => f && typeof f.Path === 'string' && !SKIP.test(f.Name || ''))
      .map((f) => ({ name: String(f.Name || f.Path), path: f.Path }));
  }

  function folderRow(f, i) {
    const kind = state.choices[i]?.kind ?? guessKind(f.name);
    const option = (value, label) => `<option value="${value}"${kind === value ? ' selected' : ''}>${label}</option>`;
    return `<li class="setup-folder"><label for="setup-kind-${i}"><strong>${esc(f.name)}</strong><span class="small muted">${esc(f.path)}</span></label>
      <select class="setup-kind" id="setup-kind-${i}" data-index="${i}">${option('movies', t('Des films'))}${option('tvshows', t('Des séries'))}${option('', t('Ne pas ajouter'))}</select></li>`;
  }

  async function folders() {
    screen(t('Tes films et séries'), `<p class="muted setup-body" role="status">${t('Kino regarde ce qu’il y a dans ta bibliothèque…')}</p>`);
    try {
      state.folders = await loadFolders();
    } catch (err) {
      return failed(err, 'folders');
    }
    if (!state.choices.length) state.choices = state.folders.map((f) => ({ ...f, kind: guessKind(f.name) }));
    const empty = !state.folders.length;
    const main = screen(t('Tes films et séries'), `<div class="setup-body">
      ${empty ? `<p>${t('Kino ne voit <strong>aucun dossier</strong> dans ta bibliothèque. Vérifie la ligne <code>KINO_MEDIA=</code> du fichier <code>.env</code> (étape 4.3 du guide), relance <code>docker compose up -d</code>, puis clique sur « Regarder à nouveau ».')}</p>
        <button class="btn" type="button" data-go="folders">${t('Regarder à nouveau')}</button>
        <p class="small muted">${t('Tu peux aussi continuer et ajouter tes films plus tard, dans Administration › Médiathèques.')}</p>`
    : `<p class="muted">${t('Dis à Kino ce que contient chaque dossier. Il a deviné d’après leur nom ; tout se change plus tard.')}</p>
        <ul class="setup-folders">${state.folders.map(folderRow).join('')}</ul>`}
      <button class="btn btn-primary" type="button" data-go="install">${empty ? t('Continuer sans films') : t('Installer')}</button>
      <button class="btn" type="button" data-go="account">${t('Retour')}</button></div>`);
    main.addEventListener('change', (e) => {
      const i = Number(e.target.dataset.index);
      if (Number.isInteger(i)) state.choices = state.choices.map((c, j) => (j === i ? { ...c, kind: e.target.value } : c));
    });
    main.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => show(b.dataset.go)));
    return undefined;
  }

  // ---------- Installation ----------

  /** Each step: a label and what it does. Steps already done (state.done) are skipped on a retry. */
  function installSteps() {
    const { name, password } = state.account;
    const libraries = libraryPlan(state.choices);
    return [
      ['language', t('La langue de ton serveur'), () => call('/Startup/Configuration', { method: 'POST', body: serverLanguage() })],
      ['account', t('Ton compte “{name}”', { name }), async () => {
        await call('/Startup/User');
        await call('/Startup/User', { method: 'POST', body: { Name: name, Password: password } });
      }],
      ...libraries.map((lib) => [`library:${lib.path}`, t('La bibliothèque “{name}”', { name: lib.name }), () => addLibrary(lib)]),
      ['remote', t('Les connexions depuis les autres écrans'), () => call('/Startup/RemoteAccess', { method: 'POST', body: { EnableRemoteAccess: true, EnableAutomaticPortMapping: false } })],
      ['complete', t('La fin de l’installation'), () => call('/Startup/Complete', { method: 'POST' })],
      ['signin', t('Ta connexion'), () => window.KinoServer.signIn(base, name, password)],
      ['space', t('Peu de place pour les fichiers de lecture'), lightConversions],
      ['scan', t('Le début de l’analyse de tes films'), () => window.KinoServer.api('/Library/Refresh', { method: 'POST' }).catch(() => null)],
    ];
  }

  /** The server's own language and where its film information comes from: the interface's language. */
  function serverLanguage() {
    return window.KinoI18n.lang === 'en'
      ? { UICulture: 'en-GB', MetadataCountryCode: 'GB', PreferredMetadataLanguage: 'en' }
      : { UICulture: 'fr-FR', MetadataCountryCode: 'FR', PreferredMetadataLanguage: 'fr' };
  }

  /** The conversion settings, changed on the server's own ones (the rest of them stays as it is). */
  async function lightConversions() {
    const current = await window.KinoServer.api('/System/Configuration/encoding');
    await window.KinoServer.api('/System/Configuration/encoding', { method: 'POST', body: { ...current, ...LIGHT_ENCODING } });
  }

  /** A library, unless one with that name is already there (a retry after a half-finished installation). */
  async function addLibrary(lib) {
    const existing = (await setupApi('/Library/VirtualFolders')) || [];
    if (existing.some((l) => l.Name === lib.name)) return;
    await window.KinoAdminLibraries.createForCategory({ api: setupApi }, lib);
  }

  function progressHTML(steps, running, error) {
    const mark = (id) => (state.done.includes(id) ? '✓' : id === running ? '…' : '·');
    const rows = steps.map(([id, label]) => `<li class="setup-progress-${state.done.includes(id) ? 'done' : id === running ? 'now' : 'todo'}"><span aria-hidden="true">${mark(id)}</span> ${esc(label)}</li>`).join('');
    return `<div class="setup-body"><ul class="setup-progress" aria-live="polite">${rows}</ul>
      ${error ? `<p class="form-error" role="alert">${esc(error)}</p><button class="btn btn-primary" type="button" data-go="install">${t('Réessayer')}</button>
        <button class="btn" type="button" data-go="folders">${t('Retour')}</button>` : ''}</div>`;
  }

  async function install() {
    const steps = installSteps();
    for (const [id, , run] of steps) {
      if (state.done.includes(id)) continue;
      screen(t('On installe'), progressHTML(steps, id, ''));
      try {
        await run();
        state.done = [...state.done, id];
      } catch (err) {
        const main = screen(t('On installe'), progressHTML(steps, id, t('{problem} Vérifie que le serveur tourne, puis réessaie.', { problem: err.message || t('Cette étape a échoué.') })));
        main.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => show(b.dataset.go)));
        return;
      }
    }
    show('ready');
  }

  function ready() {
    const next = [
      ['#/admin/users', t('Créer les comptes de la famille'), t('Un compte par personne : chacun garde ses films en cours et ses envies.')],
      ['#/admin/keys', t('Ajouter les clés des services'), t('Pour les notes IMDb et la recherche de films hors bibliothèque (facultatif).')],
      ['#/admin/features', t('Choisir ce que Kino propose'), t('Tout est allumé ; coupe ce dont tu n’as pas besoin.')],
      ['#/admin/health', t('Vérifier l’état du serveur'), t('Tout ce qui fait marcher Kino, vérifié d’un coup.')],
    ];
    const main = screen(t('C’est prêt !'), `<div class="setup-body">
      <p>${t('Kino analyse tes films <strong>en arrière-plan</strong> (affiches, résumés, acteurs) : ils apparaissent petit à petit. Pour une grosse collection, cela peut prendre une heure.')}</p>
      <button class="btn btn-primary" type="button" data-hash="#/home" autofocus>${t('Découvrir Kino')}</button>
      <h2 class="setup-next-title">${t('Ensuite, quand tu veux')}</h2>
      <ul class="setup-next">${next.map(([hash, label, hint]) => `<li><button class="btn" type="button" data-hash="${hash}">${esc(label)}</button><span class="small muted">${esc(hint)}</span></li>`).join('')}</ul>
      <p class="small muted">${t('Pour regarder depuis la télé ou le téléphone, ouvre la même adresse qu’ici sur l’autre écran (le guide l’explique à l’étape 7).')}</p></div>`);
    main.querySelectorAll('[data-hash]').forEach((b) => b.addEventListener('click', () => onDone(b.dataset.hash)));
  }

  function failed(err, retry) {
    const main = screen(t('Un souci'), `<div class="setup-body"><p class="form-error" role="alert">${esc(err?.message || t('Le serveur ne répond pas.'))}</p>
      <p class="muted">${t('Vérifie que le serveur tourne (Docker Desktop lancé), puis réessaie.')}</p>
      <button class="btn btn-primary" type="button" data-go="${esc(retry)}">${t('Réessayer')}</button></div>`);
    main.querySelector('[data-go]').addEventListener('click', () => show(retry));
  }

  const SCREENS = { welcome, account, folders, install, ready };
  function show(step) {
    state.step = step;
    SCREENS[step]();
  }

  /**
   * Shows the setup of the server at `serverUrl`. `done(hash)` is called once the owner is signed in,
   * with where they chose to go next.
   */
  function render({ serverUrl, done }) {
    base = serverUrl;
    onDone = done;
    show(state.step);
  }

  root.KinoSetup = { ...pure, render };
})(typeof window !== 'undefined' ? window : globalThis);
