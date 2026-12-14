// Kino prototype: the versions of one film (« 4K » and « 1080p », « Director's Cut »…), filed side by side as the
// server expects: « Titre (Année) - 4K.mkv », « Titre (Année) - Director's Cut.mkv » in the film's folder. The film
// page lets you pick the one to play; the choice is kept on this device and every playback (web, Android / TV app,
// Cast, offline download) asks the server for that version (playback.js getPlaybackInfo).
// API: window.KinoVersions = { toVersions(item), editionLabel(name), chosen(itemId), choose(itemId, sourceId),
//   current(itemId, versions), mountFilm(film) }.
(function () {
  'use strict';

  const { t } = window.KinoI18n;

  const STORE_KEY = 'kino.versions';
  const GB = 1e9;

  /** Usual edition names, said in French. The owner's own words (« Version restaurée ») are kept as they are. */
  const EDITIONS = [
    [/^director'?s?\s*cut$|^dc$|^version du r[ée]alisateur$/i, t('Version du réalisateur')],
    [/^extended(\s+(cut|edition|version))?$|^version longue$/i, t('Version longue')],
    [/^theatrical(\s+(cut|edition|version))?$|^version cin[ée]ma$/i, t('Version cinéma')],
    [/^(unrated|uncut)(\s+(cut|edition|version))?$|^version int[ée]grale$/i, t('Version intégrale')],
    [/^final\s*cut$/i, 'Final Cut'],
    [/^imax(\s+edition)?$/i, 'IMAX'],
    [/^(remaster(ed)?|version remast[ée]ris[ée]e)$/i, t('Version remastérisée')],
    [/^special\s+edition$|^[ée]dition sp[ée]ciale$/i, t('Édition spéciale')],
    [/^ultimate(\s+(cut|edition))?$/i, t('Édition ultime')],
  ];
  /** Words that only describe the file (picture, source): the details line says them better. */
  const TECH_WORDS = /^(4k|uhd|2160p|1080p|1080i|720p|576p|480p|hd|sd|fhd|blu-?ray|bd|bdrip|remux|web|web-?dl|webrip|hdr|hdr10\+?|dv|dovi|dolby|vision|sdr|hevc|x26[45]|h\.?26[45]|av1|10bit|full)$/i;

  function editionLabel(name) {
    const text = String(name || '').replace(/[._]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (!text) return '';
    const known = EDITIONS.find(([re]) => re.test(text));
    if (known) return known[1];
    return text.split(/\s+/).filter((w) => w && w !== '-').every((w) => TECH_WORDS.test(w)) ? '' : text;
  }

  const pictureOf = (v) => (!v ? '' : v.Width >= 3000 ? '4K' : v.Width >= 1800 ? 'HD 1080p' : v.Width >= 1200 ? '720p' : 'SD');
  const RANGES = { DOVI: 'Dolby Vision', DOVIWithHDR10: 'Dolby Vision', DOVIWithHLG: 'Dolby Vision', DOVIWithSDR: 'Dolby Vision', HDR10: 'HDR10', HDR10Plus: 'HDR10+', HLG: 'HLG' };
  const CODECS = { truehd: 'Dolby TrueHD', eac3: 'Dolby Digital+', ac3: 'Dolby Digital', dts: 'DTS', aac: 'AAC', flac: 'FLAC', opus: 'Opus', mp3: 'MP3', pcm_s16le: 'PCM', pcm_s24le: 'PCM' };
  const CHANNELS = { 1: t('mono'), 2: t('stéréo'), 6: '5.1', 8: '7.1' };

  function soundOf(a) {
    if (!a) return '';
    const profile = String(a.Profile || '');
    if (/atmos/i.test(profile)) return 'Dolby Atmos';
    if (/dts:x/i.test(profile)) return 'DTS:X';
    const codec = /dts-hd ma/i.test(profile) ? 'DTS-HD MA' : /dts-hd/i.test(profile) ? 'DTS-HD' : CODECS[a.Codec] || String(a.Codec || '').toUpperCase();
    return [codec, CHANNELS[a.Channels] || (a.Channels ? t('{count} canaux', { count: a.Channels }) : '')].filter(Boolean).join(' ');
  }

  /** The name the server gives a version, without the film's own title in front (« Dune - 4K » → « 4K »). */
  function ownName(sourceName, title) {
    let name = String(sourceName || '').trim();
    const t = String(title || '').trim();
    if (t && name.toLowerCase().startsWith(t.toLowerCase())) name = name.slice(t.length);
    // The year after the title, « (2021) » or « 2021 », but not a picture size such as « 1080p ».
    return name.replace(/^\s*\(?\d{4}\)?(?=[\s\-_.]|$)/, '').replace(/^[\s\-_.]+/, '').trim();
  }

  /**
   * The versions of a film, as the film page shows them: [{ id, label, details }], or [] when there is only one
   * file (no choice to make). `item` is the server's item with its MediaSources. Pure, tested.
   */
  function toVersions(item) {
    const sources = Array.isArray(item?.MediaSources) ? item.MediaSources : [];
    if (sources.length < 2) return [];
    const list = sources.map((s) => {
      const streams = s.MediaStreams || [];
      const v = streams.find((x) => x.Type === 'Video');
      const audios = streams.filter((x) => x.Type === 'Audio');
      const a = audios.find((x) => x.IsDefault) || audios[0];
      const picture = pictureOf(v);
      const details = [picture, RANGES[v?.VideoRangeType] || '', soundOf(a), s.Size >= GB ? t('{size} Go', { size: Math.round(s.Size / GB) }) : '']
        .filter(Boolean).join(' · ');
      const label = editionLabel(ownName(s.Name, item.Name)) || picture || t('Version');
      return { id: String(s.Id), label, details };
    });
    // Two versions with the same name (two 1080p files…): numbered, so they can be told apart.
    const seen = new Map();
    return list.map((v) => {
      const n = (seen.get(v.label) || 0) + 1;
      seen.set(v.label, n);
      const twins = list.filter((x) => x.label === v.label).length;
      return twins > 1 ? { ...v, label: `${v.label} (${n})` } : v;
    });
  }

  // ---------- The choice, kept on this device ----------

  function readStore() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORE_KEY) || '{}');
      return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    } catch { return {}; }
  }
  function writeStore(map) {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(map)); } catch { /* private mode: not remembered */ }
  }

  /** The version chosen for this film on this device ('' for the server's own default). */
  const chosen = (itemId) => {
    const id = readStore()[itemId];
    return typeof id === 'string' ? id : '';
  };

  function choose(itemId, sourceId) {
    const { [itemId]: _old, ...rest } = readStore();
    writeStore(sourceId ? { ...rest, [itemId]: String(sourceId) } : rest);
  }

  /** The version to show as chosen among `versions`: the remembered one if it still exists, else the first. */
  function current(itemId, versions) {
    const id = chosen(itemId);
    if (id && versions.some((v) => v.id === id)) return id;
    if (id) choose(itemId, '');
    return versions[0]?.id || '';
  }

  // ---------- Film page ----------

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function pickerHTML(versions, selected) {
    return `<p class="versions-title" id="versions-title">${t('Version')}</p>
      <div class="versions" role="group" aria-labelledby="versions-title">
        ${versions.map((v) => `<button class="version" type="button" data-version="${esc(v.id)}" aria-pressed="${v.id === selected}">
          <span class="version-label">${esc(v.label)}</span>${v.details ? `<span class="version-details">${esc(v.details)}</span>` : ''}
        </button>`).join('')}
      </div>`;
  }

  /** Shows the versions of a server film under its play buttons, when it has more than one. */
  async function mountFilm(film) {
    const slot = document.getElementById('film-versions');
    const session = window.KinoServer?.current?.();
    if (!slot || !session) return;
    const hash = location.hash;
    let item;
    try {
      item = await window.KinoServer.api(`/Items/${encodeURIComponent(film.id)}?userId=${encodeURIComponent(session.userId)}&Fields=MediaSources`);
    } catch { return; /* no choice shown: the server's default version plays */ }
    const versions = toVersions(item);
    if (location.hash !== hash || !document.contains(slot) || !versions.length) return;
    slot.innerHTML = pickerHTML(versions, current(film.id, versions));
    slot.hidden = false;
    slot.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-version]');
      if (!btn) return;
      choose(film.id, btn.dataset.version);
      slot.querySelectorAll('[data-version]').forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
    });
    // Arrows move between versions like everywhere else (spatial-nav.js); Enter / OK picks one.
  }

  window.KinoVersions = { toVersions, editionLabel, chosen, choose, current, mountFilm };
})();
