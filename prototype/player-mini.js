// Kino player: the mini bar shown while a film plays on the TV (Chromecast) and the viewer keeps
// browsing Kino. Leaving the player while casting only shrinks it into this bar (player.js minimize):
// the film goes on on the TV, the bar shows where it is and offers pause, the full player, and stop.
// API: window.KinoPlayerMini = { show(options) } → { remove(), focus() }.
(function () {
  'use strict';

  const { t } = window.KinoI18n;

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ICON_PLAY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="mini-cast-fill" d="M7 4.5v15l12-7.5z"/></svg>';
  const ICON_PAUSE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14M16 5v14"/></svg>';
  const ICON_OPEN = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"/></svg>';
  const ICON_STOP = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect class="mini-cast-fill" x="6" y="6" width="12" height="12" rx="1.5"/></svg>';

  /** 4:05 or 1:02:09. */
  function clock(seconds) {
    const s = Math.max(0, Math.floor(Number(seconds) || 0));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = String(s % 60).padStart(2, '0');
    return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
  }

  /**
   * Shows the bar.
   * @param {{video: EventTarget & {currentTime: number, duration: number, paused: boolean, play: Function, pause: Function},
   *   title: string, image?: string, device: string, onOpen: () => void, onStop: () => void}} options
   *   video: the player's RemoteVideo; onOpen: back to the full player; onStop: stop the film on the TV
   * @returns {{remove: () => void, focus: () => void}}
   */
  function show({ video, title, image = '', device, onOpen, onStop }) {
    const bar = document.createElement('div');
    bar.className = 'mini-cast';
    bar.setAttribute('role', 'region');
    bar.setAttribute('aria-label', t('Lecture sur {device}', { device }));
    bar.innerHTML = `
      <button class="mini-cast-main" type="button" data-mini="open" aria-label="${esc(t('Agrandir le lecteur : {title}', { title }))}">
        ${image ? `<img class="mini-cast-art" src="${esc(image)}" alt="">` : ''}
        <span class="mini-cast-text">
          <span class="mini-cast-kicker">${esc(t('Sur {device}', { device }))}</span>
          <span class="mini-cast-title">${esc(title)}</span>
          <span class="mini-cast-time" data-el="time"></span>
        </span>
      </button>
      <button class="mini-cast-btn" type="button" data-mini="toggle"></button>
      <button class="mini-cast-btn" type="button" data-mini="open" aria-label="${t('Agrandir le lecteur')}">${ICON_OPEN}</button>
      <button class="mini-cast-btn" type="button" data-mini="stop" aria-label="${esc(t('Arrêter la lecture sur {device}', { device }))}">${ICON_STOP}</button>
      <span class="mini-cast-progress" aria-hidden="true"><span data-el="progress"></span></span>`;
    const toggle = bar.querySelector('[data-mini="toggle"]');
    const time = bar.querySelector('[data-el="time"]');
    const progress = bar.querySelector('[data-el="progress"]');

    const paint = () => {
      const paused = video.paused;
      toggle.innerHTML = paused ? ICON_PLAY : ICON_PAUSE;
      toggle.setAttribute('aria-label', paused ? t('Reprendre sur la télé') : t('Mettre en pause sur la télé'));
      const dur = video.duration;
      const at = video.currentTime;
      const known = Number.isFinite(dur) && dur > 0;
      time.textContent = known ? `${clock(at)} / ${clock(dur)}` : clock(at);
      progress.style.width = known ? `${Math.min(100, (at / dur) * 100)}%` : '0%';
    };
    const EVENTS = ['timeupdate', 'durationchange', 'playing', 'pause', 'waiting', 'seeked'];
    EVENTS.forEach((type) => video.addEventListener(type, paint));

    bar.addEventListener('click', (e) => {
      const action = e.target.closest('[data-mini]')?.dataset.mini;
      if (action === 'toggle') { if (video.paused) video.play(); else video.pause(); }
      if (action === 'open') onOpen();
      if (action === 'stop') onStop();
    });

    document.body.appendChild(bar);
    document.documentElement.classList.add('mini-cast-open');
    paint();

    return {
      remove() {
        EVENTS.forEach((type) => video.removeEventListener(type, paint));
        const hadFocus = bar.contains(document.activeElement);
        bar.remove();
        document.documentElement.classList.remove('mini-cast-open');
        if (hadFocus) document.getElementById('main')?.focus({ preventScroll: true });
      },
      /** Puts the keyboard on the bar (after shrinking the player with the keyboard). */
      focus() { toggle.focus({ preventScroll: true }); },
    };
  }

  window.KinoPlayerMini = { show, clock };
})();
