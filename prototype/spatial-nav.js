// Moving around Kino with a TV remote (or a keyboard's arrows): when nothing on the page uses an
// arrow key itself (a shelf turns left / right, the player seeks, a field moves its caret), focus
// goes to the nearest thing that can be clicked in that direction. Back (Android TV app) closes what
// is open, then goes back a page.
(function () {
  'use strict';

  const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), '
    + 'textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';
  /** Mouse helpers the remote does not need: a shelf is moved with its own arrows and opened with OK. */
  const SKIP = '.shelf-arrow, .cap-title, .req-row-nav';   // mouse-only arrows: the remote moves through the titles
  const DIRS = { ArrowRight: 'right', ArrowLeft: 'left', ArrowDown: 'down', ArrowUp: 'up' };
  /** How much a sideways offset counts against a candidate, compared with distance straight ahead. */
  const SIDEWAYS_WEIGHT = 2;
  /** Penalty that puts every target out of line behind every target in line. */
  const OFF_LINE = 1e6;

  const center = (r) => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
  /** A plain copy with its edges: a browser's DOMRect keeps them on its prototype, so spreading it loses them. */
  const edges = (r) => ({ left: r.left, top: r.top, width: r.width, height: r.height, right: r.left + r.width, bottom: r.top + r.height });
  /** Gap between two segments, 0 when they overlap. */
  const gap = (a1, a2, b1, b2) => Math.max(0, Math.max(a1, b1) - Math.min(a2, b2));

  /**
   * The best rectangle to move to from `from` in a direction, or -1.
   * @param {{left:number,top:number,width:number,height:number}} from
   * @param {Array<{left:number,top:number,width:number,height:number}>} rects
   * @param {'left'|'right'|'up'|'down'} dir
   * @returns {number} index in rects
   */
  function pick(from, rects, dir) {
    const f = edges(from);
    const fc = center(from);
    const horizontal = dir === 'left' || dir === 'right';
    let best = -1;
    let bestScore = Infinity;
    rects.forEach((rect, i) => {
      const r = edges(rect);
      const c = center(rect);
      const ahead = { right: c.x - fc.x, left: fc.x - c.x, down: c.y - fc.y, up: fc.y - c.y }[dir];
      // Both its edges past ours: a box around the focus (a whole section) is not "to the right".
      const beyond = {
        right: r.left > f.left && r.right > f.right, left: r.right < f.right && r.left < f.left,
        down: r.top > f.top && r.bottom > f.bottom, up: r.bottom < f.bottom && r.top < f.top,
      }[dir];
      if (ahead <= 1 || !beyond) return;
      const straight = { right: r.left - f.right, left: f.left - r.right, down: r.top - f.bottom, up: f.top - r.bottom }[dir];
      const sideways = horizontal ? gap(f.top, f.bottom, r.top, r.bottom) : gap(f.left, f.right, r.left, r.right);
      const drift = horizontal ? Math.abs(c.y - fc.y) : Math.abs(c.x - fc.x);
      // What lines up with the focus (same row, same column) always comes before what does not.
      const offLine = sideways > 0 ? OFF_LINE : 0;
      const score = offLine + Math.max(0, straight) + SIDEWAYS_WEIGHT * sideways + 0.1 * drift;
      if (score < bestScore) { bestScore = score; best = i; }
    });
    return best;
  }

  // ---------- In the page ----------

  /** Where focus may go: the open dialog or overlay, else the page. */
  function scope() {
    const dialog = [...document.querySelectorAll('dialog[open]')].pop();
    if (dialog) return dialog;
    const overlay = document.getElementById('overlay-root');
    // The page, with what sits beside #app in <body>: the mini bar of a film playing on the TV.
    return overlay && overlay.children.length ? overlay : document.body;
  }

  function candidates(root) {
    return [...root.querySelectorAll(FOCUSABLE)].filter((el) => {
      if (el.matches(SKIP) || el.closest('[inert], [hidden]')) return false;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) return false;
      return typeof el.checkVisibility === 'function' ? el.checkVisibility({ visibilityProperty: true }) : true;
    });
  }

  /** An arrow a text field or a list uses itself (caret, choice) is left to it. */
  function usesArrow(el, key) {
    if (el.matches('select, textarea, [role="slider"], input[type="range"]')) return true;
    if (!el.matches('input')) return false;
    if (key === 'ArrowUp' || key === 'ArrowDown') return el.type === 'number';
    if (!['text', 'search', 'email', 'url', 'password', 'tel', ''].includes(el.type)) return false;
    const atStart = el.selectionStart === 0 && el.selectionEnd === 0;
    const atEnd = el.selectionStart === el.value.length;
    return key === 'ArrowLeft' ? !atStart : !atEnd;
  }

  /** A shelf comes to the middle of the screen; anything else just into view. */
  function focusEl(el) {
    el.focus({ preventScroll: true });
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const block = el.classList.contains('shelf-viewport') ? 'center' : 'nearest';
    el.scrollIntoView({ block, inline: 'nearest', behavior: reduce ? 'auto' : 'smooth' });
  }

  /** Where the first arrow lands when nothing is chosen yet: the page's content, not its top bar. */
  function firstOf(list) {
    const main = document.getElementById('main');
    const inView = list.filter((el) => main?.contains(el) && el.getBoundingClientRect().bottom > 0);
    return inView.find((el) => el.classList.contains('shelf-viewport')) || inView[0] || list[0];
  }

  function onKey(e) {
    const dir = DIRS[e.key];
    if (!dir || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (window.KinoStore?.state?.overlay?.ownsKeys) return;   // the player and the screensaver steer themselves
    const root = scope();
    const active = document.activeElement;
    const inside = active && active !== document.body && root.contains(active) && active.id !== 'main';
    if (inside && usesArrow(active, e.key)) return;
    const list = candidates(root).filter((el) => el !== active);
    if (!list.length) return;
    if (!inside) { e.preventDefault(); focusEl(firstOf(list)); return; }
    const i = pick(active.getBoundingClientRect(), list.map((el) => el.getBoundingClientRect()), dir);
    if (i < 0) return;   // nothing that way: the arrow scrolls the page as usual
    e.preventDefault();
    focusEl(list[i]);
  }

  /**
   * The remote's Back button (called by the Android TV app). Closes what is open like Escape does,
   * else goes back a page. Answers false on a first page: the app then leaves to the TV's menu.
   * @returns {boolean} whether Kino used the button
   */
  function back() {
    const dialog = [...document.querySelectorAll('dialog[open]')].pop();
    if (dialog) { dialog.close(); return true; }   // a made-up Escape does not close a real dialog
    const owner = window.KinoStore?.state?.overlay?.ownsKeys;   // the player, the screensaver
    const target = document.activeElement || document.body;
    const esc = new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true, cancelable: true });
    if (!target.dispatchEvent(esc) || owner) return true;
    const page = location.hash.replace(/^#\/?/, '').split('/')[0];
    if (['', 'home', 'connect', 'profiles'].includes(page)) return false;
    if (history.length <= 1) { location.hash = '#/home'; return true; }
    history.back();
    return true;
  }

  window.KinoSpatial = { pick, back };
  // The Android TV app names itself in its user agent: bigger focus rings (styles.css).
  if (typeof navigator !== 'undefined' && /KinoTV/.test(navigator.userAgent) && typeof document !== 'undefined') {
    document.documentElement.dataset.tv = '';
  }
  // A bubbling listener on window runs after the page's own (document) listeners, so shelves, fields
  // and dialogs keep their arrows and only the rest moves focus.
  if (typeof document !== 'undefined' && document.addEventListener) window.addEventListener('keydown', onKey);
})();
