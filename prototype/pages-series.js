// Kino prototype: a series on the Kino server, on its title page (pages-film.js).
// The play button knows where the viewer is (resume, next episode, from the start); below, the
// seasons and their episodes. An episode plays in Kino's player, with buttons for the episode before and
// after, and the next one starts by itself at the end.
// « Lecture aléatoire » plays the whole series, or one season, in a random order, each episode once. Each episode, and
// each season at once, can be marked seen or not seen. Each episode, or a whole season, can be downloaded
// to watch without a connection (pages-downloads.js).
// API: window.KinoSeriesPage = { mount(series) → its { seasons, episodes } once drawn, resume(series, episodeId) }.
(function () {
  'use strict';

  const S = window.KinoStore;
  const UI = window.KinoUI;
  const K = window.KinoSeries;
  const { esc } = window.KinoArt;
  const { t, n } = window.KinoI18n;

  const TICKS_PER_MINUTE = 600_000_000;
  const BONUS = 0;
  const CHECK_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';
  const SHUFFLE_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 3h5v5M4 20 21 3M21 16v5h-5M15 15l6 6M4 4l5 5"/></svg>';

  /** The episodes of the whole series, bonus videos aside (all of them for a series made only of bonus). */
  function wholeSeries(data) {
    const main = data.seasons.filter((x) => x.number !== BONUS).flatMap((x) => x.episodes);
    return main.length ? main : data.episodes;
  }

  // ---------- Downloads (downloads.js, pages-downloads.js) ----------

  const DL = () => window.KinoDownloads;
  const canDownload = () => Boolean(window.KinoDownloadsPage && DL()?.supported() && S.isServer() && !S.state.offline && UI.featureOn('downloads'));

  /** An episode as a download takes it: the player's title, with the series' poster and name. */
  const downloadable = (series, ep) => ({
    film: { ...K.toPlayable(series, ep), poster: series.poster || null, seriesTitle: series.title },
    series: DL().episodeMeta(series, ep, K.label(ep)),
  });

  /** The inside of an episode's download button, for where its download is. */
  function dlInner(ep) {
    const r = DL().list().find((x) => x.filmId === ep.id);
    const name = `${K.label(ep)}${ep.name ? ` ${ep.name}` : ''}`;
    const icons = window.KinoDownloadsPage.ICONS;
    if (!r) return { html: icons.download, label: t('Télécharger {name}', { name }), state: '' };
    if (r.status === 'done') return { html: icons.done, label: t('{name} : sur cet appareil', { name }), state: 'done' };
    if (r.status === 'downloading') {
      const p = r.expected ? Math.min(99, Math.floor((r.bytes / r.expected) * 100)) : 0;
      return { html: `<span class="series-ep-dl-pct">${p}</span>`, label: t('{name} : téléchargement, {p} %', { name, p }), state: 'busy' };
    }
    if (r.status === 'queued') return { html: icons.download, label: t('{name} : en attente de téléchargement', { name }), state: 'queued' };
    return { html: icons.download, label: t('{name} : le téléchargement a échoué', { name }), state: 'failed' };
  }

  function dlButtonHTML(ep) {
    if (!canDownload()) return '';
    const d = dlInner(ep);
    return `<button class="series-ep-dl" type="button" data-series-dl="${esc(ep.id)}" data-state="${d.state}" aria-label="${esc(d.label)}" title="${esc(d.label)}">${d.html}</button>`;
  }

  /** « Télécharger la saison », for the episodes of the season not on this device yet. */
  function dlSeasonHTML(season) {
    if (!canDownload()) return '';
    const icons = window.KinoDownloadsPage.ICONS;
    const mine = new Set(DL().list().map((r) => r.filmId));
    const left = season.episodes.filter((ep) => !mine.has(ep.id)).length;
    if (!left) return `<button class="btn" type="button" data-series-dl-season="${season.number}" data-all>${icons.done} ${t('Saison téléchargée')}</button>`;
    const text = left === season.episodes.length ? t('Télécharger la saison') : t('Télécharger les {left} autres', { left });
    return `<button class="btn" type="button" data-series-dl-season="${season.number}">${icons.download} ${text}</button>`;
  }

  /** Keeps the download buttons of the page in step with the downloads (progress, end). */
  function watchDownloads(view) {
    if (!canDownload()) return;
    const off = DL().onChange(() => {
      const list = document.getElementById('seasons');
      if (!list || !document.contains(list)) { off(); return; }
      list.querySelectorAll('[data-series-dl]').forEach((btn) => {
        const ep = view.data.episodes.find((x) => x.id === btn.dataset.seriesDl);
        if (!ep) return;
        const d = dlInner(ep);
        if (btn.dataset.state !== d.state || d.state === 'busy') { btn.innerHTML = d.html; btn.dataset.state = d.state; }
        btn.setAttribute('aria-label', d.label);
        btn.title = d.label;
      });
      const seasonBtn = list.querySelector('[data-series-dl-season]');
      const season = seasonBtn && view.data.seasons.find((x) => x.number === Number(seasonBtn.dataset.seriesDlSeason));
      if (!season) return;
      const tmp = document.createElement('template');
      tmp.innerHTML = dlSeasonHTML(season).trim();
      const fresh = tmp.content.firstElementChild;
      if (!fresh || fresh.textContent === seasonBtn.textContent) return;
      const hadFocus = document.activeElement === seasonBtn;
      seasonBtn.replaceWith(fresh);
      if (hadFocus) fresh.focus({ preventScroll: true });
    });
  }

  function downloadEpisode(series, view, id) {
    const ep = view.data.episodes.find((x) => x.id === id);
    if (!ep) return;
    if (DL().get(id)) { S.go('#/downloads'); return; }
    const { film, series: meta } = downloadable(series, ep);
    window.KinoDownloadsPage.openDownload(film, { series: meta });
  }

  function downloadSeason(series, view, number, all) {
    if (all) { S.go('#/downloads'); return; }
    const season = view.data.seasons.find((x) => x.number === number);
    if (!season) return;
    const mine = new Set(DL().list().map((r) => r.filmId));
    const episodes = season.episodes.filter((ep) => !mine.has(ep.id)).map((ep) => downloadable(series, ep));
    window.KinoDownloadsPage.openSeasonDownload(season.name, episodes);
  }

  // ---------- Markup ----------

  function shuffleAllHTML(data) {
    if (wholeSeries(data).length < 2) return '';
    return `<button class="btn" type="button" data-series-shuffle="all" title="${t('Toute la série, dans un ordre au hasard')}">${SHUFFLE_ICON} ${t('Lecture aléatoire')}</button>`;
  }

  function playHTML(next, data) {
    if (!next) return `<p class="small">${t('Aucun épisode de cette série n’est encore sur le serveur.')}</p>`;
    const { episode: ep, mode } = next;
    const at = Math.round(ep.positionTicks / TICKS_PER_MINUTE);
    const text = {
      resume: t('Reprendre {label} à {time}', { label: K.label(ep), time: S.duration(at) }),
      next: t('Regarder {label}', { label: K.label(ep) }),
      start: t('Regarder {label}', { label: K.label(ep) }),
      again: t('Revoir depuis {label}', { label: K.label(ep) }),
    }[mode];
    const restart = mode === 'resume'
      ? `<button class="btn" type="button" data-series-ep="${esc(ep.id)}" data-from-start>${esc(t('{label} depuis le début', { label: K.label(ep) }))}</button>` : '';
    return `<button class="btn btn-primary" type="button" data-series-ep="${esc(ep.id)}"${mode === 'again' ? ' data-from-start' : ''}>${UI.ICONS.play} ${esc(text)}</button>${restart}${shuffleAllHTML(data)}`;
  }

  function statusOf(ep) {
    if (ep.played) return `<span class="series-ep-seen">✓ ${t('Vu')}</span>`;
    if (!ep.positionTicks || !ep.runtime) return '';
    const left = Math.max(1, ep.runtime - Math.round(ep.positionTicks / TICKS_PER_MINUTE));
    return `<span class="series-ep-left">${esc(t('Reste {time}', { time: S.duration(left) }))}</span>`;
  }

  function episodeHTML(ep, currentId) {
    const ratio = ep.runtimeTicks && ep.positionTicks ? Math.min(1, ep.positionTicks / ep.runtimeTicks) : 0;
    const pic = ep.image
      ? `<img src="${esc(ep.image)}" alt="" loading="lazy">`
      : `<span class="series-ep-pic-icon" aria-hidden="true">${UI.ICONS.play}</span>`;
    const current = ep.id === currentId;
    const meta = [ep.runtime ? esc(S.duration(ep.runtime)) : '', statusOf(ep), current ? `<span class="series-ep-now">${t('À regarder')}</span>` : '']
      .filter(Boolean).join(' · ');
    const mark = `<button class="series-ep-mark" type="button" data-series-mark="${esc(ep.id)}" aria-pressed="${ep.played}"
      title="${ep.played ? t('Vu : cliquer pour le marquer comme non vu') : t('Marquer comme vu')}">${CHECK_ICON}<span class="visually-hidden">${esc(t('Vu : {label} {name}', { label: K.label(ep), name: ep.name || '' }))}</span></button>`;
    const dl = dlButtonHTML(ep);
    return `<li class="series-ep-row${dl ? ' has-dl' : ''}"><button class="series-ep${current ? ' is-current' : ''}${ep.played ? ' is-seen' : ''}" type="button" data-series-ep="${esc(ep.id)}">
      <span class="series-ep-pic">${pic}${ratio ? `<span class="series-ep-bar" aria-hidden="true"><span style="width:${(ratio * 100).toFixed(1)}%"></span></span>` : ''}</span>
      <span class="series-ep-main">
        <span class="series-ep-name"><span class="series-ep-num">${esc(String(ep.number || ''))}</span>${esc(ep.name || K.label(ep))}</span>
        ${meta ? `<span class="series-ep-meta">${meta}</span>` : ''}
        ${ep.overview ? `<span class="series-ep-overview">${esc(ep.overview)}</span>` : ''}
      </span>
    </button>${dl}${mark}</li>`;
  }

  /** « 6 saisons · 416 épisodes · 32 bonus », counted from the episodes themselves. */
  function summaryHTML(data) {
    const regular = data.seasons.filter((s) => s.number !== 0);
    const count = regular.reduce((sum, s) => sum + s.episodes.length, 0);
    const bonus = data.seasons.find((s) => s.number === 0)?.episodes.length || 0;
    const parts = [regular.length ? n(regular.length, '{n} saison', '{n} saisons') : '', count ? n(count, '{n} épisode', '{n} épisodes') : '', bonus ? t('{bonus} bonus', { bonus }) : ''];
    return `<p class="muted series-summary">${parts.filter(Boolean).join(' · ')}</p>`;
  }

  function seasonsHTML(data, season, currentId) {
    if (!data.seasons.length) return `<p class="muted">${t('Aucun épisode pour l’instant.')}</p>`;
    const shown = data.seasons.find((s) => s.number === season) || data.seasons[0];
    const tabs = data.seasons.length > 1
      ? `<div class="chips" role="group" aria-label="${t('Saisons')}">${data.seasons.map((s) =>
        `<button class="chip" type="button" data-series-season="${s.number}" aria-pressed="${s.number === shown.number}">${esc(s.name)}</button>`).join('')}</div>`
      : '';
    const seen = shown.episodes.filter((ep) => ep.played).length;
    const shuffleBtn = shown.episodes.length > 1
      ? `<button class="btn series-shuffle" type="button" data-series-shuffle="season" data-season="${shown.number}">${SHUFFLE_ICON} ${esc(t('Aléatoire : {name}', { name: shown.name }))}</button>` : '';
    const allSeen = seen === shown.episodes.length;
    const markSeason = `<button class="btn" type="button" data-series-mark-season="${shown.number}" data-seen="${!allSeen}">${CHECK_ICON} ${allSeen ? t('Tout marquer non vu') : t('Tout marquer vu')}</button>`;
    return `${summaryHTML(data)}${tabs}
      <div class="series-tools">
        <p class="small series-count">${n(shown.episodes.length, '{n} épisode', '{n} épisodes')}${seen ? ` · ${n(seen, '{n} vu', '{n} vus')}` : ''}</p>
        <span class="series-tools-actions">${markSeason}${shuffleBtn}${dlSeasonHTML(shown)}</span>
      </div>`
      + `<ol class="series-eps">${shown.episodes.map((ep) => episodeHTML(ep, currentId)).join('')}</ol>`;
  }

  // ---------- Playing ----------

  const epLabel = (ep, random) => `${random ? `${t('Au hasard')} · ` : ''}${K.label(ep)}${ep.name ? ` · ${ep.name}` : ''}`;

  /**
   * The player's « Épisode précédent » / « Épisode suivant » (dock buttons, end card) for `ep`.
   * In order: the episodes around it. In random play (`random`, series.js randomStart): « suivant »
   * draws an episode not watched yet in this session (none once all are seen); « précédent » goes back
   * to the one watched before. Random episodes start from their beginning.
   */
  function navHooks(series, data, ep, random) {
    const hook = (other, nextRandom) => other && {
      label: epLabel(other, Boolean(random)),
      open: () => play(series, data, other, { restart: Boolean(random), random: nextRandom }),
    };
    if (!random) {
      return { next: hook(K.nextAfter(data.episodes, ep.id)), prev: hook(K.prevBefore(data.episodes, ep.id)) };
    }
    const ahead = K.randomNext(random);
    const back = K.randomPrev(random);
    return {
      next: ahead && hook(ahead.history[ahead.at], ahead),
      prev: back && hook(back.history[back.at], back),
    };
  }

  function play(series, data, ep, { restart, random = null }) {
    const { next, prev } = navHooks(series, data, ep, random);
    window.KinoPlayer.open(K.toPlayable(series, ep), { restart, next: next || null, prev: prev || null });
  }

  /** « Lecture aléatoire »: the whole series or one season, in a new random order each time. */
  function shuffle(series, data, scope, season) {
    const list = scope === 'all' ? wholeSeries(data) : data.seasons.find((x) => x.number === season)?.episodes || [];
    const random = K.randomStart(K.shuffled(list));
    if (random) play(series, data, random.history[0], { restart: true, random });
  }

  // ---------- Seen / not seen ----------

  /** The page again, after the episodes changed: play button, episode list, focus kept on `focusSel`. */
  function repaint(view, focusSel) {
    const { data } = view;
    const next = K.upNext(data.episodes);
    view.currentId = next?.episode.id || '';
    document.getElementById('film-play').innerHTML = playHTML(next, data);
    document.getElementById('seasons').innerHTML = seasonsHTML(data, view.season, view.currentId);
    if (focusSel) document.querySelector(focusSel)?.focus({ preventScroll: true });
  }

  function withEpisodes(data, episodes) {
    const byId = new Map(episodes.map((ep) => [ep.id, ep]));
    return { episodes, seasons: data.seasons.map((x) => ({ ...x, episodes: x.episodes.map((ep) => byId.get(ep.id)) })) };
  }

  /**
   * Marks episodes seen or not: on the page at once, then on the server. If the server refuses,
   * the page goes back to what it was and says so.
   */
  async function mark(series, view, ids, seen, focusSel, done) {
    const status = document.getElementById('series-status');
    const before = view.data;
    view.data = withEpisodes(before, K.withSeen(before.episodes, ids, seen));
    repaint(view, focusSel);
    try {
      await K.saveSeen(ids, seen);
      // « Reprendre » and « À suivre » on the home page follow; they stay as they were if this fails.
      K.sync(series.id).catch(() => {});
      if (status) status.textContent = done;
    } catch (e) {
      view.data = before;
      if (document.contains(document.getElementById('seasons'))) repaint(view, focusSel);
      if (status) status.textContent = `${t('Le serveur n’a pas enregistré ce changement.')} ${e.message || ''}`;
    }
  }

  function markEpisode(series, view, id) {
    const ep = view.data.episodes.find((x) => x.id === id);
    if (!ep) return;
    const seen = !ep.played;
    mark(series, view, [id], seen, `[data-series-mark="${CSS.escape(id)}"]`,
      seen ? t('{label} marqué comme vu.', { label: K.label(ep) }) : t('{label} marqué comme non vu.', { label: K.label(ep) }));
  }

  function markSeason(series, view, number, seen) {
    const season = view.data.seasons.find((x) => x.number === number);
    const ids = (season?.episodes || []).filter((ep) => ep.played !== seen).map((ep) => ep.id);
    if (!ids.length) return;
    const count = ids.length;
    const vars = { name: season.name };
    const message = seen
      ? n(count, '{name} : {n} épisode marqué comme vu.', '{name} : {n} épisodes marqués comme vus.', vars)
      : n(count, '{name} : {n} épisode marqué comme non vu.', '{name} : {n} épisodes marqués comme non vus.', vars);
    mark(series, view, ids, seen, `[data-series-mark-season="${number}"]`, message);
  }

  // ---------- Page ----------

  function bind(series, view) {
    document.getElementById('main').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-series-ep], [data-series-season], [data-series-shuffle], [data-series-mark], [data-series-mark-season], [data-series-dl], [data-series-dl-season]');
      if (!btn) return;
      const { data } = view;
      if (btn.dataset.seriesDl) { downloadEpisode(series, view, btn.dataset.seriesDl); return; }
      if (btn.dataset.seriesDlSeason) { downloadSeason(series, view, Number(btn.dataset.seriesDlSeason), btn.hasAttribute('data-all')); return; }
      if (btn.dataset.seriesMark) { markEpisode(series, view, btn.dataset.seriesMark); return; }
      if (btn.dataset.seriesMarkSeason) { markSeason(series, view, Number(btn.dataset.seriesMarkSeason), btn.dataset.seen === 'true'); return; }
      if (btn.dataset.seriesShuffle) { shuffle(series, data, btn.dataset.seriesShuffle, Number(btn.dataset.season)); return; }
      if (btn.dataset.seriesSeason) {
        view.season = Number(btn.dataset.seriesSeason);
        document.getElementById('seasons').innerHTML = seasonsHTML(data, view.season, view.currentId);
        document.querySelector(`#seasons [data-series-season="${view.season}"]`)?.focus({ preventScroll: true });
        return;
      }
      const ep = data.episodes.find((x) => x.id === btn.dataset.seriesEp);
      if (ep) play(series, data, ep, { restart: btn.hasAttribute('data-from-start') });
    });
  }

  /** Loads the episodes and fills the play button and the episode list of the title page. */
  async function mount(series) {
    const hash = location.hash;
    const playEl = document.getElementById('film-play');
    const listEl = document.getElementById('seasons');
    if (!playEl || !listEl) return;
    listEl.setAttribute('aria-busy', 'true');
    let data;
    try {
      data = await K.load(series);
    } catch (e) {
      if (location.hash !== hash) return;
      playEl.innerHTML = '';
      listEl.removeAttribute('aria-busy');
      listEl.innerHTML = `<p class="muted" role="alert">${t('Les épisodes n’ont pas pu être chargés.')} ${esc(e.message || '')}</p>
        <button class="btn" type="button" data-series-retry>${t('Réessayer')}</button>`;
      listEl.querySelector('[data-series-retry]').addEventListener('click', () => mount(series), { once: true });
      return;
    }
    if (location.hash !== hash || !document.contains(listEl)) return;
    const next = K.upNext(data.episodes);
    const view = { data, season: next ? next.episode.season : data.seasons[0]?.number, currentId: next?.episode.id || '' };
    playEl.innerHTML = playHTML(next, data);
    listEl.innerHTML = seasonsHTML(data, view.season, view.currentId);
    listEl.removeAttribute('aria-busy');
    // Says what « vu / non vu » changed (and if the server refused it), for screen readers too.
    if (!document.getElementById('series-status')) listEl.insertAdjacentHTML('beforebegin', '<p class="small series-status" id="series-status" role="status"></p>');
    bind(series, view);
    watchDownloads(view);
    return data;
  }

  /**
   * « Reprendre » on the home page: plays the episode left in the middle, from where it stopped,
   * then the next ones. Opens the series page instead if the episode is no longer on the server.
   */
  async function resume(series, episodeId) {
    const data = await K.load(series);
    const ep = data.episodes.find((x) => x.id === episodeId);
    if (!ep) { S.go(`#/film/${series.id}`); return; }
    play(series, data, ep, { restart: false });
  }

  window.KinoSeriesPage = { mount, resume };
})();
