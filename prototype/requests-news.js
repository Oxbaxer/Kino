// Kino prototype: the « Nouveau » banner at the top of the home page. It lists what arrived for the
// user since they last looked: requested titles now in the library, new episodes of their series.
// A title the library does not hold yet (it was loaded before the download ended) makes the library
// load again, once. « Masquer » tells the requests service the user has seen them.
// API: window.KinoRequestsNews = { mount(main) }.
(function () {
  'use strict';

  const S = window.KinoStore;
  const R = window.KinoRequests;
  const { esc } = window.KinoArt;
  const { t, n } = window.KinoI18n;
  const RETRY_MS = 45_000;      // the server adds a title about a minute after the download ends
  const TRIES = 4;
  const tries = new Map();      // request id → times the library was loaded again for it
  let reloading = null;
  let retryTimer = 0;

  function line(item) {
    if (item.type === 'episodes') return n(item.count, '{n} nouvel épisode', '{n} nouveaux épisodes');
    return item.kind === 'tv' ? t('La série est arrivée') : t('Le film est arrivé');
  }

  function itemHTML(item) {
    const owned = R.inLibrary(item);
    const href = owned ? `#/film/${owned.id}` : '#/wishlist/demandes';
    const poster = item.poster ? `<img src="${esc(item.poster)}" alt="" loading="lazy" decoding="async">`
      : `<span class="req-poster-blank" aria-hidden="true">${esc(String(item.title || '?').slice(0, 1))}</span>`;
    return `<li><a class="req-news-item" href="${esc(href)}">
      <span class="req-news-poster">${poster}</span>
      <span class="req-news-text"><strong>${esc(item.title)}</strong>
        <span class="small muted">${esc(owned ? line(item) : t('Arrive dans ta bibliothèque d’un instant à l’autre'))}</span></span>
    </a></li>`;
  }

  function bannerHTML(items) {
    return `<section class="req-news page-pad" aria-labelledby="req-news-t">
      <div class="req-news-head">
        <h2 class="eyebrow" id="req-news-t">${t('Nouveau')}</h2>
        <button class="btn btn-ghost" type="button" data-news-hide>${t('Masquer')}</button>
      </div>
      <ul class="req-news-list">${items.map(itemHTML).join('')}</ul>
    </section>`;
  }

  /**
   * The library again for the new titles it lacks, then the home page drawn again; tried again every
   * 45 seconds while the home page is open, four times at most per title.
   */
  function reloadFor(items) {
    const missing = items.filter((i) => !R.inLibrary(i) && (tries.get(i.id) || 0) < TRIES);
    if (!missing.length || reloading) return;
    missing.forEach((i) => tries.set(i.id, (tries.get(i.id) || 0) + 1));
    const first = missing.some((i) => tries.get(i.id) === 1);
    clearTimeout(retryTimer);
    retryTimer = setTimeout(() => {
      reloading = window.KinoServer.loadLibrary()
        .then((library) => { S.setLibrary(library); window.KinoPages.refreshHome(); })
        .catch(() => {})
        .finally(() => { reloading = null; });
    }, first ? 0 : RETRY_MS);
  }

  /** Puts the banner at the top of the home page when something arrived. */
  async function mount(main) {
    const items = await R.news().catch(() => []);
    if (!items.length || !document.contains(main) || location.hash !== '#/home' || main.querySelector('.req-news')) return;
    main.insertAdjacentHTML('afterbegin', bannerHTML(items));
    main.querySelector('[data-news-hide]').addEventListener('click', async (e) => {
      e.currentTarget.disabled = true;
      await R.markNewsSeen().catch(() => {});
      main.querySelector('.req-news')?.remove();
    });
    reloadFor(items);
  }

  window.KinoRequestsNews = { mount };
})();
