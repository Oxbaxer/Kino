// Kino: the « Journal » page (#/journal, #/journal/<year>, #/journal/tout): the films seen, by month, with
// statistics; and the dialog to note a viewing (from this page or from a film page).
// Data: journal.js (KinoJournal). API: window.KinoJournalPage = { render(arg), openEditor(options), mountFilm(film) }.
(function () {
  'use strict';

  const S = window.KinoStore;
  const UI = window.KinoUI;
  const J = window.KinoJournal;
  const { esc } = window.KinoArt;
  const { t, n } = window.KinoI18n;

  const ALL = 'tout';
  const LOCALE = window.KinoI18n.locale;
  const monthShort = new Intl.DateTimeFormat(LOCALE, { month: 'short' });
  const monthLong = new Intl.DateTimeFormat(LOCALE, { month: 'long' });
  const MONTHS_SHORT = Array.from({ length: 12 }, (_, i) => monthShort.format(new Date(2000, i, 1)));
  const MONTHS = Array.from({ length: 12 }, (_, i) => monthLong.format(new Date(2000, i, 1)));
  const decimal = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 1 });
  const weekday = new Intl.DateTimeFormat(LOCALE, { weekday: 'short' });
  const fullDay = new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'long', year: 'numeric' });

  const stroke = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const ICONS = {
    pen: stroke('<path d="M4 20h4L19.5 8.5a2.1 2.1 0 0 0-3-3L5 17v3z"/><path d="M14.5 7.5l2 2"/>'),
    trash: stroke('<path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 12.5h9l1-12.5"/>'),
    journal: stroke('<path d="M6 3.5h11.5v17H6a1.5 1.5 0 0 1-1.5-1.5V5A1.5 1.5 0 0 1 6 3.5z"/><path d="M8.5 8h6M8.5 11.5h6"/>'),
  };

  // ---------- Small pieces ----------

  const localDate = (day) => { const [y, m, d] = day.split('-').map(Number); return new Date(y, m - 1, d); };
  /** « 6 décembre 2026 » (« 6 December 2026 »). */
  const longDay = (day) => fullDay.format(localDate(day));

  /** « 12 h » or « 45 min ». */
  function hours(minutes) {
    if (minutes < 60) return t('{minutes} min', { minutes });
    return t('{hours} h', { hours: decimal.format(Math.round(minutes / 60)) });
  }

  function starsHTML(rating) {
    if (!rating) return '';
    const full = '★'.repeat(rating);
    const empty = '★'.repeat(J.MAX_STARS - rating);
    return `<span class="jr-stars" role="img" aria-label="${n(rating, '{n} étoile sur {max}', '{n} étoiles sur {max}', { max: J.MAX_STARS })}">${full}<span class="jr-stars-off">${empty}</span></span>`;
  }

  const stillOn = (prefix) => location.hash === prefix || location.hash.startsWith(`${prefix}/`);

  // ---------- Statistics ----------

  function tilesHTML(s) {
    const tile = (label, value, sub) => `<div class="jr-tile"><dt>${label}</dt><dd><span class="jr-tile-value">${value}</span>${sub ? `<span class="jr-tile-sub">${sub}</span>` : ''}</dd></div>`;
    return `<dl class="jr-tiles">
      ${tile(t('Films vus'), s.count, s.rewatches ? n(s.rewatches, 'dont {n} revu', 'dont {n} revus') : '')}
      ${tile(t('Devant l’écran'), hours(s.minutes), '')}
      ${tile(t('Note moyenne'), s.average != null ? `${decimal.format(s.average)}<span class="jr-tile-star" aria-hidden="true"> ★</span>` : '—',
        s.rated ? n(s.rated, 'sur {n} film noté', 'sur {n} films notés') : t('aucune note encore'))}
    </dl>`;
  }

  /** « décembre 2026 : 3 films ». */
  const columnLabel = (p) => t('{when} : {films}', { when: esc(p.long), films: n(p.value, '{n} film', '{n} films') });

  /** Vertical bars: films per month of one year, or per year. */
  function columnsHTML(title, points) {
    const max = Math.max(1, ...points.map((p) => p.value));
    const cols = points.map((p) => `<li class="jr-col" title="${columnLabel(p)}">
        <span class="jr-col-val" aria-hidden="true">${p.value || ''}</span>
        <span class="jr-col-track" aria-hidden="true"><span class="jr-col-bar" style="--v:${p.value / max}"></span></span>
        <span class="jr-col-label" aria-hidden="true">${esc(p.short)}</span>
        <span class="visually-hidden">${columnLabel(p)}</span>
      </li>`).join('');
    return `<section class="jr-panel jr-panel--wide" aria-labelledby="jr-cols-title">
      <h3 id="jr-cols-title">${title}</h3><ol class="jr-cols">${cols}</ol></section>`;
  }

  /** Horizontal bars with their number: directors, decades, where. */
  function barsHTML(id, title, rows) {
    if (!rows.length) return '';
    const max = Math.max(1, ...rows.map((r) => r.value));
    const items = rows.map((r) => `<li class="jr-bar">
        <span class="jr-bar-label">${r.label}</span>
        <span class="jr-bar-track" aria-hidden="true"><span class="jr-bar-fill" style="--v:${r.value / max}"></span></span>
        <span class="jr-bar-val">${r.value}</span>
      </li>`).join('');
    return `<section class="jr-panel" aria-labelledby="${id}"><h3 id="${id}">${title}</h3><ul class="jr-bars">${items}</ul></section>`;
  }

  function statsHTML(entries, all, year) {
    const s = J.stats(entries, all, year);
    const points = year
      ? s.months.map((value, i) => ({ value, short: MONTHS_SHORT[i], long: `${MONTHS[i]} ${year}` }))
      : s.years.map((y) => ({ value: y.count, short: String(y.year), long: String(y.year) }));
    const directors = s.directors.map((d) => ({
      label: d.id && S.dirById[d.id] ? `<a href="#/director/${esc(d.id)}">${esc(d.name)}</a>` : esc(d.name), value: d.count,
    }));
    const decades = s.decades.map((d) => ({ label: t('Années {decade}', { decade: d.decade < 2000 ? String(d.decade).slice(2) : d.decade }), value: d.count }));
    const where = Object.entries(J.WHERE).filter(([k]) => s.where[k]).map(([k, label]) => ({ label: esc(label), value: s.where[k] }));
    return `<section class="jr-stats" aria-label="${year ? t('Statistiques {year}', { year }) : t('Statistiques')}">
      ${tilesHTML(s)}
      ${points.length > 1 || year ? columnsHTML(year ? t('Films par mois') : t('Films par année'), points) : ''}
      <div class="jr-panels">
        ${barsHTML('jr-dirs', t('Réalisateurs les plus vus'), directors)}
        ${barsHTML('jr-decades', t('Par décennie'), decades)}
        ${barsHTML('jr-where', t('Où'), where)}
      </div>
    </section>`;
  }

  // ---------- The list ----------

  function entryHTML(e, again) {
    const film = e.filmId ? S.filmById[e.filmId] : null;
    const day = localDate(e.date);
    const title = film ? `<a class="jr-title display" href="#/film/${esc(film.id)}">${esc(e.title)}</a>` : `<span class="jr-title display">${esc(e.title)}</span>`;
    const meta = [e.year, e.dirName ? esc(e.dirName) : '', esc(J.WHERE[e.where]), again ? `<span class="jr-again">${t('Revu')}</span>` : ''].filter(Boolean).join(' · ');
    const named = `${e.title}, ${longDay(e.date)}`;
    return `<li class="jr-entry">
      <time class="jr-day" datetime="${e.date}"><span>${esc(weekday.format(day))}</span><strong>${day.getDate()}</strong></time>
      ${film ? `<a class="jr-cover" href="#/film/${esc(film.id)}" tabindex="-1" aria-hidden="true">${UI.thumb(film)}</a>` : '<span class="jr-cover jr-cover--none" aria-hidden="true"></span>'}
      <div class="jr-main">
        ${title}
        <span class="meta">${meta}</span>
        ${starsHTML(e.rating)}
        ${e.note ? `<p class="jr-note">${esc(e.note)}</p>` : ''}
      </div>
      <div class="jr-actions">
        <button class="icon-btn" type="button" data-jr-edit="${esc(e.id)}" aria-label="${esc(t('Modifier : {name}', { name: named }))}" title="${t('Modifier')}">${ICONS.pen}</button>
        <button class="icon-btn" type="button" data-jr-delete="${esc(e.id)}" aria-label="${esc(t('Retirer du journal : {name}', { name: named }))}" title="${t('Retirer du journal')}">${ICONS.trash}</button>
      </div>
    </li>`;
  }

  function listHTML(entries, all) {
    const again = J.rewatchIds(all);
    return J.monthGroups(entries).map((g) => `<section class="jr-month" aria-labelledby="jr-m-${g.key}">
      <h2 class="jr-month-title" id="jr-m-${g.key}">${esc(g.label)} <span class="muted">· ${n(g.entries.length, '{n} film', '{n} films')}</span></h2>
      <ol class="jr-list">${g.entries.map((e) => entryHTML(e, again.has(e.id))).join('')}</ol>
    </section>`).join('');
  }

  function yearsNavHTML(years, current) {
    if (years.length < 2) return '';
    const link = (value, label) => `<a class="pill" href="#/journal/${value}"${String(current) === String(value) ? ' aria-current="page"' : ''}>${label}</a>`;
    return `<nav class="jr-years" aria-label="${t('Choisir l’année')}">${years.map((y) => link(y, y)).join('')}${link(ALL, t('Depuis le début'))}</nav>`;
  }

  function importHTML(count) {
    if (!count) return '';
    return `<div class="jr-import" role="region" aria-label="${t('Films déjà vus')}">
      <p><strong>${n(count, '{n} film est marqué comme vu sur ton serveur.', '{n} films sont marqués comme vus sur ton serveur.')}</strong>
      ${t('Les ajouter au journal, à la date où tu les as regardés ?')}</p>
      <button class="btn" type="button" data-jr-import>${count > 1 ? t('Ajouter les {count} films', { count }) : t('Ajouter ce film')}</button></div>`;
  }

  const HEAD = `<header class="page-head"><div><h1 class="display">${t('Journal')}</h1>
      <p class="muted jr-intro">${t('Les films que tu as vus, et ce que tu en as pensé.')}</p></div>
      <button class="btn btn-primary" type="button" data-jr-new>${UI.ICONS.plus} ${t('Noter un film vu')}</button></header>`;

  const EMPTY = `<div class="jr-empty">
      <p><strong>${t('Ton journal est vide pour l’instant.')}</strong></p>
      <p class="muted">${t('Chaque film regardé jusqu’au bout dans Kino s’y ajoute tout seul. Pour un Blu-ray, un DVD ou une séance de cinéma, appuie sur « Noter un film vu », ou sur « Journal » dans la fiche du film.')}</p></div>`;

  // ---------- Page ----------

  /** The year shown: the one in the address, else this year when it has viewings, else the latest one. */
  function yearFor(arg, years) {
    if (arg === ALL) return null;
    const asked = Number(arg);
    if (years.includes(asked)) return asked;
    const now = new Date().getFullYear();
    return years.includes(now) || !years.length ? now : years[0];
  }

  function pageHTML(all, arg) {
    const toImport = J.importable(S.owned(), all).length;
    if (!all.length) return `<div class="page journal">${HEAD}${importHTML(toImport)}${EMPTY}</div>`;
    const years = J.yearsOf(all);
    const year = yearFor(arg, years);
    const shown = J.inYear(all, year);
    return `<div class="page journal">${HEAD}${importHTML(toImport)}
      ${yearsNavHTML(years, year ?? ALL)}
      <h2 class="jr-period display">${year ?? t('Depuis le début')}</h2>
      ${shown.length ? `${statsHTML(shown, all, year)}${listHTML(shown, all)}` : `<p class="muted">${t('Aucun film noté en {year}.', { year })}</p>`}
    </div>`;
  }

  function bindPage(arg) {
    const main = document.getElementById('main');
    main.addEventListener('click', async (e) => {
      const btn = e.target.closest('button');
      if (!btn) return;
      const entries = J.cached() || [];
      const refresh = () => render(arg);
      if (btn.hasAttribute('data-jr-new')) openEditor({ onSaved: refresh });
      if (btn.dataset.jrEdit) {
        const entry = entries.find((x) => x.id === btn.dataset.jrEdit);
        if (entry) openEditor({ entry, onSaved: refresh });
      }
      if (btn.dataset.jrDelete) {
        const entry = entries.find((x) => x.id === btn.dataset.jrDelete);
        if (entry && await confirmRemove(entry)) {
          try { await J.remove(entry.id); refresh(); } catch (err) {
            btn.insertAdjacentHTML('afterend', `<p class="jr-error" role="alert">${esc(err?.message || t('Impossible de supprimer cette entrée.'))}</p>`);
          }
        }
      }
      if (btn.hasAttribute('data-jr-import')) {
        btn.disabled = true;
        try { await J.importPast(S.owned()); refresh(); } catch (err) {
          btn.disabled = false;
          btn.insertAdjacentHTML('afterend', `<p class="jr-error" role="alert">${esc(err?.message || t('Impossible d’ajouter ces films.'))}</p>`);
        }
      }
    });
  }

  async function render(arg) {
    const hash = '#/journal';
    if (!J.cached()) UI.page('journal', `<div class="page journal">${HEAD}<p class="muted" role="status">${t('Chargement du journal…')}</p></div>`);
    try {
      const all = await J.load();
      if (!stillOn(hash)) return;
      UI.page('journal', pageHTML(all, arg));
      bindPage(arg);
    } catch {
      if (!stillOn(hash)) return;
      UI.page('journal', `<div class="page journal">${HEAD}<div class="jr-empty" role="alert">
        <p><strong>${t('Impossible de charger ton journal.')}</strong></p><p class="muted">${t('Vérifie que le serveur est joignable, puis réessaie.')}</p>
        <p><button class="btn btn-primary" type="button" data-jr-retry>${t('Réessayer')}</button></p></div></div>`);
      document.querySelector('#main [data-jr-retry]')?.addEventListener('click', () => render(arg));
    }
  }

  // ---------- Dialogs ----------

  function confirmRemove(entry) {
    return new Promise((resolve) => {
      let answer = false;
      const dialog = UI.dialog((titleId) => `<div class="dlg-body">
        <h2 class="dlg-title" id="${titleId}">${t('Retirer cette séance ?')}</h2>
        <p>${entry.note
    ? t('{title}, vu le {day}, avec ton avis. Elle disparaîtra du journal.', { title: esc(entry.title), day: esc(longDay(entry.date)) })
    : t('{title}, vu le {day}. Elle disparaîtra du journal.', { title: esc(entry.title), day: esc(longDay(entry.date)) })}</p>
        <div class="dlg-actions"><button class="btn" type="button" data-no>${t('Garder')}</button>
        <button class="btn btn-danger" type="button" data-yes>${t('Retirer')}</button></div></div>`);
      dialog.addEventListener('close', () => resolve(answer));
      dialog.querySelector('[data-no]').addEventListener('click', () => dialog.close());
      dialog.querySelector('[data-yes]').addEventListener('click', () => { answer = true; dialog.close(); });
      dialog.querySelector('[data-no]').focus();
    });
  }

  const optionLabel = (f) => (f.year ? `${f.title} (${f.year})` : f.title);

  function starsFieldHTML(titleId, rating) {
    const radios = Array.from({ length: J.MAX_STARS + 1 }, (_, stars) => `<label class="jr-star${stars === 0 ? ' jr-star--none' : ''}">
        <input type="radio" name="rating" value="${stars}"${stars === rating ? ' checked' : ''}>
        <span aria-hidden="true">${stars === 0 ? t('Sans note') : '★'}</span><span class="visually-hidden">${stars === 0 ? t('Pas de note') : n(stars, '{n} étoile', '{n} étoiles')}</span></label>`).join('');
    return `<fieldset class="dlg-field jr-rating"><legend>${t('Ta note')}</legend><div class="jr-stars-input" id="${titleId}-stars">${radios}</div></fieldset>`;
  }

  function editorHTML(titleId, { film, entry }) {
    const picking = !film && !entry;
    const name = entry?.title || film?.title || '';
    const where = entry?.where || 'disc';
    const options = picking ? S.owned().filter((f) => S.kindOf(f) !== 'serie').map((f) => `<option value="${esc(optionLabel(f))}"></option>`).join('') : '';
    return `<form class="dlg-body" novalidate>
      <h2 class="dlg-title" id="${titleId}">${entry ? t('Modifier la séance') : t('Noter un film vu')}</h2>
      ${picking ? `<label class="dlg-field"><span>${t('Film')}</span>
          <input name="title" list="${titleId}-films" autocomplete="off" required placeholder="${t('Un titre de ta collection, ou un autre')}">
          <datalist id="${titleId}-films">${options}</datalist></label>
        <label class="dlg-field dlg-field--short"><span>${t('Année du film')} <span class="muted">${t('(facultatif)')}</span></span>
          <input name="year" type="number" inputmode="numeric" min="1880" max="2100"></label>`
        : `<p class="jr-dialog-film display">${esc(name)}</p>`}
      <label class="dlg-field dlg-field--short"><span>${t('Vu le')}</span>
        <input name="date" type="date" required max="${J.today()}" value="${entry?.date || J.today()}"></label>
      ${starsFieldHTML(titleId, entry?.rating || 0)}
      <label class="dlg-field"><span>${t('Où')}</span><select name="where">
        ${Object.entries(J.WHERE).map(([k, label]) => `<option value="${k}"${k === where ? ' selected' : ''}>${esc(label)}</option>`).join('')}</select></label>
      <label class="dlg-field"><span>${t('Ton avis')} <span class="muted">${t('(facultatif)')}</span></span>
        <textarea name="note" rows="4" maxlength="${J.MAX_NOTE}" placeholder="${t('Ce que tu en retiens, une scène, une impression…')}">${esc(entry?.note || '')}</textarea></label>
      <p class="jr-error" role="alert" hidden></p>
      <div class="dlg-actions"><button class="btn" type="button" data-cancel>${t('Annuler')}</button>
        <button class="btn btn-primary" type="submit">${t('Enregistrer')}</button></div>
    </form>`;
  }

  /** The library film a typed title names (« Titre (1963) » from the list, or the bare title), if any. */
  function filmNamed(text) {
    const typed = S.normalize(text.trim());
    const films = S.owned().filter((f) => S.kindOf(f) !== 'serie');
    return films.find((f) => S.normalize(optionLabel(f)) === typed) || films.find((f) => S.normalize(f.title) === typed) || null;
  }

  /** The entry the form describes, or an error message. */
  function readForm(form, { film, entry }) {
    const data = new FormData(form);
    const fields = { date: data.get('date'), rating: Number(data.get('rating')) || 0, where: data.get('where'), note: data.get('note') || '' };
    if (!fields.date) return { error: t('Indique la date à laquelle tu l’as vu.') };
    if (fields.date > J.today()) return { error: t('Cette date est dans le futur.') };
    if (entry) return { fields };
    const chosen = film || filmNamed(String(data.get('title') || ''));
    if (chosen) return { entry: J.entryFromFilm(chosen, S.dirById[chosen.dir] || null, fields) };
    const title = String(data.get('title') || '').trim();
    if (!title) return { error: t('Indique le titre du film.') };
    const year = Number(data.get('year')) || null;
    return { entry: J.cleanEntry({ id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`, title, year, ...fields, addedAt: new Date().toISOString() }) };
  }

  /** Lights the stars up to the chosen one. */
  function paintStars(form) {
    const value = Number(new FormData(form).get('rating')) || 0;
    form.querySelectorAll('.jr-star').forEach((label) => {
      const n = Number(label.querySelector('input').value);
      label.classList.toggle('is-on', n > 0 && n <= value);
    });
  }

  /**
   * Notes a viewing, or changes one.
   * @param {{film?: object, entry?: object, onSaved?: () => void}} options film: a library title (film page);
   *   entry: an existing viewing; neither: the viewer picks the film
   */
  function openEditor({ film = null, entry = null, onSaved = () => {} } = {}) {
    const dialog = UI.dialog((titleId) => editorHTML(titleId, { film, entry }));
    const form = dialog.querySelector('form');
    const error = form.querySelector('.jr-error');
    const fail = (text) => { error.textContent = text; error.hidden = false; };
    paintStars(form);
    form.addEventListener('change', (e) => { if (e.target.name === 'rating') paintStars(form); });
    form.querySelector('[data-cancel]').addEventListener('click', () => dialog.close());
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const result = readForm(form, { film, entry });
      if (result.error) { fail(result.error); return; }
      const submit = form.querySelector('[type="submit"]');
      submit.disabled = true;
      try {
        if (entry) await J.edit(entry.id, result.fields); else await J.add(result.entry);
        dialog.close();
        onSaved();
      } catch (err) {
        submit.disabled = false;
        fail(err?.message || t('Impossible d’enregistrer. Vérifie la connexion au serveur.'));
      }
    });
    (form.querySelector('input[name="title"]') || form.querySelector('input[name="date"]')).focus();
  }

  // ---------- On a film page ----------

  /** The film page's line « Dans ton journal : vu 2 fois… », filled once the journal is loaded. */
  function filmLineHTML(film) {
    const mine = J.entriesFor(film.id);
    if (!mine.length) return '';
    const last = mine[0];
    const link = `<a href="#/journal/${last.date.slice(0, 4)}">${t('journal')}</a>`;
    const line = mine.length > 1
      ? t('Dans ton {link} : vu {count} fois, la dernière le {day}', { link, count: mine.length, day: esc(longDay(last.date)) })
      : t('Dans ton {link} : vu le {day}', { link, day: esc(longDay(last.date)) });
    return `${ICONS.journal}<span>${line}</span>${starsHTML(last.rating)}`;
  }

  function mountFilm(film) {
    J.load().then(() => {
      const el = document.getElementById('film-journal');
      if (!el || el.dataset.film !== film.id) return;
      el.innerHTML = filmLineHTML(film);
      el.hidden = !el.innerHTML;
    }).catch(() => { /* the film page works without its journal line */ });
  }

  window.KinoJournalPage = { render, openEditor, mountFilm, ICONS };
})();
