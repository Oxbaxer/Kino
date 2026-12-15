// Kino player: plays a title from a Kino / Jellyfin server.
// Behaviour: docs/design/player-ux.md. Look and motion: docs/design/player-visual.md (markup in player-view.js).
// One player at a time; every listener, timer and frame loop belongs to the open context and dies with it.
(function () {
  'use strict';

  const S = window.KinoStore;
  const PB = window.KinoPlayback;
  const V = window.KinoPlayerView;
  const T = window.KinoPlayerTracks;
  const { t } = window.KinoI18n;

  const LAUNCH_MS = 700;
  const EXIT_SAFETY_MS = 650;
  const HIDE_MS = 3000;
  const OPENING_CARD_MS = 4000;
  const BUFFERING_DELAY_MS = 2000;
  const SLOW_OPENING_MS = 10000;
  const REPORT_EVERY_MS = 10000;
  const SEEK_REPORT_DELAY_MS = 1000;
  const RIPPLE_HOLD_MS = 650;
  const RETRIES = 3;
  const RETRY_GAP_MS = 5000;
  const JUMP_SECONDS = 10;
  const NEXT_COUNTDOWN_SECONDS = 5;
  const MIN_RESUME_SECONDS = 120;
  // Jellyfin defaults: below 5 % the resume point is dropped, above 90 % the title counts as watched.
  const MIN_RESUME_RATIO = 0.05;
  const WATCHED_RATIO = 0.9;
  const LOCAL_FILE_RELEASE_MS = 2000; // after the exit animation, which still shows the video
  const MINUS = '−';

  const LABELS = {
    loading: t('Chargement…'),
    slow: t('Le serveur prend plus de temps que prévu…'),
    preparing: t('Le serveur prépare la vidéo pour cet appareil…'),
    buffering: t('Chargement de la suite…'),
  };

  const noop = () => {};
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  /** The open player, or null. */
  let p = null;

  // ---------- Context helpers ----------

  function on(target, type, fn, opts) {
    target.addEventListener(type, fn, opts);
    p.listeners.push([target, type, fn, opts]);
  }
  function later(name, fn, ms) {
    clearTimeout(p.timers[name]);
    p.timers[name] = setTimeout(fn, ms);
  }
  function cancel(name) { clearTimeout(p.timers[name]); delete p.timers[name]; }
  const state = () => p.root.dataset.state;
  /** Where the audio and subtitle choices are remembered: per film, or per series for an episode. */
  const trackKey = () => p.film.trackKey || p.film.id;
  const audioTrack = () => p.info?.audioTracks.find((t) => t.index === p.audioIndex) || null;
  const subtitleTrack = (index) => p.info?.subtitleTracks.find((t) => t.index === index) || null;
  const isBurnIn = (index) => !!subtitleTrack(index)?.needsBurnIn;

  function duration() {
    const fromServer = p.info ? PB.ticksToSeconds(p.info.durationTicks) : 0;
    return fromServer || (Number.isFinite(p.video.duration) ? p.video.duration : 0);
  }
  /** Current position in seconds, including a seek that has not landed yet. */
  function position() {
    const waiting = p.pendingSeek != null && p.video.readyState < HTMLMediaElement.HAVE_METADATA;
    return waiting ? p.pendingSeek : p.video.currentTime || 0;
  }

  function announce(text) {
    const region = p.els.announce;
    region.textContent = '';
    // A short delay (not a frame) so the change is announced even when frames are throttled.
    setTimeout(() => { region.textContent = text; }, 50);
  }

  /** Announces outside the player, which is gone by the time this is read. */
  function announceOnPage(text) {
    let region = document.getElementById('kino-announce');
    if (!region) {
      region = document.createElement('p');
      region.id = 'kino-announce';
      region.className = 'visually-hidden';
      region.setAttribute('aria-live', 'polite');
      document.body.appendChild(region);
    }
    region.textContent = '';
    setTimeout(() => { region.textContent = text; }, 100);
  }

  function createContext(film, root, opener) {
    const q = (sel) => root.querySelector(sel);
    return {
      // video: the <video> of the page, or a KinoCast RemoteVideo while the film plays on a TV.
      film, root, opener, video: q('.player-video'), localVideo: q('.player-video'), videoListeners: [], castOff: null, airplayOff: null, airplayActive: false,
      els: {
        announce: q('[data-player-announce]'), loader: q('.player-loader-label'), seek: q('[data-el="seek"]'),
        seekBox: q('.player-seek'), elapsed: q('[data-el="elapsed"]'), remaining: q('[data-el="remaining"]'),
        endtime: q('[data-el="endtime"]'), volume: q('[data-el="volume"]'), mute: q('[data-player="mute"]'),
        toggles: [...root.querySelectorAll('[data-player="toggle"]')], main: q('.player-btn--main'),
        back: q('[data-player="back"]'), tracks: q('[data-player="tracks"]'), chapters: q('[data-player="chapters"]'), fullscreen: q('[data-player="fullscreen"]'),
        quality: q('[data-player="quality"]'), qualityLabel: q('[data-el="quality-label"]'),
        // panel and cols point at the open panel (tracks, quality, chapters or cast); player-input.js reads them on each key.
        transcode: q('.player-transcode'), panel: q('.player-panel'), cols: q('.player-panel-cols'),
        panels: {
          tracks: q('.player-panel:not(.player-panel--quality)'), quality: q('.player-panel--quality:not(.player-panel--cast):not(.player-panel--chapters)'),
          chapters: q('.player-panel--chapters'), cast: q('.player-panel--cast'),
        },
        cast: q('[data-player="cast"]'), castDevice: q('[data-el="cast-device"]'), airplay: q('[data-player="airplay"]'), pip: q('[data-player="pip"]'), shrink: q('[data-player="shrink"]'), miniToggle: q('[data-player="mini-toggle"]'),
        bottom: q('.player-bottom'), dock: q('.player-dock'), stage: q('.player-stage'), mark: q('.player-mark'),
        preview: q('.player-preview'), previewTime: q('.player-preview-time'), endcard: q('.player-endcard'),
        rippleBack: q('.player-ripple--back'), rippleFwd: q('.player-ripple--fwd'),
      },
      listeners: [], timers: {}, raf: 0, progressTimer: 0,
      info: null, session: null, hls: null, hlsRecovered: false, loadId: 0,
      audioIndex: null, subChoice: -1, subActive: -1, burned: -1,
      trackEl: null, trackFor: null, trackToken: 0, blobUrl: null,
      pendingSeek: null, startAt: 0, played: false, closing: false, recovering: false, lostAt: 0, group: null, groupReady: false, next: null, prev: null,
      quality: T.readPrefs().quality, panelKind: 'tracks', panelOpen: false, dialog: null, overBar: false, tabbed: false, peek: false, scrubbing: false,
      lastSecond: -1, lastMinute: -1, rippleSide: null, rippleTotal: 0, lastTap: null, pointerType: '', skipClickUntil: 0,
    };
  }

  // ---------- States and chrome ----------

  function setState(next) {
    p.root.dataset.state = next;
    p.els?.miniToggle?.setAttribute('aria-label', next === 'playing' ? t('Pause') : t('Lecture'));
    const label = next === 'playing' || next === 'buffering' ? t('Pause') : t('Lecture');
    p.els.toggles.forEach((b) => b.setAttribute('aria-label', label));
    if (next !== 'opening' && next !== 'buffering') setLoaderLabel(LABELS.loading);
    if (next !== 'playing') { cancel('hide'); showChrome(); }
  }

  function setLoaderLabel(text) { p.els.loader.textContent = text; }

  function canHide() {
    // While casting, the controls stay: they are the TV's remote.
    return state() === 'playing' && !p.panelOpen && !p.overBar && !p.tabbed && !p.dialog && !p.video.isRemote
      && !p.airplayActive && p.root.dataset.phase !== 'exit';
  }

  function scheduleHide(ms = HIDE_MS) {
    cancel('hide');
    if (canHide()) later('hide', hideChrome, ms);
  }

  function showChrome({ focusMain = false } = {}) {
    p.root.dataset.chrome = 'shown';
    if (focusMain) { p.peek = false; p.els.main.focus({ preventScroll: true }); }
    scheduleHide();
  }

  function hideChrome() {
    if (!p || !canHide()) return;
    p.root.dataset.chrome = 'hidden';
    p.peek = false;
    const active = document.activeElement;
    if (active !== p.root && p.root.contains(active)) p.root.focus({ preventScroll: true });
  }

  // ---------- Launch and exit ----------

  function setFlightStart(cover, sourceEl) {
    const from = sourceEl.getBoundingClientRect();
    const toH = cover.offsetHeight || 1;
    const flat = getComputedStyle(sourceEl).transform === 'none';
    cover.style.setProperty('--from-x', `${from.left + from.width / 2 - innerWidth / 2}px`);
    cover.style.setProperty('--from-y', `${from.top + from.height / 2 - innerHeight / 2}px`);
    cover.style.setProperty('--from-s', String(from.height / toH));
    cover.style.setProperty('--from-ry', flat ? '0deg' : '-10deg');
    cover.style.setProperty('--from-rz', flat ? '0deg' : '-2deg');
  }

  /** "Extinction des feux". The cover's animation is held (inline `animation: none`) until it is measured. */
  function launch(sourceEl) {
    const { root } = p;
    const cover = root.querySelector('.player-launch-cover');
    if (reduceMotion()) { root.dataset.phase = 'play'; cover.style.animation = ''; return; }
    if (sourceEl && document.contains(sourceEl)) {
      cover.replaceChildren(sourceEl.cloneNode(true));
      setFlightStart(cover, sourceEl);
      root.dataset.launch = 'cover';
    } else {
      root.dataset.launch = 'plain';
    }
    void cover.offsetWidth;
    cover.style.animation = '';
    later('launch', finishLaunch, LAUNCH_MS);
  }

  function finishLaunch() {
    if (!p || p.root.dataset.phase !== 'launch') return;
    cancel('launch');
    p.root.dataset.phase = 'play';
  }

  /** "Lumières": fades out, then removes the player. */
  function exitAnimation(root, video) {
    const remove = () => {
      root.remove();
      video.removeAttribute('src');
      video.load();
    };
    if (reduceMotion()) { remove(); return; }
    root.dataset.phase = 'exit';
    const safety = setTimeout(remove, EXIT_SAFETY_MS);
    root.addEventListener('animationend', function onEnd(e) {
      if (e.animationName !== 'player-veil-out') return;
      clearTimeout(safety);
      root.removeEventListener('animationend', onEnd);
      remove();
    });
  }

  // ---------- Fullscreen ----------

  function requestFullscreen() {
    if (document.fullscreenElement || !p.root.requestFullscreen) return;
    p.root.requestFullscreen().catch(noop);
  }
  function toggleFullscreen() {
    if (document.fullscreenElement) document.exitFullscreen().catch(noop); else requestFullscreen();
  }
  function refreshVideoFit() {
    const v = p?.localVideo;
    const stage = p?.els?.stage;
    if (!v || !stage || !v.videoWidth || !v.videoHeight) return;
    // CSS container-query sizing in player.css uses --video-ar natively with 0 ms lag on resize / fullscreen exit.
    stage.style.setProperty('--video-ar', String(v.videoWidth / v.videoHeight));
  }

  function onFullscreenChange() {
    p.els.fullscreen.setAttribute('aria-label', document.fullscreenElement ? t('Quitter le plein écran') : t('Plein écran'));
  }

  // ---------- Painting (seek bar, times, volume) ----------

  function bufferedEnd(at) {
    const b = p.video.buffered;
    for (let i = 0; i < b.length; i += 1) if (b.start(i) <= at + 0.5 && b.end(i) >= at) return b.end(i);
    return at;
  }

  function paintTexts(cur, dur) {
    if (!p.scrubbing) {
      p.els.seek.value = String(Math.floor(cur));
      p.els.elapsed.textContent = V.clock(cur);
    }
    p.els.remaining.textContent = V.remaining(dur - cur);
    p.els.endtime.textContent = V.endTime((dur - cur) / (p.video.playbackRate || 1));
    const minute = Math.floor(cur / 60);
    if (minute !== p.lastMinute) {
      p.lastMinute = minute;
      p.els.seek.setAttribute('aria-valuetext', t('{current} sur {total}', { current: V.spoken(cur), total: V.spoken(dur) }));
    }
  }

  function paint() {
    const dur = duration();
    if (!dur) return;
    const cur = position();
    const style = p.root.style;
    if (!p.scrubbing) style.setProperty('--played', String(clamp(cur / dur, 0, 1)));
    style.setProperty('--buffered', String(clamp(bufferedEnd(cur) / dur, 0, 1)));
    const second = Math.floor(cur);
    if (second !== p.lastSecond) { p.lastSecond = second; paintTexts(cur, dur); }
  }

  function frame() {
    if (!p) return;
    p.raf = 0;
    paint();
    if (!p.video.paused && !p.video.ended) p.raf = requestAnimationFrame(frame);
  }
  function startFrames() { if (!p.raf) p.raf = requestAnimationFrame(frame); }

  function setSeekRange() {
    const dur = duration();
    if (!dur) return;
    p.els.seek.max = String(Math.floor(dur));
    if (p.startAt > 0) {
      p.els.mark.hidden = false;
      p.els.mark.style.setProperty('--at', String(clamp(p.startAt / dur, 0, 1)));
    }
    p.lastSecond = -1;
    paint();
  }

  function paintVolume() {
    const { video, root, els } = p;
    const silent = video.muted || video.volume === 0;
    root.style.setProperty('--volume', String(video.volume));
    root.toggleAttribute('data-muted', silent);
    els.volume.value = String(video.volume);
    els.volume.setAttribute('aria-valuetext', `${Math.round(video.volume * 100)} %`);
    els.mute.setAttribute('aria-label', silent ? t('Rétablir le son') : t('Couper le son'));
    if (!video.isRemote) T.writePrefs({ volume: video.volume }); // the TV's volume is not this device's
  }

  function paintTracksButton() {
    const sub = p.subChoice === -1 ? null : subtitleTrack(p.subChoice);
    p.els.tracks.setAttribute('aria-label', V.tracksButtonLabel(audioTrack(), sub));
  }

  // ---------- Playback actions ----------

  function play() {
    p.video.play().catch((e) => {
      if (!p || e.name === 'AbortError') return;
      setState('paused'); // autoplay refused: the viewer presses play
    });
  }

  function togglePlay() {
    // Watching together: the group decides, and its command comes back to every player (together.js).
    if (p.group) { p.group.request(p.video.paused || state() === 'ended' ? 'play' : 'pause'); return; }
    if (state() === 'ended') { restart(); return; }
    if (p.video.paused) { play(); announce(t('Lecture')); } else { p.video.pause(); announce(t('Pause')); }
  }

  function restart() {
    if (p.group) { p.group.request('seek', 0); return; }
    p.video.currentTime = 0;
    setState('playing');
    play();
    p.els.main.focus({ preventScroll: true });
  }

  function seekTo(seconds) {
    const dur = duration();
    const t = clamp(seconds, 0, dur ? dur - 0.5 : seconds);
    if (p.group) { p.group.request('seek', t); return; }
    localSeek(t);
  }

  /** Moves this player only (the group's seek commands land here too). */
  function localSeek(t) {
    p.video.currentTime = t;
    p.lastSecond = -1;
    if (state() === 'ended') setState('paused');
    paint();
  }

  function showRipple(side) {
    const el = side === 'back' ? p.els.rippleBack : p.els.rippleFwd;
    const other = side === 'back' ? p.els.rippleFwd : p.els.rippleBack;
    if (p.rippleSide !== side) { p.rippleTotal = 0; other.classList.remove('is-active'); }
    p.rippleSide = side;
    p.rippleTotal += JUMP_SECONDS;
    const total = p.rippleTotal;
    const label = el.querySelector('.player-ripple-label');
    label.textContent = `${side === 'back' ? MINUS : '+'}${total} s`;
    el.classList.add('is-active');
    label.classList.remove('is-bump');
    void label.offsetWidth;
    label.classList.add('is-bump');
    later('ripple', () => {
      el.classList.remove('is-active');
      announce(side === 'back' ? t('Reculé de {total} secondes', { total }) : t('Avancé de {total} secondes', { total }));
      p.rippleSide = null;
      p.rippleTotal = 0;
    }, RIPPLE_HOLD_MS);
  }

  function jump(delta) {
    seekTo(position() + delta);
    showRipple(delta < 0 ? 'back' : 'fwd');
  }

  function setVolume(value) {
    p.video.volume = clamp(value, 0, 1);
    p.video.muted = p.video.volume === 0;
  }

  function toggleMute() {
    p.video.muted = !p.video.muted;
    if (!p.video.muted && p.video.volume === 0) p.video.volume = 0.5;
  }

  // ---------- Server reports ----------

  function report() {
    const s = p.session;
    if (!s || !s.started || s.stopped) return;
    PB.reportProgress(s.info, {
      positionTicks: PB.secondsToTicks(position()), isPaused: p.video.paused,
      audioIndex: p.audioIndex ?? undefined, subtitleIndex: p.subActive,
    }).catch(noop);
  }

  /** Final report for the current play session, and the end of its server-side encoder. */
  function stopReports(at = position()) {
    const s = p.session;
    if (!s || s.stopped) return;
    s.stopped = true;
    const stopped = s.started ? PB.reportStopped(s.info, PB.secondsToTicks(at)).catch(noop) : null;
    if (s.info.mode === 'transcode') PB.stopTranscode(s.info.playSessionId).catch(noop);
    return stopped;
  }

  /**
   * After an episode: once the server knows where it stopped, the series learns its new place
   * (« Reprendre », « À suivre » on the home page).
   */
  function syncSeries(film, stopped) {
    if (!film.episode || !window.KinoSeries) return;
    Promise.resolve(stopped)
      .then(() => window.KinoSeries.sync(film.seriesId))
      .then(() => window.KinoPages?.refreshHome())
      .catch(noop);
  }

  function endSession(info) {
    if (info?.mode === 'transcode') PB.stopTranscode(info.playSessionId).catch(noop);
  }

  // ---------- Sources ----------

  function destroyHls(ctx) {
    if (!ctx.hls) return;
    ctx.hls.destroy();
    ctx.hls = null;
  }

  function onHlsError(_event, data) {
    if (!p || !data?.fatal) return;
    const Hls = window.Hls;
    if (data.type === Hls.ErrorTypes.NETWORK_ERROR) { networkLost(); return; }
    if (data.type === Hls.ErrorTypes.MEDIA_ERROR && !p.hlsRecovered) {
      p.hlsRecovered = true;
      p.hls.recoverMediaError();
      return;
    }
    showDialog('unsupported');
  }

  /** Puts a stream into the video element and starts it at `at` seconds. */
  async function attach(info, at, autoplay) {
    const ctx = p;
    destroyHls(ctx);
    p.pendingSeek = at > 0 ? at : null;
    p.hlsRecovered = false;
    if (PB.needsHlsLibrary(info, p.video)) {
      const Hls = await PB.loadHlsLibrary().catch((e) => { throw new PB.ServerError(e.message, 'player'); });
      if (ctx !== p) return;
      p.hls = new Hls({ startPosition: at > 0 ? at : -1, backBufferLength: 30, maxBufferLength: 30, maxMaxBufferLength: 60 });
      p.hls.on(Hls.Events.ERROR, onHlsError);
      p.hls.loadSource(info.url);
      p.hls.attachMedia(p.video);
    } else {
      if (p.video.isRemote) p.video.prepare({ mimeType: info.mimeType, startAt: at, meta: castMeta(), tracks: castTracks(info) });
      p.video.src = info.url;
    }
    if (autoplay) play();
  }

  function onLoadedMetadata() {
    if (p.pendingSeek != null && !p.hls) p.video.currentTime = p.pendingSeek;
    if (!p.hls) p.pendingSeek = null;
    setSeekRange();
    refreshVideoFit();
    applyTextSubtitle();
    if (p.group && !p.groupReady) {
      // A shared session opens paused: the group starts everyone at the same instant.
      p.groupReady = true;
      if (state() === 'opening') { cancel('slow'); setState('paused'); finishLaunch(); }
      p.group.loaded(GROUP_API);
    }
  }

  function effectiveSubtitle() {
    if (p.subChoice !== -1) return p.subChoice;
    return V.forcedTrack(p.info.subtitleTracks, audioTrack()?.lang)?.index ?? -1;
  }

  /** Requests a stream at `at` seconds with these tracks; throws the KinoPlayback error on failure. */
  async function loadSource({ at, audio, sub, autoplay }) {
    const ctx = p;
    const id = ++p.loadId;
    const info = await PB.getPlaybackInfo(p.film.id, {
      startTicks: PB.secondsToTicks(at), audioIndex: audio ?? undefined, subtitleIndex: sub, maxBitrate: T.maxBitrate(p.quality),
      profile: p.video.profile,
    });
    if (ctx !== p || id !== p.loadId) { endSession(info); return false; }
    stopReports(at);
    p.session = { info, started: false, stopped: false };
    p.info = info;
    paintQualityButton();
    if (p.audioIndex == null) adoptTracks(info, T.readPrefs().films[trackKey()] || {});
    if (info.mode === 'transcode' && state() === 'opening') setLoaderLabel(LABELS.preparing);
    p.burned = sub !== -1 && info.subtitleTracks.some((t) => t.index === sub && t.needsBurnIn) ? sub : -1;
    p.els.transcode.hidden = info.mode !== 'transcode';
    await attach(info, at, autoplay);
    return true;
  }

  // ---------- Opening ----------

  /** A film downloaded on this device (downloads.js): played from its file, without asking the server. */
  async function startLocal(at) {
    const ctx = p;
    const r = p.local;
    try {
      const file = await window.KinoDownloads.openLocal(r);
      if (ctx !== p) { file.revoke(); return; }
      p.localFile = file;
      const info = {
        itemId: p.film.id, mediaSourceId: r.mediaSourceId, playSessionId: null, liveStreamId: null,
        mode: 'local', url: file.url, mimeType: 'video/mp4', isHls: false, playMethod: 'DirectPlay',
        audioTracks: r.audio ? [{ ...r.audio, codec: 'aac', channels: 2, isDefault: true }] : [],
        subtitleTracks: file.subtitles.map((t) => ({
          index: t.index, label: t.label, lang: t.lang, isExternal: true, vttUrl: t.url, isDefault: t.index === r.preferredSub, needsBurnIn: false,
        })),
        durationTicks: r.durationTicks, chapters: r.chapters,
      };
      adoptTracks(info, T.readPrefs().films[trackKey()] || {});
      // Online, the server still learns where the viewer is (resume point on the other devices).
      p.session = S.state.offline ? null : { info, started: false, stopped: false };
      p.burned = -1;
      p.els.transcode.hidden = true;
      await attach(info, at, !p.group);
    } catch {
      if (ctx === p) handleError(new PB.ServerError(t('Le film téléchargé est introuvable sur cet appareil : supprime-le dans Téléchargements, puis télécharge-le de nouveau.'), 'other'), at);
    }
  }

  async function start(at) {
    if (p.local) { await startLocal(at); return; }
    const ctx = p;
    const memory = T.readPrefs().films[trackKey()] || {};
    // Ask for the remembered tracks straight away, including a forced subtitle shown under "Aucun" (memory.r).
    const requestedSub = memory.r ?? memory.s ?? -1;
    try {
      const info = await PB.getPlaybackInfo(p.film.id, {
        startTicks: PB.secondsToTicks(at), audioIndex: memory.a ?? undefined, subtitleIndex: requestedSub,
        maxBitrate: T.maxBitrate(p.quality), profile: p.video.profile,
      });
      if (ctx !== p) { endSession(info); return; }
      adoptTracks(info, memory);
      if (info.mode === 'transcode' && state() === 'opening') setLoaderLabel(LABELS.preparing);
      const sub = isBurnIn(p.subActive) ? p.subActive : -1;
      const burnedNow = isBurnIn(requestedSub) ? requestedSub : -1;
      const serverAudio = info.audioTracks.some((t) => t.index === memory.a) ? memory.a
        : (info.audioTracks.find((t) => t.isDefault) || info.audioTracks[0])?.index ?? null;
      // A second request is only needed when the preferred language picks another track than the server's default.
      const sameRequest = p.audioIndex === serverAudio && sub === burnedNow;
      p.session = { info, started: false, stopped: false };
      if (sameRequest) {
        p.burned = sub;
        p.els.transcode.hidden = info.mode !== 'transcode';
        await attach(info, at, !p.group);
      } else {
        endSession(info);
        p.session = null;
        await loadSource({ at, audio: p.audioIndex, sub, autoplay: !p.group });
      }
    } catch (e) {
      if (ctx === p) handleError(e, at);
    }
  }

  function adoptTracks(info, memory) {
    p.info = info;
    p.audioIndex = T.wantedAudio(info, memory.a);
    p.subChoice = T.initialSubtitle(info, memory.s);
    p.subActive = effectiveSubtitle();
    setSeekRange();
    paintTracksButton();
    if (p.els.chapters) p.els.chapters.hidden = (info.chapters || []).length < 2;
  }

  // ---------- Subtitles drawn by the browser (WebVTT) ----------

  /** Shows the active text subtitle through a <track>; image subtitles are burned in by the server. */
  function applyTextSubtitle() {
    const sub = subtitleTrack(p.subActive);
    const shown = sub && sub.isExternal && p.burned !== sub.index ? sub : null;
    if (p.video.isRemote) { p.video.showText(shown ? shown.index : null); return; } // the TV draws them
    if (!shown) { T.removeTrack(p); return; }
    const ctx = p;
    T.showVtt(ctx, sub).catch(() => { if (ctx === p) announce(t('Ces sous-titres ne sont pas disponibles.')); });
  }

  // ---------- Track panel ----------

  function chapterList() {
    return (p.info?.chapters || []).map((c, i) => ({
      name: c.name || t('Chapitre {number}', { number: i + 1 }),
      startSec: PB.ticksToSeconds(c.startTicks),
    }));
  }

  function renderPanel() {
    if (p.panelKind === 'cast') { p.els.cols.innerHTML = V.castHelp(); return; }
    if (p.panelKind === 'chapters') { p.els.cols.innerHTML = V.chaptersColumn(chapterList(), position()); return; }
    const activeSub = subtitleTrack(p.subActive);
    const hasTextSub = Boolean(activeSub && activeSub.isExternal && p.burned !== activeSub.index && !p.video.isRemote);
    p.els.cols.innerHTML = p.panelKind === 'quality' ? V.qualityColumn(T.qualitiesFor(p.info?.sourceWidth, PB.allowedWidth?.() || 0), p.quality) : V.panelColumns({
      audio: p.info?.audioTracks || [], subtitles: p.info?.subtitleTracks || [],
      audioIndex: p.audioIndex, subtitleIndex: p.subChoice,
      audioLang: audioTrack()?.lang || '',
      hasTextSub,
      subOffset: p.subOffsetSec || 0,
      subPos: window.KinoSubtitleStyle?.get?.().position || 'bottom',
    });
  }

  function focusOption(kind, index) {
    const sel = index == null ? `.player-option[data-kind="${kind}"]` : `.player-option[data-kind="${kind}"][data-index="${index}"]`;
    (p.els.cols.querySelector(sel) || p.els.cols.querySelector('.player-option') || p.els.panel.querySelector('button'))
      ?.focus({ preventScroll: true });
  }

  /** Focuses the current choice of the open panel: the audio track, or the quality. */
  function focusPanelStart() {
    if (p.panelKind === 'quality') focusOption('quality', p.quality);
    else if (p.panelKind === 'cast') p.els.panel.querySelector('button')?.focus({ preventScroll: true });
    else focusOption('audio', p.audioIndex);
  }

  /** The button that opens a panel. @param {'tracks'|'quality'|'chapters'|'cast'} kind */
  const panelButton = (kind) => ({ quality: p.els.quality, chapters: p.els.chapters, cast: p.els.cast }[kind] || p.els.tracks);

  /** Opens the track panel, the quality menu or the cast help. @param {'tracks'|'quality'|'cast'} [kind] */
  function openPanel(kind = 'tracks') {
    if (!p.info || p.dialog || state() === 'ended') return;
    if (p.panelOpen) {
      const same = p.panelKind === kind;
      closePanel();
      if (same) return;
    }
    p.panelKind = kind;
    p.els.panel = p.els.panels[kind];
    p.els.cols = p.els.panel.querySelector('.player-panel-cols');
    renderPanel();
    p.panelOpen = true;
    p.els.panel.setAttribute('data-open', '');
    panelButton(kind).setAttribute('aria-expanded', 'true');
    showChrome();
    focusPanelStart();
  }

  function closePanel() {
    if (!p.panelOpen) return;
    p.panelOpen = false;
    p.els.panel.removeAttribute('data-open');
    panelButton(p.panelKind).setAttribute('aria-expanded', 'false');
    panelButton(p.panelKind).focus({ preventScroll: true });
    scheduleHide();
  }

  /** The current quality as this film's menu names it (« Auto · 4K »). */
  const shownQuality = () => T.qualitiesFor(p.info?.sourceWidth, PB.allowedWidth?.() || 0).find((q) => q.mbit === p.quality) || T.qualityOf(p.quality);

  function paintQualityButton() {
    const q = shownQuality();
    p.els.qualityLabel.textContent = q.short;
    p.els.quality.setAttribute('aria-label', V.qualityButtonLabel(q));
  }

  /** Asks the server for the same moment at another bit rate, remembered on this device. */
  function selectQuality(mbit) {
    const q = T.qualityOf(mbit);
    if (q.mbit === p.quality) return;
    p.quality = q.mbit;
    T.writePrefs({ quality: q.mbit });
    paintQualityButton();
    swapSource(p.audioIndex, p.burned);
    announce(t('Qualité : {name}', { name: q.name }));
  }

  async function swapSource(audio, sub) {
    const at = position();
    const autoplay = !p.video.paused || state() === 'opening';
    const ctx = p;
    try {
      const loaded = await loadSource({ at, audio, sub, autoplay });
      if (loaded && ctx === p) report();
    } catch (e) {
      if (ctx === p) handleError(e, at);
    }
  }

  function selectAudio(index) {
    if (index === p.audioIndex) return;
    p.audioIndex = index;
    p.subActive = effectiveSubtitle();
    swapSource(index, isBurnIn(p.subActive) ? p.subActive : -1);
    announce(t('Audio : {name}', { name: V.parseLabel(audioTrack()?.label).lang }));
  }

  function selectSubtitle(index) {
    if (index === p.subChoice) return;
    p.subChoice = index;
    const next = effectiveSubtitle();
    const needsNewStream = next !== p.burned && (isBurnIn(next) || p.burned !== -1);
    p.subActive = next;
    if (needsNewStream) swapSource(p.audioIndex, isBurnIn(next) ? next : -1);
    else { applyTextSubtitle(); report(); }
    announce(index === -1 ? t('Sous-titres désactivés') : t('Sous-titres : {name}', { name: V.subtitleName(subtitleTrack(index)) }));
  }

  function toggleSubtitles() {
    if (!p?.info?.subtitleTracks?.length) return;
    if (p.subChoice !== -1) {
      p.lastSubChoice = p.subChoice;
      selectSubtitle(-1);
    } else {
      const tracks = p.info.subtitleTracks;
      const pick = (p.lastSubChoice != null && tracks.some((t) => t.index === p.lastSubChoice))
        ? p.lastSubChoice
        : (tracks.find((t) => V.isFrench(t.lang) && !V.parseLabel(t.label).forced) || tracks[0])?.index ?? -1;
      if (pick !== -1) selectSubtitle(pick);
    }
    T.rememberFilm(trackKey(), { audio: p.audioIndex, subtitle: p.subChoice, active: p.subActive }, audioTrack()?.lang);
    if (p.panelOpen && p.panelKind === 'tracks') renderPanel();
    paintTracksButton();
  }

  function nudgeSubOffset(delta) {
    const activeSub = subtitleTrack(p.subActive);
    if (!activeSub || !activeSub.isExternal || p.burned === activeSub.index || p.video.isRemote) return;
    p.subOffsetSec = delta === 0 ? 0 : Math.round(((p.subOffsetSec || 0) + delta) * 10) / 10;
    T.syncSubs?.(p);
    if (p.panelOpen && p.panelKind === 'tracks') renderPanel();
    const val = p.subOffsetSec;
    const label = val === 0 ? '0 s' : `${val > 0 ? '+' : '−'}${Math.abs(val).toLocaleString(window.KinoI18n.locale)} s`;
    announce(t('Décalage sous-titres : {value}', { value: label }));
  }

  function selectTrack(option) {
    const index = Number(option.dataset.index);
    const kind = option.dataset.kind;
    // The quality and chapters menus close once a choice is made, like a drop-down list.
    if (kind === 'quality') { selectQuality(index); closePanel(); return; }
    if (kind === 'chapter') {
      const ch = chapterList()[index];
      if (ch) { seekTo(ch.startSec); announce(ch.name); }
      closePanel();
      return;
    }
    if (kind === 'sub-pos') {
      const pos = option.dataset.index;
      window.KinoSubtitleStyle?.set({ position: pos });
      renderPanel();
      focusOption('sub-pos', pos);
      return;
    }
    if (kind === 'sub-offset') {
      p.subOffsetSec = index === 0 ? 0 : Math.round(((p.subOffsetSec || 0) + index) * 10) / 10;
      T.syncSubs?.(p);
      renderPanel();
      focusOption('sub-offset', index);
      return;
    }
    if (kind === 'audio') selectAudio(index); else selectSubtitle(index);
    T.rememberFilm(trackKey(), { audio: p.audioIndex, subtitle: p.subChoice, active: p.subActive }, audioTrack()?.lang);
    renderPanel();
    paintTracksButton();
    focusOption(kind, index);
  }

  // ---------- Errors ----------

  function unsupportedDetail() {
    const codec = String(p.film.tech?.edition || '').split(' · ').pop();
    const audio = V.parseLabel(audioTrack()?.label).details[0];
    return [codec && codec !== 'Inconnue' ? codec : '', audio].filter(Boolean).join(' · ');
  }

  function showDialog(type, message = '') {
    if (!p || p.dialog) return;
    if (p.shrunk) expand(); // a message cannot show in the corner window: the player comes back full size
    stopReports();
    p.video.pause();
    closePanel();
    cancel('buffer');
    cancel('slow');
    setState('paused');
    p.root.insertAdjacentHTML('beforeend', V.dialog(V.errorDialog(type, { lostAt: p.lostAt, message, detail: unsupportedDetail() })));
    p.dialog = p.root.querySelector('.player-dialog');
    p.dialog.querySelector('button')?.focus({ preventScroll: true });
  }

  function hideDialog() {
    p.dialog?.remove();
    p.dialog = null;
  }

  /** Maps a KinoPlayback error to the UX's dialogs (network errors retry first). */
  function handleError(e, at) {
    p.lostAt = at;
    if (e.kind === 'network') { networkLost(); return; }
    if (e.kind === 'server') { showDialog('server'); return; }
    if (e.kind === 'playback' || e.kind === 'player') { showDialog('unsupported', e.kind === 'player' ? e.message : ''); return; }
    showDialog('other', e.message || t('Le serveur a refusé la lecture.'));
  }

  const waitFor = (ms) => new Promise((resolve) => later('retry', resolve, ms));

  /** The film pauses; three silent retries over about 15 s, then a dialog. */
  async function networkLost() {
    if (p.recovering || p.dialog) return;
    const ctx = p;
    p.recovering = true;
    if (state() !== 'opening') p.lostAt = position();
    p.video.pause();
    for (let i = 0; i < RETRIES; i += 1) {
      await waitFor(RETRY_GAP_MS);
      if (ctx !== p) return;
      try {
        await loadSource({ at: p.lostAt, audio: p.audioIndex, sub: p.burned, autoplay: true });
        if (ctx === p) p.recovering = false;
        return;
      } catch (e) {
        if (ctx !== p) return;
        if (e.kind !== 'network' && e.kind !== 'server') { p.recovering = false; handleError(e, p.lostAt); return; }
      }
    }
    p.recovering = false;
    showDialog(navigator.onLine === false ? 'network' : 'server');
  }

  async function retry() {
    const ctx = p;
    const at = p.lostAt;
    hideDialog();
    setLoaderLabel(LABELS.loading);
    setState('buffering');
    try {
      await loadSource({ at, audio: p.audioIndex, sub: p.burned, autoplay: true });
    } catch (e) {
      if (ctx !== p) return;
      if (e.kind === 'network') showDialog(navigator.onLine === false ? 'network' : 'server');
      else handleError(e, at);
    }
  }

  async function serverReachable() {
    const s = window.KinoServer?.current();
    if (!s) return false;
    try { return (await fetch(`${s.url}/System/Ping`, { cache: 'no-store' })).ok; } catch { return false; }
  }

  async function onMediaError() {
    const code = p.video.error?.code;
    // hls.js reports its own errors (onHlsError).
    if (!code || code === MediaError.MEDIA_ERR_ABORTED || p.hls || p.dialog || p.recovering) return;
    if (code === MediaError.MEDIA_ERR_NETWORK) { networkLost(); return; }
    const ctx = p;
    const reachable = await serverReachable();
    if (ctx !== p) return;
    if (reachable) showDialog('unsupported'); else networkLost();
  }

  // ---------- Video events ----------

  function onPlaying() {
    cancel('buffer');
    cancel('slow');
    p.pendingSeek = null;
    const first = !p.played;
    p.played = true;
    setState('playing');
    if (p.session && !p.session.started) {
      p.session.started = true;
      PB.reportStart(p.session.info, PB.secondsToTicks(position())).catch(noop);
    }
    scheduleHide(first ? OPENING_CARD_MS : HIDE_MS);
    startFrames();
  }

  function onPause() {
    if (state() === 'ended' || p.dialog) return;
    setState('paused');
    paint();
    report();
  }

  function onWaiting() {
    p.group?.buffering(true);
    if (state() !== 'playing') return;
    later('buffer', () => {
      if (!p.video.paused) {
        setLoaderLabel(LABELS.buffering);
        setState('buffering');
        announce(LABELS.buffering);
      }
    }, BUFFERING_DELAY_MS);
  }

  function onCanPlay() {
    p.group?.buffering(false);
    cancel('buffer');
    if (state() === 'buffering' && !p.dialog) setState(p.video.paused ? 'paused' : 'playing');
  }

  function onSeeked() {
    p.pendingSeek = null;
    p.lastSecond = -1;
    paint();
    later('seekReport', report, SEEK_REPORT_DELAY_MS);
  }

  function onEnded() {
    if (p.minimized) { endWhileMinimized(); return; }
    if (p.shrunk) { endWhileShrunk(); return; }
    closePanel();
    setState('ended');
    report();
    if (offerNext()) return;
    p.root.querySelector('[data-player="leave"]')?.focus({ preventScroll: true });
  }

  // ---------- Next episode ----------

  /**
   * At the end of an episode: « Épisode suivant », started by itself after a countdown unless the
   * viewer goes to another button of the end card. Returns false when there is no next episode.
   */
  function offerNext() {
    const actions = p.root.querySelector('.player-endcard-actions');
    if (!p.next || p.group || !actions) return false;
    actions.querySelector('[data-player="next"]')?.remove();   // watched again to the end
    actions.querySelector('.player-action--primary')?.classList.remove('player-action--primary');
    actions.insertAdjacentHTML('afterbegin', `<button class="player-action player-action--primary player-action--next" type="button" data-player="next">
      <span class="player-next-kicker">${t('Épisode suivant')}<span class="player-next-count"></span></span>
      <span class="player-next-title"></span></button>`);
    const btn = actions.querySelector('[data-player="next"]');
    btn.querySelector('.player-next-title').textContent = p.next.label;
    const count = btn.querySelector('.player-next-count');
    let left = NEXT_COUNTDOWN_SECONDS;
    const tick = () => {
      if (left <= 0) { playNext(); return; }
      count.textContent = ` ${t('dans {left} s', { left })}`;
      left -= 1;
      later('next', tick, 1000);
    };
    tick();
    // Any other choice stops the countdown: another button, a click elsewhere, a key other than Enter.
    const stop = () => { cancel('next'); count.textContent = ''; };
    const onNext = (e) => Boolean(e.target.closest?.('[data-player="next"]'));
    on(actions, 'focusin', (e) => { if (!onNext(e)) stop(); });
    on(p.root, 'pointerdown', (e) => { if (!onNext(e)) stop(); });
    on(window, 'keydown', (e) => { if (!(onNext(e) && (e.key === 'Enter' || e.key === ' '))) stop(); }, true);
    btn.focus({ preventScroll: true });
    announce(t('Épisode suivant dans {seconds} secondes : {title}. Entrée pour le lancer maintenant.', { seconds: NEXT_COUNTDOWN_SECONDS, title: p.next.label }));
    return true;
  }

  /** Leaves this episode for another one ({ label, open() } from pages-series.js). */
  function playOther(other) {
    if (!other) return;
    const wasMinimized = p.minimized;
    cancel('next');
    close({ external: true });
    other.open();
    // Still on the TV and the viewer was browsing: the next episode stays in the mini bar.
    if (wasMinimized && p?.video.isRemote) minimize();
  }
  const playNext = () => playOther(p?.next);
  const playPrev = () => playOther(p?.prev);

  /** « Épisode précédent » / « Épisode suivant » in the dock, for a series (not in a shared session). */
  function paintEpisodeButtons() {
    [['prevep', p.prev, t('Épisode précédent')], ['nextep', p.next, t('Épisode suivant')]].forEach(([action, other, text]) => {
      const btn = p.root.querySelector(`[data-player="${action}"]`);
      if (!btn) return;
      btn.hidden = !other || Boolean(p.group);
      if (other) { btn.setAttribute('aria-label', `${text} : ${other.label}`); btn.title = `${text} : ${other.label}`; }
    });
  }

  /** Listens to the current media: the page's <video>, or the TV while casting. */
  function bindVideo() {
    const v = p.video;
    const onVideo = (type, fn) => { on(v, type, fn); p.videoListeners.push([type, fn]); };
    onVideo('playing', onPlaying);
    onVideo('pause', onPause);
    onVideo('waiting', onWaiting);
    onVideo('canplay', onCanPlay);
    onVideo('seeked', onSeeked);
    onVideo('ended', onEnded);
    onVideo('error', onMediaError);
    onVideo('loadedmetadata', onLoadedMetadata);
    onVideo('durationchange', setSeekRange);
    onVideo('timeupdate', () => { if (!p.raf) paint(); });
    onVideo('progress', () => { if (!p.raf) paint(); });
    onVideo('volumechange', paintVolume);
  }

  function unbindVideo() {
    const v = p.video;
    p.videoListeners.forEach(([type, fn]) => v.removeEventListener(type, fn));
    p.listeners = p.listeners.filter(([target]) => target !== v);
    p.videoListeners = [];
  }

  // ---------- Casting to a TV (player-cast.js) ----------

  const CAST = window.KinoCast;

  /** Title, episode line and picture shown by the TV. */
  function castMeta() {
    const f = p.film;
    return { title: f.title || '', subtitle: f.episode ? f.seriesTitle || '' : String(f.year || ''), image: f.backdrop || f.poster || '' };
  }

  /** The text subtitles the TV can draw (image subtitles are burned in by the server). */
  function castTracks(info) {
    return info.subtitleTracks.filter((t) => t.isExternal && t.vttUrl)
      .map((t) => ({ index: t.index, url: t.vttUrl, lang: t.lang, label: V.subtitleName(t) }));
  }

  /** Swaps the media the player drives, and asks the server for a stream fit for it at `at` seconds. */
  async function switchMedia(next, at, autoplay) {
    const ctx = p;
    stopReports(at);
    destroyHls(p);
    T.removeTrack(p);
    unbindVideo();
    if (p.video.isRemote) p.video.release({ stop: true });
    else { p.video.pause(); p.video.removeAttribute('src'); p.video.load(); }
    p.video = next;
    bindVideo();
    p.root.toggleAttribute('data-cast', !!next.isRemote);
    paintVolume();
    showChrome();
    try {
      await loadSource({ at, audio: p.audioIndex, sub: p.burned, autoplay });
    } catch (e) {
      if (ctx === p) handleError(e, at);
    }
  }

  /** The TV is connected: the film goes on there, from where it is. */
  function castStart() {
    if (!p || !castAllowed() || p.video.isRemote || p.group || p.local || p.dialog || p.shrunk || state() === 'ended') return;
    const remote = CAST.createRemoteVideo();
    if (!remote) return;
    p.els.castDevice.textContent = CAST.deviceName();
    announce(t('Lecture sur {device}', { device: CAST.deviceName() }));
    switchMedia(remote, position(), true);
  }

  /** The TV is gone: the film comes back here, paused where the TV stopped. */
  function castEnd() {
    if (!p || !p.video.isRemote) return;
    if (p.minimized) { close({ external: true }); return; } // nothing to come back to on this page
    const at = p.video.position;
    announce(t('Lecture sur cet appareil'));
    switchMedia(p.localVideo, at, false);
  }

  // ---------- Mini bar while casting (player-mini.js) ----------

  /**
   * Leaving the player while the film plays on the TV only shrinks it: the film goes on there,
   * the viewer browses Kino with a small bar to pause it, open the player again or stop it.
   */
  function minimize() {
    if (!p || p.minimized || !window.KinoPlayerMini) return;
    const hadFocus = p.root.contains(document.activeElement);
    closePanel();
    cancel('hide');
    p.minimized = true;
    p.root.hidden = true;
    if (S.state.overlay?.close === p.overlayClose) S.state.overlay = null;
    const app = document.getElementById('app');
    if (app) app.inert = false;
    document.documentElement.classList.remove('player-open');
    if (document.fullscreenElement) document.exitFullscreen().catch(noop);
    const meta = castMeta();
    const title = p.film.episode ? `${meta.subtitle} · ${p.film.title}` : meta.title;
    p.mini = window.KinoPlayerMini.show({
      video: p.video, title, image: meta.image, device: CAST.deviceName(),
      onOpen: restore, onStop: () => close({ external: true }),
    });
    if (hadFocus) p.mini.focus();
    announceOnPage(t('Le film continue sur {device}.', { device: CAST.deviceName() }));
  }

  /** Back from the mini bar to the full player. */
  function restore() {
    if (!p || !p.minimized) return;
    p.mini?.remove();
    p.mini = null;
    p.minimized = false;
    p.root.hidden = false;
    S.state.overlay = { type: 'player', opener: document.activeElement, close: p.overlayClose, ownsKeys: true };
    const app = document.getElementById('app');
    if (app) app.inert = true;
    document.documentElement.classList.add('player-open');
    showChrome({ focusMain: true });
  }

  /** Back, Échap or ← in the player: shrink it while casting, close it otherwise. */
  function leave() {
    if (p?.video.isRemote && !p.group && !p.dialog && state() !== 'ended') minimize(); else close();
  }

  /** The episode ended on the TV while the viewer browsed: the next one, or the bar goes away. */
  function endWhileMinimized() {
    setState('ended');
    report();
    if (p.next && !p.group) playNext(); else close({ external: true });
  }

  /** « Diffuser sur la télé » is on on this server (features.js). */
  const castAllowed = () => !window.KinoFeatures || window.KinoFeatures.on('cast');

  function paintCastButton(castState) {
    const btn = p.els.cast;
    // Hidden where there is nothing to offer: another browser, no TV around, or watching together.
    // A downloaded film is a file on this device: the TV cannot read it.
    btn.hidden = !castAllowed() || p.group != null || p.local != null || !['insecure', 'available', 'connecting', 'connected'].includes(castState);
    btn.toggleAttribute('data-connected', castState === 'connected');
    btn.setAttribute('aria-label', castState === 'connected' ? t('Diffusé sur {device} : arrêter ou changer', { device: CAST.deviceName() }) : t('Diffuser sur la télé'));
  }

  function onCastState(castState) {
    if (!p) return;
    paintCastButton(castState);
    if (castState === 'connected') castStart();
    else if (p.video.isRemote) castEnd();
  }

  function castButton() {
    if (CAST.state() === 'insecure') { openPanel('cast'); return; }
    CAST.request().then((res) => {
      if (res && !res.ok && res.reason !== 'cancel') {
        announce(t('Impossible de diffuser depuis ce navigateur. Utilise Chrome sur ordinateur, ou l’application Kino sur ta télé.'));
      }
    });
  }

  function bindCast() {
    if (!CAST) return;
    CAST.init();
    p.castOff = CAST.onChange(onCastState);
    paintCastButton(CAST.state());
    p.airplayOff = CAST.watchAirPlay(p.localVideo, onAirPlay);
  }

  /** AirPlay: Safari plays the page's own <video> on the Apple TV; only the button and the note change. */
  function onAirPlay({ available, active }) {
    if (!p) return;
    const btn = p.els.airplay;
    btn.hidden = !castAllowed() || p.group != null || p.local != null || !(available || active);
    btn.toggleAttribute('data-connected', active);
    btn.setAttribute('aria-label', active ? t('AirPlay : arrêter ou changer d’appareil') : t('AirPlay : diffuser sur une Apple TV'));
    if (active === p.airplayActive) return;
    p.airplayActive = active;
    p.root.toggleAttribute('data-cast', active);
    if (active) p.els.castDevice.textContent = t('l’Apple TV');
    announce(active ? t('Lecture sur l’Apple TV') : t('Lecture sur cet appareil'));
    showChrome();
  }

  function airplayButton() { CAST.pickAirPlay(p.localVideo); }

  // ---------- Corner window (« Réduire ») ----------

  /**
   * « Réduire »: the film goes on in a corner of Kino and the page underneath is usable again (catalogue,
   * search…). Keys and taps belong to the page; the corner window has its own buttons (player-view.js miniHTML).
   */
  function shrink() {
    if (!p || p.shrunk || p.minimized || !V.canShrink({ remote: p.video.isRemote, group: p.group, dialog: p.dialog, ended: state() === 'ended' })) return;
    closePanel();
    cancel('hide');
    p.shrunk = true;
    p.root.toggleAttribute('data-mini', true);
    p.root.setAttribute('aria-modal', 'false');
    if (S.state.overlay?.close === p.overlayClose) S.state.overlay = null;
    const app = document.getElementById('app');
    if (app) app.inert = false;
    document.documentElement.classList.remove('player-open');
    if (document.fullscreenElement) document.exitFullscreen().catch(noop);
    document.getElementById('main')?.focus({ preventScroll: true });
    announceOnPage(t('Le film continue dans le coin de l’écran.'));
  }

  /** Back from the corner window to the full player. */
  function expand() {
    if (!p || !p.shrunk) return;
    p.shrunk = false;
    p.root.removeAttribute('data-mini');
    p.root.setAttribute('aria-modal', 'true');
    S.state.overlay = { type: 'player', opener: document.activeElement, close: p.overlayClose, ownsKeys: true };
    const app = document.getElementById('app');
    if (app) app.inert = true;
    document.documentElement.classList.add('player-open');
    requestFullscreen();
    showChrome({ focusMain: true });
  }

  /** The film ended in the corner: the next episode goes on there, else the window closes where the viewer is. */
  function endWhileShrunk() {
    setState('ended');
    report();
    if (p.next && !p.group) {
      const other = p.next;
      close({ external: true });
      other.open();
      shrink();
    } else {
      close({ external: true });
    }
  }

  // ---------- Small window (picture-in-picture) ----------

  /** « Réduire »: shown where the browser can put the film in a small window over other apps. */
  function bindPictureInPicture() {
    const kind = V.pipSupport(document, p.localVideo);
    p.els.pip.hidden = !kind;
    if (!kind) return;
    const paint = () => {
      const small = document.pictureInPictureElement === p.localVideo || p.localVideo.webkitPresentationMode === 'picture-in-picture';
      p.els.pip.setAttribute('aria-label', small ? t('Revenir dans Kino') : t('Mettre au-dessus des autres fenêtres'));
      p.els.pip.toggleAttribute('data-connected', small);
    };
    on(p.localVideo, 'enterpictureinpicture', paint);
    on(p.localVideo, 'leavepictureinpicture', paint);
    on(p.localVideo, 'webkitpresentationmodechanged', paint);
    paint();
  }

  async function pipButton() {
    const video = p.localVideo;
    try {
      if (V.pipSupport(document, video) === 'webkit') {
        video.webkitSetPresentationMode(video.webkitPresentationMode === 'picture-in-picture' ? 'inline' : 'picture-in-picture');
      } else if (document.pictureInPictureElement === video) {
        await document.exitPictureInPicture();
      } else {
        await video.requestPictureInPicture();
      }
    } catch {
      announce(t('La petite fenêtre n’est pas disponible ici.'));
    }
  }

  /** Leaving the player closes its small window too. */
  function closePictureInPicture(ctx) {
    const video = ctx.localVideo;
    if (document.pictureInPictureElement === video) document.exitPictureInPicture?.().catch(() => {});
    if (video?.webkitPresentationMode === 'picture-in-picture') { try { video.webkitSetPresentationMode('inline'); } catch { /* gone */ } }
  }

  // ---------- Watching together (together.js) ----------

  /** What a shared session may do to this player. Commands from the group act on this player only. */
  const GROUP_API = {
    isOpen: () => Boolean(p),
    position: () => (p ? position() : 0),
    isPaused: () => !p || p.video.paused,
    play: () => { if (p) play(); },
    pause: () => { if (p) p.video.pause(); },
    seek: (seconds) => { if (p) { localSeek(clamp(seconds, 0, duration() || seconds)); } },
    announce: (text) => { if (p) announce(text); },
    /** The « Ensemble » badge in the top bar: text and the leave button's handler. */
    setBadge: (text) => {
      const badge = p?.root.querySelector('.player-group-label');
      if (badge) badge.textContent = text;
    },
    close: () => close(),
  };

  function addGroupBadge() {
    const top = p.root.querySelector('.player-top');
    if (!top) return;
    const badge = document.createElement('div');
    badge.className = 'player-group';
    badge.innerHTML = `<span class="player-group-label">${t('Ensemble')}</span><button class="player-group-leave" type="button">${t('Quitter la séance')}</button>`;
    top.appendChild(badge);
    on(badge.querySelector('button'), 'click', () => close());
  }

  // ---------- Input (player-input.js) ----------

  const INPUT_API = {
    on, later, cancel, state, togglePlay, jump, showChrome, hideChrome, scheduleHide, canHide, finishLaunch,
    close: () => close(), leave, openPanel, closePanel, focusPanelStart, toggleFullscreen, toggleMute, setVolume, seekTo,
    position, duration, restart, retry, selectTrack, toggleSubtitles, nudgeSubOffset, playNext, playPrev, castButton, airplayButton, pipButton, shrink, expand,
    closeHere: () => close({ external: true }),
  };

  function bindControls() {
    window.KinoPlayerInput.bind(p, INPUT_API);
    on(document, 'fullscreenchange', onFullscreenChange);
    on(p.localVideo, 'resize', refreshVideoFit);
    on(window, 'pagehide', () => stopReports());
    on(document, 'visibilitychange', () => { if (document.hidden) report(); });
    bindVideo();
  }

  // ---------- Open and close ----------

  /** Where to start, in seconds: the server's resume point, ignored under 2 minutes. */
  function startSeconds(film, restartFromZero) {
    if (restartFromZero) return 0;
    const ticks = film.positionTicks || (film.progress || 0) * 60 * 10000000;
    const seconds = PB.ticksToSeconds(ticks);
    return seconds >= MIN_RESUME_SECONDS ? seconds : 0;
  }

  function teardown(ctx) {
    ctx.listeners.forEach(([target, type, fn, opts]) => target.removeEventListener(type, fn, opts));
    ctx.listeners = [];
    Object.values(ctx.timers).forEach(clearTimeout);
    ctx.timers = {};
    clearInterval(ctx.progressTimer);
    cancelAnimationFrame(ctx.raf);
    ctx.raf = 0;
    destroyHls(ctx);
    T.removeTrack(ctx);
    ctx.castOff?.();
    ctx.airplayOff?.();
    closePictureInPicture(ctx);
    // Leaving the player stops the film on the TV too; the TV stays connected for the next one.
    if (ctx.video.isRemote) ctx.video.release({ stop: true }); else ctx.video.pause();
    if (document.fullscreenElement) document.exitFullscreen().catch(noop);
  }

  /** Keeps the library in step with what the server now holds, so the film page shows the new resume point. */
  function saveProgress(ctx, at, ended) {
    const dur = ctx.info ? PB.ticksToSeconds(ctx.info.durationTicks) || ctx.video.duration : 0;
    if (!ctx.played || !dur) return 0;
    const ratio = at / dur;
    const resume = ended || ratio >= WATCHED_RATIO || ratio < MIN_RESUME_RATIO ? 0 : at;
    const updated = { progress: Math.round(resume / 60), positionTicks: PB.secondsToTicks(resume), lastPlayed: Date.now() };
    // An episode: its series keeps where the viewer stopped, for « Reprendre » on the home page.
    const ep = ctx.film.episode;
    const seriesUpdate = ep && window.KinoSeries
      ? { resumeAt: window.KinoSeries.resumeAtOf({ ...ep, played: false }, updated.positionTicks, Date.now()) } : null;
    S.setLibrary({
      directors: S.directors,
      films: S.films.map((f) => {
        if (f.id === ctx.film.id) return { ...f, ...updated };
        if (seriesUpdate && f.id === ctx.film.seriesId && (seriesUpdate.resumeAt || f.resumeAt?.episodeId === ep.id)) {
          return { ...f, ...seriesUpdate };
        }
        return f;
      }),
    });
    return resume;
  }

  /** A film watched to the end (or nearly) goes in the viewing journal by itself (journal.js), once a day. */
  function addToJournal(ctx, at, ended) {
    const J = window.KinoJournal;
    const dur = ctx.info ? PB.ticksToSeconds(ctx.info.durationTicks) || ctx.video.duration : 0;
    const F = window.KinoFeatures;
    if (F && (!F.on('journal') || !F.option('journalAuto'))) return; // switched off by the owner
    if (!J || !ctx.played || ctx.film.episode || !(ended || (dur && at / dur >= WATCHED_RATIO))) return;
    J.recordViewing(ctx.film)
      .then((entry) => { if (entry) announceOnPage(t('{title} est ajouté à ton journal.', { title: ctx.film.title })); })
      .catch(noop); // the journal is a bonus: never in the way of leaving the player
  }

  function returnToFilmPage(ctx, resume) {
    S.nav.route();
    const primary = document.querySelector('#main .actions .btn-primary');
    if (primary) primary.focus({ preventScroll: true });
    else if (ctx.opener && document.contains(ctx.opener)) ctx.opener.focus();
    if (resume > 0) announceOnPage(t('Position enregistrée à {time}.', { time: V.spoken(resume) }));
  }

  /**
   * Leaves the player: reports the position, plays the exit, and refreshes the film page.
   * @param {{external?: boolean}} [options] external: the caller (a route change) renders the next page itself
   */
  function close({ external = false } = {}) {
    if (!p || p.closing) return;
    const ctx = p;
    ctx.closing = true;
    const at = position();
    const ended = state() === 'ended';
    const stopped = stopReports();
    ctx.group?.closed();
    teardown(ctx);
    ctx.mini?.remove();
    if (S.state.overlay?.close === ctx.overlayClose) S.state.overlay = null;
    p = null;
    const app = document.getElementById('app');
    if (app) app.inert = false;
    document.documentElement.classList.remove('player-open');
    const resume = saveProgress(ctx, at, ended);
    addToJournal(ctx, at, ended);
    if (ctx.local) window.KinoDownloads.savePosition(ctx.film.id, ended ? 0 : at);
    syncSeries(ctx.film, stopped);
    if (!external) returnToFilmPage(ctx, resume);
    exitAnimation(ctx.root, ctx.localVideo);
    if (ctx.localFile) setTimeout(() => ctx.localFile.revoke(), LOCAL_FILE_RELEASE_MS);
  }

  function restoreVolume() {
    const { volume } = T.readPrefs();
    if (typeof volume === 'number') p.video.volume = clamp(volume, 0, 1);
    paintVolume();
  }

  // ---------- Native Android / Android TV ExoPlayer bridge ----------

  let nativeState = null;
  let nativeNextMini = false; // the episode after one that ended in the corner window opens there too
  let lastNativeMini = false; // a retry or a track change of a film in the corner window keeps it there

  function canUseNativePlayer(film, group) {
    if (group || !window.KinoNative?.isNativePlayerAvailable?.()) return false;
    // A film kept by this browser plays in the page; one kept by the app plays in the app's player.
    const kept = window.KinoDownloads?.readyFor(film.id);
    if (kept && kept.store !== 'app') return false;
    if (!kept && CAST?.state() === 'connected') return false;
    return true;
  }

  function finishNativeSession(posSeconds, durationSeconds, { ended = false, stay = false } = {}) {
    if (!nativeState) return;
    const st = nativeState;
    nativeState = null;
    lastNativeMini = Boolean(st.mini);
    const posTicks = PB.secondsToTicks(posSeconds);
    const stopped = PB.reportStopped(st.info, posTicks).catch(noop);
    if (st.info.mode === 'transcode' && st.info.playSessionId) PB.stopTranscode(st.info.playSessionId).catch(noop);
    const fakeCtx = { film: st.film, info: st.info, video: { duration: durationSeconds }, played: st.started, opener: st.opener };
    if (st.local) window.KinoDownloads.savePosition(st.film.id, ended ? 0 : posSeconds);
    const resume = saveProgress(fakeCtx, posSeconds, ended);
    addToJournal(fakeCtx, posSeconds, ended);
    syncSeries(st.film, stopped);
    if (!stay) returnToFilmPage(fakeCtx, resume);
  }

  async function launchNative(film, { restart = false, startAt = null, next = null, prev = null, profile = 'native', atOverride = null, audioOverride = undefined, subOverride = undefined, qualityOverride = undefined } = {}) {
    // Another film chosen in the catalogue while one plays in the corner window: that one ends here first.
    if (nativeState && atOverride == null) finishNativeSession(nativeState.lastPos || 0, nativeState.lastDur || 0, { stay: true });
    const opener = nativeState?.opener || document.activeElement;
    const at = atOverride != null ? atOverride : (startAt != null ? Math.max(0, startAt) : startSeconds(film, restart));
    const prefs = T.readPrefs();
    const quality = qualityOverride !== undefined ? T.qualityOf(qualityOverride).mbit : T.qualityOf(prefs.quality).mbit;
    const key = film.seriesId || film.id;
    const memory = prefs.films[key] || {};
    const askedAudio = audioOverride !== undefined ? audioOverride : memory.a;
    const askedSub = subOverride !== undefined ? subOverride : (memory.r ?? memory.s ?? -1);
    const kept = window.KinoDownloads?.readyFor(film.id);
    const local = kept?.store === 'app' ? kept : null;
    try {
      let info = local ? window.KinoDownloadsApp.localInfo(local, window.KinoDownloadsApp.fileUrl(film.id)) : await PB.getPlaybackInfo(film.id, {
        startTicks: PB.secondsToTicks(at), audioIndex: askedAudio ?? undefined, subtitleIndex: askedSub,
        maxBitrate: T.maxBitrate(quality), profile,
      });
      const audioIndex = audioOverride !== undefined ? audioOverride : T.wantedAudio(info, memory.a);
      const subChoice = subOverride !== undefined ? subOverride : T.initialSubtitle(info, memory.s);
      const audio = info.audioTracks.find((t) => t.index === audioIndex) || info.audioTracks[0] || null;
      const sub = subChoice === -1
        ? (subOverride === -1 ? null : V.forcedTrack(info.subtitleTracks, audio?.lang))
        : info.subtitleTracks.find((t) => t.index === subChoice) || null;
      // When Jellyfin remuxes/transcodes, re-request once if the wanted French audio track differs from default.
      const defaultAudio = (info.audioTracks.find((t) => t.isDefault) || info.audioTracks[0])?.index ?? null;
      const requestedAudio = askedAudio ?? defaultAudio;
      if (!local && info.mode === 'transcode' && audio && audio.index !== requestedAudio) {
        if (info.playSessionId) PB.stopTranscode(info.playSessionId).catch(noop);
        info = await PB.getPlaybackInfo(film.id, {
          startTicks: PB.secondsToTicks(at), audioIndex: audio.index, subtitleIndex: sub ? sub.index : -1,
          maxBitrate: T.maxBitrate(quality), profile,
        });
      }
      const session = window.KinoServer?.current?.();
      const qualityMenu = local ? { items: [], selectedMbit: 0, selectedShort: '' } : T.nativeQualities(info.sourceWidth, PB.allowedWidth?.() || 0, quality);
      const director = S.dirById?.[film.dir]?.name || '';
      const eyebrow = T.nativeEyebrow(film);
      const byline = film.episode
        ? (film.year ? String(film.year) : '')
        : (director ? t('Un film de {name}', { name: director }) : '');
      const theme = T.nativeTheme(document.documentElement?.dataset?.kinoTheme);
      nativeState = { film, info, next, prev, opener, profile: local ? 'local' : profile, local: Boolean(local), started: false, startAt: at, audioIndex: audio?.index ?? -1, subIndex: sub?.index ?? -1, quality };
      const payload = {
        url: info.url,
        mimeType: info.mimeType || '',
        title: film.title || '',
        subtitle: eyebrow,
        eyebrow,
        byline,
        theme,
        subtitleStyle: window.KinoSubtitleStyle ? window.KinoSubtitleStyle.get() : null,
        startMs: Math.round(at * 1000),
        audioLang: audio?.lang || '',
        subLang: sub?.lang || '',
        subForced: Boolean(sub && V.parseLabel(sub.label).forced),
        subDisabled: !sub,
        expectAudio: info.audioTracks.length > 0,
        selectedAudioIndex: audio?.index ?? -1,
        selectedSubIndex: sub?.index ?? -1,
        audioTracks: info.audioTracks.map((t) => ({ index: t.index, label: t.label, lang: t.lang || '' })),
        allSubtitles: info.subtitleTracks.map((t) => ({ index: t.index, label: V.subtitleName(t), lang: t.lang || '' })),
        chapters: (info.chapters || []).map((c, i) => ({
          name: c.name || t('Chapitre {number}', { number: i + 1 }),
          startMs: Math.round(PB.ticksToSeconds(c.startTicks) * 1000),
        })),
        qualities: qualityMenu.items,
        selectedQualityMbit: qualityMenu.selectedMbit,
        selectedQualityShort: qualityMenu.selectedShort,
        hasNext: Boolean(next),
        hasPrev: Boolean(prev),
        mini: nativeNextMini || (atOverride != null && lastNativeMini),
        headers: session?.token && !local ? { Authorization: PB.authHeader(session.token) } : {},
        subtitles: info.subtitleTracks.filter((t) => t.isExternal && t.vttUrl).map((t) => ({
          index: t.index, label: V.subtitleName(t), lang: t.lang || '', url: t.vttUrl, selected: sub?.index === t.index,
        })),
      };
      window.KinoNative.play(JSON.stringify(payload));
      nativeNextMini = false;
    } catch {
      nativeState = null;
      open(film, { restart, startAt, next, prev, forceWeb: true });
    }
  }

  window.__kinoNativeEvent = (ev) => {
    if (!nativeState || !ev) return;
    const posSec = Math.max(0, (Number(ev.positionMs) || 0) / 1000);
    const durSec = Math.max(0, (Number(ev.durationMs) || 0) / 1000) || PB.ticksToSeconds(nativeState.info.durationTicks);
    const posTicks = PB.secondsToTicks(posSec);
    nativeState.mini = Boolean(ev.mini); // the app's corner window (« Réduire »)
    nativeState.lastPos = posSec;
    nativeState.lastDur = durSec;
    if (ev.type === 'start') {
      nativeState.started = true;
      PB.reportStart(nativeState.info, posTicks).catch(noop);
    } else if (ev.type === 'progress' || ev.type === 'pause' || ev.type === 'playing') {
      PB.reportProgress(nativeState.info, { positionTicks: posTicks, isPaused: Boolean(ev.paused) }).catch(noop);
    } else if (nativeState.local && (ev.type === 'no-audio' || ev.type === 'error')) {
      // The file kept on the phone does not play: say so where it is listed, rather than asking the server.
      const { film } = nativeState;
      finishNativeSession(posSec, durSec, { stay: true });
      window.KinoDownloads.markBroken(film.id, t('Ce film gardé sur le téléphone ne se lit pas : supprime-le, puis télécharge-le de nouveau.'));
      S.go('#/downloads');
    } else if (ev.type === 'no-audio') {
      const { film, next, prev, profile, startAt, audioIndex, subIndex, quality } = nativeState;
      const retryAt = posSec || startAt;
      finishNativeSession(posSec, 0, { stay: true });
      if (profile === 'native') {
        launchNative(film, { next, prev, profile: 'native-aac', atOverride: retryAt, audioOverride: audioIndex >= 0 ? audioIndex : undefined, subOverride: subIndex, qualityOverride: quality });
      } else if (profile === 'native-aac') {
        launchNative(film, { next, prev, profile: 'native-hls', atOverride: retryAt, audioOverride: audioIndex >= 0 ? audioIndex : undefined, subOverride: subIndex, qualityOverride: quality });
      } else {
        open(film, { startAt: retryAt, next, prev, forceWeb: true });
      }
    } else if (ev.type === 'switch-tracks') {
      const { film, next, prev, profile, startAt, quality } = nativeState;
      const nextAudio = Number.isInteger(ev.audioIndex) && ev.audioIndex >= 0 ? ev.audioIndex : undefined;
      const nextSub = Number.isInteger(ev.subIndex) ? ev.subIndex : -1;
      const key = film.seriesId || film.id;
      const prefs = T.readPrefs();
      T.writePrefs({ films: { ...prefs.films, [key]: { ...(prefs.films[key] || {}), a: nextAudio, s: nextSub, r: nextSub } } });
      finishNativeSession(posSec, durSec, { stay: true });
      launchNative(film, { next, prev, profile, atOverride: posSec || startAt, audioOverride: nextAudio, subOverride: nextSub, qualityOverride: quality });
    } else if (ev.type === 'switch-quality') {
      const { film, next, prev, profile, startAt, audioIndex, subIndex } = nativeState;
      const nextQuality = T.qualityOf(Number(ev.qualityMbit) || 0).mbit;
      T.writePrefs({ quality: nextQuality });
      finishNativeSession(posSec, durSec, { stay: true });
      launchNative(film, {
        next, prev, profile, atOverride: posSec || startAt,
        audioOverride: audioIndex >= 0 ? audioIndex : undefined,
        subOverride: subIndex,
        qualityOverride: nextQuality,
      });
    } else if (ev.type === 'error') {
      const { film, next, prev, profile, startAt, audioIndex, subIndex, quality } = nativeState;
      const retryAt = posSec || startAt;
      finishNativeSession(posSec, 0, { stay: true });
      if (profile === 'native' || profile === 'native-aac') {
        launchNative(film, { next, prev, profile: 'native-hls', atOverride: retryAt, audioOverride: audioIndex >= 0 ? audioIndex : undefined, subOverride: subIndex, qualityOverride: quality });
      } else {
        open(film, { startAt: retryAt, next, prev, forceWeb: true });
      }
    } else if (ev.type === 'next' || ev.type === 'prev') {
      const jump = ev.type === 'next' ? nativeState.next : nativeState.prev;
      finishNativeSession(posSec, durSec, { stay: Boolean(jump?.open) });
      jump?.open?.();
    } else if (ev.type === 'ended') {
      const nextEp = nativeState.next;
      const after = T.nativeAfter('ended', { mini: nativeState.mini, hasNext: Boolean(nextEp?.open) });
      finishNativeSession(durSec || posSec, durSec, { ended: true, stay: after.stay });
      nativeNextMini = after.nextMini;
      nextEp?.open?.();
    } else if (ev.type === 'open-cast') {
      const CP = window.KinoCastPlus;
      Promise.resolve(CP?.listTargets ? CP.listTargets() : []).then((plusTargets) => {
        if (!nativeState) return;
        let classic = [];
        try { classic = JSON.parse(window.KinoNative?.getCastDevices?.() || '[]'); } catch { classic = []; }
        const choices = [];
        if (plusTargets.length) {
          plusTargets.forEach((tg) => {
            choices.push({
              kind: 'cast-plus',
              id: tg.sessionId,
              name: tg.name,
              label: t('Cast+ · {name} (qualité originale)', { name: tg.name }),
            });
          });
        } else {
          choices.push({
            kind: 'info',
            id: '',
            name: '',
            label: t('Cast+ · Ouvre Kino sur ta TV pour diffuser en qualité originale'),
          });
        }
        if (classic.length) {
          classic.forEach((c) => {
            choices.push({
              kind: 'cast-classic',
              id: c.id,
              name: c.name,
              label: t('Cast classique · {name}', { name: c.name }),
            });
          });
        } else if (window.KinoNative?.isClassicCastAvailable?.()) {
          choices.push({
            kind: 'info',
            id: '',
            name: '',
            label: t('Cast classique · Aucun Chromecast détecté sur ce Wi-Fi'),
          });
        }
        window.KinoNative?.showCastChoices?.(JSON.stringify(choices));
      });
    } else if (ev.type === 'cast-plus') {
      const { film, audioIndex, subIndex } = nativeState;
      const sessionId = String(ev.id || '');
      const targetName = String(ev.name || 'Kino TV');
      if (!sessionId || !window.KinoCastPlus) return;
      finishNativeSession(posSec, durSec);
      window.KinoNative?.stop?.();
      window.KinoCastPlus.sendPlay(sessionId, {
        itemId: film.id,
        startTicks: posTicks,
        audioIndex: audioIndex >= 0 ? audioIndex : undefined,
        subtitleIndex: subIndex,
      }).then(() => {
        window.KinoCastPlus.showRemoteBar({
          targetName: t('Cast+ · {name}', { name: targetName }),
          title: film.title || t('Lecture'),
          image: film.poster || '',
          onToggle: (pause) => window.KinoCastPlus.sendCommand(sessionId, pause ? 'Pause' : 'Unpause').catch(noop),
          onStop: () => window.KinoCastPlus.sendCommand(sessionId, 'Stop').catch(noop),
        });
      }).catch(noop);
    } else if (ev.type === 'cast-classic') {
      const { film, audioIndex, subIndex } = nativeState;
      const routeId = String(ev.id || '');
      const targetName = String(ev.name || 'Chromecast');
      if (!routeId || !window.KinoNative?.startClassicCast) return;
      finishNativeSession(posSec, durSec);
      window.KinoNative.stop();
      PB.getPlaybackInfo(film.id, {
        startTicks: posTicks,
        audioIndex: audioIndex >= 0 ? audioIndex : undefined,
        subtitleIndex: subIndex,
        profile: 'cast',
      }).then((info) => {
        const media = {
          routeId,
          url: info.url,
          mimeType: info.mimeType || 'video/mp4',
          title: film.title || '',
          subtitle: T.nativeEyebrow(film),
          image: film.poster || '',
          startMs: Math.round(posSec * 1000),
        };
        window.KinoNative.startClassicCast(JSON.stringify(media));
        window.KinoCastPlus?.showRemoteBar?.({
          targetName: t('Cast · {name}', { name: targetName }),
          title: film.title || t('Lecture'),
          image: film.poster || '',
          onToggle: (pause) => window.KinoNative?.controlClassicCast?.(pause ? 'pause' : 'play'),
          onStop: () => window.KinoNative?.controlClassicCast?.('stop'),
        });
      }).catch(noop);
    } else if (ev.type === 'subtitle-pos') {
      if (ev.position) window.KinoSubtitleStyle?.set({ position: ev.position });
    } else if (ev.type === 'closed') {
      finishNativeSession(posSec, durSec, { stay: T.nativeAfter('closed', { mini: nativeState.mini, hasNext: false }).stay });
    }
  };

  /**
   * Opens the player on a film and starts playback.
   * @param {object} film a Kino title from the server library
   * @param {{restart?: boolean, sourceEl?: Element|null, startAt?: number, group?: object, next?: object, prev?: object, forceWeb?: boolean}} [options]
   *   restart: start from the beginning; sourceEl: the film page's `.film-cover .thumb`, flown in at launch;
   *   startAt: seconds (a shared session's position); group: a shared session (together.js), opens paused;
   *   next: the episode after this one, { label, open() }, offered at the end (pages-series.js);
   *   prev: the episode before it, same shape; both also get a button in the dock
   */
  function open(film, { restart: fromStart = false, sourceEl = null, startAt = null, group = null, next = null, prev = null, forceWeb = false } = {}) {
    if (!forceWeb && canUseNativePlayer(film, group)) {
      launchNative(film, { restart: fromStart, startAt, next, prev });
      return;
    }
    if (p) close({ external: true });
    const host = document.createElement('div');
    host.innerHTML = V.template(film, S.dirById[film.dir]);
    const root = host.firstElementChild;
    root.querySelector('.player-launch-cover').style.animation = 'none';
    p = createContext(film, root, document.activeElement);
    p.startAt = startAt != null ? Math.max(0, startAt) : startSeconds(film, fromStart);
    p.group = group;
    p.next = next;
    p.prev = prev;
    // Kept on this device: played from the file (also without a connection), at the quality downloaded.
    // (A film kept by the Android app is read by the app's player only: here, inside « Regarder ensemble », it streams.)
    p.local = [window.KinoDownloads?.readyFor(film.id)].find((r) => r && r.store !== 'app') || null;
    p.overlayClose = () => close({ external: true });
    S.state.overlay = { type: 'player', opener: p.opener, close: p.overlayClose, ownsKeys: true };
    document.body.appendChild(root);
    const app = document.getElementById('app');
    if (app) app.inert = true;
    document.documentElement.classList.add('player-open');
    // Already connected to a TV: the film starts there (no browser fullscreen needed).
    const remote = !group && !p.local && CAST?.state() === 'connected' ? CAST.createRemoteVideo() : null;
    if (!remote) requestFullscreen();
    launch(sourceEl);
    bindControls();
    if (group) addGroupBadge();
    restoreVolume();
    paintQualityButton();
    p.els.quality.hidden = p.local != null;
    paintEpisodeButtons();
    bindCast();
    bindPictureInPicture();
    p.els.shrink.hidden = Boolean(group);
    if (remote) {
      unbindVideo();
      p.video = remote;
      bindVideo();
      root.toggleAttribute('data-cast', true);
      p.els.castDevice.textContent = CAST.deviceName();
      paintVolume();
    }
    setLoaderLabel(LABELS.loading);
    root.focus({ preventScroll: true });
    later('slow', () => { if (state() === 'opening') setLoaderLabel(LABELS.slow); }, SLOW_OPENING_MS);
    p.progressTimer = setInterval(() => { if (p && state() === 'playing') report(); }, REPORT_EVERY_MS);
    start(p.startAt);
  }

  window.KinoPlayer = { open, close: () => close() };
})();
