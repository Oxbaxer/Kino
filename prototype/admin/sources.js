// Kino admin: section "sources" (Sources de téléchargement). The sites where Kino looks for what is requested
// (Prowlarr's indexers): which work, switch one off, try it, remove it, and add one from Prowlarr's
// catalogue by giving only what the site asks (a key, a login). Prowlarr shares them with Radarr and Sonarr.
// Talks to the requests service through window.KinoRequests.indexers (services/requests/indexers.mjs).
(function () {
  'use strict';

  const R = window.KinoRequests;
  const { t, n } = window.KinoI18n;
  const ICON = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/><path d="M8 11h6"/><path d="M11 8v6"/></svg>';
  const TITLE = t('Sources de téléchargement');
  const INTRO = t('Les sites où Kino cherche les films et séries demandés. Prowlarr les interroge et les partage tout seul avec Radarr et Sonarr.');
  const RESULTS_MAX = 25;
  const PRIVACY = {
    public: [t('Publique'), t('Ouverte à tous : rien à créer.')],
    semiPrivate: [t('Semi-privée'), t('Il faut un compte, gratuit, sur le site.')],
    private: [t('Privée'), t('Il faut y être invité, et y avoir un compte.')],
  };
  const dateFR = new Intl.DateTimeFormat(window.KinoI18n.locale, { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

  let state = null;   // { list, catalog, query, french, adding: form | null, typed: { field: value }, busy: boolean }

  const ui = () => window.KinoAdmin.ui;
  const privacyBadge = (p) => ui().badge((PRIVACY[p] || [t('Inconnue')])[0]);

  // ---------- My sources ----------

  function stateOf(s) {
    const u = ui();
    if (!s.enabled) return u.badge(t('Désactivée'));
    if (s.failing) {
      const since = Date.parse(s.failing.since);
      return `${u.badge(t('En panne'), 'bad')} <span class="small muted">${Number.isFinite(since) ? t('depuis le {date}', { date: u.esc(dateFR.format(new Date(since))) }) : ''}</span>`;
    }
    return u.badge(t('Active'), 'good');
  }

  function itemHTML(s) {
    const u = ui();
    return `<li class="req-adm-item" data-id="${u.esc(s.id)}">
      <div class="cat-head">
        <div>
          <h3 class="req-adm-title">${u.esc(s.name)} ${privacyBadge(s.privacy)}</h3>
          <p class="small">${stateOf(s)}</p>
          ${s.url ? `<p class="small muted">${u.esc(s.url)}</p>` : ''}
        </div>
        <div class="req-adm-actions">
          ${u.button({ label: t('Essayer'), action: 'test' })}
          ${u.button({ label: s.enabled ? t('Désactiver') : t('Activer'), action: s.enabled ? 'off' : 'on' })}
          ${u.button({ label: t('Retirer'), action: 'remove', variant: 'danger' })}
        </div>
      </div>
    </li>`;
  }

  function listCard() {
    const u = ui();
    const body = state.list.length
      ? `<ul class="req-adm-list">${state.list.map(itemHTML).join('')}</ul>`
      : u.empty({ title: t('Aucune source'), text: t('Sans source, Kino ne trouve rien à télécharger. Ajoutes-en une ci-dessous.') });
    return u.card({ title: t('Tes sources'), body });
  }

  // ---------- Adding one ----------

  function matches(c) {
    const q = state.query.trim().toLowerCase();
    if (state.french && !String(c.language).toLowerCase().startsWith('fr')) return false;
    return !q || c.name.toLowerCase().includes(q) || c.description.toLowerCase().includes(q);
  }

  function resultsHTML() {
    const u = ui();
    if (state.catalog === 'error') return `<p class="adm-hint">${t('Le catalogue de Prowlarr n’a pas pu être lu. Réessaie en rouvrant cette page.')}</p>`;
    if (!state.catalog) return u.loading(t('Chargement du catalogue de Prowlarr…'));
    const found = state.catalog.filter(matches);
    if (!found.length) return `<p class="adm-hint">${t('Aucun site ne correspond.')}</p>`;
    const rows = found.slice(0, RESULTS_MAX).map((c) => `<li class="req-adm-item src-result">
      <div class="cat-head">
        <div>
          <h3 class="req-adm-title">${u.esc(c.name)} ${privacyBadge(c.privacy)}</h3>
          <p class="small muted">${u.esc((PRIVACY[c.privacy] || ['', ''])[1])}</p>
        </div>
        ${c.added ? u.badge(t('Déjà ajoutée'), 'good') : `<button class="btn adm-btn" type="button" data-adm-action="pick" data-def="${u.esc(c.id)}"><span>${t('Ajouter')}</span></button>`}
      </div>
    </li>`).join('');
    const more = found.length > RESULTS_MAX ? `<p class="adm-hint">${n(found.length - RESULTS_MAX, '{n} autre : précise ta recherche.', '{n} autres : précise ta recherche.')}</p>` : '';
    return `<ul class="req-adm-list">${rows}</ul>${more}`;
  }

  function searchHTML() {
    const u = ui();
    return `<div class="src-search">
        <label class="adm-field">${t('Nom du site')} <input class="adm-input" type="search" data-src-query value="${u.esc(state.query)}" placeholder="YggTorrent, C411, Torrent9…" autocomplete="off"></label>
        <label class="cat-check"><input type="checkbox" data-src-french${state.french ? ' checked' : ''}> ${t('Seulement les sites en français')}</label>
      </div>
      <div data-src-results aria-live="polite">${resultsHTML()}</div>`;
  }

  function warningsHTML(f) {
    const u = ui();
    const notes = [
      f.cloudflare ? t('Ce site se protège parfois contre les robots : il peut refuser Prowlarr, même avec les bonnes informations.') : '',
      f.privacy !== 'public' ? t('Les informations ci-dessous restent sur ton serveur : seul Prowlarr s’en sert pour interroger le site.') : '',
    ].filter(Boolean);
    return notes.map((note) => `<p class="adm-hint">${u.esc(note)}</p>`).join('');
  }

  function formHTML(f) {
    const u = ui();
    if (f.captcha) {
      return `<p>${t('{name} demande de recopier une image pour se connecter : Kino ne sait pas le faire. Ajoute-le directement dans Prowlarr, sur ce PC : {link}.', { name: u.esc(f.name), link: '<a href="http://localhost:9696" target="_blank" rel="noopener">localhost:9696</a>' })}</p>
        <div class="req-adm-actions">${u.button({ label: t('Retour'), action: 'cancel' })}</div>`;
    }
    const help = f.help.map((h) => `<p class="adm-hint">${u.esc(h.text)}${h.link ? ` <a href="${u.esc(h.link)}" target="_blank" rel="noopener noreferrer">${t('Ouvrir la page du site')}</a>` : ''}</p>`).join('');
    const fields = f.fields.map((x) => u.field({ id: `src-${x.name}`, label: x.required ? x.label : t('{label} (facultatif)', { label: x.label }), type: x.type, required: x.required, value: state.typed[x.name] || '' })).join('');
    return `<form class="cat-form" data-src-form>
      <h3 class="req-adm-title">${u.esc(f.name)} ${privacyBadge(f.privacy)}</h3>
      ${warningsHTML(f)}${help}
      ${fields || `<p class="adm-hint">${t('Ce site ne demande rien : Prowlarr va l’essayer en l’ajoutant.')}</p>`}
      <div class="req-adm-actions">
        ${u.button({ label: state.busy ? t('Ajout en cours…') : t('Ajouter la source'), action: 'add', variant: 'primary' })}
        ${u.button({ label: t('Annuler'), action: 'cancel' })}
      </div>
    </form>`;
  }

  function addCard() {
    return ui().card({
      title: t('Ajouter une source'),
      intro: state.adding ? '' : t('Choisis un site dans le catalogue de Prowlarr. Prowlarr l’essaie avant de l’ajouter.'),
      body: state.adding ? formHTML(state.adding) : searchHTML(),
    });
  }

  function draw(view) {
    view.innerHTML = ui().header({ title: TITLE, intro: INTRO }) + listCard() + addCard();
  }

  // ---------- Actions ----------

  const nameOf = (id) => state.list.find((s) => String(s.id) === String(id))?.name || t('Cette source');

  async function refreshList() {
    state.list = await R.indexers.list();
  }

  async function run(view, work) {
    try {
      await work();
    } catch (err) {
      if (view.isConnected) ui().toast(err.message, 'bad');
    }
    if (view.isConnected) draw(view);
  }

  async function tryOne(view, id, button) {
    button.disabled = true;
    button.querySelector('span').textContent = t('Essai…');
    await run(view, async () => {
      try {
        await R.indexers.test(id);
        ui().toast(t('{name} répond.', { name: nameOf(id) }), 'good');
      } finally {
        await refreshList().catch(() => {});
      }
    });
  }

  async function setEnabled(view, id, enabled) {
    await run(view, async () => {
      await R.indexers.setEnabled(id, enabled);
      await refreshList();
      ui().toast(enabled ? t('{name} est de nouveau utilisée.', { name: nameOf(id) }) : t('{name} n’est plus utilisée pour l’instant.', { name: nameOf(id) }), 'neutral');
    });
  }

  async function removeOne(view, id) {
    const name = nameOf(id);
    const ok = await ui().confirm({
      title: t('Retirer {name} ?', { name }), danger: true, confirmLabel: t('Retirer la source'),
      text: t('Kino n’y cherchera plus rien, et Prowlarr l’enlève aussi de Radarr et Sonarr. Les téléchargements déjà faits restent. Pour la remettre, il faudra redonner ses informations.'),
    });
    if (!ok) return;
    await run(view, async () => {
      await R.indexers.remove(id);
      await refreshList();
      if (Array.isArray(state.catalog)) state.catalog = state.catalog.map((c) => ({ ...c, added: state.list.some((s) => s.definition === c.id) }));
      ui().toast(t('{name} est retirée.', { name }), 'neutral');
    });
  }

  async function pick(view, definition) {
    await run(view, async () => { state.adding = await R.indexers.form(definition); state.typed = {}; });
    view.querySelector('[data-src-form] input')?.focus();
  }

  async function add(view, form) {
    if (state.busy || !form.reportValidity()) return;
    const values = Object.fromEntries(state.adding.fields.map((x) => [x.name, form.querySelector(`#src-${CSS.escape(x.name)}`)?.value || '']));
    // Kept while the form is open, so a refusal does not make the person type a long key or cookie again.
    state.typed = values;
    state.busy = true;
    draw(view);
    const name = state.adding.name;
    await run(view, async () => {
      try {
        await R.indexers.add(state.adding.id, values);
        await refreshList();
        state.catalog = await R.indexers.catalog().catch(() => state.catalog);
        state.adding = null;
        state.typed = {};
        ui().toast(t('{name} est ajoutée : Prowlarr l’a essayée et la partage avec Radarr et Sonarr.', { name }), 'good');
      } finally {
        state.busy = false;
      }
    });
  }

  function onClick(view, e) {
    const btn = e.target.closest('[data-adm-action]');
    if (!btn) return;
    const action = btn.dataset.admAction;
    const id = btn.closest('.req-adm-item')?.dataset.id;
    if (action === 'test') return tryOne(view, id, btn);
    if (action === 'on' || action === 'off') return setEnabled(view, id, action === 'on');
    if (action === 'remove') return removeOne(view, id);
    if (action === 'pick') return pick(view, btn.dataset.def);
    if (action === 'add') return add(view, btn.closest('form'));
    if (action === 'cancel') { state.adding = null; state.typed = {}; return draw(view); }
  }

  function onInput(view, e) {
    if (e.target.matches('[data-src-query]')) state.query = e.target.value;
    else if (e.target.matches('[data-src-french]')) state.french = e.target.checked;
    else return;
    const results = view.querySelector('[data-src-results]');
    if (results) results.innerHTML = resultsHTML();
  }

  async function render(view, ctx) {
    const u = ctx.ui;
    view.innerHTML = u.loading(t('Chargement des sources…'));
    if (!(await R.available())) {
      if (ctx.isCurrent()) view.innerHTML = u.header({ title: TITLE, intro: INTRO }) + u.empty({ title: t('Les téléchargements ne sont pas activés'), text: t('Le service des demandes ne répond pas. Voir docker/README.md, « Requests and downloads ».') });
      return;
    }
    try {
      const list = await R.indexers.list();
      if (!ctx.isCurrent()) return;
      state = { list, catalog: null, query: '', french: true, adding: null, typed: {}, busy: false };
    } catch (err) {
      if (ctx.isCurrent()) view.innerHTML = u.error({ message: err.message, kind: 'requests' });
      return;
    }
    draw(view);
    view.addEventListener('click', (e) => onClick(view, e));
    view.addEventListener('input', (e) => onInput(view, e));
    view.addEventListener('submit', (e) => { e.preventDefault(); add(view, e.target); });
    const catalog = await R.indexers.catalog().catch(() => 'error');
    if (!ctx.isCurrent()) return;
    state.catalog = catalog;
    const results = view.querySelector('[data-src-results]');
    if (results) results.innerHTML = resultsHTML();
  }

  window.KinoAdmin.register({ id: 'sources', group: 'Gestion', label: t('Sources'), order: 17, icon: ICON, render });
})();
