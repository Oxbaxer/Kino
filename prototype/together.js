// Kino prototype: « Regarder ensemble ». Shared sessions on the Kino server (Jellyfin SyncPlay):
// pause, play and seek act for everyone in the session, at the same instant on every device.
// - A live connection (WebSocket) receives the group's commands; the clock is aligned on the server's.
// - The player (player.js) sends the viewer's actions here as requests; the group's commands come back
//   to every player, scheduled at the server time they name.
// - The home page shows the sessions in progress, with « Rejoindre ».
// API: window.KinoTogether = { start(film), join(groupId), leave(), active(), notify(text) }.
(function () {
  'use strict';

  const S = window.KinoStore;
  const { esc } = window.KinoArt;
  const { t, n } = window.KinoI18n;

  const TICKS_PER_SECOND = 10_000_000;
  const CLOCK_SAMPLES = 5;
  const JOIN_TIMEOUT_MS = 8000;
  const DRIFT_CHECK_MS = 2000;
  const DRIFT_MAX_SECONDS = 1;
  const BANNER_REFRESH_MS = 15000;
  const RECONNECT_MS = 3000;
  const TOAST_MS = 5000;
  const BUFFER_REPORT_MS = 1000;   // a stall shorter than this is not told to the group
  const SEEK_TOLERANCE = 0.5;      // seconds off before a command moves the picture

  const STATE_LABELS = { Waiting: t('en attente de tout le monde…'), Paused: t('en pause'), Playing: t('en lecture'), Idle: '' };

  let ws = null;
  let keepAlive = 0;
  let offset = 0;              // server clock minus local clock, in ms
  let group = null;            // { id, name, participants, state, playlistItemId, itemId }
  let player = null;           // GROUP_API of the open player, once its video is loaded
  let commandTimer = 0;
  let readyTimer = 0;
  let playingFrom = null;      // { seconds, at } the last start, to keep this device in step
  let autoplayBlocked = false;
  let driftTimer = 0;
  let buffering = false;     // a stall the group has been told about
  let bufferTimer = 0;
  let leaving = false;
  let joined = null;           // { resolve, reject } while waiting for the server to confirm a session

  const server = () => window.KinoServer;

  // The last messages in and out, to understand a session that goes wrong (KinoTogether.trace()).
  const TRACE_SIZE = 60;
  let traceLog = [];
  const traceOf = (dir, what) => { traceLog = [...traceLog.slice(1 - TRACE_SIZE), { at: new Date().toISOString().slice(11, 23), dir, ...what }]; };
  const send = (path, options) => { traceOf('out', { path, body: options?.body }); return server().api(path, options); };
  const serverNow = () => Date.now() + offset;
  const serverIso = () => new Date(serverNow()).toISOString();
  const toTicks = (seconds) => Math.round(seconds * TICKS_PER_SECOND);
  const toSeconds = (ticks) => (Number(ticks) || 0) / TICKS_PER_SECOND;

  // ---------- Messages for the viewer ----------

  function toast(text) {
    let el = document.getElementById('together-toast');
    if (!el) {
      el = document.createElement('p');
      el.id = 'together-toast';
      el.className = 'together-toast';
      el.setAttribute('role', 'status');
      document.body.appendChild(el);
    }
    el.textContent = text;
    el.classList.add('is-shown');
    clearTimeout(el.hideTimer);
    el.hideTimer = setTimeout(() => el.classList.remove('is-shown'), TOAST_MS);
    player?.announce(text);
  }

  function paintBadge() {
    if (!player || !group) return;
    const count = group.participants.length;
    const state = STATE_LABELS[group.state] || '';
    const people = n(count, '{n} personne', '{n} personnes');
    player.setBadge(state ? t('Ensemble · {people} · {state}', { people, state }) : t('Ensemble · {people}', { people }));
  }

  // ---------- Clock and live connection ----------

  /** Aligns on the server's clock (the best of a few round trips) and tells the server the delay. */
  async function syncClock() {
    let best = null;
    for (let i = 0; i < CLOCK_SAMPLES; i += 1) {
      const t0 = Date.now();
      // eslint-disable-next-line no-await-in-loop
      const r = await server().api('/GetUtcTime');
      const t3 = Date.now();
      const t1 = Date.parse(r.RequestReceptionTime);
      const t2 = Date.parse(r.ResponseTransmissionTime);
      const rtt = (t3 - t0) - (t2 - t1);
      if (!best || rtt < best.rtt) best = { rtt, offset: ((t1 - t0) + (t2 - t3)) / 2 };
    }
    offset = best.offset;
    await send('/SyncPlay/Ping', { method: 'POST', body: { Ping: Math.max(0, Math.round(best.rtt)) } }).catch(() => {});
  }

  function socketUrl() {
    const s = server().current();
    const base = s.url.replace(/^http/i, 'ws');
    return `${base}/socket?ApiKey=${encodeURIComponent(s.token)}&deviceId=${encodeURIComponent(server().deviceId())}`;
  }

  /** Opens the live connection (once); resolves when it is open. */
  function connect() {
    if (ws && ws.readyState === WebSocket.OPEN) return Promise.resolve();
    if (ws && ws.readyState === WebSocket.CONNECTING) return ws.opening;
    ws = new WebSocket(socketUrl());
    ws.opening = new Promise((resolve, reject) => {
      ws.addEventListener('open', () => resolve(), { once: true });
      ws.addEventListener('error', () => reject(new Error(t('La connexion en direct avec le serveur a échoué.'))), { once: true });
    });
    ws.addEventListener('message', (e) => { try { onMessage(JSON.parse(e.data)); } catch { /* not for us */ } });
    ws.addEventListener('close', onSocketClosed);
    return ws.opening;
  }

  function onSocketClosed() {
    clearInterval(keepAlive);
    ws = null;
    if (!group || leaving) return;
    // The session lives on the server: reconnect and carry on.
    setTimeout(() => { if (group) connect().catch(() => toast(t('Connexion perdue avec le serveur : la séance est en pause chez toi.'))); }, RECONNECT_MS);
  }

  function onMessage(msg) {
    if (msg.MessageType !== 'ForceKeepAlive' && msg.MessageType !== 'KeepAlive') traceOf('in', { type: msg.MessageType, data: msg.Data });
    switch (msg.MessageType) {
      case 'ForceKeepAlive': {
        clearInterval(keepAlive);
        const every = Math.max(5, (Number(msg.Data) || 60) / 2) * 1000;
        keepAlive = setInterval(() => { if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ MessageType: 'KeepAlive' })); }, every);
        break;
      }
      case 'SyncPlayCommand': onCommand(msg.Data || {}); break;
      case 'SyncPlayGroupUpdate': onGroupUpdate(msg.Data || {}); break;
      default: break;
    }
  }

  // ---------- Group updates ----------

  function onGroupUpdate({ GroupId, Type, Data }) {
    switch (Type) {
      case 'GroupJoined':
        group = {
          id: GroupId, name: Data?.GroupName || t('Séance'), participants: Data?.Participants || [],
          state: Data?.State || 'Idle', playlistItemId: '', itemId: '',
        };
        joined?.resolve(group);
        joined = null;
        paintBadge();
        break;
      case 'UserJoined':
        if (group) { group.participants = [...group.participants, Data]; paintBadge(); toast(t('{name} a rejoint la séance.', { name: Data })); }
        break;
      case 'UserLeft':
        if (group) {
          const i = group.participants.indexOf(Data);
          group.participants = group.participants.filter((_, k) => k !== i);
          paintBadge();
          toast(t('{name} a quitté la séance.', { name: Data }));
        }
        break;
      case 'StateUpdate':
        if (group) { group.state = Data?.State || group.state; paintBadge(); }
        break;
      case 'PlayQueue': onPlayQueue(Data || {}); break;
      case 'GroupLeft':
      case 'NotInGroup':
        endLocally(Type === 'GroupLeft' && !leaving ? t('La séance est terminée.') : '');
        break;
      case 'GroupDoesNotExist':
        failJoin(t('Cette séance n’existe plus.'));
        break;
      case 'LibraryAccessDenied':
        failJoin(t('Tu n’as pas accès à ce film sur le serveur.'));
        break;
      default: break;
    }
  }

  function failJoin(text) {
    if (joined) { joined.reject(new Error(text)); joined = null; } else toast(text);
  }

  /** The group's current title: open the player on it, at the group's position. */
  function onPlayQueue(update) {
    if (!group) return;
    const item = (update.Playlist || [])[update.PlayingItemIndex ?? 0];
    if (!item) return;
    group.playlistItemId = item.PlaylistItemId;
    const film = S.filmById[item.ItemId];
    if (!film) { toast(t('Ce film n’est pas dans ta bibliothèque : impossible de suivre la séance.')); leave(); return; }
    if (group.itemId === item.ItemId) return;   // already open on it (closing the player leaves the session)
    group.itemId = item.ItemId;
    const elapsed = update.IsPlaying && update.LastUpdate ? Math.max(0, serverNow() - Date.parse(update.LastUpdate)) / 1000 : 0;
    const startAt = toSeconds(update.StartPositionTicks) + elapsed;
    player = null;
    buffering = false;
    window.KinoPlayer.open(film, { startAt, group: PLAYER_HOOKS });
  }

  // ---------- Commands from the group ----------

  function onCommand({ Command, When, PositionTicks }) {
    if (!player) return;
    clearTimeout(commandTimer);
    const at = Date.parse(When) - offset;   // local time the command is meant for
    const position = toSeconds(PositionTicks);
    const run = () => {
      if (!player) return;
      if (Command === 'Unpause') {
        const late = Math.max(0, Date.now() - at) / 1000;
        if (Math.abs(player.position() - (position + late)) > SEEK_TOLERANCE) player.seek(position + late);
        playingFrom = { seconds: position, at };
        player.play();
      } else if (Command === 'Pause') {
        playingFrom = null;
        player.pause();
        if (Math.abs(player.position() - position) > SEEK_TOLERANCE) player.seek(position);
      } else if (Command === 'Seek') {
        playingFrom = null;
        player.pause();
        player.seek(position);
        sendReadyWhenLoaded();
      } else if (Command === 'Stop') {
        playingFrom = null;
        player.pause();
      }
    };
    const wait = at - Date.now();
    if (wait > 0) commandTimer = setTimeout(run, wait); else run();
  }

  /** After a seek, tells the group this device is ready once the picture is there. */
  function sendReadyWhenLoaded() {
    clearTimeout(readyTimer);
    const check = () => {
      if (!player || !group) return;
      if (buffering) { readyTimer = setTimeout(check, 250); return; }
      readyTimer = 0;
      sendReady(false);
    };
    readyTimer = setTimeout(check, 250);
  }

  function stateBody(isPlaying) {
    return { When: serverIso(), PositionTicks: toTicks(player ? player.position() : 0), IsPlaying: isPlaying, PlaylistItemId: group?.playlistItemId || '' };
  }

  function sendReady(isPlaying) {
    if (!group?.playlistItemId) return;
    send('/SyncPlay/Ready', { method: 'POST', body: stateBody(isPlaying) }).catch(() => {});
  }

  /**
   * Keeps this device within a second of the group while playing. A video the browser paused on its
   * own (a hidden page, a media key) while the group plays picks up again, at the group's position.
   */
  function checkDrift() {
    if (!player || !playingFrom || buffering || document.hidden) return;
    if (autoplayBlocked && player.isPaused()) return;
    autoplayBlocked = false;
    const expected = playingFrom.seconds + (Date.now() - playingFrom.at) / 1000;
    if (Math.abs(player.position() - expected) > DRIFT_MAX_SECONDS) player.seek(expected);
    if (player.isPaused()) {
      Promise.resolve(player.play()).catch((err) => {
        if (err?.name === 'NotAllowedError') {
          autoplayBlocked = true;
          toast(t('Appuie sur Lecture pour rejoindre la séance.'));
        }
      });
    }
  }

  // ---------- What the player calls (player.js) ----------

  const PLAYER_HOOKS = {
    /** The viewer pressed play, pause, or moved in the film: ask the group. */
    request(kind, seconds) {
      if (!group) return;
      const call = kind === 'play' ? ['/SyncPlay/Unpause']
        : kind === 'pause' ? ['/SyncPlay/Pause']
          : ['/SyncPlay/Seek', { PositionTicks: toTicks(seconds || 0) }];
      send(call[0], { method: 'POST', body: call[1] }).catch(() => toast(t('Le serveur n’a pas transmis ta demande à la séance.')));
    },
    /** The video is ready: this device can follow the group. */
    loaded(api) {
      player = api;
      paintBadge();
      clearInterval(driftTimer);
      driftTimer = setInterval(checkDrift, DRIFT_CHECK_MS);
      sendReady(false);
    },
    /**
     * The video stalls or picks up again. A stall is told to the group only when it lasts: the short
     * pause after every start or seek would otherwise hold everyone, then restart them, in a loop.
     */
    buffering(on) {
      if (!player) return;
      clearTimeout(bufferTimer);
      if (on) {
        if (buffering) return;
        bufferTimer = setTimeout(() => {
          if (!player || !group?.playlistItemId) return;
          buffering = true;
          send('/SyncPlay/Buffering', { method: 'POST', body: stateBody(!player.isPaused()) }).catch(() => {});
        }, BUFFER_REPORT_MS);
        return;
      }
      if (!buffering) return;   // a short stall, never told
      buffering = false;
      sendReady(!player.isPaused());
    },
    /** The viewer left the player: they leave the session. */
    closed() {
      player = null;
      if (group && !leaving) leave();
    },
  };

  // ---------- Start, join, leave ----------

  function waitForGroup() {
    return new Promise((resolve, reject) => {
      joined = { resolve, reject };
      setTimeout(() => { if (joined) { joined = null; reject(new Error(t('Le serveur n’a pas répondu.'))); } }, JOIN_TIMEOUT_MS);
    });
  }

  async function prepare() {
    if (!S.isServer()) throw new Error(t('Regarder ensemble demande un serveur Kino.'));
    await connect();
    await syncClock();
  }

  const refused = (e) => (e?.kind === 'forbidden' || /403/.test(e?.message || '')
    ? new Error(t('Ton compte n’a pas le droit de créer ou de rejoindre une séance : demande-le à l’administrateur (Utilisateurs › Lecture).'))
    : e);

  /** Opens a session on this film; everyone who joins sees it at the same moment. */
  async function start(film) {
    try {
      await prepare();
      if (group) await leave();
      const name = t('Séance de {user} · {title}', { user: server().current().userName, title: film.title });
      const waiting = waitForGroup();
      await send('/SyncPlay/New', { method: 'POST', body: { GroupName: name } });
      await waiting;
      await send('/SyncPlay/SetNewQueue', {
        method: 'POST', body: { PlayingQueue: [film.id], PlayingItemPosition: 0, StartPositionTicks: film.positionTicks || 0 },
      });
    } catch (e) {
      throw refused(e);
    }
  }

  async function join(groupId) {
    try {
      await prepare();
      if (group?.id === groupId) return;
      if (group) await leave();
      const waiting = waitForGroup();
      await send('/SyncPlay/Join', { method: 'POST', body: { GroupId: groupId } });
      await waiting;
    } catch (e) {
      throw refused(e);
    }
  }

  function endLocally(text) {
    const wasPlayer = player;
    group = null;
    player = null;
    playingFrom = null;
    clearTimeout(commandTimer);
    clearTimeout(readyTimer);
    clearTimeout(bufferTimer);
    autoplayBlocked = false;
    buffering = false;
    clearInterval(driftTimer);
    if (wasPlayer) wasPlayer.close();
    if (text) toast(text);
    leaving = false;
  }

  async function leave() {
    if (!group) return;
    leaving = true;
    try { await send('/SyncPlay/Leave', { method: 'POST' }); } catch { /* the server ends it on its side anyway */ }
    endLocally('');
  }

  // ---------- Home page: sessions in progress ----------

  let lastList = { at: 0, groups: [] };

  async function listGroups() {
    if (Date.now() - lastList.at < BANNER_REFRESH_MS) return lastList.groups;
    try {
      const groups = await server().api('/SyncPlay/List');
      lastList = { at: Date.now(), groups: Array.isArray(groups) ? groups : [] };
    } catch {
      lastList = { at: Date.now(), groups: [] };
    }
    return lastList.groups;
  }

  function bannerHTML(groups) {
    return `<section class="together-banner" aria-label="${t('Séances en cours')}">
      ${groups.slice(0, 3).map((g) => `<div class="together-row">
        <span class="together-dot" aria-hidden="true"></span>
        <span class="together-text"><strong>${esc(g.GroupName)}</strong>
          <span class="muted">${esc((g.Participants || []).join(', '))}</span></span>
        <button class="btn btn-primary" type="button" data-together-join="${esc(g.GroupId)}">${t('Rejoindre')}</button>
      </div>`).join('')}
    </section>`;
  }

  async function paintBanner() {
    const main = document.getElementById('main');
    if (!main || !S.isServer() || window.KinoFeatures?.on('together') === false || !location.hash.startsWith('#/home') || main.querySelector('.together-banner')) return;
    const groups = (await listGroups()).filter((g) => g.GroupId !== group?.id);
    if (!groups.length || main !== document.getElementById('main') || main.querySelector('.together-banner')) return;
    (main.querySelector('.page') || main).insertAdjacentHTML('afterbegin', bannerHTML(groups));
  }

  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-together-join]');
    if (!btn) return;
    btn.disabled = true;
    btn.textContent = t('Connexion…');
    // Joined or not, the list may have changed: show it afresh.
    join(btn.dataset.togetherJoin)
      .catch((err) => toast(err.message || t('Impossible de rejoindre la séance.')))
      .finally(refreshBanner);
  });

  function refreshBanner() {
    lastList.at = 0;
    document.querySelector('#main .together-banner')?.remove();
    paintBanner();
  }

  // Every new page: show the sessions in progress on the home page.
  let lastHash = location.hash;
  new MutationObserver(() => {
    // Back on the home page from elsewhere: the sessions may have changed meanwhile.
    if (location.hash !== lastHash) { lastHash = location.hash; lastList.at = 0; }
    paintBanner();
  }).observe(document.getElementById('app') || document.body, { childList: true });
  setInterval(refreshBanner, BANNER_REFRESH_MS * 2);

  function reset() {
    endLocally('');
    clearInterval(keepAlive);
    keepAlive = 0;
    if (ws) { try { ws.close(); } catch { /* ignore */ } ws = null; }
    lastList = { at: 0, groups: [] };
  }

  window.KinoTogether = { start, join, leave, reset, active: () => Boolean(group), notify: toast, trace: () => traceLog };
})();
