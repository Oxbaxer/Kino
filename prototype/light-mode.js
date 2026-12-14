// Kino prototype: "Mode léger" (light mode) for TVs and weak devices.
// One choice per browser, in localStorage 'kino-light': 'auto' (default), 'on' or 'off'.
// Applied as <html data-light="on|off"> as soon as this file runs (before anything renders);
// light-mode.css does the visual work, shelf.js simplifies its own motion.
// API: window.KinoLight = { isOn(), get(), set(choice), reason() }.
// Every change fires 'kino-light-change' on window, detail: { on, choice, reason }.
(function () {
  'use strict';

  const { t } = window.KinoI18n;
  const KEY = 'kino-light';
  const EVENT = 'kino-light-change';
  const CHOICES = ['auto', 'on', 'off'];
  const TV_UA = /Android ?TV|Google ?TV|Chromecast|SMART-?TV|SmartTV|Tizen|Web0S|webOS|NetCast|HbbTV|BRAVIA|CrKey|SHIELD|MiTV|AppleTV|Roku|KinoTV|\bTV\b/i;
  // Kino's own Android app (a WebView): full-page blur and blend layers make scrolling stutter there.
  const APP_UA = /KinoAndroid/;
  const FIRE_TV_UA = /\bAFT[A-Z0-9]/;   // Amazon Fire TV models: AFTMM, AFTKA, AFTSS…
  const LOW_CORES = 2;
  const LOW_MEMORY_GB = 2;
  const motionQuery = typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : null;

  let choice = readChoice();

  // ---------- Storage (this browser only) ----------

  function readChoice() {
    try {
      const saved = localStorage.getItem(KEY);
      return CHOICES.includes(saved) ? saved : 'auto';
    } catch { return 'auto'; }
  }

  function writeChoice(value) {
    try { localStorage.setItem(KEY, value); } catch { /* storage unavailable: applies for this visit only */ }
  }

  // ---------- Detection ----------

  /**
   * What Auto sees, from plain facts (pure, tested): 'tv' | 'app' | 'cpu' | 'memory' | 'motion', or 'none'.
   * @param {{ua?: string, cores?: number, memory?: number, reducedMotion?: boolean}} facts
   */
  function detectFrom({ ua = '', cores, memory, reducedMotion = false } = {}) {
    const text = String(ua);
    if (TV_UA.test(text) || FIRE_TV_UA.test(text)) return 'tv';
    if (APP_UA.test(text)) return 'app';
    if (Number(cores) > 0 && Number(cores) <= LOW_CORES) return 'cpu';
    if (Number(memory) > 0 && Number(memory) <= LOW_MEMORY_GB) return 'memory';
    return reducedMotion ? 'motion' : 'none';
  }

  /** What Auto sees on this device. */
  function detect() {
    const nav = window.navigator || {};
    return detectFrom({
      ua: nav.userAgent || '',
      cores: nav.hardwareConcurrency,
      memory: nav.deviceMemory,   // Chromium only; undefined elsewhere
      reducedMotion: Boolean(motionQuery && motionQuery.matches),
    });
  }

  const get = () => choice;
  const isOn = () => choice === 'on' || (choice === 'auto' && detect() !== 'none');
  /** Why light mode is on or off: 'manual' for a forced choice, else what Auto detected. */
  const reason = () => (choice === 'auto' ? detect() : 'manual');

  // ---------- Apply ----------

  function apply() {
    const on = isOn();
    document.documentElement.dataset.light = on ? 'on' : 'off';
    try {
      window.dispatchEvent(new CustomEvent(EVENT, { detail: { on, choice, reason: reason() } }));
    } catch { /* very old engines without CustomEvent: the attribute is enough */ }
  }

  /** Sets 'auto', 'on' or 'off'. Returns false (and changes nothing) for anything else. */
  function set(value) {
    if (!CHOICES.includes(value)) return false;
    choice = value;
    writeChoice(value);
    apply();
    return true;
  }

  function watchMotion() {
    if (!motionQuery) return;
    const onChange = () => { if (choice === 'auto') apply(); };
    if (typeof motionQuery.addEventListener === 'function') motionQuery.addEventListener('change', onChange);
    else if (typeof motionQuery.addListener === 'function') motionQuery.addListener(onChange);
  }

  // ---------- Settings section ----------

  const LABELS = { auto: t('Auto'), on: t('Activé'), off: t('Désactivé') };
  const WHY = {
    tv: t('c\'est une TV.'),
    app: t('c\'est l\'application Kino pour Android (défilement plus fluide).'),
    cpu: t('son processeur a peu de cœurs.'),
    memory: t('il a peu de mémoire.'),
    motion: t('ton système demande moins d\'animations.'),
    none: t('aucun signe d\'appareil limité.'),
  };

  function statusText() {
    const why = detect();
    const verdict = t('le mode léger est {state} : {why}', { state: why === 'none' ? t('désactivé') : t('activé'), why: WHY[why] });
    return choice === 'auto'
      ? t('Sur cet appareil, {verdict}', { verdict })
      : t('Choix manuel pour ce navigateur. En Auto, sur cet appareil, {verdict}', { verdict });
  }

  function mountSettings(container) {
    const esc = window.KinoArt.esc;
    const section = document.createElement('section');
    section.className = 'section light-set';
    section.setAttribute('aria-labelledby', 'perf-set');
    section.innerHTML = `
      <div class="section-head"><h2 id="perf-set">${t('Performance')}</h2></div>
      <p class="light-title" id="light-title"><strong>${t('Mode léger')}</strong></p>
      <p class="muted light-desc" id="light-desc">${t('Moins d\'effets visuels pour une interface plus fluide sur TV et petits appareils. La qualité des films ne change pas.')}</p>
      <div class="chips light-choices" role="radiogroup" aria-labelledby="light-title" aria-describedby="light-desc">
        ${CHOICES.map((c) => `<button class="chip" type="button" role="radio" aria-checked="false" data-light-pick="${esc(c)}">${esc(LABELS[c])}</button>`).join('')}
      </div>
      <p class="small light-status" aria-live="polite"></p>`;
    container.appendChild(section);
    wireSettings(section);
  }

  function wireSettings(section) {
    const buttons = [...section.querySelectorAll('[data-light-pick]')];
    const status = section.querySelector('.light-status');
    const sync = () => {
      buttons.forEach((b) => b.setAttribute('aria-checked', String(b.dataset.lightPick === choice)));
      status.textContent = statusText();
    };
    const onChange = () => {
      if (!section.isConnected) { window.removeEventListener(EVENT, onChange); return; }
      sync();
    };
    section.addEventListener('click', (e) => {
      const pick = e.target.closest('[data-light-pick]');
      if (pick) set(pick.dataset.lightPick);
    });
    section.addEventListener('keydown', (e) => onArrow(e, buttons));
    window.addEventListener(EVENT, onChange);
    sync();
  }

  /** Left / right move and select, like a radio group. Up / down stay free for the TV remote. */
  function onArrow(e, buttons) {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    const i = buttons.indexOf(e.target);
    const next = buttons[i + (step || 0)];
    if (!step || i < 0 || !next) return;
    e.preventDefault();
    next.focus();
    set(next.dataset.lightPick);
  }

  // ---------- Start ----------

  apply();
  watchMotion();
  window.KinoLight = { isOn, get, set, reason, detectFrom };
  window.KinoSettingsExtras = window.KinoSettingsExtras || [];
  window.KinoSettingsExtras.push({ id: 'light', order: 40, mount: mountSettings });
})();
