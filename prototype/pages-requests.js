// Kino prototype: the requests pages (docs/design/requests-contract.md).
//   #/decouvrir/<movie|tv>/<tmdbId>  a title outside the library, with « Demander le téléchargement »
//   #/wishlist                       « Souhaits » opens on « Catalogues »: the catalogue to browse (requests-discover.js)
//   #/wishlist/explorer/<platform>   one streaming platform's films and series (#/wishlist/explorer: the catalogue)
//   #/wishlist/demandes              « Mes demandes »: the user's requests and where each one stands
// The old « Se procurer » list becomes requests the first time Souhaits opens (KinoRequests.migrateWishes).
// API: window.KinoRequestsPage = { renderTitle(kind, tmdbId), renderList(tab, platform), viewOf, tabsHTML }.
(function () {
  'use strict';

  const S = window.KinoStore;
  const UI = window.KinoUI;
  const R = window.KinoRequests;
  const { esc } = window.KinoArt;
  const { t, n } = window.KinoI18n;

  const LIST_HASH = '#/wishlist/demandes';
  const CATALOGUE_HASH = '#/wishlist';
  const LIVE_MS = 30_000;   // the Souhaits page follows downloads under way
  const KIND_LABEL = { movie: t('Film'), tv: t('Série') };
  const dateLong = new Intl.DateTimeFormat(window.KinoI18n.locale, { day: 'numeric', month: 'long', year: 'numeric' });
  let migrated = '';   // the user whose old list was already brought in, this session
  let liveTimer = 0;

  /** While a request is approved or downloading, its state is read again every 30 seconds. */
  function followLive(items) {
    clearTimeout(liveTimer);
    if (!items.some((r) => r.status === 'approved' || r.status === 'downloading')) return;
    liveTimer = setTimeout(async () => {
      if (location.hash !== LIST_HASH) return;
      if (document.hidden) { followLive(items); return; }
      const section = document.querySelector('#main .req-section');
      const again = await R.list().catch(() => null);
      if (!again || location.hash !== LIST_HASH || !section) return;
      section.innerHTML = listHTML(again);
      followLive(again);
    }, LIVE_MS);
  }

  const say = (text) => { const el = document.getElementById('req-status'); if (el) el.textContent = text; };

  function seasonsLabel(request) {
    if (request.kind !== 'tv') return '';
    if (request.seasons === 'all') return request.airing ? t('Toute la série, et les prochains épisodes') : t('Toute la série');
    const list = request.seasons || [];
    return list.length === 1 ? t('Saison {number}', { number: list[0] }) : t('Saisons {list}', { list: list.join(', ') });
  }

  function statusHTML(request) {
    const st = R.statusOf(request);
    const progress = ['downloading', 'incomplete'].includes(request.status) && request.progress ? ` · ${Math.round(request.progress)} %` : '';
    const ready = request.ready || 0;
    const episodes = request.kind === 'tv' && request.total && request.status !== 'pending'
      ? n(ready, '{n} épisode sur {total}', '{n} épisodes sur {total}', { total: request.total }) : '';
    const detail = request.status === 'refused' && request.reason ? request.reason
      : request.problem ? t('Le téléchargement est bloqué pour l’instant : l’administrateur le voit.')
        : episodes || st.hint;
    return `<span class="req-badge req-badge--${esc(request.status)}">${esc(st.label)}${progress}</span>${detail ? ` <span class="small muted">${esc(detail)}</span>` : ''}`;
  }

  const posterHTML = (poster, title, cls) => (poster
    ? `<img class="${cls}" src="${esc(poster)}" alt="" loading="lazy" decoding="async">`
    : `<span class="${cls} req-poster-blank" aria-hidden="true">${esc(title.slice(0, 1).toUpperCase())}</span>`);

  /** The page when requests do not work here: the demo, or a server without the service or the TMDb key. */
  function unavailableHTML() {
    if (!S.isServer()) {
      return `<p class="muted">${t('Les demandes de téléchargement fonctionnent avec un serveur Kino.')}</p>
        <p><a class="btn" href="#/connect">${t('Connecter mon serveur Kino')}</a></p>`;
    }
    const isAdmin = Boolean(window.KinoServer.current()?.isAdmin);
    return `<p class="muted">${isAdmin
      ? t('Les demandes ne sont pas encore activées sur ce serveur. Ajoute la clé dans Administration › Clés et services et active le module de téléchargements.')
      : t('Les demandes ne sont pas encore activées sur ce serveur. Demande à l’administrateur de les activer.')}</p>`;
  }

  // ---------- Title page ----------

  /** The seasons to ask; those already asked (`asked`) are ticked and cannot be unticked here. */
  function seasonsFormHTML(details, asked = []) {
    if (details.kind !== 'tv' || !details.seasons.length) return '';
    const boxes = details.seasons.map((s) => `<label class="req-season"><input type="checkbox" name="season" value="${s.number}"${asked.includes(s.number) ? ' checked disabled' : ''}>
      <span>${esc(s.name || t('Saison {number}', { number: s.number }))}</span><span class="small muted">${s.episodes ? n(s.episodes, '{n} épisode', '{n} épisodes') : ''}${s.year ? ` · ${s.year}` : ''}</span></label>`).join('');
    return `<fieldset class="req-seasons">
      <legend>${t('Que veux-tu demander ?')}</legend>
      <label class="req-choice"><input type="radio" name="scope" value="all" checked>
        <span>${details.airing ? t('Toute la série, et les prochains épisodes quand ils sortent') : t('Toute la série')}</span></label>
      <label class="req-choice"><input type="radio" name="scope" value="some"><span>${t('Certaines saisons')}</span></label>
      <div class="req-season-list">${boxes}</div>
    </fieldset>`;
  }

  /** The form to ask for the title (again: an incomplete request, or more of a series already there). */
  function askFormHTML(details, label) {
    return `<form class="req-form">${seasonsFormHTML(details)}
      <button class="btn btn-primary" type="submit">${UI.ICONS.plus} ${esc(label)}</button>
      <p class="small muted">${t('L’administrateur valide chaque demande. Tu suis où elle en est dans {link}.', { link: `<a href="${LIST_HASH}">${t('Souhaits')}</a>` })}</p></form>`;
  }

  const ALL_THERE = `<p class="small muted req-all-there">${t('Tu as déjà tous les épisodes : la série est terminée.')}</p>`;
  let completeId = null;   // the TMDb id of a finished series the library has whole (completeSeries)

  function actionHTML(details, request, owned) {
    const underWay = request && ['pending', 'approved', 'downloading'].includes(request.status);
    if (owned) {
      const open = `<p><span class="req-badge req-badge--available">${t('Dans ta bibliothèque')}</span></p>
        <p><a class="btn btn-primary" href="#/film/${esc(owned.id)}">${UI.ICONS.play} ${t('Ouvrir')}</a></p>`;
      // A series already there can still be asked for more: a new season, episodes deleted or missing.
      if (details.kind !== 'tv') return open;
      if (underWay) return `${open}<p class="req-state">${statusHTML(request)}</p>`;
      return completeId === details.tmdbId ? open + ALL_THERE : `${open}${askFormHTML(details, t('Demander d’autres épisodes'))}`;
    }
    if (request?.status === 'incomplete') {
      return `<p class="req-state">${statusHTML(request)}</p>${askFormHTML(details, t('Redemander le téléchargement'))}`;
    }
    if (request && request.status !== 'refused') {
      const cancel = request.status === 'pending' ? `<button class="btn" type="button" data-req-cancel>${t('Annuler ma demande')}</button>` : '';
      const more = request.status === 'pending' && details.kind === 'tv' && request.seasons !== 'all'
        ? `<form class="req-form">${seasonsFormHTML(details, request.seasons || [])}<button class="btn" type="submit">${t('Ajouter à ma demande')}</button></form>` : '';
      return `<p class="req-state">${statusHTML(request)}</p>
        <p class="small muted">${t('Demandé le {date}', { date: esc(dateLong.format(new Date(request.createdAt))) })}${request.kind === 'tv' ? ` · ${esc(seasonsLabel(request))}` : ''}</p>
        <div class="actions">${cancel}</div>${more}`;
    }
    const again = request?.status === 'refused' ? `<p class="req-state">${statusHTML(request)}</p>` : '';
    return `${again}${askFormHTML(details, t('Demander le téléchargement'))}`;
  }

  function titleHTML(details, request) {
    const meta = [KIND_LABEL[details.kind], details.year ? `${details.year}${details.yearEnd ? `–${details.yearEnd}` : details.airing ? '–' : ''}` : '',
      details.kind === 'tv' && details.seasons.length ? n(details.seasons.length, '{n} saison', '{n} saisons') : '',
      details.kind === 'movie' && details.runtime ? S.duration(details.runtime) : '', details.genres.slice(0, 3).join(', ')].filter(Boolean);
    return `<div class="page req-page">
      <p><button class="btn btn-ghost" type="button" data-back>${t('← Retour')}</button></p>
      <div class="req-title">
        ${posterHTML(details.poster, details.title, 'req-title-poster')}
        <div class="req-title-main">
          <p class="eyebrow">${t('Hors de ta bibliothèque')}</p>
          <h1 class="display">${esc(details.title)}</h1>
          ${details.original ? `<p class="muted req-original">${esc(details.original)}</p>` : ''}
          <p class="small muted">${meta.map(esc).join(' · ')}</p>
          ${details.overview ? `<p class="req-overview">${esc(details.overview)}</p>` : ''}
          <div id="req-action">${actionHTML(details, request, R.inLibrary(details))}</div>
          <p class="small req-live" id="req-status" role="status"></p>
        </div>
      </div>
    </div>`;
  }

  /** The seasons asked (series.js seasonsAsked): those ticked, else 'all', or null when « Certaines saisons » has none. */
  function readSeasons(form, details) {
    if (details.kind !== 'tv') return null;
    if (!form.querySelector('[name="scope"]')) return 'all';
    const scope = form.querySelector('[name="scope"]:checked')?.value === 'some' ? 'some' : 'all';
    const picked = [...form.querySelectorAll('[name="season"]:checked:not(:disabled)')].map((b) => Number(b.value));
    return window.KinoSeries.seasonsAsked(scope, picked);
  }

  function bindTitle(details, hash) {
    const main = document.getElementById('main');
    const repaint = (focus) => {
      document.getElementById('req-action').innerHTML = actionHTML(details, R.mineFor(details.kind, details.tmdbId), R.inLibrary(details));
      document.querySelector(focus)?.focus({ preventScroll: true });
    };
    // The seasons are always listed: ticking one means « Certaines saisons »; « Toute la série » unticks them.
    main.addEventListener('change', (e) => {
      const form = e.target.form;
      if (!form) return;
      if (e.target.name === 'season' && e.target.checked) {
        const some = form.querySelector('[name="scope"][value="some"]');
        if (some) some.checked = true;
      } else if (e.target.name === 'scope' && e.target.value === 'all') {
        form.querySelectorAll('[name="season"]:checked:not(:disabled)').forEach((b) => { b.checked = false; });
      }
    });
    main.addEventListener('submit', async (e) => {
      e.preventDefault();
      const form = e.target;
      const seasons = readSeasons(form, details);
      if (details.kind === 'tv' && !seasons) { say(t('Coche au moins une saison.')); form.querySelector('[name="season"]')?.focus(); return; }
      const button = form.querySelector('[type="submit"]');
      button.disabled = true;
      try {
        const { created, again, request } = await R.ask(details.kind, details.tmdbId, seasons);
        if (location.hash !== hash) return;
        // An administrator's own request skips the queue: straight to the choice of source.
        if (window.KinoServer.current()?.isAdmin && request.status === 'pending') { S.go(`#/admin/requests/${encodeURIComponent(request.id)}`); return; }
        repaint('[data-req-cancel]');
        say(created ? t('C’est demandé : l’administrateur va valider « {title} ».', { title: details.title })
          : again ? t('« {title} » est redemandé : l’administrateur va choisir une source.', { title: details.title })
            : t('« {title} » était déjà demandé : ta demande y est ajoutée.', { title: details.title }));
      } catch (err) {
        button.disabled = false;
        say(t('La demande n’a pas pu être envoyée. {reason}', { reason: err.message }));
      }
    });
    main.addEventListener('click', async (e) => {
      if (e.target.closest('[data-back]')) { history.length > 1 ? history.back() : S.go('#/home'); return; }
      const cancel = e.target.closest('[data-req-cancel]');
      if (!cancel) return;
      const request = R.mineFor(details.kind, details.tmdbId);
      if (!request) return;
      cancel.disabled = true;
      try {
        await R.cancel(request.id);
        if (location.hash !== hash) return;
        repaint('.req-form [type="submit"]');
        say(t('Ta demande est annulée.'));
      } catch (err) {
        cancel.disabled = false;
        say(t('La demande n’a pas pu être annulée. {reason}', { reason: err.message }));
      }
    });
  }

  /**
   * A finished series the library already has whole (KinoSeries.hasAllEpisodes): « Demander d'autres épisodes »
   * would only ask for what is there, so the form gives way to « Tu as déjà tous les épisodes ». Checked after
   * the page is drawn; on any error the form stays.
   */
  async function completeSeries(details, hash) {
    const owned = details.kind === 'tv' ? R.inLibrary(details) : null;
    if (!owned || details.airing || !window.KinoSeries) return;
    try {
      const { episodes } = await window.KinoSeries.load(owned);
      if (location.hash !== hash || !window.KinoSeries.hasAllEpisodes(details, episodes)) return;
      completeId = details.tmdbId;
      const el = document.getElementById('req-action');
      if (el) el.innerHTML = actionHTML(details, R.mineFor(details.kind, details.tmdbId), owned);
    } catch { /* the form stays */ }
  }

  async function renderTitle(kind, id) {
    const hash = location.hash;
    UI.page('wishlist', `<div class="page"><p class="shelf-empty" role="status">${t('Chargement…')}</p></div>`);
    if (!(await R.available())) {
      if (location.hash === hash) UI.page('wishlist', `<div class="page"><h1 class="display">${t('Titre introuvable')}</h1>${unavailableHTML()}</div>`);
      return;
    }
    try {
      const [details] = await Promise.all([R.title(kind, Number(id)), R.list().catch(() => [])]);
      if (location.hash !== hash) return;
      completeId = null;   // checked again on each visit (an episode may have been deleted since)
      UI.page('wishlist', titleHTML(details, R.mineFor(details.kind, details.tmdbId)));
      S.setAmbient(null);
      bindTitle(details, hash);
      completeSeries(details, hash);
    } catch (err) {
      if (location.hash !== hash) return;
      UI.page('wishlist', `<div class="page"><h1 class="display">${t('Titre introuvable')}</h1>
        <p class="muted" role="alert">${esc(err.message)}</p><p><button class="btn" type="button" data-retry>${t('Réessayer')}</button></p></div>`);
      document.querySelector('[data-retry]').addEventListener('click', () => renderTitle(kind, id));
    }
  }

  // ---------- Souhaits ----------

  function itemHTML(request) {
    const owned = request.status !== 'refused' ? R.inLibrary(request) : null;
    const href = owned ? `#/film/${owned.id}` : `#/decouvrir/${request.kind}/${request.tmdbId}`;
    const action = request.status === 'pending'
      ? `<button class="btn btn-ghost" type="button" data-req-cancel="${esc(request.id)}" aria-label="${esc(t('Annuler la demande : {title}', { title: request.title }))}">${t('Annuler')}</button>`
      : owned
        ? `<a class="btn btn-primary" href="#/film/${esc(owned.id)}">${UI.ICONS.play} ${t('Ouvrir')}</a>`
        : '';
    return `<li class="req-item">
      <a class="req-item-cover" href="${esc(href)}" tabindex="-1" aria-hidden="true">${posterHTML(request.poster, request.title, 'req-item-poster')}</a>
      <div class="req-item-main">
        <a class="req-item-name" href="${esc(href)}">${esc(request.title)}</a>
        <p class="small muted">${[KIND_LABEL[request.kind], request.year, seasonsLabel(request)].filter(Boolean).map((x) => esc(String(x))).join(' · ')}</p>
        <p class="req-state">${statusHTML(request)}</p>
      </div>
      ${action}
    </li>`;
  }

  function listHTML(items) {
    if (!items.length) {
      return `<div class="req-empty"><p><strong>${t('Aucune demande pour l’instant.')}</strong></p>
        <p class="muted">${t('Cherche un titre, coche « Chercher aussi hors de ma bibliothèque », puis demande-le.')}</p></div>`;
    }
    return `<p class="small muted">${n(items.length, '{n} demande', '{n} demandes')}</p><ul class="req-list">${items.map(itemHTML).join('')}</ul>`;
  }

  /** Which view an address of Souhaits shows: the catalogue (one platform's page too) unless it asks for the requests. */
  function viewOf(tab, platform) {
    if (tab === 'demandes') return { view: 'requests', platform: '' };
    return { view: 'catalogue', platform: tab === 'explorer' && platform ? String(platform) : '' };
  }

  /** « Catalogues » | « Mes demandes », as links so Back and the remote move between them. */
  const tabsHTML = (explore) => `<nav class="req-tabs" aria-label="${t('Souhaits')}">
      <a class="req-tab" href="${CATALOGUE_HASH}"${explore ? ' aria-current="page"' : ''}>${t('Catalogues')}</a>
      <a class="req-tab" href="${LIST_HASH}"${explore ? '' : ' aria-current="page"'}>${t('Mes demandes')}<span class="nav-count nav-count--inline" data-tab-news hidden></span></a></nav>`;

  /** What arrived since the user last looked, shown on « Mes demandes » while the catalogue is open. */
  async function paintTabNews() {
    const count = (await R.news().catch(() => [])).length;
    const badge = document.querySelector('#main [data-tab-news]');
    if (!badge) return;
    badge.textContent = count > 99 ? '99+' : String(count);
    badge.hidden = !count;
  }

  const listPage = (body, explore = false) => `<div class="page">
    <header class="page-head"><div><h1 class="display">${t('Souhaits')}</h1>
      <p class="muted req-intro">${explore ? t('Ce qui sort et ce qui plaît en ce moment. Choisis un titre pour le demander.')
        : t('Les films et séries que tu as demandés. L’administrateur valide chaque demande ; tu vois ici où elle en est.')}</p></div>
      <button class="btn" type="button" data-action="search">${UI.ICONS.search} ${t('Chercher un titre')}</button></header>
    ${tabsHTML(explore)}
    <p class="small req-live" id="req-status" role="status"></p>
    <section class="${explore ? 'req-discover' : 'req-section'}" aria-label="${explore ? t('Catalogues') : t('Mes demandes')}">${body}</section>
  </div>`;

  /** The catalogue, or one platform's page (#/wishlist/explorer/<platform>). */
  async function renderExplore(platform) {
    clearTimeout(liveTimer);
    const hash = location.hash;
    UI.page('wishlist', listPage(`<p class="shelf-empty" role="status">${t('Chargement…')}</p>`, true));
    S.setAmbient(null);
    const root = document.querySelector('#main .req-discover');
    if (!(await R.available())) { if (location.hash === hash && document.contains(root)) root.innerHTML = unavailableHTML(); return; }
    if (location.hash !== hash || !document.contains(root)) return;
    if (platform) window.KinoRequestsDiscover.mountPlatform(root, decodeURIComponent(platform));
    else window.KinoRequestsDiscover.mount(root);
    paintTabNews();
  }

  /** Brings the old « Se procurer » list in once per user and session; says what happened. */
  async function migrateOnce() {
    const me = window.KinoServer.current().userId;
    if (migrated === me) return '';
    const out = await R.migrateWishes();
    migrated = me;
    if (!out) return '';
    const lost = out.notFound.length
      ? ` ${n(out.notFound.length, 'Introuvable sur TMDb : {list}.', 'Introuvables sur TMDb : {list}.', { list: out.notFound.join(', ') })}` : '';
    return `${n(out.created, 'Ta liste « Se procurer » est devenue des demandes ({n} nouvelle).', 'Ta liste « Se procurer » est devenue des demandes ({n} nouvelles).')}${lost}`;
  }

  async function renderList(tab, platform) {
    const { view, platform: shown } = viewOf(tab, platform);
    if (view === 'catalogue') return renderExplore(shown);
    return renderRequests();
  }

  async function renderRequests() {
    clearTimeout(liveTimer);
    UI.page('wishlist', listPage(`<p class="shelf-empty" role="status">${t('Chargement…')}</p>`));
    S.setAmbient(null);
    const section = () => document.querySelector('#main .req-section');
    if (!(await R.available())) { if (location.hash === LIST_HASH && section()) section().innerHTML = unavailableHTML(); return; }
    try {
      const note = await migrateOnce().catch((err) => t('Ta liste « Se procurer » n’a pas pu être reprise : {reason}', { reason: err.message }));
      const items = await R.list();
      if (location.hash !== LIST_HASH || !section()) return;
      section().innerHTML = listHTML(items);
      if (note) say(note);
      followLive(items);
      if ((await R.news().catch(() => [])).length) R.markNewsSeen().catch(() => {});   // the user is looking at them
    } catch (err) {
      if (location.hash !== LIST_HASH || !section()) return;
      section().innerHTML = `<div class="req-empty" role="alert"><p><strong>${t('Tes demandes n’ont pas pu être chargées.')}</strong></p>
        <p class="muted">${esc(err.message)}</p><p><button class="btn btn-primary" type="button" data-retry>${t('Réessayer')}</button></p></div>`;
      section().querySelector('[data-retry]').addEventListener('click', renderRequests);
      return;
    }
    section().addEventListener('click', async (e) => {
      const button = e.target.closest('[data-req-cancel]');
      if (!button) return;
      const name = button.closest('.req-item')?.querySelector('.req-item-name')?.textContent || t('La demande');
      button.disabled = true;
      try {
        await R.cancel(button.dataset.reqCancel);
        const items = await R.list();
        if (location.hash !== LIST_HASH) return;
        section().innerHTML = listHTML(items);
        say(t('« {name} » : demande annulée.', { name }));
        section().querySelector('.req-item-name, .req-empty')?.focus?.({ preventScroll: true });
      } catch (err) {
        button.disabled = false;
        say(t('« {name} » : la demande n’a pas pu être annulée. {reason}', { name, reason: err.message }));
      }
    });
  }

  window.KinoRequestsPage = { renderTitle, renderList, viewOf, tabsHTML };
})();
