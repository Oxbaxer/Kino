// Kino player: audio and subtitle choices, remembered per film, and WebVTT subtitles drawn by the browser.
(function () {
  'use strict';

  const V = window.KinoPlayerView;

  const PREFS_KEY = 'kino-player';
  const MAX_REMEMBERED_FILMS = 200;

  // ---------- Preferences (this browser only) ----------

  /** @returns {{films: Object<string, {a?: number, s?: number}>, audioLang: string, volume: (number|undefined)}} */
  function readPrefs() {
    try {
      const saved = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}');
      return {
        films: saved.films && typeof saved.films === 'object' ? saved.films : {},
        audioLang: typeof saved.audioLang === 'string' ? saved.audioLang : '',
        volume: typeof saved.volume === 'number' ? saved.volume : undefined,
      };
    } catch { return { films: {}, audioLang: '', volume: undefined }; }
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

  window.KinoPlayerTracks = { readPrefs, writePrefs, rememberFilm, wantedAudio, initialSubtitle, removeTrack, showVtt };
})();
