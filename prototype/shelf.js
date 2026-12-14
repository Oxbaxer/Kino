// Kino prototype: the 3D shelf engine.
// Each title is a box: its spine faces you on the shelf, its cover is its right side.
// The selected box turns -90° so its cover faces you. One requestAnimationFrame loop drives
// every shelf on the page with a spring, so moves glide through the titles in between.
// Two layouts: 'straight' (a shelf) and 'arc' (a shelf bent into depth, for the home hero).
// The shelf loops forever when it holds 4 titles or more.
(function () {
  'use strict';

  const { esc, coverHTML, spineHTML } = window.KinoArt;
  const { t } = window.KinoI18n;
  const REDUCE = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const ICON_LEFT = '<svg viewBox="0 0 24 12" fill="none" stroke="currentColor" stroke-width="1.3" aria-hidden="true"><path d="M6 1L1 6l5 5M1 6h22"/></svg>';
  const ICON_RIGHT = '<svg viewBox="0 0 24 12" fill="none" stroke="currentColor" stroke-width="1.3" aria-hidden="true"><path d="M18 1l5 5-5 5M23 6H1"/></svg>';
  const SPRING = 6.2;          // settle speed of the shelf
  const SPRING_DRAG = 28;      // while the user drags (wheel/mouse)
  const DRAG_START = 5;        // px before a press becomes a drag
  const WHEEL_SNAP_MS = 160;   // snap to a title after the wheel stops
  const MIN_LOOP = 4;          // fewer titles than this: no infinite loop
  const SPRING_LIGHT = 8.5;    // light mode: silky glide without dragging on
  const SETTLE = 1e-4;         // distance at which the shelf snaps to its target
  const SETTLE_LIGHT = 0.002;  // light mode: smooth settle without visible snap
  const FLICK_MIN_VEL = 1.2;   // slots/s below which a drag just snaps to the nearest box
  const FLICK_GAIN = 0.28;     // momentum projection factor (seconds)
  const FLICK_MAX_STEPS = 12;  // cap on how far a single swipe can fly

  // Light mode (light-mode.js): read at each frame so a change in the settings applies at once.
  const isLight = () => document.documentElement.dataset.light === 'on';

  const live = new Set();
  let rafId = 0;
  let lastTime = 0;

  const smoothstep = (x) => x * x * (3 - 2 * x);
  const approach = (rate, dt) => 1 - Math.exp(-rate * dt);
  // Smooth step used to open a gap for the cover around the centre (continuous, so no jumps).
  const gapStep = (r) => (Math.abs(r) < 1 ? (r + Math.sin(Math.PI * r) / Math.PI) / 2 : Math.sign(r) * 0.5);

  function measure(mode) {
    const W = window.innerWidth;
    const Hh = window.innerHeight;
    const phone = W < 768;
    let H;
    if (mode === 'arc') H = phone ? Math.min(W * 0.62, Hh * 0.42) : Math.min(Hh * 0.52, W * 0.3);
    else H = phone ? Math.min(W * 0.5, Hh * 0.32) : Math.min(Hh * 0.36, W * 0.2);
    H = Math.max(H, 170);
    return {
      W, H,
      d: H * (2 / 3),          // cover width = box depth (2:3 poster)
      ws: H * 0.15,            // spine width
      gap: H * 0.03,
      U: H * (phone ? 1.05 : 1.3),
      P: mode === 'arc' ? 1400 : 2200,
    };
  }

  // Arc only: on-screen scale and position along the bent shelf.
  function arcTables(m) {
    const xs = [0];
    let acc = 0;
    for (let u = 0; u < m.U * 3; u += 2) {
      acc += 2 / (1 + Math.pow(u / m.U, 1.6));
      xs.push(acc);
    }
    const scale = (u) => 1 / (1 + Math.pow(Math.abs(u) / m.U, 1.6));
    const screenX = (u) => Math.sign(u) * xs[Math.min(xs.length - 1, Math.floor(Math.abs(u) / 2))];
    return { scale, screenX };
  }

  function tick(now) {
    const dt = Math.min(0.05, (now - lastTime) / 1000 || 0.016);
    lastTime = now;
    let busy = false;
    for (const shelf of live) {
      if (!shelf.connected()) { forget(shelf); continue; }
      if (shelf.frame(dt)) busy = true;
    }
    // Nothing moving: the loop stops, so a still shelf costs nothing while the page scrolls.
    rafId = busy ? requestAnimationFrame(tick) : 0;
  }
  function forget(shelf) {
    live.delete(shelf);
    if (offscreen) offscreen.unobserve(shelf.el);
  }
  // Shelves of pages already left: stop watching them (a still shelf never reaches tick()).
  // Run after the current task: a page builds its shelves before putting them on screen.
  let sweepTimer = 0;
  function scheduleSweep() {
    if (sweepTimer) return;
    sweepTimer = setTimeout(() => {
      sweepTimer = 0;
      for (const shelf of live) if (!shelf.connected()) forget(shelf);
    }, 0);
  }
  function startLoop() {
    if (rafId || !live.size) return;
    lastTime = performance.now();
    rafId = requestAnimationFrame(tick);
  }
  // Light mode switched: run one pass so tilts and lifts settle to the new rules.
  window.addEventListener('kino-light-change', startLoop);

  /**
   * Marks shelves far from the screen with `is-offscreen` (styles.css stops drawing their boxes).
   * Every 3D box is its own compositor layer, even off-screen: on the home page (8 shelves, ~300 boxes)
   * they made each frame of the moving shelf cost 50–100 ms on a fast PC. Pure, tested.
   * @param {Array<{isIntersecting: boolean, target: Element}>} entries
   */
  function markOffscreen(entries) {
    for (const entry of entries) entry.target.classList.toggle('is-offscreen', !entry.isIntersecting);
  }
  // Half a screen of margin: a shelf is drawn again before it scrolls into view.
  const OFFSCREEN_MARGIN = '50% 0px';
  const offscreen = typeof window.IntersectionObserver === 'function'
    ? new window.IntersectionObserver(markOffscreen, { rootMargin: OFFSCREEN_MARGIN })
    : null;

  /**
   * The boxes worth building around the centre of a shelf (pure, tested): only these exist in the page,
   * so a library of 500 titles builds a few dozen boxes instead of 1 500 (lighter to scroll past).
   * @param {number} center current position @param {number} perSide boxes kept on each side
   * @param {number} N boxes in the (repeated) shelf @param {boolean} loop
   * @returns {number[]} box numbers, left to right
   */
  function visibleSlots(center, perSide, N, loop) {
    const c = Math.round(center);
    const out = [];
    if (!loop) {
      for (let v = Math.max(0, c - perSide); v <= Math.min(N - 1, c + perSide); v++) out.push(v);
      return out;
    }
    const seen = new Set();
    for (let k = -perSide; k <= perSide; k++) {
      const v = (((c + k) % N) + N) % N;
      if (!seen.has(v)) { seen.add(v); out.push(v); }
    }
    return out;
  }

  /**
   * Projects a touch swipe release forward using the finger's velocity (slots/sec), capped cleanly
   * so quick flicks glide naturally while slow drags snap to the nearest title (pure, tested).
   */
  function flickTarget(position, velocity, { maxSteps = FLICK_MAX_STEPS } = {}) {
    const pos = Number(position) || 0;
    const vel = Number(velocity) || 0;
    if (Math.abs(vel) < FLICK_MIN_VEL) return Math.round(pos);
    const delta = Math.max(-maxSteps, Math.min(maxSteps, vel * FLICK_GAIN));
    return Math.round(pos + delta);
  }

  /**
   * Mounts a shelf in `el`.
   * @param {HTMLElement} el
   * @param {Array<object>} items titles, in shelf order
   * @param {{mode?: 'straight'|'arc', label: string, directors: object, memory?: {s?: number},
   *          start?: number, caption?: (item: object) => string,
   *          onChange?: (item: object) => void, onOpen: (item: object) => void}} opts
   */
  function mountShelf(el, items, opts) {
    const mode = opts.mode || 'straight';
    const n = items.length;
    el.className = `shelf shelf--${mode}`;
    if (!n) {
      el.innerHTML = '<p class="shelf-empty">Aucun titre ne correspond.</p>';
      return { focus() {} };
    }

    const m = measure(mode);
    const arc = mode === 'arc' ? arcTables(m) : null;
    const loop = n >= MIN_LOOP;
    const reach = mode === 'arc' ? m.U * 1.95 : m.W / 2 + 1.5 * m.d;
    const perSide = Math.ceil(reach / (m.ws + m.gap)) + 2;
    const copies = loop ? Math.max(3, Math.ceil((2 * perSide + 2) / n)) : 1;
    const N = n * copies;
    const home = loop ? n * Math.floor(copies / 2) : 0;
    const height = Math.round(mode === 'arc' ? m.H * 1.32 + 40 : m.H * 1.22 + 30);

    const memory = opts.memory || {};
    let T = memory.s ?? home + (opts.start || 0);
    let s = T;
    let dragging = false;
    let suppressClick = false;
    let hover = -1;
    let active = -1;
    let tiltX = 0;
    let tiltY = 0;
    let pointer = null;        // pointer position relative to the viewport centre
    let dirty = true;

    el.innerHTML = `
      <div class="shelf-viewport" tabindex="0" role="group" aria-roledescription="carrousel" aria-label="${esc(opts.label)}"
        style="height:${height}px;perspective:${m.P}px;--H:${m.H}px;--d:${m.d}px;--ws:${m.ws}px">
        <div class="shelf-floor"></div>
        <div class="shelf-stage"></div>
      </div>
      <div class="shelf-caption" aria-live="polite">
        <button class="shelf-arrow prev" type="button" aria-label="${t('Titre précédent')}">${ICON_LEFT}</button>
        <div class="cap-mask"></div>
        <button class="shelf-arrow next" type="button" aria-label="${t('Titre suivant')}">${ICON_RIGHT}</button>
      </div>`;

    const viewport = el.querySelector('.shelf-viewport');
    const floor = el.querySelector('.shelf-floor');
    const stage = el.querySelector('.shelf-stage');
    const lift = new Float32Array(N);
    const capMask = el.querySelector('.cap-mask');
    // Built boxes: box number -> { v, itemIndex, tape, spShadeEl, cvShadeEl, z, vis, spShade, cvShade }
    const slots = new Map();
    const spare = [];
    let lastCenter = Number.NaN;
    let activePairs = [];
    let hasLifts = false;

    floor.style.cssText = mode === 'arc'
      ? `top:${height / 2 + m.H * 0.4}px;width:min(96vw,${m.H * 3.6}px);height:${m.H * 0.28}px`
      : `top:${height / 2 + m.H * 0.42}px;width:min(90vw,${m.H * 3}px);height:${m.H * 0.2}px`;

    const rel = (v) => {
      if (!loop) return v - s;
      let r = (((v - s) % N) + N) % N;
      if (r >= N / 2) r -= N;
      return r;
    };
    const clampT = (t) => (loop ? t : Math.min(Math.max(t, 0), n - 1));
    const setTarget = (t) => { T = clampT(t); memory.s = Math.round(T); startLoop(); };
    const activeItem = () => items[((Math.round(s) % n) + n) % n];

    // ---- Caption: lines slide through a mask in the direction of travel ----
    function swapCaption(item, dir) {
      const old = [...capMask.children].filter((c) => !c.dataset.leaving);
      const node = document.createElement('div');
      node.className = 'cap-item';
      node.innerHTML = (opts.caption || defaultCaption)(item);
      if (REDUCE || isLight() || active === -1 || dragging) {
        capMask.replaceChildren(node);
        return;
      }
      capMask.appendChild(node);
      const timing = { duration: 420, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'both' };
      node.animate([{ transform: `translateY(${dir * 105}%)` }, { transform: 'translateY(0)' }], timing);
      old.forEach((c) => {
        c.dataset.leaving = '1';
        c.animate([{ transform: 'translateY(0)' }, { transform: `translateY(${-dir * 105}%)` }], timing)
          .onfinish = () => c.remove();
      });
    }

    function defaultCaption(it) {
      const d = opts.directors[it.dir];
      const orig = it.original ? `${it.original}${it.script ? ' / ' + it.script : ''}` : d.country;
      const years = it.kind === 'serie' ? `${it.year}–${it.yearEnd ?? ''}` : it.year;
      return `<button class="cap-title" type="button" data-open>${esc(it.title)}</button>
        <span class="cap-orig">${esc(orig)}</span>
        <span class="cap-meta">${years} — ${esc(it.genre)} · ${esc(d.name)}${it.owned ? '' : ` · ${t('absent de ta collection')}`}</span>`;
    }

    // ---- One frame ----
    function frame(dt) {
      const light = isLight();
      const calm = REDUCE || light;
      const k = REDUCE ? 1000 : dragging ? SPRING_DRAG : light ? SPRING_LIGHT : SPRING;
      let moving = false;
      if (dragging) {
        if (s !== T) { s = T; moving = true; }
      } else if (Math.abs(T - s) < (light ? SETTLE_LIGHT : SETTLE)) {
        if (s !== T) { s = T; moving = true; }
      } else {
        s += (T - s) * approach(k, dt);
        moving = true;
      }
      if (loop && (s > 2 * N || s < -N)) {           // keep numbers small; shifting by N changes nothing visible
        const shift = Math.floor(s / N) * N;
        s -= shift; T -= shift;
        lastCenter = Number.NaN;
      }

      const now = activeItem();
      if (now !== items[active]) {
        const dir = Math.sign(T - s) || 1;
        swapCaption(now, dir);
        active = items.indexOf(now);
        if (opts.onChange) opts.onChange(now);
      }

      // Tilt the open cover towards the pointer (desktop mouse only)
      const settled = Math.abs(T - s) < 0.3;
      let tx = 0;
      let ty = 0;
      if (pointer && !calm) {
        const onCover = settled && Math.abs(pointer.x) < 0.55 * m.d && Math.abs(pointer.y) < 0.55 * m.H;
        ty = onCover ? (pointer.x / (0.55 * m.d)) * 9 : (pointer.x / m.W) * 5;
        tx = onCover ? -(pointer.y / (m.H / 2)) * 6 : 0;
      }
      const kt = approach(7, dt);
      if (Math.abs(tx - tiltX) > 0.01 || Math.abs(ty - tiltY) > 0.01) {
        tiltX += (tx - tiltX) * kt; tiltY += (ty - tiltY) * kt; moving = true;
      }

      if (!calm && (hover >= 0 || hasLifts)) {
        const kl = approach(12, dt);
        let anyLift = false;
        for (let i = 0; i < activePairs.length; i++) {
          const v = activePairs[i][0];
          const target = v === hover && Math.abs(rel(v)) > 0.5 ? 1 : 0;
          if (Math.abs(target - lift[v]) > 0.002) {
            lift[v] += (target - lift[v]) * kl;
            moving = true;
            anyLift = true;
          } else {
            lift[v] = target;
            if (target > 0) anyLift = true;
          }
        }
        hasLifts = anyLift;
      }

      if (!moving && !dirty) return false;
      dirty = false;
      layout();
      return moving;
    }

    // ---- Building boxes (only those near the centre exist) ----
    function makeSlot() {
      const tape = document.createElement('div');
      tape.setAttribute('aria-hidden', 'true');
      const slot = { v: -1, itemIndex: -1, tape, spShadeEl: null, cvShadeEl: null, z: -99999, vis: true, spShade: -1, cvShade: -1 };
      tape.addEventListener('pointerenter', (e) => {
        if (e.pointerType !== 'mouse' || REDUCE || isLight()) return;
        hover = slot.v;
        hasLifts = true;
        startLoop();
      });
      tape.addEventListener('pointerleave', () => {
        if (hover === slot.v) { hover = -1; startLoop(); }
      });
      tape.addEventListener('click', () => {
        if (suppressClick) return;
        const r = rel(slot.v);
        if (Math.abs(r) < 0.5) opts.onOpen(items[slot.v % n]);
        else setTarget(Math.round(T + r));
      });
      stage.appendChild(tape);
      return slot;
    }

    function fill(slot, v) {
      const idx = v % n;
      slot.v = v;
      slot.tape.dataset.v = String(v);
      if (slot.itemIndex === idx) return; // Same film recycled: keep existing DOM & decoded image!
      const it = items[idx];
      const d = opts.directors[it.dir];
      slot.itemIndex = idx;
      slot.tape.className = `tape${it.owned ? '' : ' is-missing'}`;
      slot.tape.innerHTML = `<div class="face sp">${spineHTML(it, d)}<div class="face-shade"></div></div>`
        + `<div class="face cv">${coverHTML(it, d)}<div class="face-shade"></div></div>`;
      slot.spShadeEl = slot.tape.firstElementChild.lastElementChild;
      slot.cvShadeEl = slot.tape.lastElementChild.lastElementChild;
      slot.spShade = -1;
      slot.cvShade = -1;
    }

    function slotFor(v) {
      let slot = slots.get(v);
      if (slot) return slot;
      const idx = v % n;
      let i = spare.findIndex((x) => x.v === v);
      if (i < 0) i = spare.findIndex((x) => x.itemIndex === idx);
      slot = i >= 0 ? spare.splice(i, 1)[0] : spare.pop() || makeSlot();
      fill(slot, v);
      slots.set(v, slot);
      return slot;
    }

    function syncSlots() {
      const center = Math.round(s);
      if (center === lastCenter && activePairs.length) return activePairs;
      lastCenter = center;
      const want = visibleSlots(s, perSide, N, loop);
      const keep = new Set(want);
      for (const [v, slot] of slots) {
        if (keep.has(v)) continue;
        slots.delete(v);
        if (slot.vis) { slot.tape.style.visibility = 'hidden'; slot.vis = false; }
        spare.push(slot);
      }
      activePairs = want.map((v) => [v, slotFor(v)]);
      return activePairs;
    }

    function layout() {
      const pairs = syncSlots();
      for (let i = 0; i < pairs.length; i++) {
        const v = pairs[i][0];
        const slot = pairs[i][1];
        const r = rel(v);
        const o = smoothstep(Math.max(0, 1 - Math.abs(r)));
        const u = r * (m.ws + m.gap) + (m.d - m.ws + 1.6 * m.gap) * gapStep(r);
        const { tape } = slot;
        let transform;
        let z;
        let zInt;
        let spShade;
        let cvShade;
        if (arc) {
          if (Math.abs(u) > m.U * 1.95) {
            if (slot.vis) { tape.style.visibility = 'hidden'; slot.vis = false; }
            continue;
          }
          const sc = arc.scale(u);
          const kk = 1 / sc;
          z = m.P * (1 - kk) + o * m.H * 0.1;
          const x = arc.screenX(u) * kk;
          const y = (m.H * 0.5 * (1 - sc) * 0.42 + o * m.H * 0.012 - lift[v] * m.H * 0.05) * kk;
          const ry = Math.sign(u) * Math.min(1, Math.abs(u) / m.U) * 26 * (1 - o) - 90 * o + tiltY * o;
          transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,${z.toFixed(1)}px) rotateX(${(tiltX * o).toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg)`;
          spShade = Math.min(0.6, o * 0.55 + (1 - sc) * 0.32);
          cvShade = (1 - o) * 0.82;
          zInt = Math.round(3000 + z);
        } else {
          if (Math.abs(u) > m.W / 2 + 1.5 * m.d) {
            if (slot.vis) { tape.style.visibility = 'hidden'; slot.vis = false; }
            continue;
          }
          z = o * 0.2 * m.H;
          const y = -o * 0.025 * m.H - lift[v] * 0.045 * m.H;
          transform = `translate3d(${u.toFixed(1)}px,${y.toFixed(1)}px,${z.toFixed(1)}px) rotateZ(${(-4.5 * o).toFixed(2)}deg) rotateX(${(tiltX * o).toFixed(2)}deg) rotateY(${(-90 * o + tiltY * o).toFixed(2)}deg)`;
          spShade = o * 0.55;
          cvShade = (1 - o) * 0.5;
          zInt = Math.round(100 - Math.abs(r) * 4);
        }
        if (!slot.vis) { tape.style.visibility = ''; slot.vis = true; }
        if (slot.z !== zInt) { tape.style.zIndex = String(zInt); slot.z = zInt; }
        tape.style.transform = transform;
        if (Math.abs(slot.spShade - spShade) >= 0.015) {
          slot.spShade = spShade;
          slot.spShadeEl.style.opacity = spShade < 0.01 ? '0' : spShade.toFixed(2);
        }
        if (Math.abs(slot.cvShade - cvShade) >= 0.015) {
          slot.cvShade = cvShade;
          slot.cvShadeEl.style.opacity = cvShade < 0.01 ? '0' : cvShade.toFixed(2);
        }
      }
    }

    // ---- Input ----
    const step = (delta) => setTarget(Math.round(T) + delta);
    el.querySelector('.prev').addEventListener('click', () => step(-1));
    el.querySelector('.next').addEventListener('click', () => step(1));
    capMask.addEventListener('click', (e) => { if (e.target.closest('[data-open]')) opts.onOpen(activeItem()); });

    viewport.addEventListener('keydown', (e) => {
      const keys = {
        ArrowLeft: () => step(-1),
        ArrowRight: () => step(1),
        Home: () => !loop && setTarget(0),
        End: () => !loop && setTarget(n - 1),
        Enter: () => opts.onOpen(activeItem()),
        ' ': () => opts.onOpen(activeItem()),
      };
      if (keys[e.key]) { e.preventDefault(); keys[e.key](); }
    });

    // Horizontal wheel / trackpad only: vertical scrolling keeps scrolling the page.
    let wheelTimer = 0;
    viewport.addEventListener('wheel', (e) => {
      if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
      e.preventDefault();
      setTarget(T + (e.deltaX / (m.ws + m.gap)) * 0.5);
      clearTimeout(wheelTimer);
      wheelTimer = setTimeout(() => setTarget(Math.round(T)), WHEEL_SNAP_MS);
    }, { passive: false });

    viewport.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse' || REDUCE || isLight()) return;
      const rect = viewport.getBoundingClientRect();
      pointer = { x: e.clientX - (rect.left + rect.width / 2), y: e.clientY - (rect.top + rect.height / 2) };
      startLoop();
    });
    viewport.addEventListener('pointerleave', () => {
      if (!pointer) return;
      pointer = null;
      startLoop();
    });

    viewport.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      const x0 = e.clientX;
      const y0 = e.clientY;
      const t0 = s;
      const stepPx = m.ws + m.gap;
      let vertical = false;
      let lastX = x0;
      let lastTs = performance.now();
      let vel = 0; // smoothed slots/sec
      const move = (ev) => {
        if (vertical) return;
        const dx = ev.clientX - x0;
        const dy = ev.clientY - y0;
        if (!dragging) {
          if (Math.abs(dy) > DRAG_START && Math.abs(dy) > Math.abs(dx)) { vertical = true; return; }
          if (Math.abs(dx) > DRAG_START) dragging = true;
        }
        if (dragging) {
          const nowTs = performance.now();
          const dtSec = (nowTs - lastTs) / 1000;
          if (dtSec > 0.002) {
            const instVel = -(ev.clientX - lastX) / stepPx / dtSec;
            vel = vel * 0.65 + instVel * 0.35;
            lastX = ev.clientX;
            lastTs = nowTs;
          }
          setTarget(t0 - dx / stepPx);
        }
      };
      const up = () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        window.removeEventListener('pointercancel', up);
        if (!dragging) return;
        dragging = false;
        suppressClick = true;
        setTimeout(() => { suppressClick = false; }, 0);
        // Decay stale velocity if finger paused before lifting.
        const idleMs = performance.now() - lastTs;
        const releaseVel = idleMs > 90 ? 0 : vel;
        setTarget(flickTarget(T, releaseVel));
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
      window.addEventListener('pointercancel', up);
    });

    const shelf = { el, frame, connected: () => el.isConnected && viewport.isConnected };
    scheduleSweep();
    live.add(shelf);
    if (offscreen) offscreen.observe(el);
    frame(0);
    startLoop();
    /** Glides to item i by the shortest way round. */
    function goTo(i) {
      if (!loop) { setTarget(i); return; }
      const base = Math.round(T);
      let diff = i - (((base % n) + n) % n);
      if (diff > n / 2) diff -= n;
      if (diff < -n / 2) diff += n;
      setTarget(base + diff);
    }

    return { focus: () => viewport.focus(), goTo, viewport };
  }

  window.KinoShelf = { mountShelf, visibleSlots, flickTarget, markOffscreen };
})();
