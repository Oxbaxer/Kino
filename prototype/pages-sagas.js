// Kino prototype: sagas = the server's collections (BoxSets): a list, and one page per saga.
(function () {
  'use strict';

  const S = window.KinoStore;
  const UI = window.KinoUI;
  const { esc } = window.KinoArt;
  const { t, n } = window.KinoI18n;

  const FETCH_BATCH = 8;   // collections whose members are fetched at the same time
  const STRIP_COVERS = 4;  // covers shown on a saga card

  let listCache = null;    // [{ id, name, overview, memberIds }], kept for the session

  const enc = encodeURIComponent;
  const userId = () => window.KinoServer.current().userId;
  const stillOn = (hash) => location.hash === hash || location.hash.startsWith(`${hash}?`);

  // ---------- Data ----------

  async function fetchMembers(collection) {
    const data = await window.KinoServer.api(`/Items?userId=${enc(userId())}&ParentId=${enc(collection.Id)}&Fields=Overview`);
    return (data.Items || []).map((item) => item.Id);
  }

  // The cache belongs to one user and one state of the library: a new sign-in or reload refreshes it.
  const cacheKey = () => `${userId()}:${S.films.length}`;

  async function loadList() {
    if (listCache && listCache.key === cacheKey()) return listCache.sagas;
    const data = await window.KinoServer.api(
      `/Items?userId=${enc(userId())}&IncludeItemTypes=BoxSet&Recursive=true&Fields=Overview,ChildCount&SortBy=SortName`,
    );
    const items = data.Items || [];
    const sagas = [];
    for (let i = 0; i < items.length; i += FETCH_BATCH) {
      const batch = items.slice(i, i + FETCH_BATCH);
      const ids = await Promise.all(batch.map(fetchMembers));
      batch.forEach((c, k) => sagas.push({ id: c.Id, name: c.Name, overview: c.Overview || '', memberIds: ids[k] }));
    }
    listCache = { key: cacheKey(), sagas };
    return sagas;
  }

  /** Members present in the library, in watch order (by year). */
  function membersOf(saga) {
    return saga.memberIds
      .map((id) => S.filmById[id])
      .filter(Boolean)
      .sort((a, b) => (a.year || 0) - (b.year || 0) || a.title.localeCompare(b.title, window.KinoI18n.locale));
  }

  const seen = (f) => Boolean(f.played);
  const seenCount = (films) => films.filter(seen).length;

  // ---------- Shared states ----------

  const head = (title) => `<header class="page-head"><div><h1 class="display">${esc(title)}</h1></div></header>`;

  function showLoading(title) {
    UI.page('sagas', `<div class="page">${head(title)}<p class="shelf-empty" role="status">${t('Chargement…')}</p></div>`);
  }

  function showError(title, retry) {
    UI.page('sagas', `<div class="page">${head(title)}<div class="saga-empty" role="alert">
      <p><strong>${t('Impossible de charger les sagas.')}</strong></p>
      <p class="muted">${t('Vérifie que le serveur est joignable, puis réessaie.')}</p>
      <p><button class="btn btn-primary" type="button" data-retry>${t('Réessayer')}</button></p></div></div>`);
    document.querySelector('#main [data-retry]')?.addEventListener('click', retry);
  }

  function emptyHTML(title) {
    return `<div class="page">${head(title)}<div class="saga-empty">
      <p><strong>${t('Aucune saga pour l\'instant.')}</strong></p>
      <p class="muted">${t('Les sagas viennent des collections de ton serveur. Active les collections automatiques dans l\'administration › Bibliothèques, ou regroupe des films en collection.')}</p></div></div>`;
  }

  // ---------- List ----------

  function cardHTML(saga, films) {
    const strip = films.slice(0, STRIP_COVERS).map((f) => `<span class="saga-cover">${UI.thumb(f)}</span>`).join('');
    const done = seenCount(films);
    return `<a class="saga-card" href="#/saga/${esc(saga.id)}">
      <span class="saga-strip" aria-hidden="true">${strip}</span>
      <span class="saga-name display">${esc(saga.name)}</span>
      <span class="meta">${n(films.length, '{n} film', '{n} films')} · ${t('{done} / {total} vus', { done, total: films.length })}</span>
    </a>`;
  }

  function listHTML(sagas) {
    const cards = sagas.map((s) => ({ s, films: membersOf(s) })).filter((x) => x.films.length);
    if (!cards.length) return emptyHTML(t('Sagas'));
    return `<div class="page">${head(t('Sagas'))}
      <p class="muted" style="margin:0 0 20px">${n(cards.length, '{n} saga dans ta collection', '{n} sagas dans ta collection')}</p>
      <div class="saga-grid">${cards.map((x) => cardHTML(x.s, x.films)).join('')}</div></div>`;
  }

  async function renderList() {
    if (!S.isServer()) { UI.page('sagas', emptyHTML(t('Sagas'))); return; }
    showLoading(t('Sagas'));
    try {
      const sagas = await loadList();
      if (stillOn('#/sagas')) UI.page('sagas', listHTML(sagas));
    } catch (err) {
      if (stillOn('#/sagas')) showError(t('Sagas'), renderList);
    }
  }

  // ---------- Saga page ----------

  function rowHTML(f, index) {
    const play = S.isServer() ? `<button class="btn" type="button" data-play="${esc(f.id)}" aria-label="${esc(t('Lecture : {title}', { title: f.title }))}">${UI.ICONS.play}${t('Lecture')}</button>` : '';
    return `<li class="saga-row${seen(f) ? ' is-seen' : ''}">
      <span class="saga-num" aria-hidden="true">${index + 1}</span>
      <a class="saga-row-cover" href="#/film/${esc(f.id)}" tabindex="-1" aria-hidden="true">${UI.thumb(f)}</a>
      <div class="saga-row-main">
        <a class="saga-row-title display" href="#/film/${esc(f.id)}">${esc(f.title)}</a>
        <span class="meta">${esc(S.years(f))}${seen(f) ? ` · <span class="saga-seen">✓ ${t('vu')}</span>` : ''}</span>
      </div>
      <div class="saga-row-actions">${play}</div>
    </li>`;
  }

  function continueHTML(films) {
    const next = films.find((f) => !seen(f));
    if (!next) return `<p class="saga-done muted">${t('Tu as vu toute la saga.')}</p>`;
    return `<p><a class="btn btn-primary" href="#/film/${esc(next.id)}">${UI.ICONS.play}${t('Continuer la saga')}<span class="saga-next"> · ${esc(next.title)}</span></a></p>`;
  }

  function sagaHTML(saga, films) {
    const done = seenCount(films);
    const pct = Math.round((done / films.length) * 100);
    return `<div class="page saga-page">
      <a class="back" href="#/sagas">${t('Sagas')}</a>
      <header class="saga-head">
        <h1 class="display saga-title">${esc(saga.name)}</h1>
        ${saga.overview ? `<p class="synopsis">${esc(saga.overview)}</p>` : ''}
        <p class="meta">${t('{done} / {total} vus', { done, total: films.length })}</p>
        <div class="saga-progress" role="progressbar" aria-label="${t('Progression dans la saga')}" aria-valuemin="0" aria-valuemax="${films.length}" aria-valuenow="${done}" aria-valuetext="${t('{done} sur {total} vus', { done, total: films.length })}"><span style="width:${pct}%"></span></div>
        ${continueHTML(films)}
      </header>
      <ol class="saga-list">${films.map(rowHTML).join('')}</ol>
    </div>`;
  }

  function bindPlay() {
    document.querySelectorAll('#main [data-play]').forEach((b) => b.addEventListener('click', () => {
      const film = S.filmById[b.dataset.play];
      if (film) UI.openPlayer(film, { sourceEl: b.closest('.saga-row')?.querySelector('.thumb') });
    }));
  }

  async function renderSaga(id) {
    if (!S.isServer()) { UI.page('sagas', emptyHTML(t('Sagas'))); return; }
    const hash = `#/saga/${id}`;
    showLoading(t('Saga'));
    try {
      const saga = (await loadList()).find((s) => s.id === id);
      if (!stillOn(hash)) return;
      const films = saga ? membersOf(saga) : [];
      if (!films.length) {
        UI.page('sagas', `<div class="page"><a class="back" href="#/sagas">${t('Sagas')}</a><div class="saga-empty"><p><strong>${t('Cette saga est introuvable ou vide.')}</strong></p></div></div>`);
        return;
      }
      S.setAmbient(films[0].color);
      UI.page('sagas', sagaHTML(saga, films));
      bindPlay();
    } catch (err) {
      if (stillOn(hash)) showError(t('Saga'), () => renderSaga(id));
    }
  }

  // A failed load must not be cached: loadList only stores a complete result.
  // loadList is also read by the map of links (pages-map.js) for « Même saga ».
  window.KinoSagasPage = { renderList, renderSaga, loadList };
})();
