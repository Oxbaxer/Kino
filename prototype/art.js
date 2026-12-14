// Kino prototype: generated covers and spines.
// Real Kino will use posters from the metadata providers; spines are always generated
// (no database provides them) from the poster's colours, the title and the disc format.
(function () {
  'use strict';

  const { t } = window.KinoI18n;
  const FORMAT_LABEL = { '4K': '4K UHD', BD: 'BLU-RAY', DVD: 'DVD' };
  const FORMAT_SHORT = { '4K': '4K', BD: 'BD', DVD: 'DVD' };

  /** Escapes text for safe insertion into HTML. */
  function esc(value) {
    return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[ch]));
  }

  // Each motif draws in a 100×100 box with the ink colour (i) over the background (b).
  const MOTIFS = {
    sun: (i) => `<circle cx="50" cy="52" r="24" fill="${i}"/>
      <g fill="${i}" opacity=".85"><rect x="10" y="74" width="80" height="2.5"/><rect x="18" y="80" width="64" height="2"/><rect x="28" y="86" width="44" height="1.6"/><rect x="38" y="91" width="24" height="1.2"/></g>`,
    moon: (i) => `<circle cx="64" cy="30" r="14" fill="${i}"/>
      <g stroke="${i}" stroke-width="2" opacity=".75"><line x1="50" y1="64" x2="78" y2="64"/><line x1="54" y1="70" x2="74" y2="70"/><line x1="58" y1="76" x2="70" y2="76"/></g>
      <path d="M0 58 L22 46 L30 52 L44 40 L58 58 Z" fill="${i}" opacity=".9"/>
      <rect x="0" y="58" width="100" height="1.5" fill="${i}"/>`,
    mountain: (i, b) => `<path d="M0 92 L34 30 L50 56 L64 38 L100 92 Z" fill="${i}"/>
      <path d="M34 30 L42 45 L36 42 L30 48 L28 41 Z M64 38 L70 48 L64 46 L59 50 Z" fill="${b}"/>
      <circle cx="80" cy="22" r="6" fill="${i}" opacity=".8"/>`,
    lighthouse: (i) => `<path d="M52 30 L86 18 L86 40 Z" fill="${i}" opacity=".35"/>
      <path d="M44 34 L56 34 L60 84 L40 84 Z" fill="${i}"/>
      <rect x="42" y="26" width="16" height="8" fill="${i}"/><path d="M41 26 L50 18 L59 26 Z" fill="${i}"/>
      <path d="M10 96 Q30 80 50 86 T92 92 L100 100 L0 100 Z" fill="${i}" opacity=".9"/>`,
    door: (i, b) => `<path d="M26 96 L26 44 A24 24 0 0 1 74 44 L74 96 Z" fill="${i}"/>
      <path d="M36 96 L36 48 A14 14 0 0 1 64 48 L64 96 Z" fill="${b}"/>
      <path d="M44 96 L44 60 A6 6 0 0 1 56 60 L56 96 Z" fill="${i}" opacity=".55"/>
      <rect x="48" y="72" width="4" height="14" fill="${b}"/>`,
    birds: (i) => `<g fill="none" stroke="${i}" stroke-width="2.4" stroke-linecap="round">
      <path d="M20 34 q6 -6 12 0 q6 -6 12 0"/><path d="M52 22 q5 -5 10 0 q5 -5 10 0"/><path d="M60 50 q7 -7 14 0 q7 -7 14 0"/>
      <path d="M30 62 q4 -4 8 0 q4 -4 8 0"/><path d="M14 80 q3 -3 6 0 q3 -3 6 0"/></g>
      <path d="M0 94 L100 94" stroke="${i}" stroke-width="1.5"/>`,
    wave: (i) => `<g fill="none" stroke="${i}" stroke-width="2.6" stroke-linecap="round">
      <path d="M4 44 q12 -12 24 0 t24 0 t24 0 t24 0"/><path d="M4 58 q12 -12 24 0 t24 0 t24 0 t24 0" opacity=".8"/>
      <path d="M4 72 q12 -12 24 0 t24 0 t24 0 t24 0" opacity=".6"/><path d="M4 86 q12 -12 24 0 t24 0 t24 0 t24 0" opacity=".4"/></g>
      <circle cx="74" cy="20" r="7" fill="${i}"/>`,
    rails: (i) => `<circle cx="50" cy="38" r="9" fill="${i}"/>
      <g stroke="${i}" stroke-width="2.2"><line x1="48" y1="48" x2="14" y2="98"/><line x1="52" y1="48" x2="86" y2="98"/></g>
      <g stroke="${i}" stroke-width="1.6" opacity=".8"><line x1="44" y1="56" x2="56" y2="56"/><line x1="38" y1="66" x2="62" y2="66"/><line x1="31" y1="77" x2="69" y2="77"/><line x1="22" y1="90" x2="78" y2="90"/></g>`,
    window: (i) => `<g fill="${i}">${[0, 1, 2, 3].map((r) => [0, 1, 2].map((c) =>
      `<rect x="${22 + c * 20}" y="${22 + r * 18}" width="14" height="12" opacity="${(r * 3 + c) % 4 === 1 ? 1 : 0.28}"/>`).join('')).join('')}</g>
      <rect x="14" y="94" width="72" height="2" fill="${i}"/>`,
    tree: (i) => `<rect x="47" y="56" width="6" height="36" fill="${i}"/>
      <circle cx="50" cy="40" r="24" fill="${i}"/><circle cx="32" cy="52" r="12" fill="${i}"/><circle cx="68" cy="52" r="12" fill="${i}"/>
      <rect x="8" y="92" width="84" height="2" fill="${i}"/>`,
    bridge: (i) => `<path d="M0 70 Q50 24 100 70" fill="none" stroke="${i}" stroke-width="3"/>
      <rect x="0" y="70" width="100" height="3" fill="${i}"/>
      <g stroke="${i}" stroke-width="1.6">${[16, 28, 40, 52, 64, 76, 88].map((x) => `<line x1="${x}" y1="${70 - 46 * (1 - Math.pow((x - 50) / 50, 2)) + 2}" x2="${x}" y2="70"/>`).join('')}</g>
      <g fill="${i}" opacity=".6"><rect x="10" y="80" width="80" height="1.6"/><rect x="24" y="86" width="52" height="1.4"/></g>`,
  };

  function motif(film) {
    const draw = MOTIFS[film.motif] || MOTIFS.sun;
    return draw(film.ink, film.color);
  }

  function surname(director) {
    if (!director || director.id === '_unknown') return '';
    const parts = director.name.split(' ');
    return parts[parts.length - 1];
  }

  const KICKER = {
    film: t('Un film de'), serie: t('Une série de'), doc: t('Un documentaire de'), anim: t('Un film d\'animation de'),
  };

  /** The disc format in the corner; none when it is not known (a series whose episodes have no streams). */
  const badge = (film) => (FORMAT_LABEL[film.format] ? `<span class="cover-badge">${FORMAT_LABEL[film.format]}</span>` : '');

  /** Front cover of a title, generated from its colours and motif. */
  function coverHTML(film, director) {
    // IMDb / Rotten Tomatoes scores in the top-right corner (ratings.js), when the collector has them.
    const ratings = window.KinoRatings && film.imdbId && window.KinoFeatures?.on('ratings') !== false ?window.KinoRatings.coverChipHTML(film.imdbId) : '';
    if (film.poster) {
      return `<div class="cover cover--poster" style="--c:${film.color};--t:${film.ink}">
        <img src="${esc(film.poster)}" alt="" loading="lazy" decoding="async" draggable="false">
        ${ratings}${badge(film)}
      </div>`;
    }
    return `<div class="cover" style="--c:${film.color};--t:${film.ink}">
      <span class="cover-kicker">${KICKER[film.kind || 'film']} ${esc(surname(director))}</span>
      <span class="cover-title">${esc(film.title)}</span>
      <svg class="cover-art" viewBox="0 0 100 100" preserveAspectRatio="xMidYMax meet" aria-hidden="true">${motif(film)}</svg>
      ${badge(film)}
    </div>`;
  }

  /** Spine of the box, as seen on a shelf. Sizes are relative to the spine's width (cqw). */
  function spineHTML(film, director) {
    const len = film.title.length;
    const size = len > 26 ? 22 : len > 21 ? 25 : len > 16 ? 29 : len > 12 ? 33 : 37;
    return `<div class="spine" style="--c:${film.color};--t:${film.ink}">
      ${film.poster
        ? `<img class="spine-art" src="${esc(film.poster)}" alt="" loading="lazy" decoding="async" draggable="false">`
        : `<svg class="spine-art" viewBox="18 18 64 64" aria-hidden="true">${motif(film)}</svg>`}
      <span class="spine-title" style="font-size:${size}cqw">${esc(film.title)}</span>
      <span class="spine-dir">${esc(surname(director))}</span>
      ${film.format ? `<span class="spine-badge">${FORMAT_SHORT[film.format]}</span>` : ''}
    </div>`;
  }

  window.KinoArt = { esc, motif, coverHTML, spineHTML, surname, FORMAT_LABEL };
})();
