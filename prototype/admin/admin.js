// Kino administration: shell, navigation, router entry and HTTP helper (window.KinoAdmin).
// Section files (overview.js, libraries.js, users.js, settings*.js) call KinoAdmin.register(...).
// Contract: docs/design/admin-contract.md. Needs admin-ui.js and admin-dialogs.js loaded before it.
(function () {
  'use strict';

  const ui = window.KinoAdminUI;
  const { t } = window.KinoI18n;
  const GROUPS = ['Serveur', 'Gestion', 'Lecture', 'Avancé'];   // identifiers used by the sections; shown through groupLabel
  const DEFAULT_SECTION = 'overview';
  const NARROW = '(max-width: 860px)';
  const sections = new Map();
  let navSeq = 0;              // bumped on every navigation: ctx.isCurrent() compares against it
  let focusNavOnRender = false;

  // ---------- Errors and HTTP ----------

  class ApiError extends Error {
    /** @param {string} message French, shown to the user  @param {number} status  @param {'network'|'auth'|'forbidden'|'server'} kind */
    constructor(message, status = 0, kind = 'server') {
      super(message);
      this.name = 'ApiError';
      this.status = status;
      this.kind = kind;
    }
  }

  function errorFor(status) {
    if (status === 401) return new ApiError(t('Ta session a expiré : reconnecte-toi au serveur.'), status, 'auth');
    if (status === 403) return new ApiError(t('Ton profil n’a pas les droits d’administration nécessaires pour cette action.'), status, 'forbidden');
    if (status === 404) return new ApiError(t('Le serveur ne trouve pas cet élément : il a peut-être été supprimé entre-temps.'), status, 'server');
    if (status === 400) return new ApiError(t('Le serveur a refusé ces valeurs. Vérifie ce que tu as saisi.'), status, 'server');
    if (status === 503) return new ApiError(t('Le serveur est momentanément indisponible (il redémarre peut-être). Réessaie dans un instant.'), status, 'server');
    return new ApiError(t('Le serveur a rencontré une erreur ({status}). Réessaie dans un instant.', { status }), status, 'server');
  }

  /** "?a=1&b=x" from { a: 1, b: 'x' }; null / undefined are skipped, arrays repeat the key. */
  function queryString(query, path) {
    if (!query) return '';
    const params = new URLSearchParams();
    Object.entries(query).forEach(([key, value]) => {
      if (value === undefined || value === null) return;
      (Array.isArray(value) ? value : [value]).forEach((v) => params.append(key, String(v)));
    });
    const qs = params.toString();
    return qs ? `${path.includes('?') ? '&' : '?'}${qs}` : '';
  }

  /** JSON → parsed value, empty → null, anything else (text/plain logs…) → the text itself. */
  async function parseBody(res) {
    if (res.status === 204) return null;
    const text = await res.text();
    if (!text) return null;
    if (!/json/i.test(res.headers.get('content-type') || '')) return text;
    try { return JSON.parse(text); } catch {
      throw new ApiError(t('Le serveur a envoyé une réponse illisible.'), res.status, 'server');
    }
  }

  /** HTTP call to the signed-in server with the session's auth header. Throws ApiError. */
  async function api(path, { method = 'GET', body, query } = {}) {
    const server = window.KinoServer;
    const session = server?.current();
    if (!session) throw new ApiError(t('Tu n’es connecté à aucun serveur : reconnecte-toi.'), 0, 'auth');
    const headers = { Authorization: server.authorization(), Accept: 'application/json, text/plain;q=0.9, */*;q=0.5' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    let res;
    try {
      res = await fetch(`${session.url}${path}${queryString(query, path)}`, {
        method, headers, body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw new ApiError(t('Impossible de joindre le serveur. Vérifie qu’il est bien démarré et que ta connexion fonctionne.'), 0, 'network');
    }
    if (!res.ok) throw errorFor(res.status);
    return parseBody(res);
  }

  // ---------- Registry ----------

  /** Adds a section to the administration. See the contract for the fields. */
  function register(def) {
    if (!def || typeof def.id !== 'string' || !/^[\w-]+$/.test(def.id) || typeof def.render !== 'function') {
      throw new TypeError('KinoAdmin.register: id (letters, digits, - or _) and render() are required.');
    }
    sections.set(def.id, {
      ...def,
      group: GROUPS.includes(def.group) ? def.group : 'Avancé',
      label: def.label || def.id,
      order: Number(def.order) || 0,
    });
  }

  function ordered() {
    return [...sections.values()].sort((a, b) => GROUPS.indexOf(a.group) - GROUPS.indexOf(b.group) || a.order - b.order);
  }

  // ---------- Shell ----------

  /** The name of a group in the language of the interface (the group itself stays its French identifier). */
  function groupLabel(group) {
    const names = { Serveur: t('Serveur'), Gestion: t('Gestion'), Lecture: t('Lecture|réglages'), 'Avancé': t('Avancé') };
    return names[group] || group;
  }

  function navHTML(list, activeId) {
    const groups = GROUPS.map((g, i) => [g, i, list.filter((s) => s.group === g)]).filter(([, , items]) => items.length);
    const link = (s) => `<li><a class="adm-nav-link" href="#/admin/${encodeURIComponent(s.id)}"${s.id === activeId ? ' aria-current="page"' : ''}>
        <span class="adm-nav-icon" aria-hidden="true">${s.icon || ''}</span><span class="adm-nav-label">${ui.esc(s.label)}</span></a></li>`;
    return `<nav class="adm-nav" aria-label="${ui.esc(t('Sections de l’administration'))}">${groups.map(([g, i, items]) => `<div class="adm-nav-group">
        <p class="adm-nav-heading" id="adm-nav-g${i}">${ui.esc(groupLabel(g))}</p>
        <ul class="adm-nav-list" aria-labelledby="adm-nav-g${i}">${items.map(link).join('')}</ul>
      </div>`).join('')}</nav>`;
  }

  function shellHTML(list, active) {
    const serverName = window.KinoServer?.current()?.serverName || '';
    return `<div class="page adm">
      <header class="page-head adm-page-head">
        <div>${serverName ? `<p class="eyebrow adm-server-name">${ui.esc(serverName)}</p>` : ''}<h1 class="display">${ui.esc(t('Administration'))}</h1></div>
      </header>
      <div class="adm-layout">
        ${navHTML(list, active?.id || '')}
        <div class="adm-view" id="adm-view" tabindex="-1" aria-label="${ui.esc(active?.label || t('Administration'))}"></div>
      </div>
    </div>`;
  }

  function missingSectionHTML(count) {
    return count
      ? ui.empty({ title: t('Section introuvable'), text: t('Cette page de l’administration n’existe pas, ou plus. Choisis une section dans la liste.') })
      : ui.empty({ title: t('Aucune section disponible'), text: t('Les pages de l’administration ne sont pas chargées. Recharge la page.') });
  }

  /** Arrow keys (keyboard and TV remote) move between the nav links; Home / End jump to the ends. */
  function onNavKey(e, nav, view) {
    const links = [...nav.querySelectorAll('.adm-nav-link')];
    const i = links.indexOf(document.activeElement);
    if (i < 0) return;
    const narrow = matchMedia(NARROW).matches;
    const prev = narrow ? 'ArrowLeft' : 'ArrowUp';
    const next = narrow ? 'ArrowRight' : 'ArrowDown';
    const moves = { [prev]: Math.max(i - 1, 0), [next]: Math.min(i + 1, links.length - 1), Home: 0, End: links.length - 1 };
    if (e.key in moves) { e.preventDefault(); links[moves[e.key]].focus(); return; }
    // Wide layout: → enters the section, like moving from a TV menu to its content.
    if (!narrow && e.key === 'ArrowRight') {
      e.preventDefault();
      (view.querySelector('a[href], button:not(:disabled), input, select, textarea, [tabindex="0"]') || view).focus();
    }
  }

  function bindShell(sectionId, arg) {
    const nav = document.querySelector('.adm-nav');
    const view = document.getElementById('adm-view');
    nav.addEventListener('keydown', (e) => onNavKey(e, nav, view));
    nav.addEventListener('click', (e) => { if (e.target.closest('.adm-nav-link')) focusNavOnRender = true; });
    // The kit's error block offers "Réessayer" (data-adm-action="retry", inside .adm-error): redraw the section.
    // Every other data-adm-action belongs to the sections and is left alone.
    view.addEventListener('click', (e) => {
      const retry = e.target.closest('.adm-error [data-adm-action="retry"]');
      if (!retry || !view.contains(retry)) return;
      render(sectionId, arg).then(() => document.getElementById('adm-view')?.focus({ preventScroll: true }));
    });
    const current = nav.querySelector('[aria-current="page"]');
    if (current && matchMedia(NARROW).matches) current.scrollIntoView({ block: 'nearest', inline: 'center' });
    if (current && focusNavOnRender) setTimeout(() => { if (current.isConnected) current.focus({ preventScroll: true }); }, 0);
    focusNavOnRender = false;
    // The menu is drawn anew: the number of pending requests beside « Demandes » (requests.js).
    window.KinoRequests?.paintAdminBadge?.().catch(() => {});
    return view;
  }

  /**
   * Draws the administration for #/admin/<sectionId>/<arg> inside the normal page chrome.
   * '' opens the overview (or the first section). Called by app.js for administrators only.
   */
  async function render(sectionId = '', arg = '') {
    const seq = ++navSeq;
    if (ui.closeDialogs) ui.closeDialogs();
    const list = ordered();
    const id = sectionId || (sections.has(DEFAULT_SECTION) ? DEFAULT_SECTION : list[0]?.id);
    const section = sections.get(id);
    window.KinoUI.page('admin', shellHTML(list, section));
    window.KinoStore.setAmbient(null);
    const view = bindShell(sectionId, arg);
    if (!section) { view.innerHTML = missingSectionHTML(list.length); return; }
    const ctx = {
      arg: arg || '',
      api,
      ui,
      go: (hash) => window.KinoStore.go(hash),
      isCurrent: () => seq === navSeq && view.isConnected,
    };
    view.innerHTML = ui.loading();
    try {
      await section.render(view, ctx);
    } catch (err) {
      if (ctx.isCurrent()) view.innerHTML = ui.error(err);
    }
  }

  // Leaving the page (or moving to another section) invalidates pending work and closes dialogs.
  window.addEventListener('hashchange', () => {
    navSeq += 1;
    if (ui.closeDialogs) ui.closeDialogs();
  });

  window.KinoAdmin = { register, api, ApiError, ui, render };
})();
