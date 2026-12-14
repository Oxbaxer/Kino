// Kino player: sending a title to a Chromecast or a Google TV (Google Cast, Default Media Receiver).
// While casting, the player swaps its <video> for a RemoteVideo: an object with the parts of the
// HTMLMediaElement interface the player uses (src, play, pause, currentTime, volume, events…), which
// drives the TV instead. Everything else in the player (controls, tracks, reports) stays the same.
// Google only allows casting from a secure page (https), and the TV must be able to open the
// server's address itself: both hold with the remote access address (https://<name>.duckdns.org).
(function () {
  'use strict';

  const { t } = window.KinoI18n;
  const SDK_URL = 'https://www.gstatic.com/cv/js/sender/v1/cast_sender.js?loadCastFramework=1';
  const TEXT_TRACK_TYPE = 'text/vtt';
  const ENDED_MARGIN_SECONDS = 2;
  const HAVE_NOTHING = 0;
  const HAVE_ENOUGH_DATA = 4;
  const MEDIA_ERR_SRC_NOT_SUPPORTED = 4;

  /** 'unsupported' (not Chrome), 'insecure' (http page or server), 'none' (no TV found), 'available', 'connecting', 'connected'. */
  let castState = 'unsupported';
  let sdkLoading = false;
  const listeners = new Set();

  // The Android / Android TV app is native: no browser Cast SDK there.
  const isChrome = () => typeof window.chrome === 'object' && !!window.chrome && !/Kino(TV|Android)/.test(navigator.userAgent || '');

  /** True when this page and the server can both be reached over https: what Google Cast requires. */
  function secureSetup() {
    const server = window.KinoServer?.current?.();
    return window.isSecureContext && location.protocol === 'https:' && /^https:\/\//i.test(server?.url || '');
  }

  function setState(next) {
    if (next === castState) return;
    castState = next;
    listeners.forEach((fn) => { try { fn(castState); } catch { /* a listener's error stays its own */ } });
  }

  function context() {
    return window.cast?.framework?.CastContext?.getInstance() || null;
  }

  const STATES = () => ({
    [cast.framework.CastState.NO_DEVICES_AVAILABLE]: 'none',
    [cast.framework.CastState.NOT_CONNECTED]: 'available',
    [cast.framework.CastState.CONNECTING]: 'connecting',
    [cast.framework.CastState.CONNECTED]: 'connected',
  });

  function onSdkReady(available) {
    if (!available || !window.cast?.framework) { setState('unsupported'); return; }
    const ctx = context();
    ctx.setOptions({
      receiverApplicationId: chrome.cast.media.DEFAULT_MEDIA_RECEIVER_APP_ID,
      autoJoinPolicy: chrome.cast.AutoJoinPolicy.ORIGIN_SCOPED,
    });
    const map = STATES();
    ctx.addEventListener(cast.framework.CastContextEventType.CAST_STATE_CHANGED, (e) => setState(map[e.castState] || 'none'));
    setState(map[ctx.getCastState()] || 'none');
  }

  /** Loads Google's sender library once, when casting is possible here. */
  function init() {
    if (!isChrome()) { setState('unsupported'); return; }
    if (!secureSetup()) { setState('insecure'); return; }
    if (sdkLoading) return;
    sdkLoading = true;
    setState('none');
    window.__onGCastApiAvailable = onSdkReady;
    const script = document.createElement('script');
    script.src = SDK_URL;
    script.async = true;
    script.onerror = () => { sdkLoading = false; setState('unsupported'); };
    document.head.appendChild(script);
  }

  /** @returns {string} the current state (see castState) */
  function state() { return castState; }

  /** Calls fn(state) on every change. @returns {() => void} unsubscribes */
  function onChange(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  /** Opens Chrome's list of TVs (or, when connected, the dialog that stops casting). */
  function request() {
    const ctx = context();
    if (!ctx) return Promise.resolve({ ok: false, reason: 'unavailable' });
    return ctx.requestSession().then(() => ({ ok: true }), (err) => {
      const code = String(err || '');
      if (code === 'cancel') return { ok: false, reason: 'cancel' };
      return { ok: false, reason: code || 'failed' };
    });
  }

  /** The connected TV's name, e.g. « Salon ». */
  function deviceName() {
    return context()?.getCurrentSession()?.getCastDevice()?.friendlyName || t('la télé');
  }

  // ---------- RemoteVideo ----------

  const EMPTY_RANGES = Object.freeze({ length: 0, start: () => 0, end: () => 0 });

  class RemoteVideo extends EventTarget {
    constructor() {
      super();
      this.isRemote = true;
      this.profile = 'cast';
      this.player = new cast.framework.RemotePlayer();
      this.controller = new cast.framework.RemotePlayerController(this.player);
      this.error = null;
      this.ended = false;
      this.playbackRate = 1;
      this.loaded = false;
      this.wantPlay = false;
      this.seeking = false;
      this.lastTime = 0;
      this.pending = { url: null, mimeType: 'video/mp4', startAt: 0, tracks: [], activeTrack: null, meta: {} };
      this.loadToken = 0;
      this.handlers = [];
      this.watch();
    }

    // -- Mapping the TV's state to media events --

    watch() {
      const E = cast.framework.RemotePlayerEventType;
      const on = (type, fn) => {
        this.controller.addEventListener(type, fn);
        this.handlers.push([type, fn]);
      };
      on(E.PLAYER_STATE_CHANGED, () => this.onPlayerState());
      on(E.CURRENT_TIME_CHANGED, () => {
        if (!this.loaded) return;
        this.lastTime = this.player.currentTime || 0;
        this.emit('timeupdate');
        if (this.seeking) { this.seeking = false; this.emit('seeked'); }
      });
      on(E.DURATION_CHANGED, () => this.emit('durationchange'));
      on(E.VOLUME_LEVEL_CHANGED, () => this.emit('volumechange'));
      on(E.IS_MUTED_CHANGED, () => this.emit('volumechange'));
    }

    onPlayerState() {
      if (!this.loaded) return;
      const S = chrome.cast.media.PlayerState;
      const st = this.player.playerState;
      if (st === S.PLAYING) { this.ended = false; this.emit('canplay'); this.emit('playing'); return; }
      if (st === S.PAUSED) { this.emit('pause'); return; }
      if (st === S.BUFFERING) { this.emit('waiting'); return; }
      if (st === S.IDLE && this.finished()) { this.ended = true; this.emit('pause'); this.emit('ended'); }
    }

    finished() {
      const media = context()?.getCurrentSession()?.getMediaSession();
      if (media?.idleReason === chrome.cast.media.IdleReason.FINISHED) return true;
      const dur = this.player.duration || 0;
      return dur > 0 && this.lastTime >= dur - ENDED_MARGIN_SECONDS;
    }

    emit(type) { this.dispatchEvent(new Event(type)); }

    // -- The HTMLMediaElement surface the player uses --

    get currentTime() { return this.loaded ? this.player.currentTime || 0 : this.pending.startAt; }
    set currentTime(seconds) {
      const t = Math.max(0, Number(seconds) || 0);
      if (!this.loaded) { this.pending.startAt = t; return; }
      // The Default Media Receiver unloads on IDLE: reload from `t` instead of seeking a closed session.
      if (this.ended) {
        this.ended = false;
        this.loaded = false;
        this.pending.startAt = t;
        this.wantPlay = true;
        this.load();
        return;
      }
      // The player sets the start point again once loaded: the TV is already there.
      if (Math.abs(t - this.currentTime) < 1) return;
      this.seeking = true;
      this.player.currentTime = t;
      this.controller.seek();
    }

    get duration() { return this.player.duration || NaN; }
    get paused() { return !this.loaded || this.ended || this.player.isPaused || this.player.playerState === chrome.cast.media.PlayerState.IDLE; }
    get readyState() { return this.loaded ? HAVE_ENOUGH_DATA : HAVE_NOTHING; }
    get buffered() { return EMPTY_RANGES; }
    get textTracks() { return []; }

    get volume() { return typeof this.player.volumeLevel === 'number' ? this.player.volumeLevel : 1; }
    set volume(value) {
      this.player.volumeLevel = Math.min(1, Math.max(0, Number(value) || 0));
      this.controller.setVolumeLevel();
    }

    get muted() { return !!this.player.isMuted; }
    set muted(value) { if (!!value !== this.muted) this.controller.muteOrUnmute(); }

    /** The TV plays HLS itself: the player must not load hls.js. */
    canPlayType() { return 'maybe'; }

    get src() { return this.pending.url || ''; }
    set src(url) {
      this.pending.url = url;
      this.loaded = false;
      this.wantPlay = false;
      const token = ++this.loadToken;
      // play() usually follows right after src: the load request carries it as autoplay.
      queueMicrotask(() => { if (token === this.loadToken) this.load(); });
    }

    removeAttribute(name) { if (name === 'src') { this.pending.url = null; this.loadToken += 1; } }

    play() {
      if (!this.loaded) { this.wantPlay = true; return Promise.resolve(); }
      if (this.ended) { this.currentTime = 0; return Promise.resolve(); }
      if (this.player.isPaused) this.controller.playOrPause();
      return Promise.resolve();
    }

    pause() {
      if (this.loaded && !this.player.isPaused && !this.ended) this.controller.playOrPause();
    }

    // -- Casting specifics --

    /**
     * What the next load sends besides the URL.
     * @param {{mimeType?: string, startAt?: number, meta?: {title?: string, subtitle?: string, image?: string},
     *   tracks?: Array<{index: number, url: string, lang: string, label: string}>}} options
     */
    prepare({ mimeType, startAt, meta, tracks } = {}) {
      if (mimeType) this.pending.mimeType = mimeType;
      if (startAt != null) this.pending.startAt = Math.max(0, startAt);
      if (meta) this.pending.meta = meta;
      if (tracks) this.pending.tracks = tracks;
    }

    /** Shows a text subtitle on the TV (index from the server), or none (null). */
    showText(index) {
      this.pending.activeTrack = index;
      const media = context()?.getCurrentSession()?.getMediaSession();
      if (!this.loaded || !media) return;
      const ids = index == null ? [] : [index];
      media.editTracksInfo(new chrome.cast.media.EditTracksInfoRequest(ids), () => {}, () => {});
    }

    mediaInfo() {
      const { url, mimeType, tracks, meta } = this.pending;
      const info = new chrome.cast.media.MediaInfo(url, mimeType);
      info.streamType = chrome.cast.media.StreamType.BUFFERED;
      const metadata = new chrome.cast.media.MovieMetadata();
      metadata.title = meta.title || '';
      if (meta.subtitle) metadata.subtitle = meta.subtitle;
      if (meta.image) metadata.images = [new chrome.cast.Image(meta.image)];
      info.metadata = metadata;
      info.tracks = tracks.map((t) => {
        const track = new chrome.cast.media.Track(t.index, chrome.cast.media.TrackType.TEXT);
        Object.assign(track, {
          trackContentId: t.url, trackContentType: TEXT_TRACK_TYPE, subtype: chrome.cast.media.TextTrackType.SUBTITLES,
          name: t.label, language: t.lang || 'und',
        });
        return track;
      });
      return info;
    }

    load() {
      const session = context()?.getCurrentSession();
      if (!this.pending.url || !session) return;
      const token = this.loadToken;
      const req = new chrome.cast.media.LoadRequest(this.mediaInfo());
      req.currentTime = this.pending.startAt;
      req.autoplay = this.wantPlay;
      const active = this.pending.activeTrack;
      req.activeTrackIds = active != null && this.pending.tracks.some((t) => t.index === active) ? [active] : [];
      session.loadMedia(req).then(() => {
        if (token !== this.loadToken) return;
        this.loaded = true;
        this.ended = false;
        this.error = null;
        this.lastTime = this.pending.startAt;
        this.emit('loadedmetadata');
        this.emit('durationchange');
        this.emit('volumechange');
        this.onPlayerState();
      }, () => {
        if (token !== this.loadToken) return;
        this.error = { code: MEDIA_ERR_SRC_NOT_SUPPORTED };
        this.emit('error');
      });
    }

    /** Last known position, kept after the TV disconnects. */
    get position() { return this.loaded ? this.player.currentTime || this.lastTime : this.pending.startAt; }

    /** Stops listening to the TV; stop: also stops the film on it. */
    release({ stop = false } = {}) {
      this.loadToken += 1;
      if (stop && this.loaded && castState === 'connected') {
        try { this.controller.stop(); } catch { /* the TV is already gone */ }
      }
      this.handlers.forEach(([type, fn]) => this.controller.removeEventListener(type, fn));
      this.handlers = [];
      this.loaded = false;
    }
  }

  /** A RemoteVideo for the connected TV, or null when there is none. */
  function createRemoteVideo() {
    return castState === 'connected' && window.cast?.framework ? new RemoteVideo() : null;
  }

  // ---------- AirPlay (Safari: iPhone, iPad, Mac) ----------
  // Unlike Google Cast, Safari hands the <video> itself to the Apple TV, which opens the stream's URL: the
  // player keeps its media element, its events and its reports. Only the button and the "Lecture sur" note change.

  const AIRPLAY_AVAILABILITY = 'webkitplaybacktargetavailabilitychanged';
  const AIRPLAY_WIRELESS = 'webkitcurrentplaybacktargetiswirelesschanged';

  /** True in a browser that can send a <video> to AirPlay. */
  const airplaySupported = () => typeof window.WebKitPlaybackTargetAvailabilityEvent === 'function';

  /**
   * Follows AirPlay for a <video>: onChange({available, active}) when an Apple TV appears or goes, and when
   * the film starts or stops playing on it. @returns {() => void} stops following
   */
  function watchAirPlay(video, onChange) {
    if (!airplaySupported()) return () => {};
    video.setAttribute('x-webkit-airplay', 'allow');
    const status = { available: false, active: false };
    const report = () => onChange({ ...status });
    const onAvailability = (e) => { status.available = e.availability === 'available'; report(); };
    const onWireless = () => { status.active = !!video.webkitCurrentPlaybackTargetIsWireless; report(); };
    video.addEventListener(AIRPLAY_AVAILABILITY, onAvailability);
    video.addEventListener(AIRPLAY_WIRELESS, onWireless);
    return () => {
      video.removeEventListener(AIRPLAY_AVAILABILITY, onAvailability);
      video.removeEventListener(AIRPLAY_WIRELESS, onWireless);
    };
  }

  /** Opens Safari's list of AirPlay devices (it also offers to come back to this device). */
  function pickAirPlay(video) {
    if (typeof video.webkitShowPlaybackTargetPicker === 'function') video.webkitShowPlaybackTargetPicker();
  }

  window.KinoCast = {
    init, state, onChange, request, deviceName, createRemoteVideo, secureSetup, airplaySupported, watchAirPlay, pickAirPlay,
  };
})();
