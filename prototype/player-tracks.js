// Kino player: audio and subtitle choices, remembered per film, and WebVTT subtitles drawn by the browser.
(function () {
  'use strict';

  const V = window.KinoPlayerView;
  const { t } = window.KinoI18n;

  const PREFS_KEY = 'kino-player';
  const MAX_REMEMBERED_FILMS = 200;
  const MBIT = 1000000;

  // ---------- Picture quality ----------

  /**
   * The qualities offered in the player. mbit 0 is "Auto": the most the server allows (the original at home;
   * outside, the server's limit). The server picks the picture size from the bit rate: up to 13.5 Mbit/s 1080p,
   * up to 6 Mbit/s 720p, up to 3 Mbit/s 540p.
   */
  const QUALITIES = Object.freeze([
    { mbit: 0, name: t('Auto'), short: t('Auto'), detail: t('La meilleure que permet la connexion') },
    { mbit: 10, name: t('Haute'), short: '1080p', detail: '1080p · 10 Mbit/s' },
    { mbit: 4, name: t('Moyenne'), short: '720p', detail: '720p · 4 Mbit/s' },
    { mbit: 1.5, name: t('Économie'), short: t('Éco'), detail: t('Petit écran ou connexion faible · 1,5 Mbit/s') },
  ]);

  /** The file's picture in words, from its width (a wide film is less tall): « 4K », « 1080p », « 720p », « SD ». */
  function pictureLabel(width) {
    const w = Number(width) || 0;
    if (!w) return '';
    if (w >= 3000) return '4K';
    if (w >= 1800) return '1080p';
    return w >= 1200 ? '720p' : 'SD';
  }

  /**
   * The qualities as the menu shows them for one film: « Auto » names the file's own picture (« Auto · 4K »),
   * and a lower choice is kept only when it is below what Auto gives (no « 1080p » for a 720p file). With the
   * owner's limit (admin « Qualité maximale de lecture »), Auto gives at most that.
   * @param {number} sourceWidth @param {number} [maxWidth] the owner's limit, 0 for none
   */
  function qualitiesFor(sourceWidth, maxWidth = 0) {
    const source = Number(sourceWidth) || 0;
    const limited = maxWidth > 0 && (!source || source > maxWidth);
    const picture = pictureLabel(limited ? maxWidth : source);
    const height = { '4K': 2160, '1080p': 1080, '720p': 720, SD: 480 }[picture] || Infinity;
    const heights = { 10: 1080, 4: 720, 1.5: 0 };
    const detail = limited ? t('Jusqu’à {picture} (la limite choisie par l’administrateur), quand la connexion le permet', { picture })
      : t('L’image d’origine ({picture}), quand la connexion le permet', { picture });
    return QUALITIES
      .filter((q) => !q.mbit || heights[q.mbit] < height)
      .map((q) => (q.mbit || !picture ? q : { ...q, short: t('Auto · {picture}', { picture }), detail }));
  }

  /** The quality offered for `mbit`; Auto when it is not one of them. */
  function qualityOf(mbit) {
    return QUALITIES.find((q) => q.mbit === mbit) || QUALITIES[0];
  }

  /** The bit rate to ask the server for, in bit/s; undefined for Auto (the player's own maximum). */
  function maxBitrate(mbit) {
    const q = qualityOf(mbit);
    return q.mbit ? Math.round(q.mbit * MBIT) : undefined;
  }

  /**
   * Player-only dark-room colour tokens matching docs/design/player-visual.md (always dark,
   * tinted by the active Kino theme so the Android/TV ExoPlayer matches the web player).
   */
  const NATIVE_THEMES = Object.freeze({
    palais: Object.freeze({ id: 'palais', accent: '#c9a24a', shade: '#100408' }),
    programme: Object.freeze({ id: 'programme', accent: '#9aa8db', shade: '#08090e' }),
    console: Object.freeze({ id: 'console', accent: '#f0a830', shade: '#04081a' }),
    cabine: Object.freeze({ id: 'cabine', accent: '#e04f3e', shade: '#0a0908' }),
  });

  function nativeTheme(themeId) {
    return NATIVE_THEMES[String(themeId || '').toLowerCase()] || NATIVE_THEMES.palais;
  }

  /**
   * Formats the top-left eyebrow line for the native ExoPlayer & Cast title card.
   * Handles both series.js episodes (`film.episode` is an object `{ season, number }`)
   * and Cast+ episodes (`film.episode` is a number), as well as regular movies.
   */
  /**
   * After the app's player closes or a film ends: stay on the page being browsed (corner window, or a next
   * episode starting) or go back to the film page; the next episode stays in the corner when the last one was.
   * @param {'closed'|'ended'} type @param {{mini: boolean, hasNext: boolean}} state
   */
  function nativeAfter(type, { mini, hasNext }) {
    const next = type === 'ended' && hasNext;
    return { stay: Boolean(mini || next), nextMini: Boolean(next && mini) };
  }

  function nativeEyebrow(film) {
    if (!film) return '';
    if (film.episode) {
      if (film.original) return String(film.original);
      const ep = film.episode;
      const isObj = typeof ep === 'object';
      const epNum = isObj ? ep.number : ep;
      const season = (isObj ? ep.season : film.season) ?? 1;
      const code = epNum != null ? t('S{season} · É{episode}', { season, episode: epNum }) : '';
      return [film.seriesTitle || '', code].filter(Boolean).join(' · ');
    }
    return [film.original && film.original !== film.title ? film.original : '', film.year || ''].filter(Boolean).join(' · ');
  }

  /**
   * Formats the quality choices for the Android / Android TV native player dialog, and resolves
   * which option is active (falling back to Auto when the remembered choice is above this film).
   * @param {number} sourceWidth @param {number} [maxWidth] @param {number} [selectedMbit]
   */
  function nativeQualities(sourceWidth, maxWidth = 0, selectedMbit = 0) {
    const items = qualitiesFor(sourceWidth, maxWidth).map((q) => ({
      mbit: q.mbit,
      short: q.mbit ? q.short : t('Auto'),
      label: q.mbit ? `${q.name} · ${q.detail}` : `${q.short} — ${q.detail}`,
    }));
    const active = items.find((q) => q.mbit === qualityOf(selectedMbit).mbit)
      || items[0]
      || { mbit: 0, short: t('Auto'), label: t('Auto') };
    return { items, selectedMbit: active.mbit, selectedShort: active.short };
  }

  // ---------- Preferences (this browser only) ----------

  /**
   * @returns {{films: Object<string, {a?: number, s?: number}>, audioLang: string, volume: (number|undefined),
   *   quality: number}} quality: the mbit of one of QUALITIES, 0 for Auto
   */
  function readPrefs() {
    try {
      const saved = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}');
      return {
        films: saved.films && typeof saved.films === 'object' ? saved.films : {},
        audioLang: typeof saved.audioLang === 'string' ? saved.audioLang : '',
        volume: typeof saved.volume === 'number' ? saved.volume : undefined,
        quality: qualityOf(saved.quality).mbit,
      };
    } catch { return { films: {}, audioLang: '', volume: undefined, quality: 0 }; }
  }

  /** Merges `changes` into the saved preferences, keeping the most recent films only. */
  function writePrefs(changes) {
    const prefs = { ...readPrefs(), ...changes };
    const ids = Object.keys(prefs.films);
    const films = ids.length > MAX_REMEMBERED_FILMS
      ? Object.fromEntries(ids.slice(-MAX_REMEMBERED_FILMS).map((id) => [id, prefs.films[id]])) : prefs.films;
    try { localStorage.setItem(PREFS_KEY, JSON.stringify({ ...prefs, films })); } catch { /* storage unavailable */ }
  }

  /**
   * Remembers the tracks chosen for a film, and its audio language as the viewer's preferred one.
   * @param {string} filmId
   * @param {{audio: (number|null), subtitle: number, active: number}} choice subtitle: the viewer's pick (-1 for
   *   none); active: the track actually shown, which differs when "Aucun" shows a forced track
   * @param {string} [audioLang]
   */
  function rememberFilm(filmId, { audio, subtitle, active }, audioLang) {
    const rest = Object.fromEntries(Object.entries(readPrefs().films).filter(([id]) => id !== filmId));
    writePrefs({ films: { ...rest, [filmId]: { a: audio, s: subtitle, r: active } }, ...(audioLang ? { audioLang } : {}) });
  }

  // ---------- Starting choices ----------

  /** The audio track a film starts with: remembered, then the preferred language, then the file's default. */
  function wantedAudio(info, remembered) {
    const tracks = info.audioTracks;
    if (tracks.some((t) => t.index === remembered)) return remembered;
    const { audioLang } = readPrefs();
    const preferred = audioLang && tracks.find((t) => V.sameLang(t.lang, audioLang));
    const fallback = tracks.find((t) => t.isDefault) || tracks[0];
    return (preferred || fallback)?.index ?? null;
  }

  /** The subtitle choice a film starts with: remembered, else the file's default text track, else none (-1). */
  function initialSubtitle(info, remembered) {
    if (remembered === -1 || info.subtitleTracks.some((t) => t.index === remembered)) return remembered;
    const def = info.subtitleTracks.find((t) => t.isDefault && !t.needsBurnIn);
    return def ? def.index : -1;
  }

  // ---------- WebVTT parsed directly and rendered into .player-subs ----------

  const VTT_TIME = /(?:(\d{1,2}):)?(\d{2}):(\d{2})[.,](\d{3})\s*-->\s*(?:(\d{1,2}):)?(\d{2}):(\d{2})[.,](\d{3})/;

  function toSeconds(h, m, s, ms) {
    return (Number(h) || 0) * 3600 + Number(m) * 60 + Number(s) + Number(ms) / 1000;
  }

  /**
   * Cleans a WebVTT cue's text into safe HTML lines: strips ASS override tags ({\an8}…),
   * escapes arbitrary HTML, and preserves only <i>, <b>, <u> formatting.
   */
  function formatCueLines(raw) {
    const cleaned = String(raw || '')
      .replace(/\{\\[^}]*\}/g, '')
      .replace(/\r\n?/g, '\n')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<script\b[^>]*>|<\/script>/gi, '')
      .replace(/<(?!\/?(?:i|b|u)\b)(?:\/?[a-z][a-z0-9._-]*(?:\s[^>\n]*)?|\d{2}:\d{2}[^>\n]*)>/gi, '');
    const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const safe = esc(cleaned).replace(/&lt;(\/?)(i|b|u)&gt;/gi, (_, slash, tag) => `<${slash}${tag.toLowerCase()}>`);
    return safe.split('\n').map((l) => l.trim()).filter(Boolean);
  }

  /** Parses WebVTT text into sorted cues: [{ start, end, lines }]. */
  function parseVtt(text) {
    const body = String(text || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    const cues = [];
    for (const block of body.split(/\n{2,}/)) {
      const rawLines = block.split('\n');
      const timeIdx = rawLines.findIndex((l) => VTT_TIME.test(l));
      if (timeIdx === -1) continue;
      const m = VTT_TIME.exec(rawLines[timeIdx]);
      const start = toSeconds(m[1], m[2], m[3], m[4]);
      const end = toSeconds(m[5], m[6], m[7], m[8]);
      if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;
      const lines = formatCueLines(rawLines.slice(timeIdx + 1).join('\n'));
      if (lines.length) cues.push({ start, end, lines });
    }
    return cues.sort((a, b) => a.start - b.start);
  }

  /** All cues active at `time` (seconds). */
  function cuesAt(cues, time) {
    if (!Array.isArray(cues) || !cues.length || !Number.isFinite(time)) return [];
    const active = [];
    for (let i = 0; i < cues.length; i += 1) {
      const c = cues[i];
      if (c.start > time) break;
      if (time < c.end) active.push(c);
    }
    return active;
  }

  function subsBoxOf(ctx) {
    if (ctx.subsEl) return ctx.subsEl;
    const found = ctx.root?.querySelector?.('.player-subs') || ctx.video?.closest?.('.player')?.querySelector?.('.player-subs') || null;
    if (found) ctx.subsEl = found;
    return found;
  }

  function renderSubsAt(ctx) {
    const box = subsBoxOf(ctx);
    if (!box || !ctx.video) return;
    if (ctx.video.webkitDisplayingFullscreen) {
      if (ctx.lastSubHtml !== '') { box.innerHTML = ''; ctx.lastSubHtml = ''; }
      return;
    }
    const t = (ctx.video.currentTime || 0) + (ctx.subOffsetSec || 0);
    const lines = cuesAt(ctx.subCues, t).flatMap((c) => c.lines);
    const html = lines.map((line) => `<p class="player-cue">${line}</p>`).join('');
    if (html === ctx.lastSubHtml) return;
    ctx.lastSubHtml = html;
    box.innerHTML = html;
  }

  function disableNativeTracks(video) {
    if (!video?.textTracks) return;
    [...video.textTracks].forEach((t) => { t.mode = 'disabled'; });
  }

  /** Removes the subtitle track / renderer of a player context, and cancels a pending fetch. */
  function removeTrack(ctx) {
    ctx.trackToken += 1;
    if (ctx.subTimer) { clearInterval(ctx.subTimer); ctx.subTimer = null; }
    if (ctx.video && ctx.onSubSync) {
      ctx.video.removeEventListener('timeupdate', ctx.onSubSync);
      ctx.video.removeEventListener('seeked', ctx.onSubSync);
      ctx.video.removeEventListener('playing', ctx.onSubPlay);
      ctx.video.removeEventListener('pause', ctx.onSubPause);
      ctx.video.removeEventListener('webkitbeginfullscreen', ctx.onFsSubStart);
      ctx.video.removeEventListener('webkitendfullscreen', ctx.onFsSubEnd);
    }
    if (ctx.trackEl) ctx.trackEl.remove();
    if (ctx.blobUrl) URL.revokeObjectURL(ctx.blobUrl);
    const box = subsBoxOf(ctx);
    if (box) box.innerHTML = '';
    ctx.trackEl = null;
    ctx.blobUrl = null;
    ctx.trackFor = null;
    ctx.subCues = null;
    ctx.subRawText = null;
    ctx.lastSubHtml = '';
    ctx.onSubSync = null;
    ctx.onSubPlay = null;
    ctx.onSubPause = null;
    ctx.onFsSubStart = null;
    ctx.onFsSubEnd = null;
  }

  /** Lazily attaches a native <track> only if iOS Safari enters native video fullscreen. */
  function ensureNativeFallback(ctx, track) {
    if (ctx.trackEl || !ctx.subRawText || !ctx.video) return;
    ctx.blobUrl = URL.createObjectURL(new Blob([ctx.subRawText], { type: 'text/vtt' }));
    const el = document.createElement('track');
    Object.assign(el, { kind: 'subtitles', label: V.subtitleName(track), srclang: track.lang || 'und', src: ctx.blobUrl, default: true });
    ctx.video.appendChild(el);
    ctx.trackEl = el;
  }

  /**
   * Shows an external WebVTT subtitle track by parsing it directly and syncing .player-subs
   * against video.currentTime (no flaky browser <track mode="hidden"> / cuechange quirks).
   * @param {object} ctx player context @param {{index:number, vttUrl:string, lang:string, label:string}} track
   * @returns {Promise<void>}
   */
  function showVtt(ctx, track) {
    if (ctx.trackFor === track.index && ctx.subCues) {
      disableNativeTracks(ctx.video);
      renderSubsAt(ctx);
      return Promise.resolve();
    }
    removeTrack(ctx);
    ctx.trackFor = track.index;
    const token = ctx.trackToken;
    return fetch(track.vttUrl)
      .then((res) => (res.ok ? res.text() : Promise.reject(new Error(String(res.status)))))
      .then((text) => {
        if (token !== ctx.trackToken) return;
        ctx.subRawText = text;
        ctx.subCues = parseVtt(text);
        ctx.lastSubHtml = null;
        disableNativeTracks(ctx.video);

        const sync = () => renderSubsAt(ctx);
        const startLoop = () => {
          sync();
          if (!ctx.subTimer) ctx.subTimer = setInterval(sync, 100);
        };
        const stopLoop = () => {
          if (ctx.subTimer) { clearInterval(ctx.subTimer); ctx.subTimer = null; }
          sync();
        };
        ctx.onSubSync = sync;
        ctx.onSubPlay = startLoop;
        ctx.onSubPause = stopLoop;
        ctx.onFsSubStart = () => {
          ensureNativeFallback(ctx, track);
          if (ctx.trackEl?.track) ctx.trackEl.track.mode = 'showing';
          sync();
        };
        ctx.onFsSubEnd = () => {
          disableNativeTracks(ctx.video);
          sync();
        };
        ctx.video.addEventListener('timeupdate', sync);
        ctx.video.addEventListener('seeked', sync);
        ctx.video.addEventListener('playing', startLoop);
        ctx.video.addEventListener('pause', stopLoop);
        ctx.video.addEventListener('webkitbeginfullscreen', ctx.onFsSubStart);
        ctx.video.addEventListener('webkitendfullscreen', ctx.onFsSubEnd);
        if (!ctx.video.paused) startLoop();
        else sync();
      }, (e) => { if (token === ctx.trackToken) throw e; });
  }

  window.KinoPlayerTracks = {
    QUALITIES, qualityOf, pictureLabel, qualitiesFor, nativeQualities, nativeTheme, nativeEyebrow, nativeAfter, formatCueLines, parseVtt, cuesAt, syncSubs: renderSubsAt, maxBitrate, readPrefs, writePrefs, rememberFilm, wantedAudio, initialSubtitle, removeTrack, showVtt,
  };
})();
