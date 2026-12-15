// Kino player: markup and formatting helpers (no state, no listeners).
// The DOM follows docs/design/player-visual.md §4; labels follow docs/design/player-ux.md.
(function () {
  'use strict';

  const { esc } = window.KinoArt;
  const { t, n } = window.KinoI18n;

  const MINUS = '−';
  const FRENCH = ['fr', 'fre', 'fra'];
  const MAX_BADGES = 2;
  const SECONDS_PER_HOUR = 3600;
  const SECONDS_PER_MINUTE = 60;

  const CHECK = '<svg class="player-option-check" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
  const ICON_PLAY = '<svg class="player-icon-play" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.5v15l12-7.5z"/></svg>';
  const ICON_PAUSE = '<svg class="player-icon-pause" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14M16 5v14"/></svg>';
  const CHEVRON_BACK = '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>';
  const CHEVRON_FWD = '<svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg>';
  const REEL = `<svg class="player-reel" viewBox="0 0 48 48" aria-hidden="true">
      <defs><mask id="player-reel-holes"><rect width="48" height="48" fill="#fff"/><g fill="#000">
        <circle cx="24" cy="11.5" r="5.5"/><circle cx="35.89" cy="20.14" r="5.5"/>
        <circle cx="31.35" cy="34.11" r="5.5"/><circle cx="16.65" cy="34.11" r="5.5"/>
        <circle cx="12.11" cy="20.14" r="5.5"/><circle cx="24" cy="24" r="2.2"/></g></mask></defs>
      <circle cx="24" cy="24" r="22" fill="currentColor" mask="url(#player-reel-holes)"/></svg>`;

  // ---------- Time ----------

  const pad = (n) => String(n).padStart(2, '0');

  /** "1:12:05" or "12:05". @param {number} seconds */
  function clock(seconds) {
    const s = Math.max(0, Math.floor(seconds || 0));
    const h = Math.floor(s / SECONDS_PER_HOUR);
    const m = Math.floor((s % SECONDS_PER_HOUR) / SECONDS_PER_MINUTE);
    const rest = s % SECONDS_PER_MINUTE;
    return h ? `${h}:${pad(m)}:${pad(rest)}` : `${m}:${pad(rest)}`;
  }

  /** "−38:20". @param {number} seconds */
  const remaining = (seconds) => `${MINUS}${clock(seconds)}`;

  /** "1 heure 12 minutes", for screen readers. @param {number} seconds */
  function spoken(seconds) {
    const total = Math.max(0, Math.floor((seconds || 0) / SECONDS_PER_MINUTE));
    const h = Math.floor(total / 60);
    const m = total % 60;
    const hours = h ? n(h, '{n} heure', '{n} heures') : '';
    const minutes = m || !h ? n(m, '{n} minute', '{n} minutes') : '';
    return [hours, minutes].filter(Boolean).join(' ');
  }

  /** "Fin à 22 h 47". @param {number} secondsLeft */
  function endTime(secondsLeft) {
    const d = new Date(Date.now() + Math.max(0, secondsLeft) * 1000);
    return t('Fin à {hours} h {minutes}', { hours: d.getHours(), minutes: pad(d.getMinutes()) });
  }

  // ---------- Tracks ----------

  const isFrench = (code) => FRENCH.includes(String(code || '').toLowerCase());
  const sameLang = (a, b) => (isFrench(a) && isFrench(b)) || (!!a && a === b);

  /** Splits a KinoPlayback label ("Japonais · DTS · 5.1", "Français · PGS (forcés, SME)"). */
  function parseLabel(label) {
    const m = String(label || '').match(/^(.*?)(?: \(([^)]*)\))?$/);
    const parts = m[1].split(' · ');
    const flags = m[2] || '';
    return { lang: parts[0], details: parts.slice(1), forced: flags.includes(t('forcés')), sdh: flags.includes(t('SME')) };
  }

  /**
   * Orders tracks: the profile's language (French) first, then the others A→Z.
   * The original language is not known reliably from the server, so it is not marked "(VO)".
   * @param {Array<{index:number,lang:string,label:string}>} tracks
   * @returns {Array<{lang:string, name:string, tracks:Array}>} language groups
   */
  function groupTracks(tracks) {
    const groups = [];
    [...tracks].sort((a, b) => a.index - b.index).forEach((tk) => {
      const g = groups.find((x) => sameLang(x.lang, tk.lang));
      if (g) g.tracks.push(tk); else groups.push({ lang: tk.lang, name: parseLabel(tk.label).lang, tracks: [tk] });
    });
    const rank = (g) => (isFrench(g.lang) ? 0 : 1);
    return groups.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, window.KinoI18n.lang));
  }

  /** Short name of a subtitle track: "Français · Forcés". */
  function subtitleName(track) {
    const p = parseLabel(track.label);
    return [p.lang, p.forced && t('Forcés'), p.sdh && t('Sourds et malentendants')].filter(Boolean).join(' · ');
  }

  /** The forced subtitle track in a language, if any. */
  function forcedTrack(subtitles, lang) {
    return subtitles.find((tk) => parseLabel(tk.label).forced && sameLang(tk.lang, lang)) || null;
  }

  function option(kind, index, checked, name, detail) {
    return `<button class="player-option" type="button" role="radio" aria-checked="${checked}"
      data-kind="${kind}" data-index="${index}">${CHECK}<span class="player-option-name">${esc(name)}</span>${detail ? `<span class="player-option-detail">${detail}</span>` : ''}</button>`;
  }

  function audioOptions(audio, current) {
    return groupTracks(audio).map((g) => (g.tracks.length > 1 ? `<p class="player-panel-lang">${esc(g.name)}</p>` : '')
      + g.tracks.map((tk) => {
        const [codec, channels] = parseLabel(tk.label).details;
        const detail = [codec ? esc(codec) : '', channels ? `<span class="player-badge">${esc(channels)}</span>` : ''].join(' ');
        return option('audio', tk.index, tk.index === current, parseLabel(tk.label).lang, detail.trim());
      }).join('')).join('');
  }

  function subtitleOptions(subtitles, current, audioLang) {
    const hint = forcedTrack(subtitles, audioLang)
      ? `<span class="player-option-hint">${t('Les passages en langue étrangère restent sous-titrés.')}</span>` : '';
    const none = option('sub', -1, current === -1, t('Aucun'), hint);
    return none + groupTracks(subtitles).map((g) => (g.tracks.length > 1 ? `<p class="player-panel-lang">${esc(g.name)}</p>` : '')
      + g.tracks.map((tk) => {
        const [format] = parseLabel(tk.label).details;
        const detail = [format ? `<span class="player-badge">${esc(format)}</span>` : '',
          tk.needsBurnIn ? `<span class="player-option-hint">${t('Le serveur devra convertir la vidéo')}</span>` : ''].join(' ');
        return option('sub', tk.index, tk.index === current, subtitleName(tk), detail.trim());
      }).join('')).join('');
  }

  function subControlsRow(offset, pos) {
    const val = Math.round((Number(offset) || 0) * 10) / 10;
    const label = val === 0 ? '0 s' : `${val > 0 ? '+' : '−'}${Math.abs(val).toLocaleString(window.KinoI18n.locale)} s`;
    const curPos = pos || 'bottom';
    const posBtn = (id, text) => `<button class="player-option player-option--chip" type="button" role="radio" aria-checked="${curPos === id}" data-kind="sub-pos" data-index="${id}">${esc(text)}</button>`;
    return `<div class="player-sub-offset">
      <span class="player-option-hint">${t('Position')}</span>
      <div class="player-sub-offset-btns">
        ${posBtn('bottom', t('En bas'))}${posBtn('raised', t('Plus haut'))}${posBtn('high', t('Très haut'))}
      </div>
      <span class="player-option-hint">${t('Décalage : {value}', { value: `<strong>${esc(label)}</strong>` })}</span>
      <div class="player-sub-offset-btns">
        <button class="player-option player-option--chip" type="button" data-kind="sub-offset" data-index="-0.5">${t('−0,5 s')}</button>
        <button class="player-option player-option--chip" type="button" data-kind="sub-offset" data-index="0">0 s</button>
        <button class="player-option player-option--chip" type="button" data-kind="sub-offset" data-index="0.5">${t('+0,5 s')}</button>
      </div>
    </div>`;
  }

  /**
   * Inner HTML of the two radiogroups of the track panel.
   * @param {{audio:Array, subtitles:Array, audioIndex:number, subtitleIndex:number, audioLang:string, hasTextSub?:boolean, subOffset?:number, subPos?:string}} st
   */
  function panelColumns(st) {
    return `<div class="player-panel-group" role="radiogroup" aria-labelledby="pl-audio">
        <p class="player-panel-label" id="pl-audio">${t('Audio')}</p>
        ${st.audio.length ? audioOptions(st.audio, st.audioIndex) : `<p class="player-option-detail">${t('Piste unique')}</p>`}
      </div>
      <div class="player-panel-group" role="radiogroup" aria-labelledby="pl-subs">
        <p class="player-panel-label" id="pl-subs">${t('Sous-titres')}</p>
        ${subtitleOptions(st.subtitles, st.subtitleIndex, st.audioLang)}
        ${st.hasTextSub ? subControlsRow(st.subOffset, st.subPos) : ''}
      </div>`;
  }

  /**
   * Inner HTML of the chapters menu.
   * @param {ReadonlyArray<{startSec:number, name:string}>} chapters @param {number} currentSec
   */
  function chaptersColumn(chapters, currentSec) {
    let active = 0;
    for (let i = 0; i < chapters.length; i += 1) {
      if (chapters[i].startSec <= currentSec + 1) active = i;
    }
    return `<div class="player-panel-group" role="radiogroup" aria-labelledby="pl-chapters">
        <p class="player-panel-label" id="pl-chapters">${t('Chapitres')}</p>
        ${chapters.map((c, i) => option('chapter', i, i === active, c.name || t('Chapitre {number}', { number: i + 1 }), esc(clock(c.startSec)))).join('')}
      </div>`;
  }

  /**
   * Inner HTML of the quality menu.
   * @param {ReadonlyArray<{mbit:number, name:string, detail:string}>} qualities @param {number} current mbit
   */
  function qualityColumn(qualities, current) {
    return `<div class="player-panel-group" role="radiogroup" aria-labelledby="pl-quality">
        <p class="player-panel-label" id="pl-quality">${t('Qualité de l’image')}</p>
        ${qualities.map((q) => option('quality', q.mbit, q.mbit === current, q.name, esc(q.detail))).join('')}
        <p class="player-panel-note">${t('Hors de chez toi, le serveur peut limiter le débit.')}</p>
      </div>`;
  }

  /** "Qualité : Auto". @param {{name:string}} quality */
  function qualityButtonLabel(quality) {
    return t('Qualité : {name}', { name: quality.name });
  }

  /** "Audio et sous-titres : Japonais, sous-titres Français". */
  function tracksButtonLabel(audioTrack, subtitleTrack) {
    const audio = audioTrack ? parseLabel(audioTrack.label).lang : '';
    const subs = subtitleTrack ? t('sous-titres {name}', { name: subtitleName(subtitleTrack) }) : t('sans sous-titres');
    return t('Audio et sous-titres : {list}', { list: [audio, subs].filter(Boolean).join(', ') });
  }

  // ---------- Title card ----------

  /** Eyebrow, title and meta line shared by the title card and the end card. */
  function credits(film, director, { withBadges = true, titleId = '' } = {}) {
    const eyebrow = [film.original, film.year].filter(Boolean).join(' · ');
    const byline = director && director.id !== '_unknown' ? `<span>${t('Un film de {name}', { name: esc(director.name) })}</span>` : '';
    const badges = withBadges
      ? String(film.tech?.edition || '').split(' · ').filter((b) => b && b !== 'Inconnue').slice(0, MAX_BADGES)
        .map((b) => `<span class="player-badge">${esc(b)}</span>`).join('') : '';
    return `<p class="player-eyebrow">${esc(eyebrow)}</p>
      <h2 class="player-title"${titleId ? ` id="${titleId}"` : ''}>${esc(film.title)}</h2>
      <p class="player-meta">${byline}${badges}</p>`;
  }

  // ---------- Whole player ----------

  function topBar(film, director) {
    return `<header class="player-top player-chrome">
      <button class="player-btn player-btn--pill" type="button" data-player="back">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg><span>${t('Retour')}</span>
      </button>
      <div class="player-titlecard">${credits(film, director)}</div>
    </header>`;
  }

  function seekBar() {
    return `<div class="player-timeline">
      <span class="player-time" data-el="elapsed">0:00</span>
      <div class="player-seek">
        <input class="player-range" data-el="seek" type="range" min="0" max="0" step="1" value="0" aria-label="${t('Position dans le film')}">
        <div class="player-track" aria-hidden="true">
          <div class="player-rail"><span class="player-buffered"></span><span class="player-hover"></span><span class="player-played"></span></div>
          <span class="player-mark" hidden></span>
          <div class="player-head"><span class="player-knob"></span></div>
          <div class="player-preview-anchor"><div class="player-preview">
            <span class="player-preview-chapter"></span><span class="player-preview-time">0:00</span>
          </div></div>
        </div>
      </div>
      <span class="player-time player-time--remaining" data-el="remaining">${MINUS}0:00</span>
    </div>`;
  }

  function dock() {
    return `<div class="player-dock">
      <button class="player-btn player-btn--episode" type="button" aria-label="${t('Épisode précédent')}" data-player="prevep" hidden>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 5v14M18 5 9 12l9 7z"/></svg>
      </button>
      <button class="player-btn player-btn--seek" type="button" aria-label="${t('Reculer de 10 secondes')}" data-player="back10">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12a8 8 0 1 0 2.4-5.7M4 4v4h4"/></svg><span class="player-btn-num" aria-hidden="true">10</span>
      </button>
      <button class="player-btn player-btn--main" type="button" aria-label="${t('Lecture')}" data-player="toggle">${ICON_PLAY}${ICON_PAUSE}</button>
      <button class="player-btn player-btn--seek" type="button" aria-label="${t('Avancer de 10 secondes')}" data-player="fwd10">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.4-5.7M20 4v4h-4"/></svg><span class="player-btn-num" aria-hidden="true">10</span>
      </button>
      <button class="player-btn player-btn--episode" type="button" aria-label="${t('Épisode suivant')}" data-player="nextep" hidden>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 5v14M6 5l9 7-9 7z"/></svg>
      </button>
      <button class="player-btn player-btn--mute" type="button" aria-label="${t('Couper le son')}" data-player="mute">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9zM16.5 9a4 4 0 0 1 0 6"/></svg>
      </button>
      <div class="player-volume">
        <input class="player-range" data-el="volume" type="range" min="0" max="1" step=".05" value="1" aria-label="Volume">
        <div class="player-volume-rail" aria-hidden="true"><span class="player-volume-level"></span></div>
      </div>
      <span class="player-dock-spacer"></span>
      <span class="player-transcode" hidden title="${t('Ce format n’est pas lu directement par cet appareil : le serveur le convertit en temps réel.')}">${t('Converti par le serveur')}</span>
      <span class="player-endtime" data-el="endtime"></span>
      <button class="player-btn player-btn--pill player-btn--chapters" type="button" aria-label="${t('Chapitres')}"
        aria-haspopup="dialog" aria-expanded="false" data-player="chapters" hidden>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h10"/></svg>
        <span class="player-btn-label">${t('Chapitres')}</span>
      </button>
      <button class="player-btn player-btn--pill player-btn--tracks" type="button" aria-label="${t('Audio et sous-titres')}" data-player="tracks">
        <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 14h4M13 14h4M7 10h10"/></svg>
        <span class="player-btn-label">${t('Audio et sous-titres')}</span>
      </button>
      <button class="player-btn player-btn--pill player-btn--quality" type="button" aria-label="${t('Qualité : {name}', { name: t('Auto') })}"
        aria-haspopup="dialog" aria-expanded="false" data-player="quality">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/></svg>
        <span class="player-btn-label" data-el="quality-label">${t('Auto')}</span>
      </button>
      <button class="player-btn player-btn--cast" type="button" aria-label="${t('Diffuser sur la télé')}" data-player="cast" hidden>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 8V6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-5M3 12a8 8 0 0 1 8 8M3 16a4 4 0 0 1 4 4M3 20h.01"/></svg>
      </button>
      <button class="player-btn player-btn--airplay" type="button" aria-label="${t('AirPlay : diffuser sur une Apple TV')}" data-player="airplay" hidden>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 17H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-1M12 15l5 6H7z"/></svg>
      </button>
      <button class="player-btn player-btn--shrink" type="button" aria-label="${t('Réduire : continuer à parcourir Kino')}" data-player="shrink" hidden>
        ${ICON_SHRINK}
      </button>
      <button class="player-btn player-btn--fullscreen" type="button" aria-label="${t('Plein écran')}" data-player="fullscreen">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/></svg>
      </button>
    </div>`;
  }

  function ripple(side) {
    const chevron = side === 'back' ? CHEVRON_BACK : CHEVRON_FWD;
    return `<div class="player-ripple player-ripple--${side}" aria-hidden="true">
      <span class="player-chevrons">${chevron}${chevron}${chevron}</span>
      <span class="player-ripple-label">${side === 'back' ? MINUS : '+'}10 s</span>
    </div>`;
  }

  function panel() {
    return `<section class="player-panel" role="dialog" aria-label="${t('Audio et sous-titres')}">
      <div class="player-panel-head">
        <h3 class="player-panel-title">${t('Audio et sous-titres')}</h3>
        <button class="player-btn" type="button" aria-label="${t('Fermer')}" data-player="close-panel">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>
        </button>
      </div>
      <div class="player-panel-cols"></div>
    </section>`;
  }

  /** Why the cast button cannot send to a TV from here, shown in the small panel. */
  function castHelp() {
    return `<div class="player-panel-group">
        <p class="player-cast-help">${t('Pour envoyer le film sur un <strong>Chromecast</strong> ou une <strong>Google TV</strong>, ouvre Kino avec son adresse sécurisée, celle qui commence par <strong>https://</strong> (par exemple <code>https://monkino.duckdns.org</code>), même à la maison.')}</p>
        <p class="player-panel-note">${t('Google n’autorise la diffusion que depuis une adresse sécurisée. Si tu n’en as pas, vois « Accès depuis l’extérieur » dans le guide d’installation.')}</p>
      </div>`;
  }

  /** The cast help: same small panel as the quality menu. */
  function castPanel() {
    return `<section class="player-panel player-panel--quality player-panel--cast" role="dialog" aria-label="${t('Diffuser sur la télé')}">
      <div class="player-panel-head">
        <h3 class="player-panel-title">${t('Diffuser sur la télé')}</h3>
        <button class="player-btn" type="button" aria-label="${t('Fermer')}" data-player="close-panel">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>
        </button>
      </div>
      <div class="player-panel-cols"></div>
    </section>`;
  }

  /** "Lecture sur Salon": shown over the stage while the film plays on a TV. */
  function castNote(film) {
    const image = film.backdrop || film.poster;
    return `<div class="player-cast-note" aria-hidden="true">
      ${image ? `<img class="player-cast-art" src="${esc(image)}" alt="">` : ''}
      <p class="player-cast-label"><span class="player-cast-eyebrow">${t('Lecture sur')}</span><span data-el="cast-device">${t('la télé')}</span></p>
    </div>`;
  }

  /** The chapters menu: same small panel as the quality menu. */
  function chaptersPanel() {
    return `<section class="player-panel player-panel--quality player-panel--chapters" role="dialog" aria-label="${t('Chapitres')}">
      <div class="player-panel-head">
        <h3 class="player-panel-title">${t('Chapitres')}</h3>
        <button class="player-btn" type="button" aria-label="${t('Fermer')}" data-player="close-panel">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>
        </button>
      </div>
      <div class="player-panel-cols"></div>
    </section>`;
  }

  /** The quality menu: a small panel that unfolds above its button. */
  function qualityPanel() {
    return `<section class="player-panel player-panel--quality" role="dialog" aria-label="${t('Qualité de l’image')}">
      <div class="player-panel-head">
        <h3 class="player-panel-title">${t('Qualité')}</h3>
        <button class="player-btn" type="button" aria-label="${t('Fermer')}" data-player="close-panel">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>
        </button>
      </div>
      <div class="player-panel-cols"></div>
    </section>`;
  }

  function endCard(film, director) {
    return `<section class="player-endcard" aria-labelledby="pl-end-title">
      ${credits(film, director, { withBadges: false, titleId: 'pl-end-title' })}
      <p class="player-seen"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg> ${t('Vu')}</p>
      <div class="player-endcard-actions">
        <button class="player-action player-action--primary" type="button" data-player="leave">${t('Retour à la fiche')}</button>
        <button class="player-action" type="button" data-player="restart">${t('Revoir depuis le début')}</button>
      </div>
    </section>`;
  }

  /**
   * The whole player, in its launch state (see player-visual.md §4).
   * @param {object} film a Kino title
   * @param {object} director its director
   * @returns {string} HTML
   */
  const ICON_SHRINK = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><rect x="12" y="12" width="7" height="5" rx="1"/></svg>';

  /**
   * The corner window (« Réduire »): the film goes on in a corner of Kino while the viewer browses the catalogue.
   * A tap on the picture brings it back full size; its bar has play / pause, the browser's own small window
   * (above other apps and windows, shown where the browser has one) and close.
   */
  function miniHTML() {
    return `<div class="player-mini" data-el="mini">
        <button class="player-mini-expand" type="button" aria-label="${t('Revenir en grand')}" data-player="expand"></button>
        <div class="player-mini-bar">
          <button class="player-mini-btn" type="button" aria-label="${t('Pause')}" data-player="mini-toggle">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path class="player-mini-pause" d="M8 5v14M16 5v14"/><path class="player-mini-play" d="M7 4.5v15l12-7.5z"/></svg>
          </button>
          <button class="player-mini-btn" type="button" aria-label="${t('Mettre au-dessus des autres fenêtres')}" data-player="pip" hidden>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M20 4l-8 8M10 5H5a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1v-5"/></svg>
          </button>
          <button class="player-mini-btn" type="button" aria-label="${t('Revenir en grand')}" data-player="expand">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/></svg>
          </button>
          <button class="player-mini-btn" type="button" aria-label="${t('Arrêter le film')}" data-player="mini-close">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>
          </button>
        </div>
      </div>`;
  }

  function template(film, director) {
    return `<div class="player" role="dialog" aria-modal="true" aria-label="${esc(t('Lecteur : {title}', { title: film.title }))}" tabindex="-1"
        data-phase="launch" data-launch="cover" data-chrome="shown" data-state="opening">
      <div class="player-veil" aria-hidden="true"></div>
      <div class="player-stage"><video class="player-video" playsinline preload="auto"></video>${castNote(film)}</div>
      <div class="player-subs" aria-hidden="true" data-el="subs"></div>
      ${miniHTML()}
      <div class="player-lamp" aria-hidden="true"></div>
      <div class="player-launch-cover" aria-hidden="true"></div>
      <div class="player-scrim player-scrim--top player-chrome" aria-hidden="true"></div>
      <div class="player-scrim player-scrim--bottom player-chrome" aria-hidden="true"></div>
      ${ripple('back')}${ripple('fwd')}
      <div class="player-loader"><span class="player-leak" aria-hidden="true"></span>${REEL}
        <p class="player-loader-label">${t('Chargement…')}</p></div>
      <p class="visually-hidden" aria-live="polite" data-player-announce></p>
      ${topBar(film, director)}
      <div class="player-center player-chrome">
        <button class="player-btn player-btn--center" type="button" aria-label="${t('Lecture')}" data-player="toggle">${ICON_PLAY}${ICON_PAUSE}</button>
      </div>
      <footer class="player-bottom player-chrome">${seekBar()}${dock()}</footer>
      ${panel()}
      ${qualityPanel()}
      ${chaptersPanel()}
      ${castPanel()}
      ${endCard(film, director)}
    </div>`;
  }

  /**
   * An error dialog (role="alertdialog").
   * @param {{title:string, text:string, actions:Array<{id:string,label:string}>}} d the first action is primary
   */
  function dialog({ title, text, actions }) {
    const buttons = actions.map((a, i) => `<button class="player-action${i === 0 ? ' player-action--primary' : ''}" type="button"
      data-player="${esc(a.id)}">${esc(a.label)}</button>`).join('');
    return `<section class="player-dialog" role="alertdialog" aria-modal="true" aria-labelledby="pl-err" aria-describedby="pl-err-text">
      <h2 class="player-dialog-title" id="pl-err">${esc(title)}</h2>
      <p id="pl-err-text">${esc(text)}</p>
      <div class="player-endcard-actions">${buttons}</div>
    </section>`;
  }

  /**
   * Title, text and buttons of an error dialog, with the UX spec's microcopy (§6).
   * @param {'network'|'server'|'unsupported'|'other'} type
   * @param {{lostAt?: number, message?: string, detail?: string}} facts
   */
  function errorDialog(type, { lostAt = 0, message = '', detail = '' } = {}) {
    const retry = { id: 'retry', label: t('Réessayer') };
    const leave = { id: 'leave', label: t('Retour à la fiche') };
    if (type === 'network') {
      return { title: t('Connexion au serveur perdue.'), text: t('Ta position est enregistrée à {time}.', { time: clock(lostAt) }), actions: [retry, leave] };
    }
    if (type === 'server') {
      return { title: t('Le serveur Kino ne répond plus.'), text: t('Vérifie que ton NAS est allumé, puis réessaie.'), actions: [retry, leave] };
    }
    if (type === 'other') return { title: t('Lecture impossible.'), text: message, actions: [leave] };
    const fallback = detail ? t('Le serveur n’a pas pu convertir ce fichier ({detail}).', { detail }) : t('Le serveur n’a pas pu convertir ce fichier.');
    return { title: t('Ce film ne peut pas être lu sur cet appareil.'), text: message || fallback, actions: [leave] };
  }

  /**
   * Can this browser put the film in a small window over other apps? 'standard' (Chrome, Android, Edge),
   * 'webkit' (Safari, iPhone) or '' (Firefox has its own button on the video; nothing to add).
   */
  function pipSupport(doc, video) {
    if (!video) return '';
    if (doc?.pictureInPictureEnabled && !video.disablePictureInPicture) return 'standard';
    if (typeof video.webkitSupportsPresentationMode === 'function' && video.webkitSupportsPresentationMode('picture-in-picture')) return 'webkit';
    return '';
  }

  /** « Réduire » is offered unless the film plays on a TV (the cast bar does that), is watched together, or a message or the end card shows. */
  function canShrink({ remote, group, dialog, ended }) {
    return !remote && !group && !dialog && !ended;
  }

  window.KinoPlayerView = {
    pipSupport,
    canShrink,
    clock, remaining, spoken, endTime, parseLabel, sameLang, isFrench, forcedTrack,
    subtitleName, panelColumns, qualityColumn, chaptersColumn, castHelp, tracksButtonLabel, qualityButtonLabel, template, dialog, errorDialog,
  };
})();
