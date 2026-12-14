// Kino prototype: a person's page (actor, writer, composer…) built from the titles of the collection.
(function () {
  'use strict';

  const S = window.KinoStore;
  const UI = window.KinoUI;
  const { esc } = window.KinoArt;
  const { t } = window.KinoI18n;

  const TYPE_LABELS = {
    Actor: t('Acteur'), GuestStar: t('Acteur'), Director: t('Réalisateur'), Writer: t('Scénariste'),
    Composer: t('Compositeur'), Producer: t('Producteur'),
  };

  /** Titles of the collection where the person appears, oldest first, each with their entries. */
  function creditsOf(id) {
    return S.films
      .map((film) => ({ film, credits: (film.people || []).filter((p) => p.id === id) }))
      .filter((c) => c.credits.length)
      .sort((a, b) => (a.film.year || 0) - (b.film.year || 0));
  }

  function jobsOf(entries) {
    const labels = entries.flatMap((e) => e.credits.map((c) => TYPE_LABELS[c.type] || c.type));
    return [...new Set(labels)].join(' · ');
  }

  const initials = (name) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

  function lifeLine(info) {
    if (!info) return '';
    const years = info.born ? `${info.born}${info.died ? ` – ${info.died}` : ''}` : '';
    return [years, info.country].filter(Boolean).join(' · ');
  }

  function gridCard({ film, credits }) {
    const role = credits.find((c) => (c.type === 'Actor' || c.type === 'GuestStar') && c.role);
    const caption = role ? `<span class="grid-role">${esc(role.role)}</span>` : '';
    return UI.gridItem(film).replace(/<\/a>\s*$/, () => `${caption}</a>`);
  }

  function headHTML(person, entries, info) {
    const photo = person.image ? `<img src="${esc(person.image)}" alt="">` : `<span aria-hidden="true">${esc(initials(person.name))}</span>`;
    const isDirector = entries.some((e) => e.credits.some((c) => c.type === 'Director'));
    const life = lifeLine(info);
    return `<div class="person-head">
      <div class="person-photo">${photo}</div>
      <div>
        <p class="eyebrow">${esc(jobsOf(entries))}</p>
        <h1 class="display" id="person-title">${esc(person.name)}</h1>
        <p class="small" id="person-life">${esc(life)}</p>
        <p class="person-bio" id="person-bio">${esc(info?.bio || '')}</p>
        ${isDirector ? `<a class="person-link" href="#/director/${esc(person.id)}">${t('Voir sa filmographie de réalisateur')}</a>` : ''}
        <p${UI.featureOn('map') ? '' : ' hidden'}><a class="map-link" href="#/map/person/${esc(person.id)}"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="12" cy="12" r="3"/><circle cx="4.5" cy="5" r="2"/><circle cx="19.5" cy="5" r="2"/><circle cx="19" cy="19.5" r="2"/><path d="M6 6.4l3.8 3.8M18 6.4l-3.8 3.8M17.6 18l-3.5-3.7"/></svg>${t('Carte de ses liens dans ta collection')}</a></p>
      </div>
    </div>`;
  }

  function render(id) {
    const entries = creditsOf(id);
    if (!entries.length) { window.KinoPages.renderNotFound(); return; }
    const person = entries[0].credits[0];
    UI.page('directors', `<div class="page">
      <button class="back" type="button" data-action="back">${UI.ICONS.back} ${t('Retour')}</button>
      ${headHTML(person, entries, null)}
      <section class="section" aria-labelledby="person-films">
        <div class="section-head"><h2 id="person-films">${t('Dans ta collection')}</h2></div>
        <div class="cover-grid small">${entries.map(gridCard).join('')}</div>
      </section>
    </div>`);
    loadDetails(id);
  }

  /** Birth, country and biography are optional: on failure the page stays as it is. */
  function loadDetails(id) {
    if (!S.isServer() || !window.KinoServer.loadPerson) return;
    const hash = location.hash;
    window.KinoServer.loadPerson(id).then((info) => {
      if (location.hash !== hash) return;   // the viewer moved on to another page
      const set = (elId, text) => { const el = document.getElementById(elId); if (el) el.textContent = text; };
      set('person-life', lifeLine(info));
      set('person-bio', info.bio || '');
    }).catch(() => {});
  }

  window.KinoPersonPage = { render };
})();
