// Kino prototype: the title page (film, series, documentary, animation),
// with its technical badges and the personal actions (Vu, Favori, À voir).
(function () {
  'use strict';

  const S = window.KinoStore;
  const UI = window.KinoUI;
  const { esc } = window.KinoArt;
  const { t, n } = window.KinoI18n;
  const q = encodeURIComponent;
  // Below this, a saved position is ignored (player-ux.md §2).
  const MIN_RESUME_MINUTES = 2;
  const WATCHLIST_NAME = 'À voir';

  const stroke = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const ICONS = {
    eye: stroke('<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>'),
    check: stroke('<path d="M4.5 12.5l4.5 4.5L19.5 7"/>'),
    heart: stroke('<path d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.2a4.3 4.3 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20z"/>'),
    bookmark: stroke('<path d="M6.5 3.5h11v17L12 16.5l-5.5 4z"/>'),
  };

  /** The three personal toggles: label, icon by state, tooltip by state, message when the server refuses. */
  const PERSONAL = {
    played: {
      label: t('Vu'), icon: (on) => (on ? ICONS.check : ICONS.eye),
      hint: (on) => (on ? t('Tu as vu ce titre. Appuie pour le marquer comme pas vu.') : t('Marquer comme vu')),
      fail: (on) => (on ? t('Impossible de marquer ce titre comme vu.') : t('Impossible de marquer ce titre comme pas vu.')),
      send: (id, on) => window.KinoServer.api(`/UserPlayedItems/${q(id)}?userId=${q(userId())}`, { method: on ? 'POST' : 'DELETE' }),
    },
    favorite: {
      label: t('Favori'), icon: () => ICONS.heart,
      hint: (on) => (on ? t('Dans tes favoris. Appuie pour le retirer.') : t('Ajouter à tes favoris')),
      fail: (on) => (on ? t('Impossible d’ajouter ce titre à tes favoris.') : t('Impossible de retirer ce titre de tes favoris.')),
      send: (id, on) => window.KinoServer.api(`/UserFavoriteItems/${q(id)}?userId=${q(userId())}`, { method: on ? 'POST' : 'DELETE' }),
    },
    watchlist: {
      label: t('À voir'), icon: () => ICONS.bookmark,
      hint: (on) => (on ? t('Dans ta liste « À voir ». Appuie pour le retirer.') : t('Ajouter à ta liste « À voir »')),
      fail: (on) => (on ? t('Impossible d’ajouter ce titre à ta liste « À voir ».') : t('Impossible de retirer ce titre de ta liste « À voir ».')),
      send: (id, on) => (on ? addToWatchlist(id) : removeFromWatchlist(id)),
    },
  };

  // ---------- Server watchlist: a playlist named « À voir » owned by the user ----------

  const userId = () => window.KinoServer.current().userId;
  // Session cache: { userId, playlistId | null, entries: [{ itemId, seriesId, entryId }] }.
  let watchCache = null;
  let watchLoading = null;
  // A series added to a playlist may be stored as its episodes: match on SeriesId too.
  const matches = (id) => (e) => e.itemId === id || e.seriesId === id;

  async function fetchEntries(playlistId) {
    const res = await window.KinoServer.api(`/Playlists/${q(playlistId)}/Items?userId=${q(userId())}`);
    return (res?.Items || []).map((it) => ({ itemId: it.Id, seriesId: it.SeriesId || '', entryId: it.PlaylistItemId || '' }));
  }

  /**
   * True when the user may edit this playlist: their own (or one shared with them for editing).
   * Another person's public « À voir » is visible too, and must never be taken for the user's.
   */
  async function canEdit(playlistId, uid) {
    try {
      const me = await window.KinoServer.api(`/Playlists/${q(playlistId)}/Users/${q(uid)}`);
      return me?.CanEdit === true;
    } catch {
      return false;   // the server answers "not found" for a playlist the user does not take part in
    }
  }

  async function fetchWatchlist() {
    const uid = userId();
    const res = await window.KinoServer.api(`/Items?userId=${q(uid)}&IncludeItemTypes=Playlist&Recursive=true`);
    const named = (res?.Items || []).filter((it) => it.Name === WATCHLIST_NAME);
    let playlist = null;
    for (const candidate of named) {
      // eslint-disable-next-line no-await-in-loop
      if (await canEdit(candidate.Id, uid)) { playlist = candidate; break; }
    }
    return { userId: uid, playlistId: playlist ? playlist.Id : null, entries: playlist ? await fetchEntries(playlist.Id) : [] };
  }

  /** The cached watchlist, loaded once per session and user. */
  function loadWatchlist() {
    if (watchCache && watchCache.userId === userId()) return Promise.resolve(watchCache);
    if (!watchLoading) {
      watchLoading = fetchWatchlist()
        .then((cache) => { watchCache = cache; return cache; })
        .finally(() => { watchLoading = null; });
    }
    return watchLoading;
  }

  /** Re-reads the entries after a change; if that read fails, keeps a best guess without entry ids. */
  async function refreshEntries(playlistId, guess) {
    try { return await fetchEntries(playlistId); } catch { return guess; }
  }

  async function addToWatchlist(id) {
    const cache = await loadWatchlist();
    if (cache.entries.some(matches(id))) return;
    const guess = [...cache.entries, { itemId: id, seriesId: '', entryId: '' }];
    if (!cache.playlistId) {
      const res = await window.KinoServer.api('/Playlists', {
        // Private: a watchlist is personal, other people on the server must not see it.
        method: 'POST', body: { Name: WATCHLIST_NAME, Ids: [id], UserId: cache.userId, MediaType: 'Video', IsPublic: false },
      });
      if (!res?.Id) throw new Error(t('Le serveur n’a pas créé la liste « À voir ».'));
      watchCache = { ...cache, playlistId: res.Id, entries: await refreshEntries(res.Id, guess) };
      return;
    }
    await window.KinoServer.api(`/Playlists/${q(cache.playlistId)}/Items?ids=${q(id)}&userId=${q(cache.userId)}`, { method: 'POST' });
    watchCache = { ...cache, entries: await refreshEntries(cache.playlistId, guess) };
  }

  async function removeFromWatchlist(id) {
    const cache = await loadWatchlist();
    if (!cache.playlistId) return;
    // Fresh read: the entry ids are only known to the server.
    const entries = await fetchEntries(cache.playlistId);
    const entryIds = entries.filter(matches(id)).map((e) => e.entryId).filter(Boolean);
    if (entryIds.length) {
      await window.KinoServer.api(`/Playlists/${q(cache.playlistId)}/Items?entryIds=${entryIds.map(q).join(',')}`, { method: 'DELETE' });
    }
    watchCache = { ...cache, entries: entries.filter((e) => !matches(id)(e)) };
  }

  // ---------- Markup ----------

  function seasonsHTML(f, season) {
    const tabs = Array.from({ length: f.seasons }, (_, i) =>
      `<button class="chip" type="button" data-season="${i + 1}" aria-pressed="${season === i + 1}">${t('Saison {n}', { n: i + 1 })}</button>`).join('');
    const eps = Array.from({ length: f.episodes }, (_, i) => {
      const current = f.resumeAt && f.resumeAt.season === season && f.resumeAt.episode === i + 1;
      return `<li><button class="episode${current ? ' is-current' : ''}" type="button" data-episode="${i + 1}">
        <span class="ep-num">${String(i + 1).padStart(2, '0')}</span>
        <span class="ep-title">${current ? t('Épisode {n} · en cours', { n: i + 1 }) : t('Épisode {n}', { n: i + 1 })}</span>
        <span class="ep-time">${S.duration(f.runtime)}</span></button></li>`;
    }).join('');
    return `<div class="chips" role="group" aria-label="${t('Saisons')}">${tabs}</div><ol class="episodes">${eps}</ol>`;
  }

  /** "▶ Reprendre à 1 h 12" + "Depuis le début" when there is a resume point, else "▶ Lecture". */
  function resumeActions(minutes) {
    if (!minutes) return `<button class="btn btn-primary" type="button" data-play>${UI.ICONS.play} ${t('Lecture')}</button>`;
    return `<button class="btn btn-primary" type="button" data-play>${UI.ICONS.play} ${t('Reprendre à {time}', { time: S.duration(minutes) })}</button>
        <button class="btn" type="button" data-play data-restart>${t('Depuis le début')}</button>`;
  }

  /** The primary actions: play / resume, or a request for a title not owned (demo). */
  function playActionsHTML(f) {
    const serie = S.kindOf(f) === 'serie';
    // A series on the server: pages-series.js fills the button once the episodes are loaded.
    if (S.isServer() && serie) return `<p class="small" role="status">${t('Chargement des épisodes…')}</p>`;
    if (S.isServer()) return `${resumeActions(f.progress >= MIN_RESUME_MINUTES ? f.progress : 0)}${togetherButtonHTML()}`;
    if (!f.owned) return requestButtonHTML();
    if (serie && f.resumeAt) {
      return `<button class="btn btn-primary" type="button" data-play-ep="${f.resumeAt.season}:${f.resumeAt.episode}">${UI.ICONS.play} ${t('Reprendre · S{season} É{episode}', { season: f.resumeAt.season, episode: f.resumeAt.episode })}</button>`;
    }
    if (serie) return `<button class="btn btn-primary" type="button" data-play-ep="1:1">${UI.ICONS.play} ${t('Regarder · S1 É1')}</button>`;
    return resumeActions(f.progress || 0);
  }

  /** « Regarder ensemble » (together.js): a shared session on this film, server films only. */
  function togetherButtonHTML() {
    if (!window.KinoTogether || !UI.featureOn('together')) return '';
    return `<button class="btn together-start" type="button" data-together title="${t('Pause, lecture et déplacements pour tout le monde, au même moment')}">${t('Regarder ensemble')}</button>`;
  }

  async function startTogether(btn, f) {
    if (btn.getAttribute('aria-busy') === 'true') return;
    btn.setAttribute('aria-busy', 'true');
    btn.textContent = t('Préparation de la séance…');
    try {
      await window.KinoTogether.start(f);
    } catch (e) {
      window.KinoTogether.notify(e.message || t('Impossible de lancer la séance.'));
    } finally {
      btn.removeAttribute('aria-busy');
      btn.textContent = t('Regarder ensemble');
    }
  }

  /** A title not owned (demo): it can only be requested, which needs a Kino server (pages-requests.js). */
  function requestButtonHTML() {
    if (!UI.featureOn('requests')) return '';
    return `<a class="btn btn-primary" href="#/wishlist">${UI.ICONS.plus} ${t('Demander le téléchargement')}</a>`;
  }

  function toggleInner(key, on) {
    return `${PERSONAL[key].icon(on)}<span>${esc(PERSONAL[key].label)}</span>`;
  }

  function toggleHTML(f, key) {
    const on = Boolean(f[key]);
    return `<button class="btn btn-toggle" type="button" data-toggle="${key}" aria-pressed="${on}" title="${esc(PERSONAL[key].hint(on))}">${toggleInner(key, on)}</button>`;
  }

  /** Vu / Favori / À voir, for every title in the collection (demo: owned titles only). */
  function personalHTML(f) {
    if (!f.owned) return '';
    const journal = window.KinoJournalPage && UI.featureOn('journal')
      ? `<button class="btn btn-toggle" type="button" data-journal title="${t('Noter ce film dans ton journal')}">${window.KinoJournalPage.ICONS.journal}<span>${t('Journal')}</span></button>` : '';
    const download = window.KinoDownloadsPage ? window.KinoDownloadsPage.buttonHTML(f) : '';
    return `<div class="actions-personal" role="group" aria-label="${t('Pour toi')}">
      ${Object.keys(PERSONAL).map((key) => toggleHTML(f, key)).join('')}${journal}${download}</div>`;
  }

  function metaLine(f, serie) {
    // A server series counts its seasons once its episodes are loaded (pages-series.js): the server's own
    // count can include the same season twice in an untidy library.
    const seasonsText = f.seasons && !S.isServer()
      ? `${n(f.seasons, '{n} saison', '{n} saisons')}${f.episodes ? ` · ${n(f.seasons * f.episodes, '{n} épisode', '{n} épisodes')}` : ''}` : '';
    return (serie
      ? [S.years(f), esc(f.genre), seasonsText, S.ratingLabel(f)]
      : [S.years(f), esc(f.genre), f.runtime ? S.duration(f.runtime) : '', S.ratingLabel(f)]
    ).filter(Boolean).join(' / ');
  }

  function bylineHTML(f, d, serie) {
    const knownDir = d.id !== '_unknown';
    const cast = f.cast || d.regulars || [];
    return [
      knownDir ? t(serie ? 'Créée par {name}.' : 'Réalisé par {name}.', { name: `<a href="#/director/${esc(d.id)}">${esc(d.name)}</a>` }) : '',
      cast.length ? t('Avec {cast}.', { cast: esc(cast.join(', ')) }) : '',
    ].filter(Boolean).join(' ');
  }

  function techHTML(f) {
    if (!f.owned) return '';
    const tech = S.techInfo(f);
    return `<dl class="tech">
      <div><dt>${t('Édition')}</dt><dd>${esc(tech.edition)}</dd></div>
      <div><dt>${t('Audio')}</dt><dd>${esc(tech.audio)}</dd></div>
      <div><dt>${t('Sous-titres')}</dt><dd>${esc(tech.subs)}</dd></div>
    </dl>`;
  }

  // ---------- Ratings (IMDb, Rotten Tomatoes, Metascore) from the collector's ratings.json ----------

  /** The scores are on the cover (ratings.js): here only discreet links to the two sites. */
  function ratingsInner(imdbId, r) {
    const link = (url, label) => `<a class="rating-link" href="${esc(url)}" target="_blank" rel="noopener">${label}</a>`;
    const imdb = link(`https://www.imdb.com/title/${encodeURIComponent(imdbId)}/`, t('Voir sur IMDb'));
    return r?.rtUrl ? `${imdb}${link(r.rtUrl, t('Voir sur Rotten Tomatoes'))}` : imdb;
  }

  /** Fills the row once ratings.json is read, if we are still on the same title. */
  function fillRatings(f) {
    if (!f.imdbId || !window.KinoRatings || !UI.featureOn('ratings')) return;
    window.KinoRatings.load().then(() => {
      const el = document.getElementById('film-ratings');
      if (!el || el.dataset.imdb !== f.imdbId) return;
      el.innerHTML = ratingsInner(f.imdbId, window.KinoRatings.get(f.imdbId));
      el.hidden = false;
    });
  }

  const ratingsSlot = (f) => (f.imdbId && window.KinoRatings && UI.featureOn('ratings')
    ? `<div class="ratings" id="film-ratings" data-imdb="${esc(f.imdbId)}" role="group" aria-label="${t('Notes')}" hidden></div>` : '');

  const MAX_STUDIOS = 3;
  const MAX_CAST = 12;
  const dateFR = new Intl.DateTimeFormat(window.KinoI18n.locale, { day: 'numeric', month: 'long', year: 'numeric' });

  const namesOf = (f, type) => (f.people || []).filter((p) => p.type === type).map((p) => p.name);

  function releaseText(f) {
    const d = f.premiere ? new Date(f.premiere) : null;
    return d && !Number.isNaN(d.getTime()) ? dateFR.format(d) : '';
  }

  /** « Fiche » rows: only the ones that have data. Values are escaped HTML. */
  function factRows(f, d, serie) {
    const knownDir = d.id !== '_unknown';
    return [
      [serie ? t('Création') : t('Réalisation'), knownDir ? `<a href="#/director/${esc(d.id)}">${esc(d.name)}</a>` : ''],
      [t('Scénario'), esc(namesOf(f, 'Writer').join(', '))],
      [t('Musique'), esc(namesOf(f, 'Composer').join(', '))],
      [t('Production'), esc((f.studios || []).slice(0, MAX_STUDIOS).join(', '))],
      [t('Titre original'), esc(f.original || '')],
      [t('Sortie'), esc(releaseText(f))],
    ].filter(([, value]) => value);
  }

  function factsHTML(f, d, serie) {
    const rows = factRows(f, d, serie);
    if (!rows.length) return '';
    return `<dl class="facts" aria-label="${t('Fiche')}">${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>`;
  }

  const initials = (name) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

  function actorCard(p) {
    const photo = p.image ? `<img src="${esc(p.image)}" alt="" loading="lazy">` : `<span aria-hidden="true">${esc(initials(p.name))}</span>`;
    return `<li><a class="cast-card" href="#/person/${esc(p.id)}">
      <span class="cast-photo">${photo}</span>
      <span class="cast-name">${esc(p.name)}</span>${p.role ? `<span class="cast-role">${esc(p.role)}</span>` : ''}</a></li>`;
  }

  /** Server titles: linked cards; demo titles: plain names from `cast`. */
  function castHTML(f) {
    const actors = (f.people || []).filter((p) => p.type === 'Actor' || p.type === 'GuestStar').slice(0, MAX_CAST);
    const body = actors.length
      ? `<ul class="cast-list">${actors.map(actorCard).join('')}</ul>`
      : ((f.cast || []).length ? `<p class="cast-plain">${esc(f.cast.join(', '))}</p>` : '');
    return body ? `<section class="section" aria-labelledby="cast-title">
      <div class="section-head"><h2 id="cast-title">${t('Distribution')}</h2></div>${body}</section>` : '';
  }

  function articleHTML(f, d, serie) {
    const byline = bylineHTML(f, d, serie);
    return `<article class="film" aria-labelledby="film-title">
      <div>
        <p class="eyebrow">${esc(S.origLine(f))}</p>
        <h1 class="display film-title" id="film-title">${esc(f.title)}</h1>
        <p class="meta">${metaLine(f, serie)}</p>
        ${window.KinoBadges ? window.KinoBadges.html(f) : ''}
        ${ratingsSlot(f)}
        <p class="synopsis">${esc(f.synopsis)}</p>
        ${byline ? `<p class="byline">${byline}</p>` : ''}
        ${f.owned ? '' : `<p class="missing-note">${t('Ce titre n\'est pas dans ta collection. Kino le connaît grâce à la filmographie de {name}.', { name: esc(d.name) })}</p>`}
        <div class="actions"><div class="actions-play" id="film-play">${playActionsHTML(f)}</div>${personalHTML(f)}</div>
        ${f.owned && !serie && S.isServer() ? '<div class="film-versions" id="film-versions" hidden></div>' : ''}
        <p class="personal-status" id="personal-status" role="status"></p>
        ${f.owned ? `<p class="jr-film-line" id="film-journal" data-film="${esc(f.id)}" hidden></p>` : ''}
        ${f.owned && UI.featureOn('map') ? `<a class="map-link" href="#/map/film/${esc(f.id)}"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="12" cy="12" r="3"/><circle cx="4.5" cy="5" r="2"/><circle cx="19.5" cy="5" r="2"/><circle cx="19" cy="19.5" r="2"/><path d="M6 6.4l3.8 3.8M18 6.4l-3.8 3.8M17.6 18l-3.5-3.7"/></svg>${t('Carte des liens avec le reste de ta collection')}</a>` : ''}
        ${factsHTML(f, d, serie)}
        ${techHTML(f)}
      </div>
      <div class="film-cover">${UI.thumb(f)}</div>
    </article>`;
  }

  // ---------- Personal actions: optimistic toggles ----------

  function setToggle(btn, key, on, busy) {
    btn.setAttribute('aria-pressed', String(on));
    btn.setAttribute('aria-disabled', String(busy));
    btn.setAttribute('aria-busy', String(busy));
    btn.title = PERSONAL[key].hint(on);
    btn.innerHTML = toggleInner(key, on);
  }

  function say(text) {
    const el = document.getElementById('personal-status');
    if (el) el.textContent = text;
  }

  /** Saves the new state in the store; marking as watched also forgets the resume point. */
  function commit(id, key, on) {
    // Like the server: marking as watched counts at least one view, unmarking resets the count.
    const watched = { played: true, progress: 0, positionTicks: 0, resumeAt: null, playCount: Math.max(1, S.filmById[id]?.playCount || 0) };
    const patch = key === 'played' ? (on ? watched : { played: false, playCount: 0 }) : { [key]: on };
    const f = S.updateFilm(id, patch);
    const play = document.getElementById('film-play');
    if (key === 'played' && play) play.innerHTML = playActionsHTML(f);
  }

  /** Flips the button at once, asks the server, rolls back with a short message if it refuses. */
  async function toggle(btn, id, pending) {
    const key = btn.dataset.toggle;
    if (!PERSONAL[key] || pending.has(key)) return;
    const before = Boolean(S.filmById[id]?.[key]);
    const next = !before;
    pending.add(key);
    setToggle(btn, key, next, true);
    say('');
    // The page may have been redrawn while the server answered (window resized…): update the live button.
    const live = () => (document.contains(btn) ? btn : document.querySelector(`[data-toggle="${key}"]`));
    try {
      if (S.isServer()) await PERSONAL[key].send(id, next);
      commit(id, key, next);
      if (live()) setToggle(live(), key, next, false);
    } catch (err) {
      if (live()) setToggle(live(), key, before, false);
      say(`${PERSONAL[key].fail(next)} ${err?.message || ''}`.trim());
    } finally {
      pending.delete(key);
    }
  }

  /** Server: reads the « À voir » membership once the page is shown. */
  function syncWatchlist(id, pending) {
    const btn = document.querySelector('[data-toggle="watchlist"]');
    if (!S.isServer() || !btn) return;
    pending.add('watchlist');
    btn.setAttribute('aria-busy', 'true');
    loadWatchlist()
      .then((cache) => {
        const on = cache.entries.some(matches(id));
        if (Boolean(S.filmById[id]?.watchlist) !== on) S.updateFilm(id, { watchlist: on });
        if (document.contains(btn)) setToggle(btn, 'watchlist', on, false);
      })
      .catch(() => {
        if (document.contains(btn)) { btn.setAttribute('aria-busy', 'false'); say(t('Ta liste « À voir » n’a pas pu être chargée.')); }
      })
      .finally(() => pending.delete('watchlist'));
  }

  // ---------- Page ----------

  function bindEvents(id, state) {
    const pending = new Set();
    const current = () => S.filmById[id];
    document.getElementById('main').addEventListener('click', (e) => {
      const btn = e.target.closest('button');
      if (!btn) return;
      if (btn.dataset.toggle) { toggle(btn, id, pending); return; }
      if (btn.hasAttribute('data-play')) {
        UI.openPlayer(current(), { restart: btn.hasAttribute('data-restart'), sourceEl: document.querySelector('.film-cover .thumb') });
      }
      if (btn.dataset.playEp) {
        const [se, ep] = btn.dataset.playEp.split(':').map(Number);
        UI.openPlayer(current(), { episode: { season: se, episode: ep } });
      }
      if (btn.dataset.episode) UI.openPlayer(current(), { episode: { season: state.season, episode: Number(btn.dataset.episode) } });
      if (btn.dataset.season) {
        state.season = Number(btn.dataset.season);
        document.getElementById('seasons').innerHTML = seasonsHTML(current(), state.season);
      }
      if (btn.hasAttribute('data-together')) startTogether(btn, current());
      if (btn.hasAttribute('data-download')) {
        if (window.KinoDownloads?.get(id)) S.go('#/downloads'); else window.KinoDownloadsPage?.openDownload(current());
      }
      if (btn.hasAttribute('data-journal')) {
        window.KinoJournalPage?.openEditor({ film: current(), onSaved: () => window.KinoJournalPage.mountFilm(current()) });
      }
    });
    syncWatchlist(id, pending);
  }

  /** A series of the library: a new season, or episodes missing or deleted, can be asked for. */
  function askMoreLinkHTML(f) {
    const href = UI.featureOn('requests') ? window.KinoSeries.askMoreHref(f) : '';
    return href ? `<a class="small" id="ask-more" href="${esc(href)}">${t('Demander d’autres épisodes')}</a>` : '';
  }

  /** Once the episodes are there: a finished series the library has whole needs no « Demander d'autres épisodes ». */
  async function refineAskMore(f, data) {
    const link = document.getElementById('ask-more');
    if (!link || !data || !window.KinoRequests) return;
    const hash = location.hash;
    try {
      const details = await window.KinoRequests.title('tv', Number(f.tmdbId));
      if (location.hash !== hash || !window.KinoSeries.hasAllEpisodes(details, data.episodes)) return;
      link.outerHTML = `<span class="small muted">${t('Tu as déjà tous les épisodes')}</span>`;
    } catch { /* the link stays */ }
  }

  function renderFilm(id) {
    const f = S.filmById[id];
    if (!f || !S.allowed(f)) { window.KinoPages.renderNotFound(); return; }
    const d = S.dirById[f.dir];
    const serie = S.kindOf(f) === 'serie';
    const others = d.id !== '_unknown' ? S.filmsOf(d.id).filter((o) => o.id !== f.id) : [];
    const state = { season: f.resumeAt ? f.resumeAt.season : 1 };
    const serverSeries = serie && S.isServer() && Boolean(window.KinoSeriesPage);

    UI.page('library', `<div class="page">
      <button class="back" type="button" data-action="back">${UI.ICONS.back} ${t('Retour')}</button>
      ${articleHTML(f, d, serie)}
      ${castHTML(f)}
      ${serverSeries ? `<section class="section" aria-labelledby="eps-title">
        <div class="section-head"><h2 id="eps-title">${t('Épisodes')}</h2>${askMoreLinkHTML(f)}</div>
        <div id="seasons"><p class="muted">${t('Chargement des épisodes…')}</p></div>
      </section>` : ''}
      ${serie && !serverSeries && f.owned && f.episodes ? `<section class="section" aria-labelledby="eps-title">
        <div class="section-head"><h2 id="eps-title">${t('Épisodes')}</h2></div>
        <div id="seasons">${seasonsHTML(f, state.season)}</div>
      </section>` : ''}
      ${others.length ? `<section class="section" aria-labelledby="more-title">
        <div class="section-head"><h2 id="more-title">${t('Du même auteur')}</h2><a class="small" href="#/director/${esc(d.id)}">${t('Filmographie')}</a></div>
        <div class="cover-grid small">${others.map(UI.gridItem).join('')}</div>
      </section>` : ''}
    </div>`);
    S.setAmbient(f.color);
    bindEvents(id, state);
    fillRatings(f);
    if (f.owned && UI.featureOn('journal')) window.KinoJournalPage?.mountFilm(f);
    if (document.querySelector('[data-download]')) window.KinoDownloadsPage.mountFilm(f);
    if (f.owned && !serie && S.isServer()) window.KinoVersions?.mountFilm(f);
    if (serverSeries) window.KinoSeriesPage.mount(f).then((data) => refineAskMore(f, data)).catch(() => {});
  }

  window.KinoFilmPage = { renderFilm };
})();
