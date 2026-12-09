// Kino player: audio and subtitle choices, remembered per film, and WebVTT subtitles drawn by the browser.
(function () {
  'use strict';

  const V = window.KinoPlayerView;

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
    { mbit: 0, name: 'Auto', short: 'Auto', detail: 'La meilleure que permet la connexion' },
    { mbit: 10, name: 'Haute', short: '1080p', detail: '1080p · 10 Mbit/s' },
    { mbit: 4, name: 'Moyenne', short: '720p', detail: '720p · 4 Mbit/s' },
    { mbit: 1.5, name: 'Économie', short: 'Éco', detail: 'Petit écran ou connexion faible · 1,5 Mbit/s' },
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
    const detail = limited ? `Jusqu’à ${picture} (la limite choisie par l’administrateur), quand la connexion le permet`
      : `L’image d’origine (${picture}), quand la connexion le permet`;
    return QUALITIES
      .filter((q) => !q.mbit || heights[q.mbit] < height)
      .map((q) => (q.mbit || !picture ? q : { ...q, short: `Auto · ${picture}`, detail }));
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
  function nativeEyebrow(film) {
    if (!film) return '';
    if (film.episode) {
      if (film.original) return String(film.original);
      const ep = film.episode;
      const isObj = typeof ep === 'object';
      const epNum = isObj ? ep.number : ep;
      const season = (isObj ? ep.season : film.season) ?? 1;
      const code = epNum != null ? `S${season} · É${epNum}` : '';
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
      short: q.mbit ? q.short : 'Auto',
      label: q.mbit ? `${q.name} · ${q.detail}` : `${q.short} — ${q.detail}`,
    }));
    const active = items.find((q) => q.mbit === qualityOf(selectedMbit).mbit)
      || items[0]
      || { mbit: 0, short: 'Auto', label: 'Auto' };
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

  // ---------- WebVTT through a <track> ----------

  /** Removes the subtitle <track> of a player context, and cancels a pending one. */
  function removeTrack(ctx) {
    ctx.trackToken += 1;
    if (ctx.trackEl) ctx.trackEl.remove();
    if (ctx.blobUrl) URL.revokeObjectURL(ctx.blobUrl);
    ctx.trackEl = null;
    ctx.blobUrl = null;
    ctx.trackFor = null;
  }

  function showing(video, el) {
    [...video.textTracks].forEach((t) => { if (t !== el.track) t.mode = 'disabled'; });
    el.track.mode = 'showing';
  }

  /**
   * Shows an external subtitle track (mode 'showing'). The file is fetched into a blob so the
   * video element does not need CORS on the stream itself. Rejects only if this track is still wanted.
   * @param {object} ctx player context @param {{index:number, vttUrl:string, lang:string, label:string}} track
   * @returns {Promise<void>}
   */
  function showVtt(ctx, track) {
    if (ctx.trackFor === track.index && ctx.trackEl) { showing(ctx.video, ctx.trackEl); return Promise.resolve(); }
    removeTrack(ctx);
    ctx.trackFor = track.index;
    const token = ctx.trackToken;
    return fetch(track.vttUrl)
      .then((res) => (res.ok ? res.text() : Promise.reject(new Error(String(res.status)))))
      .then((text) => {
        if (token !== ctx.trackToken) return;
        ctx.blobUrl = URL.createObjectURL(new Blob([text], { type: 'text/vtt' }));
        const el = document.createElement('track');
        Object.assign(el, { kind: 'subtitles', label: V.subtitleName(track), srclang: track.lang || 'und', src: ctx.blobUrl, default: true });
        el.addEventListener('load', () => showing(ctx.video, el), { once: true });
        ctx.video.appendChild(el);
        ctx.trackEl = el;
        showing(ctx.video, el);
      }, (e) => { if (token === ctx.trackToken) throw e; });
  }

  window.KinoPlayerTracks = {
    QUALITIES, qualityOf, pictureLabel, qualitiesFor, nativeQualities, nativeTheme, nativeEyebrow, maxBitrate, readPrefs, writePrefs, rememberFilm, wantedAudio, initialSubtitle, removeTrack, showVtt,
  };
})();
