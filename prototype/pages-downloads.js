// Kino: « Téléchargements » (#/downloads), the films and episodes kept on this device (episodes grouped by
// series), and the dialogs that download a film, an episode or a whole season (film and series pages).
// Data: downloads.js (KinoDownloads).
// API: window.KinoDownloadsPage = { render(), openDownload(film, {series}), openSeasonDownload(seasonName, episodes),
//   mountFilm(film), buttonHTML(film), buttonInner(record), ICONS }.
(function () {
  'use strict';

  const S = window.KinoStore;
  const UI = window.KinoUI;
  const D = window.KinoDownloads;
  const { esc } = window.KinoArt;

  const stroke = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const ICONS = {
    download: stroke('<path d="M12 4v11M7 10.5l5 5 5-5M5 19.5h14"/>'),
    done: stroke('<path d="M5 19.5h14M8 11l3 3 5-6"/>'),
  };
  const REPAINT_MS = 400;
  const percent = (r) => (r.expected ? Math.min(99, Math.floor((r.bytes / r.expected) * 100)) : 0);
  let posters = {}; // filmId -> stored poster (object URL), filled without a connection
  /** The title to show and play for a download: the library's, else the copy kept with it (episodes). */
  function filmOf(r) {
    const base = S.filmById[r.filmId] || { ...r.film, owned: true, dir: r.film.dir in S.dirById ? r.film.dir : '_unknown' };
    return S.state.offline && !S.filmById[r.filmId] ? { ...base, poster: posters[r.filmId] || null } : base;
  }

  // ---------- Film page: the « Télécharger » button ----------

  /** The button's inside for the film's state on this device. */
  function buttonInner(r) {
    if (!r) return `${ICONS.download}<span>Télécharger</span>`;
    if (r.status === 'done') return `${ICONS.done}<span>Sur cet appareil</span>`;
    if (r.status === 'downloading') return `${ICONS.download}<span>Téléchargement… ${percent(r)} %</span>`;
    if (r.status === 'queued') return `${ICONS.download}<span>En attente</span>`;
    return `${ICONS.download}<span>Échec du téléchargement</span>`;
  }

  /** « Télécharger », for a film of the server's library, where this browser can keep films. */
  function buttonHTML(film) {
    if (!D?.supported() || !S.isServer() || S.state.offline || !UI.featureOn('downloads') || S.kindOf(film) === 'serie' || !film.owned) return '';
    const r = D.get(film.id);
    return `<button class="btn btn-toggle" type="button" data-download aria-pressed="${r?.status === 'done'}">${buttonInner(r)}</button>`;
  }

  /** Keeps the film page's button in step with the download (progress, end). */
  function mountFilm(film) {
    const btn = document.querySelector('[data-download]');
    if (!btn) return;
    const paint = () => {
      if (!btn.isConnected) { off(); return; }
      const r = D.get(film.id) && D.list().find((x) => x.filmId === film.id);
      btn.innerHTML = buttonInner(r);
      btn.setAttribute('aria-pressed', String(r?.status === 'done'));
    };
    const off = D.onChange(paint);
  }

  // ---------- The download dialog ----------

  /** The qualities the owner allows (features.js « Qualité la plus haute permise »), lightest first. */
  function allowedQualities() {
    const keys = Object.keys(D.QUALITIES);
    const max = keys.indexOf(window.KinoFeatures?.option('downloadsMaxQuality'));
    return max < 0 ? keys : keys.slice(0, max + 1);
  }

  function qualityHTML(film, info) {
    const minutes = film.runtime || Math.round(window.KinoPlayback.ticksToSeconds(info.durationTicks) / 60);
    const keys = allowedQualities();
    const chosen = keys.includes(D.DEFAULT_QUALITY) ? D.DEFAULT_QUALITY : keys[keys.length - 1];
    const options = keys.map((key) => [key, D.QUALITIES[key]]).map(([key, q]) => `<option value="${key}"${key === chosen ? ' selected' : ''}>`
      + `${esc(q.label)} · ${esc(q.detail)} · environ ${esc(D.formatSize(D.estimateBytes(key, minutes)))}</option>`).join('');
    return `<label class="dlg-field"><span>Qualité</span><select name="quality">${options}</select></label>`;
  }

  function tracksHTML(info) {
    const T = window.KinoPlayerTracks;
    const audio = T ? T.wantedAudio(info) : info.audioTracks[0]?.index;
    const sub = T ? T.initialSubtitle(info) : -1;
    const audioField = info.audioTracks.length > 1 ? `<label class="dlg-field"><span>Langue</span><select name="audio">
        ${info.audioTracks.map((t) => `<option value="${t.index}"${t.index === audio ? ' selected' : ''}>${esc(t.label)}</option>`).join('')}</select></label>` : '';
    const subField = info.subtitleTracks.length ? `<label class="dlg-field"><span>Sous-titres</span><select name="sub">
        <option value="-1">Aucun</option>
        ${info.subtitleTracks.map((t) => `<option value="${t.index}"${t.index === sub ? ' selected' : ''}>${esc(t.label)}${t.needsBurnIn ? ' · incrustés dans l’image' : ''}</option>`).join('')}
      </select><span class="dl-hint">Les sous-titres en texte sont tous gardés : tu pourras en changer pendant la lecture.</span></label>` : '';
    return audioField + subField;
  }

  /**
   * The dialog's form. `what`: { heading (the film, or « Série · S1 É3 »), minutes (all of it), info (the
   * tracks to offer: the film's, or the season's first episode's), count (episodes; 0 for one title) }.
   */
  function dialogHTML(titleId, what, free) {
    const sameTracks = what.count > 1 ? '<p class="dl-hint">La langue et les sous-titres choisis valent pour chaque épisode, quand il les a.</p>' : '';
    return `<form class="dlg-body" novalidate>
      <h2 class="dlg-title" id="${titleId}">Télécharger</h2>
      <p class="jr-dialog-film display">${esc(what.heading)}</p>
      ${qualityHTML({ runtime: what.minutes }, what.info)}
      ${tracksHTML(what.info)}${sameTracks}
      <p class="dl-hint">${free != null ? `Il reste ${esc(D.formatSize(free))} sur cet appareil. ` : ''}${D.inApp()
        ? 'Le téléphone s’en charge tout seul, même écran éteint ou Kino fermé : suis-le dans les notifications.'
        : `Le serveur prépare ${what.count > 1 ? 'chaque épisode' : 'la vidéo'} pendant qu’${what.count > 1 ? 'il' : 'elle'} arrive :
        garde Kino ouvert jusqu’à la fin (l’écran reste allumé tout seul).`}</p>
      <p class="jr-error" role="alert" hidden></p>
      <div class="dlg-actions"><button class="btn" type="button" data-cancel>Annuler</button>
        <button class="btn btn-primary" type="submit">${ICONS.download} Télécharger${what.count > 1 ? ` ${what.count} épisodes` : ''}</button></div>
    </form>`;
  }

  function failDialog(err) {
    const box = UI.dialog((titleId) => `<div class="dlg-body"><h2 class="dlg-title" id="${titleId}">Téléchargement impossible</h2>
      <p>${esc(err?.message || 'Le serveur ne répond pas.')}</p><div class="dlg-actions"><button class="btn btn-primary" type="button" data-cancel>Fermer</button></div></div>`);
    box.querySelector('[data-cancel]').addEventListener('click', () => box.close());
    box.querySelector('[data-cancel]').focus();
  }

  /**
   * Shows the dialog for `what` (dialogHTML); on « Télécharger », calls `go(choice, say)` with
   * { quality, audioIndex, subtitleIndex } and a function to say where it is. Closes when go resolves.
   */
  function askAndRun(what, free, go) {
    const { info } = what;
    const box = UI.dialog((titleId) => dialogHTML(titleId, what, free));
    const form = box.querySelector('form');
    const error = form.querySelector('.jr-error');
    form.querySelector('[data-cancel]').addEventListener('click', () => box.close());
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const data = new FormData(form);
      const submit = form.querySelector('[type="submit"]');
      submit.disabled = true;
      error.hidden = true;
      const say = (message) => { submit.textContent = message; };
      try {
        await go({
          quality: String(data.get('quality') || D.DEFAULT_QUALITY),
          audioIndex: data.has('audio') ? Number(data.get('audio')) : info.audioTracks[0]?.index ?? null,
          subtitleIndex: data.has('sub') ? Number(data.get('sub')) : -1,
        }, say);
        box.close();
      } catch (err) {
        submit.disabled = false;
        submit.innerHTML = `${ICONS.download} Télécharger${what.count > 1 ? ` ${what.count} épisodes` : ''}`;
        error.textContent = err?.message || 'Le téléchargement n’a pas pu commencer.';
        error.hidden = false;
      }
    });
    form.querySelector('select[name="quality"]').focus();
  }

  /**
   * Asks the quality and the tracks, then starts the download of a film, or of one episode
   * (`series`: downloads.js episodeMeta, and `film` the episode as series.js toPlayable gives it).
   */
  async function openDownload(film, { series = null } = {}) {
    let info;
    let free;
    try {
      [info, free] = await Promise.all([window.KinoPlayback.getPlaybackInfo(film.id), D.freeSpace()]);
    } catch (err) { failDialog(err); return; }
    const heading = series ? `${series.title} · ${series.label}${series.name ? ` · ${series.name}` : ''}` : film.title;
    const minutes = film.runtime || Math.round(window.KinoPlayback.ticksToSeconds(info.durationTicks) / 60);
    askAndRun({ heading, minutes, info, count: 0 }, free, (choice) => D.start(film, info, choice, { series }));
  }

  const INFO_AT_ONCE = 4; // episodes asked to the server together, before a season starts

  /**
   * « Télécharger la saison »: one dialog for all of `episodes` ([{ film, series }] as for openDownload,
   * in watching order); the language chosen for the first applies to each (downloads.js matchTracks).
   */
  async function openSeasonDownload(seasonName, episodes) {
    if (!episodes.length) return;
    let first;
    let free;
    try {
      [first, free] = await Promise.all([window.KinoPlayback.getPlaybackInfo(episodes[0].film.id), D.freeSpace()]);
    } catch (err) { failDialog(err); return; }
    const minutes = episodes.reduce((sum, e) => sum + (e.film.runtime || 0), 0);
    const heading = `${episodes[0].series.title} · ${seasonName}`;
    askAndRun({ heading, minutes, info: first, count: episodes.length }, free, async (choice, say) => {
      const wanted = D.wantedTracks(first, choice.audioIndex, choice.subtitleIndex);
      const infos = new Array(episodes.length);
      infos[0] = first;
      let ready = 1;
      for (let i = 1; i < episodes.length; i += INFO_AT_ONCE) {
        say(`Préparation… ${ready} / ${episodes.length}`);
        await Promise.all(episodes.slice(i, i + INFO_AT_ONCE).map(async (e, j) => {
          infos[i + j] = await window.KinoPlayback.getPlaybackInfo(e.film.id).catch(() => null);
          ready += 1;
        }));
      }
      const entries = episodes.map((e, i) => infos[i] && {
        film: e.film, series: e.series, info: infos[i],
        choice: i === 0 ? choice : { quality: choice.quality, ...D.matchTracks(infos[i], wanted) },
      }).filter(Boolean);
      if (!entries.length) throw new Error('Le serveur ne répond pas : aucun épisode n’a pu être préparé.');
      await D.startAll(entries);
      const missed = episodes.length - entries.length;
      if (missed) announce(`${missed} épisode${missed > 1 ? 's' : ''} n’${missed > 1 ? 'ont' : 'a'} pas pu être préparé${missed > 1 ? 's' : ''} : réessaie plus tard.`);
    });
  }

  function announce(message) {
    const live = document.getElementById('series-status') || document.querySelector('[role="status"]');
    if (live) live.textContent = message;
  }

  // ---------- The page ----------

  /** The display name of a download: the film's title, or « S1 É3 · Le titre » for an episode. */
  const nameOf = (r) => (r.series ? `${r.series.label}${r.series.name ? ` · ${r.series.name}` : ''}` : r.film.title);
  /** The same, whole, for buttons read aloud: « Kaamelott, S1 É3 · Heat ». */
  const fullName = (r) => (r.series ? `${r.series.title}, ${nameOf(r)}` : r.film.title);

  function statusHTML(r) {
    if (r.status === 'done') return `<span class="meta">Qualité ${esc(D.QUALITIES[r.quality].label.toLowerCase())} · ${esc(D.formatSize(r.bytes))}</span>`;
    if (r.status === 'queued') return '<span class="meta">En attente : il commencera après le téléchargement en cours.</span>';
    if (r.status === 'failed') return `<span class="dl-failed" role="status">${esc(r.error || 'Le téléchargement a échoué.')}</span>`;
    const p = percent(r);
    return `<div class="dl-progress" role="progressbar" aria-label="Téléchargement de ${esc(fullName(r))}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${p}" aria-valuetext="${p} %, ${esc(D.formatSize(r.bytes))} sur environ ${esc(D.formatSize(r.expected))}">
        <span style="width:${p}%"></span></div>
      ${r.note ? `<span class="meta" role="status">${esc(r.note)}</span>` : ''}
      <span class="meta">${r.bytes ? `${esc(D.formatSize(r.bytes))} sur environ ${esc(D.formatSize(r.expected))}` : `Le serveur prépare ${r.series ? 'l’épisode' : 'le film'}…`}</span>`;
  }

  function actionsHTML(r) {
    const id = esc(r.filmId);
    const title = esc(fullName(r));
    if (r.status === 'done') {
      return `<button class="btn btn-primary" type="button" data-dl-play="${id}" aria-label="Lecture : ${title}">${UI.ICONS.play} Lecture</button>
        <button class="btn" type="button" data-dl-remove="${id}" aria-label="Supprimer ${title} de cet appareil">Supprimer</button>`;
    }
    if (r.status === 'failed') {
      return `${S.state.offline ? '' : `<button class="btn" type="button" data-dl-retry="${id}" aria-label="Réessayer : ${title}">Réessayer</button>`}
        <button class="btn" type="button" data-dl-remove="${id}" aria-label="Retirer ${title} des téléchargements">Retirer</button>`;
    }
    return `<button class="btn" type="button" data-dl-remove="${id}" aria-label="Annuler le téléchargement de ${title}">Annuler</button>`;
  }

  function rowHTML(r) {
    const cover = r.series ? '' : `<span class="dl-cover" aria-hidden="true">${UI.thumb(filmOf(r))}</span>`;
    return `<li class="dl-row${r.series ? ' dl-row--episode' : ''}" data-dl-row="${esc(r.filmId)}">${cover}
      <div class="dl-main"><span class="dl-title display">${esc(nameOf(r))}</span>${statusHTML(r)}</div>
      <div class="dl-actions">${actionsHTML(r)}</div>
    </li>`;
  }

  /** A series and its downloaded episodes, in watching order. */
  function seriesHTML(group) {
    const { series, records } = group;
    const size = records.filter((r) => r.status === 'done').reduce((sum, r) => sum + r.bytes, 0);
    const n = records.length;
    const cover = filmOf(records.find((r) => r.status === 'done') || records[0]);
    return `<li class="dl-series" data-dl-series="${esc(series.id)}">
      <div class="dl-row dl-series-head">
        <span class="dl-cover" aria-hidden="true">${UI.thumb({ ...cover, title: series.title })}</span>
        <div class="dl-main"><h2 class="dl-title display">${esc(series.title)}</h2>
          <span class="meta">${n} épisode${n > 1 ? 's' : ''}${size ? ` · ${esc(D.formatSize(size))}` : ''}</span></div>
        <div class="dl-actions"><button class="btn" type="button" data-dl-remove-series="${esc(series.id)}" aria-label="Supprimer tous les épisodes de ${esc(series.title)}">Tout supprimer</button></div>
      </div>
      <ol class="dl-episodes">${records.map(rowHTML).join('')}</ol>
    </li>`;
  }

  async function storageHTML(records) {
    const used = records.filter((r) => r.status === 'done').reduce((sum, r) => sum + r.bytes, 0);
    const free = await D.freeSpace();
    return `<p class="muted dl-storage">${used ? `Tes vidéos occupent ${esc(D.formatSize(used))}` : 'Rien de gardé pour l’instant'}${free != null ? ` · il reste ${esc(D.formatSize(free))} sur cet appareil` : ''}.</p>`;
  }

  const HEAD = `<header class="page-head"><div><h1 class="display">Téléchargements</h1>
    <p class="muted dl-intro">Les films et les épisodes gardés sur cet appareil, à regarder sans connexion.</p></div></header>`;

  function listHTML(records) {
    if (!D.supported() && !window.isSecureContext) {
      // Browsers keep files only for secure addresses (https://…, or this computer itself).
      return '<div class="jr-empty"><p><strong>Les téléchargements demandent l’adresse sécurisée de Kino.</strong></p><p class="muted">Avec l’adresse de la maison (http://…), le navigateur refuse de garder des films. Ouvre Kino avec son adresse en https://… (celle de l’accès depuis l’extérieur), puis télécharge.</p></div>';
    }
    if (!D.supported()) return '<div class="jr-empty"><p><strong>Ce navigateur ne sait pas garder de films.</strong></p><p class="muted">Ouvre Kino dans Chrome, Edge ou Safari récent, ou installe-le comme une application.</p></div>';
    if (!records.length) {
      return `<div class="jr-empty"><p><strong>Rien de téléchargé.</strong></p>
        <p class="muted">Sur la fiche d’un film, appuie sur « Télécharger » ; sur celle d’une série, télécharge un épisode ou toute une saison. Ils resteront sur cet appareil pour le train ou l’avion.</p></div>`;
    }
    const busy = records.some((r) => r.status === 'downloading' || r.status === 'queued');
    return `${busy && !D.inApp() ? '<p class="dl-note" role="note">Garde Kino ouvert pendant le téléchargement : sur un téléphone, il s’arrête si tu changes d’application.</p>' : ''}
      <ol class="dl-list">${D.grouped(records).map((g) => (g.type === 'film' ? rowHTML(g.record) : seriesHTML(g))).join('')}</ol>`;
  }

  /**
   * Plays a downloaded episode, with « Épisode précédent / suivant » among the downloaded episodes of its
   * series (those on this device only: the others may not be reachable).
   */
  function playEpisode(r, sourceEl) {
    const group = D.grouped(D.list()).find((g) => g.type === 'series' && g.series.id === r.series.id);
    const ready = (group ? group.records : [r]).filter((x) => x.status === 'done');
    const hook = (other) => other && { label: `${other.series.label}${other.series.name ? ` · ${other.series.name}` : ''}`, open: () => open(other) };
    function open(x) {
      const i = ready.findIndex((y) => y.filmId === x.filmId);
      window.KinoPlayer.open(filmOf(x), { restart: false, sourceEl, next: hook(ready[i + 1]) || null, prev: hook(ready[i - 1]) || null });
    }
    open(r);
  }

  async function removeSeries(seriesId) {
    const records = D.list().filter((r) => r.series?.id === seriesId);
    if (!records.length) return;
    const size = records.filter((r) => r.status === 'done').reduce((sum, r) => sum + r.bytes, 0);
    const n = records.length;
    const ok = await confirm(`${records[0].series.title} : ${n} épisode${n > 1 ? 's' : ''}${size ? ` (${D.formatSize(size)})` : ''} ne ${n > 1 ? 'seront' : 'sera'} plus disponible${n > 1 ? 's' : ''} sans connexion. ${n > 1 ? 'Ils restent' : 'Il reste'} bien sûr sur ton serveur.`);
    if (!ok) return;
    for (const r of records) await D.remove(r.filmId);
  }

  async function act(btn) {
    if (btn.dataset.dlRemoveSeries) { await removeSeries(btn.dataset.dlRemoveSeries); return; }
    const id = btn.dataset.dlPlay || btn.dataset.dlRemove || btn.dataset.dlRetry;
    const r = D.get(id);
    if (!r) return;
    if (btn.dataset.dlPlay) {
      const sourceEl = btn.closest('.dl-row')?.querySelector('.thumb');
      if (r.series) playEpisode(r, sourceEl); else UI.openPlayer(filmOf(r), { sourceEl });
      return;
    }
    if (btn.dataset.dlRemove) {
      if (r.status === 'done' && !(await confirm(`${fullName(r)} (${D.formatSize(r.bytes)}) ne sera plus disponible sans connexion. Il reste bien sûr sur ton serveur.`))) return;
      await D.remove(id);
      return;
    }
    btn.disabled = true;
    try {
      await D.retry(id, filmOf(r), await window.KinoPlayback.getPlaybackInfo(id));
    } catch (err) {
      btn.disabled = false;
      btn.closest('.dl-row')?.querySelector('.dl-main')?.insertAdjacentHTML('beforeend', `<span class="dl-failed" role="alert">${esc(err?.message || 'Impossible de relancer.')}</span>`);
    }
  }

  /** « Supprimer de cet appareil ? »: resolves true when confirmed. */
  function confirm(message) {
    return new Promise((resolve) => {
      let answer = false;
      const box = UI.dialog((titleId) => `<div class="dlg-body">
        <h2 class="dlg-title" id="${titleId}">Supprimer de cet appareil ?</h2>
        <p>${esc(message)}</p>
        <div class="dlg-actions"><button class="btn" type="button" data-no>Garder</button>
        <button class="btn btn-danger" type="button" data-yes>Supprimer</button></div></div>`);
      box.addEventListener('close', () => resolve(answer));
      box.querySelector('[data-no]').addEventListener('click', () => box.close());
      box.querySelector('[data-yes]').addEventListener('click', () => { answer = true; box.close(); });
      box.querySelector('[data-no]').focus();
    });
  }

  let renderSeq = 0;

  async function render() {
    const seq = ++renderSeq;
    const records = D ? D.list() : [];
    // Without a connection, the stored posters stand in for the server's pictures.
    if (D && S.state.offline) posters = await D.posterUrls(records);
    if (seq !== renderSeq || !location.hash.startsWith('#/downloads')) return;
    UI.page('downloads', `<div class="page downloads">${HEAD}<div id="dl-storage"></div><div id="dl-body">${listHTML(records)}</div></div>`);
    const body = document.getElementById('dl-body');
    const storageEl = document.getElementById('dl-storage');
    const storageMarkup = await storageHTML(records);
    if (seq !== renderSeq || !storageEl?.isConnected) return;
    storageEl.innerHTML = storageMarkup;
    document.getElementById('main').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-dl-play], button[data-dl-remove], button[data-dl-retry], button[data-dl-remove-series]');
      if (btn) act(btn);
    });
    if (!D) return;
    // Progress and changes repaint the list while the page is shown, at most a few times a second.
    let timer = 0;
    const off = D.onChange(() => {
      if (!body.isConnected || seq !== renderSeq) { clearTimeout(timer); off(); return; }
      if (timer) return;
      timer = setTimeout(async () => {
        timer = 0;
        if (!body.isConnected || seq !== renderSeq) return;
        const hadFocus = document.activeElement?.closest('.dl-row')?.dataset.dlRow;
        const list = D.list();
        body.innerHTML = listHTML(list);
        const storage = document.getElementById('dl-storage');
        const nextStorage = storage ? await storageHTML(list) : '';
        if (!body.isConnected || seq !== renderSeq) return;
        if (storage?.isConnected) storage.innerHTML = nextStorage;
        if (hadFocus) (body.querySelector(`[data-dl-row="${CSS.escape(hadFocus)}"] button`) || document.getElementById('main'))?.focus({ preventScroll: true });
      }, REPAINT_MS);
    });
  }

  window.KinoDownloadsPage = { render, openDownload, openSeasonDownload, mountFilm, buttonHTML, ICONS, buttonInner };
})();
