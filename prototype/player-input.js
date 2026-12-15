// Kino player: keyboard, remote, mouse and touch input (player-ux.md §3–§5).
// Drives the controller in player.js through the functions it hands over in bind().
(function () {
  'use strict';

  const V = window.KinoPlayerView;

  const JUMP_SECONDS = 10;
  const VOLUME_STEP = 0.05;
  const CLICK_DELAY_MS = 250;
  const DOUBLE_TAP_MS = 300;

  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const isBackKey = (key) => key === 'Escape' || key === 'Backspace' || key === 'GoBack' || key === 'BrowserBack';

  /** The open player's context, set by bind(). */
  let p = null;
  // Controller functions, set by bind().
  let on; let later; let cancel; let state; let togglePlay; let jump; let showChrome; let hideChrome; let scheduleHide;
  let canHide; let finishLaunch; let close; let openPanel; let closePanel; let focusPanelStart; let toggleFullscreen;
  let leave; let toggleMute; let setVolume; let seekTo; let position; let duration; let restart; let retry; let selectTrack; let toggleSubtitles; let nudgeSubOffset; let playNext; let playPrev;
  let castButton; let airplayButton; let pipButton; let shrink; let expand; let closeHere;

  // ---------- Keyboard and remote ----------

  function focusables() {
    const scope = p.dialog || (state() === 'ended' ? p.els.endcard : null) || (p.panelOpen ? p.els.panel : p.root);
    const inLayer = (el) => !!el.closest('.player-panel, .player-endcard, .player-dialog');
    return [...scope.querySelectorAll('button, input')].filter((el) => inLayer(el) === (scope !== p.root)
      && el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden');
  }

  function trapTab(e) {
    p.tabbed = true;
    if (p.root.dataset.chrome === 'hidden') p.root.dataset.chrome = 'shown';
    cancel('hide');
    const list = focusables();
    if (!list.length) { e.preventDefault(); return; }
    const i = list.indexOf(document.activeElement);
    const next = i === -1 ? (e.shiftKey ? list.length - 1 : 0) : (i + (e.shiftKey ? -1 : 1) + list.length) % list.length;
    e.preventDefault();
    list[next].focus({ preventScroll: true });
  }

  function mediaKey(key) {
    if (key === 'MediaPlayPause' || key === 'MediaPlay' || key === 'MediaPause') { togglePlay(); return true; }
    if (key === 'MediaRewind' || key === 'MediaTrackPrevious') { jump(-JUMP_SECONDS); return true; }
    if (key === 'MediaFastForward' || key === 'MediaTrackNext') { jump(JUMP_SECONDS); return true; }
    return false;
  }

  function letterKey(key) {
    const k = key.toLowerCase();
    if (k === 'k') { togglePlay(); showChrome(); return true; }
    if (k === 'f') { toggleFullscreen(); return true; }
    if (k === 'm') { toggleMute(); showChrome(); return true; }
    if (k === 'a') { openPanel(); return true; }
    if (k === 'c') { toggleSubtitles(); showChrome(); return true; }
    if (k === 'g') { nudgeSubOffset(-0.5); return true; }
    if (k === 'h') { nudgeSubOffset(0.5); return true; }
    if (k === 'n' && p.next) { playNext(); return true; }
    if (k === 'p' && p.prev) { playPrev(); return true; }
    return false;
  }

  /** Controls hidden: arrows act on the film (UX §4). */
  function hiddenKey(e) {
    e.preventDefault();
    const { key } = e;
    if (key === ' ' || key === 'Enter') { togglePlay(); showChrome({ focusMain: true }); return; }
    if (key === 'ArrowLeft' || key === 'ArrowRight') {
      jump(key === 'ArrowLeft' ? -JUMP_SECONDS : JUMP_SECONDS);
      p.peek = true;
      p.root.dataset.chrome = 'shown';
      scheduleHide();
      return;
    }
    showChrome({ focusMain: key === 'ArrowUp' || key === 'ArrowDown' });
  }

  function dockNeighbour(from, step) {
    const list = [...p.els.dock.querySelectorAll('button, input')].filter((el) => el.getClientRects().length);
    return list[list.indexOf(from) + step] || null;
  }

  /** Controls visible: arrows move focus, except on the seek bar (UX §4, conflict rules). */
  function visibleKey(e) {
    scheduleHide();
    const { key } = e;
    const t = document.activeElement;
    const arrow = key.startsWith('Arrow');
    const focus = (el) => { e.preventDefault(); el?.focus({ preventScroll: true }); };
    if (t === p.els.seek) {
      if (key === 'ArrowLeft' || key === 'ArrowRight') { e.preventDefault(); jump(key === 'ArrowLeft' ? -JUMP_SECONDS : JUMP_SECONDS); }
      if (key === 'ArrowUp') focus(p.els.back);
      if (key === 'ArrowDown') focus(p.els.main);
      return;
    }
    if (t === p.els.back) { if (key === 'ArrowDown') focus(p.els.seek); else if (arrow) e.preventDefault(); return; }
    if (p.els.dock.contains(t)) {
      if (t === p.els.volume && (key === 'ArrowUp' || key === 'ArrowDown')) return; // native volume step
      if (key === 'ArrowLeft' || key === 'ArrowRight') focus(dockNeighbour(t, key === 'ArrowLeft' ? -1 : 1) || t);
      else if (key === 'ArrowUp') focus(p.els.seek);
      else if (arrow) e.preventDefault();
      return;
    }
    if (arrow || key === 'Enter') focus(p.els.main);
    else if (key === ' ') { e.preventDefault(); togglePlay(); }
  }

  function panelKey(e) {
    const { key } = e;
    if (isBackKey(key)) { e.preventDefault(); closePanel(); return; }
    const t = document.activeElement;
    if (!t?.classList.contains('player-option')) {
      if (key === 'ArrowDown') { e.preventDefault(); focusPanelStart(); }
      return;
    }
    const group = t.closest('[role="radiogroup"]');
    const options = [...group.querySelectorAll('.player-option')];
    if (key === 'ArrowUp' || key === 'ArrowDown') {
      e.preventDefault();
      const next = options[options.indexOf(t) + (key === 'ArrowUp' ? -1 : 1)];
      if (next) next.focus({ preventScroll: true });
      else if (key === 'ArrowUp') p.els.panel.querySelector('[data-player="close-panel"]').focus({ preventScroll: true });
    }
    if (key === 'ArrowLeft' || key === 'ArrowRight') {
      e.preventDefault();
      const groups = [...p.els.cols.querySelectorAll('[role="radiogroup"]')];
      const other = groups[groups.indexOf(group) + (key === 'ArrowLeft' ? -1 : 1)];
      (other?.querySelector('[aria-checked="true"]') || other?.querySelector('.player-option'))?.focus({ preventScroll: true });
    }
  }

  /** Every key belongs to the player while it is open (window, capture phase). */
  function onKeyDown(e) {
    if (p.minimized || p.shrunk) return; // mini bar while casting, or corner window: the keys are the page's again
    e.stopPropagation();
    const phase = p.root.dataset.phase;
    if (phase === 'launch') { e.preventDefault(); finishLaunch(); return; }
    if (phase === 'exit' || e.ctrlKey || e.metaKey || e.altKey) return;
    const { key } = e;
    if (key === 'Tab') { trapTab(e); return; }
    if (p.dialog || state() === 'ended') { if (isBackKey(key)) { e.preventDefault(); close(); } return; }
    if (p.panelOpen) { panelKey(e); return; }
    if (isBackKey(key)) { e.preventDefault(); leave(); return; }
    if (mediaKey(key) || letterKey(key)) { e.preventDefault(); return; }
    if (p.root.dataset.chrome === 'hidden' || p.peek) hiddenKey(e); else visibleKey(e);
  }

  // ---------- Pointer and touch ----------

  function onPointerDownCapture(e) {
    p.pointerType = e.pointerType;
    if (p.root.dataset.phase !== 'launch') return;
    e.preventDefault();
    e.stopPropagation();
    p.skipClickUntil = e.timeStamp + 500;
    finishLaunch();
  }

  function onPointerMove(e) {
    if (p.shrunk) return;
    if (e.pointerType !== 'mouse' || (!e.movementX && !e.movementY)) return;
    if (p.root.dataset.chrome === 'hidden') showChrome(); else scheduleHide();
  }

  function onStageTap(e) {
    const third = e.clientX < innerWidth / 3 ? 'back' : e.clientX > (innerWidth * 2) / 3 ? 'fwd' : 'mid';
    const last = p.lastTap;
    p.lastTap = { t: e.timeStamp, side: third };
    if (last && third !== 'mid' && last.side === third && e.timeStamp - last.t < DOUBLE_TAP_MS) {
      cancel('tap');
      jump(third === 'back' ? -JUMP_SECONDS : JUMP_SECONDS);
      p.root.dataset.chrome = 'shown';
      scheduleHide();
      return;
    }
    later('tap', () => {
      if (p.panelOpen) { closePanel(); return; }
      if (p.root.dataset.chrome === 'hidden') showChrome();
      else if (canHide()) { cancel('hide'); hideChrome(); }
    }, third === 'mid' ? 0 : DOUBLE_TAP_MS);
  }

  function onStageClick(e) {
    if (p.shrunk) return;
    if (e.timeStamp < p.skipClickUntil || p.dialog || state() === 'ended') return;
    if (p.pointerType === 'touch' || p.pointerType === 'pen') { onStageTap(e); return; }
    if (p.panelOpen) { closePanel(); return; }
    later('click', () => { togglePlay(); showChrome(); }, CLICK_DELAY_MS);
  }

  function onStageDoubleClick() {
    if (p.shrunk) return;
    if (p.pointerType === 'touch') return;
    cancel('click');
    toggleFullscreen();
  }

  function onWheel(e) {
    if (!e.deltaY) return;
    e.preventDefault();
    setVolume(p.video.volume + (e.deltaY < 0 ? VOLUME_STEP : -VOLUME_STEP));
  }

  // ---------- Seek bar ----------

  function placePreview(ratio) {
    const width = p.els.seekBox.getBoundingClientRect().width || 1;
    const half = p.els.preview.offsetWidth / 2 / width;
    p.root.style.setProperty('--preview-at', String(clamp(ratio, half, 1 - half)));
    p.els.previewTime.textContent = V.clock(ratio * duration());
  }

  function onSeekHover(e) {
    const r = p.els.seekBox.getBoundingClientRect();
    const ratio = clamp((e.clientX - r.left) / (r.width || 1), 0, 1);
    p.root.style.setProperty('--hover', String(ratio));
    placePreview(ratio);
  }

  function onSeekInput() {
    const max = Number(p.els.seek.max) || 1;
    const ratio = clamp(Number(p.els.seek.value) / max, 0, 1);
    p.root.style.setProperty('--played', String(ratio));
    p.els.elapsed.textContent = V.clock(Number(p.els.seek.value));
    placePreview(ratio);
  }

  function setScrubbing(active) {
    p.scrubbing = active;
    p.els.seekBox.classList.toggle('is-scrubbing', active);
  }

  function bindSeek() {
    const { seek, seekBox } = p.els;
    on(seekBox, 'pointermove', onSeekHover);
    on(seekBox, 'pointerdown', () => setScrubbing(true));
    on(window, 'pointerup', () => { if (p.scrubbing) setScrubbing(false); });
    on(window, 'pointercancel', () => { if (p.scrubbing) setScrubbing(false); });
    on(seek, 'input', onSeekInput);
    on(seek, 'change', () => { setScrubbing(false); seekTo(Number(seek.value)); });
    on(seek, 'focus', () => placePreview(clamp(position() / (duration() || 1), 0, 1)));
  }

  // ---------- Buttons ----------

  const ACTIONS = {
    back: () => leave(),
    leave: () => close(),
    toggle: () => { togglePlay(); showChrome(); },
    back10: () => jump(-JUMP_SECONDS),
    fwd10: () => jump(JUMP_SECONDS),
    mute: () => toggleMute(),
    fullscreen: () => toggleFullscreen(),
    tracks: () => openPanel('tracks'),
    quality: () => openPanel('quality'),
    chapters: () => openPanel('chapters'),
    cast: () => castButton(),
    airplay: () => airplayButton(),
    pip: () => pipButton(),
    shrink: () => shrink(),
    expand: () => expand(),
    'mini-toggle': () => togglePlay(),
    'mini-close': () => closeHere(), // stays on the page being browsed
    'close-panel': () => closePanel(),
    restart: () => restart(),
    retry: () => retry(),
    next: () => playNext(),
    nextep: () => playNext(),
    prevep: () => playPrev(),
  };

  function onClick(e) {
    if (p.shrunk) { const mini = e.target.closest('.player-mini [data-player]')?.dataset.player; if (mini) ACTIONS[mini]?.(); return; }
    const option = e.target.closest('.player-option');
    if (option) { selectTrack(option); return; }
    const action = e.target.closest('[data-player]')?.dataset.player;
    if (action && ACTIONS[action]) ACTIONS[action]();
  }

  /**
   * Binds every input of an open player. Listeners go through api.on, so the player removes them on close.
   * @param {object} ctx the player context
   * @param {object} api the controller functions listed in player.js (INPUT_API)
   */
  function bind(ctx, api) {
    p = ctx;
    ({
      on, later, cancel, state, togglePlay, jump, showChrome, hideChrome, scheduleHide, canHide, finishLaunch, close, leave,
      openPanel, closePanel, focusPanelStart, toggleFullscreen, toggleMute, setVolume, seekTo, position, duration,
      restart, retry, selectTrack, toggleSubtitles, nudgeSubOffset, playNext, playPrev, castButton, airplayButton, pipButton, shrink, expand, closeHere,
    } = api);
    const { root, els } = p;
    on(window, 'keydown', onKeyDown, true);
    on(root, 'pointerdown', onPointerDownCapture, true);
    on(root, 'pointermove', onPointerMove);
    on(root, 'click', onClick);
    on(root, 'focusin', (e) => { if (!p.shrunk && e.target !== root && root.dataset.chrome === 'hidden' && !p.peek) showChrome(); });
    on(els.stage, 'click', onStageClick);
    on(els.stage, 'dblclick', onStageDoubleClick);
    on(els.bottom, 'pointerenter', (e) => { if (e.pointerType === 'mouse') { p.overBar = true; cancel('hide'); } });
    on(els.bottom, 'pointerleave', () => { p.overBar = false; scheduleHide(); });
    on(els.bottom, 'wheel', onWheel, { passive: false });
    on(els.volume, 'input', () => setVolume(Number(els.volume.value)));
    bindSeek();
  }

  window.KinoPlayerInput = { bind };
})();
