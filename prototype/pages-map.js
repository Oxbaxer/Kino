// Kino prototype: the map of links (#/map/film/<id>, #/map/person/<id>). A title or a person at the
// centre, the titles and people of the collection linked to it around, each link explained in words.
// Every node re-centres the map on itself, to wander from film to film. Below the drawing, the same
// links as a list (the only view on phones; read by screen readers and reached by the TV remote).
(function () {
  'use strict';

  const S = window.KinoStore;
  const UI = window.KinoUI;
  const G = window.KinoMapGraph;
  const { esc } = window.KinoArt;
  const { t, n } = window.KinoI18n;

  const MAX_IN_LIST = 60;
  const RING = { rx: 41, ry: 39 };       // the ring of nodes, in % of the stage
  const STAGE = { maxWidth: 1100, minHeight: 560, maxHeight: 760, vh: 0.72, padding: 48 };   // as in map.css
  const NODE_BOX = { width: 132, height: 176 };   // a node with its cover and two lines of text, plus a gap
  const ON_MAP = { min: 6, max: 12 };    // the list below always has every link

  const initials = (name) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

  // ---------- Data ----------

  async function sagas() {
    if (!S.isServer() || !window.KinoSagasPage?.loadList) return [];
    try { return await window.KinoSagasPage.loadList(); } catch { return []; }   // sagas are a bonus
  }

  /** Neighbours of the centre, as nodes: { kind, id, name, href, visual, line, reasons, score }. */
  function filmNodes(links) {
    return links.map(({ film, reasons, score }) => ({
      kind: 'film', id: film.id, name: film.title, year: film.year, film, score,
      href: `#/map/film/${film.id}`, line: reasons[0].text, reasons: reasons.map((r) => r.text),
    }));
  }

  function personNodes(result) {
    const films = result.films.map(({ film, line }) => ({
      kind: 'film', id: film.id, name: film.title, year: film.year, film, score: 3,
      href: `#/map/film/${film.id}`, line, reasons: [line],
    }));
    const partners = result.partners.map(({ person, count, line }) => ({
      kind: 'person', id: person.id, name: person.name, person, score: count,
      href: `#/map/person/${person.id}`, line, reasons: [line],
    }));
    return [...films, ...partners];
  }

  /** The page of a node: a title's page, a person's page (server), a director's page (demo), or null. */
  function pageOf(kind, id) {
    if (kind === 'film') return { href: `#/film/${id}`, label: t('Fiche') };
    if (S.isServer()) return { href: `#/person/${id}`, label: t('Sa page') };
    return S.dirById[id] ? { href: `#/director/${id}`, label: t('Sa filmographie') } : null;
  }

  // ---------- Drawing ----------

  function personVisual(person, cls) {
    const img = person.image ? `<img src="${esc(person.image)}" alt="" loading="lazy">` : `<span aria-hidden="true">${esc(initials(person.name))}</span>`;
    return `<span class="${cls}">${img}</span>`;
  }

  /** True when n nodes on the ring of a width × height stage never touch their neighbours. */
  function fits(n, width, height) {
    const at = (i) => { const { x, y } = placeOf(i, n); return { x: (x * width) / 100, y: (y * height) / 100 }; };
    for (let i = 0; i < n; i += 1) {
      const a = at(i);
      const b = at((i + 1) % n);
      if (Math.abs(a.x - b.x) < NODE_BOX.width && Math.abs(a.y - b.y) < NODE_BOX.height) return false;
    }
    return true;
  }

  /** How many nodes fit on the ring at the current window size (the page is redrawn on resize). */
  function capacity() {
    const width = Math.min(STAGE.maxWidth, (document.getElementById('main')?.clientWidth || window.innerWidth) - STAGE.padding);
    const height = Math.min(STAGE.maxHeight, Math.max(STAGE.minHeight, window.innerHeight * STAGE.vh));
    for (let n = ON_MAP.max; n > ON_MAP.min; n -= 1) if (fits(n, width, height)) return n;
    return ON_MAP.min;
  }

  /** Where node i of n sits on the ring, in % of the stage, starting at the top. */
  function placeOf(i, n) {
    const angle = -Math.PI / 2 + (i * 2 * Math.PI) / n;
    return { x: 50 + RING.rx * Math.cos(angle), y: 50 + RING.ry * Math.sin(angle) };
  }

  function nodeHTML(node, i, n) {
    const { x, y } = placeOf(i, n);
    const visual = node.kind === 'film' ? `<span class="map-cover">${UI.thumb(node.film)}</span>` : personVisual(node.person, 'map-face');
    return `<a class="map-node map-${node.kind}" href="${esc(node.href)}" data-i="${i}" style="left:${x.toFixed(2)}%;top:${y.toFixed(2)}%">
      ${visual}
      <span class="map-name">${esc(node.name)}${node.year ? ` <span class="map-year">${esc(String(node.year))}</span>` : ''}</span>
      <span class="map-why">${esc(node.line)}</span>
    </a>`;
  }

  function linesSVG(nodes) {
    const n = nodes.length;
    const max = Math.max(...nodes.map((node) => node.score), 1);
    const lines = nodes.map((node, i) => {
      const { x, y } = placeOf(i, n);
      const width = 1 + (2.5 * node.score) / max;
      return `<line x1="50" y1="50" x2="${x.toFixed(2)}" y2="${y.toFixed(2)}" data-i="${i}" style="stroke-width:${width.toFixed(2)}px"/>`;
    }).join('');
    return `<svg class="map-lines" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${lines}</svg>`;
  }

  function centerHTML(center) {
    const visual = center.kind === 'film'
      ? `<span class="map-cover map-cover-center">${UI.thumb(center.film)}</span>`
      : personVisual(center.person, 'map-face map-face-center');
    return `<div class="map-center" aria-hidden="true">${visual}<span class="map-name">${esc(center.name)}</span></div>`;
  }

  function stageHTML(center, nodes) {
    const max = capacity();
    const shown = nodes.slice(0, max);
    return `<div class="map-stage" role="group" aria-label="${esc(t('Carte : {name} au centre', { name: center.name }))}">
      ${linesSVG(shown)}${centerHTML(center)}${shown.map((node, i) => nodeHTML(node, i, shown.length)).join('')}
    </div>
    ${nodes.length > max ? `<p class="muted map-more">${t('La carte montre les {max} liens les plus forts. La liste ci-dessous les donne tous.', { max })}</p>` : ''}`;
  }

  function listItemHTML(node) {
    const visual = node.kind === 'film' ? `<span class="map-cover">${UI.thumb(node.film)}</span>` : personVisual(node.person, 'map-face');
    const page = pageOf(node.kind, node.id);
    return `<li class="map-item">
      ${visual}
      <div class="map-item-main">
        <a class="map-item-name" href="${esc(node.href)}">${esc(node.name)}${node.year ? ` <span class="map-year">${esc(String(node.year))}</span>` : ''}</a>
        <ul class="map-reasons">${node.reasons.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>
      </div>
      ${page ? `<a class="small map-item-page" href="${esc(page.href)}">${esc(page.label)}</a>` : '<span></span>'}
    </li>`;
  }

  function listHTML(nodes, title) {
    return `<section class="section map-list-section" aria-labelledby="map-list-title">
      <div class="section-head"><h2 id="map-list-title">${esc(title)}</h2></div>
      <ul class="map-list">${nodes.slice(0, MAX_IN_LIST).map(listItemHTML).join('')}</ul>
    </section>`;
  }

  function headHTML(center, summary, pageLink) {
    return `<button class="back" type="button" data-action="back">${UI.ICONS.back} ${t('Retour')}</button>
      <header class="map-head">
        <p class="eyebrow">${t('Carte des liens')}</p>
        <h1 class="display">${esc(center.name)}</h1>
        <p class="muted">${esc(summary)}${pageLink ? ` <a href="${esc(pageLink.href)}">${esc(pageLink.label)}</a>` : ''}</p>
      </header>`;
  }

  function emptyHTML(text) {
    return `<div class="map-empty"><p><strong>${t('Aucun lien pour l\'instant.')}</strong></p><p class="muted">${esc(text)}</p></div>`;
  }

  /** Lights the line of the node under the pointer or the focus. */
  function bindHighlight() {
    const stage = document.querySelector('#main .map-stage');
    if (!stage) return;
    const light = (i) => stage.querySelectorAll('.map-lines line').forEach((l) => l.classList.toggle('is-lit', l.dataset.i === i));
    const fromEvent = (e) => light(e.target.closest?.('.map-node')?.dataset.i ?? null);
    stage.addEventListener('mouseover', fromEvent);
    stage.addEventListener('mouseleave', () => light(null));
    stage.addEventListener('focusin', fromEvent);
    stage.addEventListener('focusout', () => light(null));
  }

  // ---------- Pages ----------

  function showLoading(active) {
    UI.page(active, `<div class="page"><p class="shelf-empty" role="status">${t('Chargement de la carte…')}</p></div>`);
  }

  async function renderFilm(id) {
    const film = S.filmById[id];
    if (!film || !film.owned || !S.allowed(film)) { window.KinoPages.renderNotFound(); return; }
    const hash = location.hash;
    showLoading('library');
    const links = G.filmLinks(film, S.owned(), S.dirById, await sagas());
    if (location.hash !== hash) return;
    const nodes = filmNodes(links);
    const center = { kind: 'film', name: film.title, film };
    const summary = nodes.length
      ? n(nodes.length, '{n} titre de ta collection est lié à ce film.', '{n} titres de ta collection sont liés à ce film.')
      : '';
    const body = nodes.length
      ? `${stageHTML(center, nodes)}${listHTML(nodes, t('Pourquoi ces liens'))}`
      : emptyHTML(t('Aucun autre titre de ta collection ne partage de réalisateur, d\'acteur, de scénariste, de compositeur ou de saga avec ce film. Les liens apparaîtront avec tes prochains films.'));
    UI.page('library', `<div class="page map-page">${headHTML(center, summary, { href: pageOf('film', film.id).href, label: t('Ouvrir la fiche') })}${body}</div>`);
    S.setAmbient(film.color);
    bindHighlight();
  }

  function renderPerson(id) {
    const result = G.personLinks(id, S.owned().filter(S.allowed), S.dirById);
    if (!result) { window.KinoPages.renderNotFound(); return; }
    const nodes = personNodes(result);
    const center = { kind: 'person', name: result.person.name, person: result.person };
    const parts = [n(result.films.length, '{n} titre', '{n} titres')];
    if (result.partners.length) parts.push(n(result.partners.length, '{n} personne retrouvée plusieurs fois', '{n} personnes retrouvées plusieurs fois'));
    const summary = t('Dans ta collection : {parts}.', { parts: parts.join(', ') });
    const own = pageOf('person', id);
    const page = own && { href: own.href, label: S.isServer() ? t('Voir sa page') : t('Voir sa filmographie') };
    UI.page('directors', `<div class="page map-page">${headHTML(center, summary, page)}
      ${stageHTML(center, nodes)}${listHTML(nodes, t('Ses titres et ses partenaires'))}</div>`);
    bindHighlight();
  }

  /** #/map/film/<id> or #/map/person/<id>. */
  function render(kind, id) {
    const decoded = (() => { try { return decodeURIComponent(id || ''); } catch { return ''; } })();
    if (kind === 'film') { renderFilm(decoded); return; }
    if (kind === 'person') { renderPerson(decoded); return; }
    window.KinoPages.renderNotFound();
  }

  window.KinoMapPage = { render };
})();
