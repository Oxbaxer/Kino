// Kino prototype: the « Se procurer » page (#/wishlist): add a title to buy, see the list, remove it once bought.
(function () {
  'use strict';

  const S = window.KinoStore;
  const UI = window.KinoUI;
  const W = window.KinoWishlist;
  const { esc, FORMAT_LABEL } = window.KinoArt;

  const HASH = '#/wishlist';
  const FORMAT_CHOICES = [['', 'Peu importe'], ['4K', '4K UHD'], ['BD', 'Blu-ray'], ['DVD', 'DVD']];
  const dateFR = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });

  const head = `<header class="page-head"><div><h1 class="display">Se procurer</h1>
    <p class="muted wish-intro">Les films qui te manquent, ou une meilleure édition d'un film que tu as déjà.</p></div></header>`;

  function formHTML() {
    const options = FORMAT_CHOICES.map(([value, label]) => `<option value="${value}">${label}</option>`).join('');
    return `<form class="wish-form" novalidate aria-labelledby="wish-form-title">
      <h2 id="wish-form-title" class="visually-hidden">Ajouter un titre</h2>
      <label class="field wish-title"><span>Titre</span>
        <input name="title" type="text" required maxlength="200" autocomplete="off" placeholder="Ex. : Le Mépris"></label>
      <label class="field wish-year"><span>Année <span class="muted">(facultatif)</span></span>
        <input name="year" type="text" inputmode="numeric" maxlength="4" autocomplete="off" placeholder="1963"></label>
      <label class="field wish-format"><span>Édition</span><select name="format">${options}</select></label>
      <label class="field wish-note"><span>Note <span class="muted">(facultatif)</span></span>
        <input name="note" type="text" maxlength="300" autocomplete="off" placeholder="Ex. : coffret collector, version restaurée"></label>
      <button class="btn btn-primary wish-add" type="submit">${UI.ICONS.plus} Ajouter</button>
      <p class="form-error wish-error" role="alert"></p>
    </form>`;
  }

  function coverOf(wish) {
    // The title it points to, else the copy now in the collection, else a blank box with the initial.
    const film = (wish.filmId ? S.filmById[wish.filmId] : null) || W.ownedMatch(wish);
    if (film) return `<a class="wish-cover" href="#/film/${esc(film.id)}" tabindex="-1" aria-hidden="true">${UI.thumb(film)}</a>`;
    return `<span class="wish-cover wish-cover-blank" aria-hidden="true">${esc(wish.title.slice(0, 1).toUpperCase())}</span>`;
  }

  function itemHTML(wish) {
    const film = wish.filmId ? S.filmById[wish.filmId] : null;
    const owned = W.ownedMatch(wish);
    const title = film ? `<a class="wish-name display" href="#/film/${esc(film.id)}">${esc(wish.title)}</a>` : `<span class="wish-name display">${esc(wish.title)}</span>`;
    const meta = [wish.year, wish.format ? FORMAT_LABEL[wish.format] : '', wish.addedAt ? `ajouté le ${dateFR.format(new Date(wish.addedAt))}` : '']
      .filter(Boolean).map(esc).join(' · ');
    const gotIt = owned ? `<p class="wish-owned">✓ Tu l'as maintenant : <a href="#/film/${esc(owned.id)}">${esc(owned.title)}</a> (${esc(FORMAT_LABEL[owned.format] || '')})</p>` : '';
    return `<li class="wish-item${owned ? ' is-owned' : ''}">
      ${coverOf(wish)}
      <div class="wish-main">${title}
        ${meta ? `<span class="meta">${meta}</span>` : ''}
        ${wish.note ? `<p class="wish-note-text">${esc(wish.note)}</p>` : ''}
        ${gotIt}
      </div>
      <button class="btn btn-toggle wish-remove" type="button" data-remove="${esc(wish.id)}" aria-label="Retirer ${esc(wish.title)} de la liste">${owned ? 'Retirer' : 'Obtenu · retirer'}</button>
    </li>`;
  }

  function listHTML(items) {
    if (!items.length) {
      return `<div class="wish-empty"><p><strong>Ta liste est vide.</strong></p>
        <p class="muted">Ajoute un titre ci-dessus${S.isServer() ? '' : ', ou depuis la fiche d’un film absent de ta collection'}.</p></div>`;
    }
    return `<p class="muted wish-count">${items.length} titre${items.length > 1 ? 's' : ''}</p>
      <ul class="wish-list">${items.map(itemHTML).join('')}</ul>`;
  }

  function pageHTML(body) {
    return `<div class="page wish-page">${head}${formHTML()}
      <p class="wish-status" role="status"></p>
      <section class="section wish-section" aria-label="Ta liste">${body}</section></div>`;
  }

  // ---------- Behaviour ----------

  const say = (text) => { const el = document.querySelector('#main .wish-status'); if (el) el.textContent = text; };
  const showList = (items) => { const el = document.querySelector('#main .wish-section'); if (el) el.innerHTML = listHTML(items); };

  /** Reads the form; returns the wish or an error message for the person. */
  function readForm(form) {
    const data = new FormData(form);
    const title = String(data.get('title') || '').trim();
    const yearText = String(data.get('year') || '').trim();
    if (!title) return { error: 'Indique le titre du film.', field: 'title' };
    const year = yearText ? Number(yearText) : null;
    if (yearText && !(Number.isInteger(year) && year >= 1880 && year <= 2100)) {
      return { error: 'L’année doit être écrite en chiffres, par exemple 1963.', field: 'year' };
    }
    return { wish: { title, year, format: String(data.get('format') || ''), note: String(data.get('note') || '') } };
  }

  async function onSubmit(e) {
    e.preventDefault();
    const form = e.currentTarget;
    const error = form.querySelector('.wish-error');
    const button = form.querySelector('.wish-add');
    const read = readForm(form);
    error.textContent = read.error || '';
    if (read.error) { form.elements[read.field].focus(); return; }
    button.disabled = true;
    try {
      const { items, added } = await W.add(read.wish);
      if (location.hash !== HASH) return;
      showList(items);
      form.reset();
      form.elements.title.focus();
      say(added ? `« ${read.wish.title} » est ajouté à ta liste.` : `« ${read.wish.title} » était déjà dans ta liste.`);
    } catch (err) {
      error.textContent = `Le titre n’a pas pu être ajouté. ${err?.message || ''}`.trim();
    } finally {
      button.disabled = false;
    }
  }

  async function onRemove(button) {
    const id = button.dataset.remove;
    const name = button.closest('.wish-item')?.querySelector('.wish-name')?.textContent || 'Le titre';
    button.disabled = true;
    try {
      const items = await W.remove(id);
      if (location.hash !== HASH) return;
      showList(items);
      say(`« ${name} » est retiré de ta liste.`);
      document.querySelector('#main .wish-form input[name="title"]')?.focus({ preventScroll: true });
    } catch (err) {
      button.disabled = false;
      say(`« ${name} » n’a pas pu être retiré. ${err?.message || ''}`.trim());
    }
  }

  function bind() {
    document.querySelector('#main .wish-form')?.addEventListener('submit', onSubmit);
    document.querySelector('#main .wish-section')?.addEventListener('click', (e) => {
      const button = e.target.closest('[data-remove]');
      if (button) onRemove(button);
    });
  }

  async function render() {
    UI.page('wishlist', pageHTML('<p class="shelf-empty" role="status">Chargement…</p>'));
    bind();
    try {
      const items = await W.load();
      if (location.hash === HASH) showList(items);
    } catch (err) {
      if (location.hash !== HASH) return;
      const section = document.querySelector('#main .wish-section');
      if (section) {
        section.innerHTML = `<div class="wish-empty" role="alert"><p><strong>Ta liste n’a pas pu être chargée.</strong></p>
          <p class="muted">Vérifie que le serveur est joignable, puis réessaie.</p>
          <p><button class="btn btn-primary" type="button" data-retry>Réessayer</button></p></div>`;
        section.querySelector('[data-retry]').addEventListener('click', render);
      }
    }
  }

  window.KinoWishlistPage = { render };
})();
