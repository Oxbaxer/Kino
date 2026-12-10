// Kino Cast+: send full-quality playback (4K, HDR, MKV, subtitles) to Kino TV via Jellyfin sessions,
// and receive remote Play / Pause / Seek / Stop commands on Kino TV (or any signed-in Kino client).
(function () {
  'use strict';

  const TICKS_PER_SECOND = 10_000_000;
  const RECONNECT_MS = 8_000;
  const KEEPALIVE_MS = 25_000;

  let socket = null;
  let reconnectTimer = 0;
  let keepaliveTimer = 0;
  let receiverActive = false;
  let remoteBar = null;

  // ---------- Pure helpers (tested) ----------

  /** Filters Jellyfin /Sessions to controllable targets other than this device, Kino TV first. */
  function filterTargets(sessions, myDeviceId) {
    if (!Array.isArray(sessions)) return [];
    return sessions
      .filter((s) => s && s.Id && s.SupportsMediaControl && s.DeviceId !== myDeviceId)
      .map((s) => {
        const name = String(s.DeviceName || s.Client || 'Appareil');
        const client = String(s.Client || '');
        const isKinoTv = /kino\s*tv/i.test(name) || (/kino/i.test(client) && /tv/i.test(name));
        return {
          sessionId: String(s.Id),
          deviceId: String(s.DeviceId || ''),
          name,
          client,
          userName: String(s.UserName || ''),
          isKinoTv,
          nowPlaying: s.NowPlayingItem?.Name || '',
        };
      })
      .sort((a, b) => Number(b.isKinoTv) - Number(a.isKinoTv) || a.name.localeCompare(b.name, 'fr'));
  }

  function playPath(sessionId, { itemId, startTicks = 0, audioIndex, subtitleIndex } = {}) {
    const params = new URLSearchParams({
      playCommand: 'PlayNow',
      itemIds: String(itemId),
      startPositionTicks: String(Math.max(0, Math.round(Number(startTicks) || 0))),
    });
    if (Number.isInteger(audioIndex) && audioIndex >= 0) params.set('audioStreamIndex', String(audioIndex));
    if (Number.isInteger(subtitleIndex) && subtitleIndex >= -1) params.set('subtitleStreamIndex', String(subtitleIndex));
    return `/Sessions/${encodeURIComponent(sessionId)}/Playing?${params}`;
  }

  function commandPath(sessionId, command, seekTicks = 0) {
    const base = `/Sessions/${encodeURIComponent(sessionId)}/Playing/${encodeURIComponent(command)}`;
    if (command === 'Seek') {
      return `${base}?seekPositionTicks=${Math.max(0, Math.round(Number(seekTicks) || 0))}`;
    }
    return base;
  }

  function parseSocketCommand(raw) {
    let msg;
    try { msg = JSON.parse(String(raw || '')); } catch { return null; }
    if (!msg || typeof msg !== 'object') return null;
    if (msg.MessageType === 'Play' && Array.isArray(msg.Data?.ItemIds) && msg.Data.ItemIds[0]) {
      return {
        type: 'play',
        itemId: String(msg.Data.ItemIds[0]),
        startTicks: Number(msg.Data.StartPositionTicks) || 0,
        audioIndex: Number.isInteger(msg.Data.AudioStreamIndex) ? msg.Data.AudioStreamIndex : undefined,
        subtitleIndex: Number.isInteger(msg.Data.SubtitleStreamIndex) ? msg.Data.SubtitleStreamIndex : undefined,
      };
    }
    if (msg.MessageType === 'Playstate' && msg.Data?.Command) {
      return {
        type: 'playstate',
        command: String(msg.Data.Command),
        seekTicks: Number(msg.Data.SeekPositionTicks) || 0,
      };
    }
    return null;
  }

  // ---------- Sender API ----------

  async function listTargets() {
    const srv = window.KinoServer;
    const s = srv?.current?.();
    if (!s) return [];
    const myId = srv.deviceId?.() || '';
    try {
      const sessions = await srv.api(`/Sessions?ControllableByUserId=${encodeURIComponent(s.userId)}`);
      return filterTargets(sessions, myId);
    } catch {
      return [];
    }
  }

  async function sendPlay(sessionId, opts) {
    return window.KinoServer.api(playPath(sessionId, opts), { method: 'POST' });
  }

  async function sendCommand(sessionId, command, seekTicks = 0) {
    return window.KinoServer.api(commandPath(sessionId, command, seekTicks), { method: 'POST' });
  }

  /** Shows a lightweight remote-control mini bar at the bottom of the page while Cast+ plays on TV. */
  function showRemoteBar({ targetName, title, image = '', onToggle, onStop }) {
    hideRemoteBar();
    const mini = window.KinoPlayerMini;
    if (!mini) return;
    let paused = false;
    const bus = new EventTarget();
    const fakeVideo = Object.assign(bus, {
      get paused() { return paused; },
      currentTime: 0,
      duration: 0,
      play() { paused = false; onToggle?.(false); bus.dispatchEvent(new Event('playing')); },
      pause() { paused = true; onToggle?.(true); bus.dispatchEvent(new Event('pause')); },
    });
    remoteBar = mini.show({
      video: fakeVideo,
      title,
      image,
      device: targetName,
      onOpen() { fakeVideo.paused ? fakeVideo.play() : fakeVideo.pause(); },
      onStop() { onStop?.(); hideRemoteBar(); },
    });
  }

  function hideRemoteBar() {
    remoteBar?.remove();
    remoteBar = null;
  }

  // ---------- Receiver (runs automatically when signed in, especially on Kino TV) ----------

  async function reportCapabilities() {
    const srv = window.KinoServer;
    if (!srv?.current?.()) return;
    try {
      await srv.api('/Sessions/Capabilities/Full', {
        method: 'POST',
        body: {
          PlayableMediaTypes: ['Video'],
          SupportedCommands: ['PlayState', 'Play', 'Seek'],
          SupportsMediaControl: true,
          SupportsPersistentIdentifier: true,
        },
      });
    } catch { /* optional */ }
  }

  async function handleIncomingPlay(cmd) {
    const S = window.KinoStore;
    const srv = window.KinoServer;
    const player = window.KinoPlayer;
    if (!S || !srv?.current?.() || !player) return;
    let film = S.filmById?.[cmd.itemId] || null;
    if (!film) {
      // Series episode (or title not yet in memory): fetch minimal metadata from Jellyfin.
      try {
        const it = await srv.api(`/Items/${encodeURIComponent(cmd.itemId)}?userId=${encodeURIComponent(srv.current().userId)}`);
        if (it?.Id) {
          film = {
            id: it.Id,
            title: it.Name || 'Lecture',
            year: it.ProductionYear || 0,
            seriesId: it.SeriesId || undefined,
            seriesTitle: it.SeriesName || undefined,
            season: it.ParentIndexNumber || undefined,
            episode: it.IndexNumber || undefined,
            dir: '',
          };
        }
      } catch { /* ignore */ }
    }
    if (!film) return;
    const startAt = Math.max(0, (cmd.startTicks || 0) / TICKS_PER_SECOND);
    player.open(film, { startAt });
  }

  function handleIncomingPlaystate(cmd) {
    const native = window.KinoNative;
    if (native?.controlPlayer) {
      native.controlPlayer(cmd.command, Math.round((cmd.seekTicks || 0) / 10_000));
      return;
    }
    if (cmd.command === 'Stop') window.KinoPlayer?.close?.();
  }

  function wsUrlFor(session, devId) {
    const base = new URL(session.url, location.href);
    base.protocol = base.protocol === 'https:' ? 'wss:' : 'ws:';
    const path = base.pathname.replace(/\/+$/, '');
    base.pathname = `${path}/socket`;
    base.searchParams.set('ApiKey', session.token);
    base.searchParams.set('deviceId', devId);
    return base.href;
  }

  function connectSocket() {
    if (!receiverActive || typeof WebSocket !== 'function') return;
    const srv = window.KinoServer;
    const session = srv?.current?.();
    if (!session?.token) return;
    try {
      socket = new WebSocket(wsUrlFor(session, srv.deviceId?.() || 'kino'));
    } catch { return; }

    socket.addEventListener('open', () => {
      reportCapabilities();
      clearInterval(keepaliveTimer);
      keepaliveTimer = setInterval(() => {
        if (socket?.readyState === WebSocket.OPEN) {
          try { socket.send(JSON.stringify({ MessageType: 'KeepAlive' })); } catch { /* ignore */ }
        }
      }, KEEPALIVE_MS);
    });

    socket.addEventListener('message', (ev) => {
      const cmd = parseSocketCommand(ev.data);
      if (!cmd) return;
      if (cmd.type === 'play') handleIncomingPlay(cmd);
      else if (cmd.type === 'playstate') handleIncomingPlaystate(cmd);
    });

    socket.addEventListener('close', () => {
      clearInterval(keepaliveTimer);
      socket = null;
      if (receiverActive) {
        clearTimeout(reconnectTimer);
        reconnectTimer = setTimeout(connectSocket, RECONNECT_MS);
      }
    });
    socket.addEventListener('error', () => { try { socket?.close(); } catch { /* ignore */ } });
  }

  function startReceiver() {
    if (receiverActive) return;
    receiverActive = true;
    reportCapabilities();
    connectSocket();
  }

  function stopReceiver() {
    receiverActive = false;
    clearTimeout(reconnectTimer);
    clearInterval(keepaliveTimer);
    hideRemoteBar();
    if (socket) { try { socket.close(); } catch { /* ignore */ } socket = null; }
  }

  window.KinoCastPlus = {
    filterTargets, playPath, commandPath, parseSocketCommand,
    listTargets, sendPlay, sendCommand, showRemoteBar, hideRemoteBar,
    startReceiver, stopReceiver,
  };
})();
