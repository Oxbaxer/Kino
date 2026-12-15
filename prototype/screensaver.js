// Kino prototype: cinema screensaver. After a while without any activity, the titles of the
// collection go by full screen (backdrop, title logo, director, year), like a cinema foyer.
// Any key, click, touch or real mouse move brings the page back exactly as it was.
// One choice per device, in localStorage 'kino-screensaver': 'auto' (default: TVs only, 5 min),
// '2', '5', '15' (minutes) or 'off'. API: window.KinoScreensaver = { start(), stop(), get(), set(choice) }.
(function () {
  'use strict';

  const S = window.KinoStore;
  const { esc } = window.KinoArt;
  const { t } = window.KinoI18n;

  const KEY = 'kino-screensaver';
  const CHOICES = ['auto', '2', '5', '15', 'off'];
  const LABELS = { auto: 'Auto', 2: '2 min', 5: '5 min', 15: '15 min', off: t('Jamais') };
  const AUTO_TV_MINUTES = 5;
  const CHECK_EVERY_MS = 5000;     // how often the idle time is looked at
  const SLIDE_MS = 12000;          // time on each title
  const FADE_MS = 1600;            // cross-fade between titles (matches screensaver.css)
  const HINT_MS = 5000;            // "press any key" note, shown at the start only
  const MOVE_TOLERANCE_PX = 12;    // a TV remote or a shaky mouse must not wake it up
  const WAKE_GRACE_MS = 800;       // ignore the input that may come with the opening itself
  const MAX_SLIDES = 60;
  const SWALLOW_CLICK_MS = 500;    // the click right after waking up belongs to the wake-up

  let choice = readChoice();
  let lastActivity = Date.now();
  let closedAt = 0;
  let saver = null;                // the open screensaver: { root, timer, … }

  // ---------- Choice (this device only) ----------

  function readChoice() {
    try {
      const saved = localStorage.getItem(KEY);
      return CHOICES.includes(saved) ? saved : 'auto';
    } catch { return 'auto'; }
  }

  function set(value) {
    if (!CHOICES.includes(value)) return false;
    choice = value;
    try { localStorage.setItem(KEY, value); } catch { /* kept for this visit only */ }
    lastActivity = Date.now();
    return true;
  }

  const isTv = () => window.KinoLight?.reason?.() === 'tv';

  /** Minutes before the screensaver starts on this device, or 0 when it never starts. */
  function delayMinutes() {
    if (choice === 'off') return 0;
    if (choice === 'auto') return isTv() ? AUTO_TV_MINUTES : 0;
    return Number(choice);
  }

  // ---------- Slides ----------

  const director = (f) => (f.dir && S.dirById[f.dir] && f.dir !== '_unknown' ? S.dirById[f.dir].name : '');

  function shuffle(list) {
    const out = [...list];
    for (let i = out.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  }

  /** Titles to show: those with a wide image first; else posters; the demo uses its drawn covers. */
  function pickSlides() {
    const owned = S.owned();
    const wide = owned.filter((f) => f.backdrop);
    const pool = wide.length ? wide : owned;
    return shuffle(pool).slice(0, MAX_SLIDES);
  }

  function captionHTML(f) {
    const by = director(f);
    const kind = S.kindOf(f) === 'serie' ? t('Une série de {name}', { name: esc(by) }) : t('Un film de {name}', { name: esc(by) });
    const name = f.logo
      ? `<img class="saver-logo" src="${esc(f.logo)}" alt="${esc(f.title)}">`
      : `<span class="saver-title display">${esc(f.title)}</span>`;
    return `<div class="saver-caption">
      <span class="saver-eyebrow">${t('À l’affiche ce soir')}</span>
      ${name}
      <span class="saver-meta">${[by ? kind : '', f.year ? esc(String(f.year)) : ''].filter(Boolean).join(' · ')}</span>
    </div>`;
  }

  function pictureHTML(f) {
    if (f.backdrop) return `<img class="saver-bg" src="${esc(f.backdrop)}" alt="">`;
    if (f.poster) {
      return `<img class="saver-bg saver-bg-blur" src="${esc(f.poster)}" alt="">
        <img class="saver-poster" src="${esc(f.poster)}" alt="">`;
    }
    return `<svg class="saver-art" viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice" aria-hidden="true" style="background:${esc(f.color)}">${window.KinoArt.motif(f)}</svg>`;
  }

  function slideHTML(f) {
    return `<div class="saver-slide" style="--c:${esc(f.color || '#111')}">${pictureHTML(f)}<div class="saver-shade"></div>${captionHTML(f)}</div>`;
  }

  /** Resolves once the slide's main image is ready (or failed: it is then skipped). */
  function preload(f) {
    const src = f.backdrop || f.poster;
    if (!src) return Promise.resolve(true);
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(true);
      img.onerror = () => resolve(false);
      img.src = src;
    });
  }

  const clockFormat = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' });

  // ---------- Open / close ----------

  async function showNext() {
    if (!saver) return;
    const { slides } = saver;
    for (let tries = 0; tries < slides.length; tries += 1) {
      const f = slides[saver.index % slides.length];
      saver.index += 1;
      // eslint-disable-next-line no-await-in-loop
      if (await preload(f)) {
        if (!saver) return;
        const stage = saver.root.querySelector('.saver-stage');
        stage.insertAdjacentHTML('beforeend', slideHTML(f));
        const slide = stage.lastElementChild;
        requestAnimationFrame(() => slide.classList.add('is-in'));
        // Remove the previous slide once the new one has faded in.
        const old = [...stage.children].slice(0, -1);
        setTimeout(() => old.forEach((el) => el.remove()), FADE_MS + 100);
        break;
      }
    }
    if (saver) saver.timer = setTimeout(showNext, SLIDE_MS);
  }

  function tickClock() {
    if (!saver) return;
    const el = saver.root.querySelector('.saver-clock');
    if (el) el.textContent = clockFormat.format(new Date());
  }

  /** Opens the screensaver now (also used by the preview button). False when there is nothing to show. */
  function start() {
    if (saver || S.state.overlay) return false;
    const slides = pickSlides();
    if (!slides.length) return false;
    const root = document.createElement('div');
    root.className = 'saver';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', t('Écran de veille : appuie sur une touche pour revenir'));
    root.tabIndex = -1;
    root.innerHTML = `<div class="saver-stage"></div>
      <span class="saver-clock" aria-hidden="true"></span>
      <p class="saver-hint">Appuie sur une touche pour revenir</p>`;
    document.body.appendChild(root);
    saver = {
      root, slides, index: 0, timer: 0, openedAt: Date.now(),
      opener: document.activeElement, clock: setInterval(tickClock, 15000), start: null,
    };
    // The router and the global key handler leave the keys alone while an overlay owns them.
    S.state.overlay = { type: 'screensaver', ownsKeys: true, close: stop };
    tickClock();
    root.focus({ preventScroll: true });
    setTimeout(() => root.classList.add('hint-out'), HINT_MS);
    document.documentElement.classList.add('saver-open');
    showNext();
    return true;
  }

  function stop() {
    if (!saver) return;
    const { root, timer, clock, opener } = saver;
    clearTimeout(timer);
    clearInterval(clock);
    saver = null;
    if (S.state.overlay?.type === 'screensaver') S.state.overlay = null;
    root.classList.add('is-leaving');
    document.documentElement.classList.remove('saver-open');
    setTimeout(() => root.remove(), 300);
    lastActivity = Date.now();
    closedAt = lastActivity;
    if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
  }

  // ---------- Activity ----------

  /** Any input: wakes the screensaver (without passing the input on to the page) or resets the timer. */
  function onActivity(e) {
    if (!saver) { lastActivity = Date.now(); return; }
    if (Date.now() - saver.openedAt < WAKE_GRACE_MS) return;
    if (e.type === 'pointermove' || e.type === 'mousemove') {
      const at = { x: e.clientX, y: e.clientY };
      if (!saver.start) { saver.start = at; return; }
      if (Math.hypot(at.x - saver.start.x, at.y - saver.start.y) < MOVE_TOLERANCE_PX) return;
    }
    // The key or click that wakes Kino up must not also press a button underneath.
    if (e.type !== 'pointermove' && e.type !== 'mousemove' && e.type !== 'wheel') {
      e.preventDefault();
      e.stopPropagation();
    }
    stop();
  }

  ['keydown', 'pointerdown', 'pointermove', 'wheel', 'touchstart'].forEach((type) => {
    window.addEventListener(type, onActivity, { capture: true, passive: type === 'pointermove' || type === 'wheel' });
  });
  // The click that follows a waking pointerdown is swallowed too.
  window.addEventListener('click', (e) => {
    if (saver || Date.now() - closedAt < SWALLOW_CLICK_MS) { e.preventDefault(); e.stopPropagation(); }
  }, { capture: true });

  /** Starts the screensaver when the device has been idle long enough and nothing else is open. */
  function check() {
    const minutes = delayMinutes();
    if (!minutes || saver || document.hidden || S.state.overlay) return;
    if (document.querySelector('.player')) return; // a film still plays, in the corner or in the cast bar
    if (window.KinoFeatures && !window.KinoFeatures.on('screensaver')) return; // switched off by the owner
    if (!S.profile()) return;   // the profile picker and sign-in screens stay as they are
    if (Date.now() - lastActivity >= minutes * 60_000) start();
  }

  setInterval(check, CHECK_EVERY_MS);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) lastActivity = Date.now(); });

  // ---------- Settings section ----------

  function statusText() {
    const minutes = delayMinutes();
    if (choice === 'auto') {
      return minutes
        ? t('Auto : cet appareil est une TV, l’écran de veille démarre après {minutes} min sans activité.', { minutes })
        : t('Auto : l’écran de veille ne démarre que sur une TV. Cet appareil n’en est pas une.');
    }
    return minutes ? t('L’écran de veille démarre après {minutes} min sans activité sur cet appareil.', { minutes }) : t('L’écran de veille ne démarre jamais sur cet appareil.');
  }

  function mount(container) {
    if (window.KinoFeatures && !window.KinoFeatures.on('screensaver')) return;
    const section = document.createElement('section');
    section.className = 'section saver-set';
    section.setAttribute('aria-labelledby', 'saver-set-title');
    section.innerHTML = `
      <div class="section-head"><h2 id="saver-set-title">${t('Écran de veille')}</h2></div>
      <p class="muted saver-desc" id="saver-desc">${t('Quand personne ne touche à rien, les images de tes films défilent en grand, comme dans le hall d’un cinéma. Une touche ou un clic, et tu retrouves ta page.')}</p>
      <div class="chips" role="radiogroup" aria-labelledby="saver-set-title" aria-describedby="saver-desc">
        ${CHOICES.map((c) => `<button class="chip" type="button" role="radio" aria-checked="false" data-saver-pick="${c}">${LABELS[c]}</button>`).join('')}
      </div>
      <p class="small saver-status" aria-live="polite"></p>
      <p><button class="btn" type="button" data-saver-preview>${t('Voir un aperçu')}</button></p>`;
    container.appendChild(section);

    const buttons = [...section.querySelectorAll('[data-saver-pick]')];
    const status = section.querySelector('.saver-status');
    const sync = () => {
      buttons.forEach((b) => b.setAttribute('aria-checked', String(b.dataset.saverPick === choice)));
      status.textContent = statusText();
    };
    section.addEventListener('click', (e) => {
      const pick = e.target.closest('[data-saver-pick]');
      if (pick) { set(pick.dataset.saverPick); sync(); return; }
      if (e.target.closest('[data-saver-preview]') && !start()) status.textContent = t('Aucun titre à montrer pour le moment.');
    });
    // Left / right move and select, like a radio group; up / down stay free for the TV remote.
    section.addEventListener('keydown', (e) => {
      const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      const i = buttons.indexOf(e.target);
      const next = buttons[i + (step || 0)];
      if (!step || i < 0 || !next) return;
      e.preventDefault();
      next.focus();
      set(next.dataset.saverPick);
      sync();
    });
    sync();
  }

  window.KinoSettingsExtras = window.KinoSettingsExtras || [];
  window.KinoSettingsExtras.push({ id: 'screensaver', order: 45, mount });
  window.KinoScreensaver = { start, stop, get: () => choice, set };
})();
