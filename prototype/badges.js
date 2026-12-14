// Kino prototype: technical badges (4K UHD, Dolby Vision, Dolby Atmos, languages…) for any title.
// KinoBadges.of(f) gives the short labels; KinoBadges.html(f, { max }) the escaped markup.
(function () {
  'use strict';

  const { t } = window.KinoI18n;
  const DEFAULT_MAX = 5;
  const MAX_LANGS = 3;
  const UHD_MIN_WIDTH = 3200;
  const HD_MIN_WIDTH = 1200;

  const RANGES = {
    DOVI: 'Dolby Vision', DOVIWithHDR10: 'Dolby Vision', DOVIWithHLG: 'Dolby Vision', DOVIWithSDR: 'Dolby Vision',
    HDR10Plus: 'HDR10+', HDR10: 'HDR10', HLG: 'HLG',
  };
  // Language names (demo data, server display names) to short codes.
  const LANG_NAMES = {
    francais: 'fr', anglais: 'en', japonais: 'ja', suedois: 'sv', norvegien: 'no', portugais: 'pt',
    allemand: 'de', espagnol: 'es', italien: 'it', coreen: 'ko', chinois: 'zh', russe: 'ru',
    danois: 'da', finnois: 'fi', polonais: 'pl', neerlandais: 'nl', arabe: 'ar', turc: 'tr', grec: 'el',
  };
  const FULL_NAMES = {
    fr: t('français'), en: t('anglais'), ja: t('japonais'), sv: t('suédois'), no: t('norvégien'), pt: t('portugais'),
    de: t('allemand'), es: t('espagnol'), it: t('italien'), ko: t('coréen'), zh: t('chinois'), ru: t('russe'),
    da: t('danois'), fi: t('finnois'), pl: t('polonais'), nl: t('néerlandais'), ar: t('arabe'), tr: t('turc'), el: t('grec'),
  };

  const plain = (text) => String(text || '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
  const unique = (list) => [...new Set(list.filter(Boolean))];
  const badge = (kind, label, title) => ({ kind, label, title: title || label });

  function codeOf(lang) {
    const raw = String(lang || '').trim();
    if (!raw) return '';
    if (/^[a-z]{2,3}$/i.test(raw)) return raw.toLowerCase();
    return LANG_NAMES[plain(raw)] || '';
  }

  /** « Audio FR · EN » / « Sous-titres FR · EN +2 », with the full names in the tooltip. */
  function langBadge(kind, prefix, longPrefix, codes) {
    const list = unique(codes.map(codeOf));
    if (!list.length) return null;
    const shown = list.slice(0, MAX_LANGS).map((c) => c.toUpperCase()).join(' · ');
    const more = list.length > MAX_LANGS ? ` +${list.length - MAX_LANGS}` : '';
    const names = list.map((c) => FULL_NAMES[c] || c.toUpperCase()).join(', ');
    return badge(kind, `${prefix} ${shown}${more}`, t('{prefix} : {names}', { prefix: longPrefix, names }));
  }

  /** The most immersive sound format among the audio tracks, or null. */
  function soundOf(tracks) {
    const text = (t) => plain(`${t.profile} ${t.title}`);
    if (tracks.some((t) => /atmos/.test(text(t)) && /truehd|eac3/.test(t.codec))) return badge('audio', 'Dolby Atmos');
    if (tracks.some((t) => /dts[:\- ]?x\b/.test(text(t)))) return badge('audio', 'DTS:X');
    if (tracks.some((t) => t.codec === 'dts' && /\bma\b|master audio/.test(text(t)))) return badge('audio', 'DTS-HD MA');
    if (tracks.some((t) => t.codec === 'truehd')) return badge('audio', 'Dolby TrueHD');
    const surround = tracks.map((t) => t.channels || 0).reduce((a, b) => Math.max(a, b), 0);
    if (surround >= 8) return badge('audio', t('Son 7.1'), t('Son multicanal 7.1'));
    if (surround >= 6) return badge('audio', t('Son 5.1'), t('Son multicanal 5.1'));
    return null;
  }

  function resolutionOf(width) {
    if (width >= UHD_MIN_WIDTH) return badge('video', '4K UHD', t('Image 4K Ultra HD'));
    if (width >= HD_MIN_WIDTH) return badge('video', 'HD 1080p', t('Image haute définition'));
    return width ? badge('video', 'SD', t('Image en définition standard')) : null;
  }

  function fromMedia(m) {
    const v = m.video;
    return [
      v ? resolutionOf(v.width) : null,
      v && RANGES[v.range] ? badge('hdr', RANGES[v.range]) : null,
      soundOf(m.audio || []),
      langBadge('lang', t('Audio'), t('Langues audio'), (m.audio || []).map((a) => a.language)),
      langBadge('lang', t('Sous-titres'), t('Sous-titres'), m.subs || []),
    ];
  }

  /** Demo titles: derived from the format and the techInfo() strings. */
  function fromDemo(f) {
    const tech = window.KinoStore.techInfo(f);
    const edition = plain(tech.edition);
    const audio = plain(tech.audio);
    const res = { '4K': UHD_MIN_WIDTH, BD: HD_MIN_WIDTH, DVD: 720 }[f.format] || 0;
    const hdr = /dolby vision/.test(edition) ? 'Dolby Vision' : /hdr10\+/.test(edition) ? 'HDR10+' : /hdr10/.test(edition) ? 'HDR10' : '';
    const sound = /atmos/.test(audio) ? 'Dolby Atmos' : /dts:x/.test(audio) ? 'DTS:X' : /dts-hd ma/.test(audio) ? 'DTS-HD MA' : '';
    const audioLang = tech.audio.split(/\s+/)[0];
    return [
      resolutionOf(res),
      hdr ? badge('hdr', hdr) : null,
      sound ? badge('audio', sound) : null,
      langBadge('lang', t('Audio'), t('Langues audio'), [audioLang]),
      langBadge('lang', t('Sous-titres'), t('Sous-titres'), String(tech.subs || '').split(/\s*,\s*/)),
    ];
  }

  /** Ordered badge objects {kind, label, title} for a title (no duplicates). */
  function list(f, { max = DEFAULT_MAX } = {}) {
    if (!f || f.owned === false) return [];
    const all = (f.media ? fromMedia(f.media) : fromDemo(f)).filter(Boolean);
    const seen = new Set();
    return all.filter((b) => !seen.has(b.label) && seen.add(b.label)).slice(0, max);
  }

  /** Short labels, e.g. ['4K UHD', 'Dolby Vision', 'Dolby Atmos', 'Audio FR · EN', 'Sous-titres FR']. */
  const of = (f, options) => list(f, options).map((b) => b.label);

  /** Escaped markup: <ul class="badges">…</ul>, or '' when there is nothing to show. */
  function html(f, options) {
    const { esc } = window.KinoArt;
    const items = list(f, options);
    if (!items.length) return '';
    const lis = items.map((b) => `<li class="badge badge-${esc(b.kind)}" title="${esc(b.title)}">${esc(b.label)}</li>`).join('');
    return `<ul class="badges" aria-label="${t('Caractéristiques techniques')}">${lis}</ul>`;
  }

  window.KinoBadges = { of, list, html };
})();
