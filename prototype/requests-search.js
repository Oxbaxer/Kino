// Kino prototype: the search box (ui.js openSearch) looks outside the library when the box
// « Chercher aussi hors de ma bibliothèque » is ticked: TMDb films and series, through KinoRequests.
// A title already in the library opens its page; the others open #/decouvrir, to be requested.
// API: window.KinoRequestsSearch = { attach(root, input, close) }.
(function () {
  'use strict';

  const R = window.KinoRequests;
  const { esc } = window.KinoArt;
  const { t } = window.KinoI18n;
  const WAIT_MS = 400;
  const MIN_CHARS = 2;
  const REMEMBER = 'kino-search-outside';   // the box stays ticked for the rest of the visit

  function resultHTML(result) {
    const owned = R.inLibrary(result);
    const request = R.mineFor(result.kind, result.tmdbId);
    const href = owned ? `#/film/${owned.id}` : `#/decouvrir/${result.kind}/${result.tmdbId}`;
    const badge = owned ? `<span class="req-badge req-badge--available">${t('Dans ta bibliothèque')}</span>`
      : request && request.status !== 'refused' ? `<span class="req-badge req-badge--${esc(request.status)}">${esc(R.statusOf(request).label)}</span>` : '';
    const poster = result.poster
      ? `<img src="${esc(result.poster)}" alt="" loading="lazy" decoding="async">`
      : `<span class="req-poster-blank" aria-hidden="true">${esc(result.title.slice(0, 1).toUpperCase())}</span>`;
    return `<a class="req-result" href="${esc(href)}">
      <span class="req-result-poster">${poster}</span>
      <span class="req-result-title">${esc(result.title)}</span>
      <span class="small muted">${[result.kind === 'tv' ? t('Série') : t('Film'), result.year].filter(Boolean).join(' · ')}</span>
      ${badge}
    </a>`;
  }

  /** Adds the box and the results outside the library to the open search overlay. */
  async function attach(root, input, close) {
    if (!(await R.available()) || !document.contains(input)) return;
    const top = root.querySelector('.search-top');
    top.insertAdjacentHTML('afterend', `<label class="req-search-toggle"><input type="checkbox" data-outside>
      <span>${t('Chercher aussi hors de ma bibliothèque')}</span></label>`);
    root.querySelector('.search-results').insertAdjacentHTML('afterend', `<section class="req-search" aria-live="polite" aria-label="${t('Hors de ta bibliothèque')}"></section>`);
    const box = root.querySelector('[data-outside]');
    const out = root.querySelector('.req-search');
    box.checked = sessionStorage.getItem(REMEMBER) === '1';
    R.list().catch(() => []);   // the states of the user's requests, for the badges
    let timer = 0;
    let asked = '';

    const run = async () => {
      const q = input.value.trim();
      if (!box.checked || q.length < MIN_CHARS) { out.innerHTML = ''; asked = ''; return; }
      if (q === asked) return;
      asked = q;
      out.innerHTML = `<p class="muted small">${t('Recherche hors de ta bibliothèque…')}</p>`;
      try {
        const results = await R.search(q);
        if (asked !== q) return;
        out.innerHTML = `<h2 class="eyebrow req-search-head">${t('Hors de ta bibliothèque')}</h2>`
          + (results.length ? `<div class="req-results">${results.map(resultHTML).join('')}</div>` : `<p class="muted">${t('Aucun titre trouvé sur TMDb.')}</p>`);
      } catch (err) {
        if (asked === q) { out.innerHTML = `<p class="muted" role="alert">${esc(err.message)}</p>`; asked = ''; }
      }
    };
    const later = () => { clearTimeout(timer); timer = setTimeout(run, WAIT_MS); };

    input.addEventListener('input', later);
    box.addEventListener('change', () => {
      sessionStorage.setItem(REMEMBER, box.checked ? '1' : '0');
      asked = '';
      run();
    });
    out.addEventListener('click', (e) => { if (e.target.closest('a')) close(); });
    run();
  }

  window.KinoRequestsSearch = { attach };
})();
