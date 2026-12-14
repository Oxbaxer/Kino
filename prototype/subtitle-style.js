/*
 * Kino — subtitle appearance (per browser).
 *
 * Saves the viewer's choice in localStorage ('kino-subtitles'), turns it into CSS custom
 * properties on <html> (read by .player-cue / .player-subs / ::cue in player.css) and adds
 * a "Sous-titres" section with a live preview to Réglages through window.KinoSettingsExtras.
 *
 * API: window.KinoSubtitleStyle = { get(), set(patch), reset() }.
 */
(function () {
  'use strict';

  const { t } = window.KinoI18n;

  const KEY = 'kino-subtitles';
  const FONT_SHEET = 'https://fonts.googleapis.com/css2?family=Atkinson+Hyperlegible:wght@400;700&family=Lexend:wght@400;500;600&display=swap';
  const FONT_LINK_ID = 'kino-sub-fonts';

  const COLORS = { white: '#fff', yellow: '#ffd84a' };
  const EDGES = {
    outline: '2px 0 0 #000, -2px 0 0 #000, 0 2px 0 #000, 0 -2px 0 #000, 0 2px 6px rgb(0 0 0 / .8), 0 4px 18px rgb(0 0 0 / .5)',
    shadow: '0 2px 4px rgb(0 0 0 / .9), 0 3px 12px rgb(0 0 0 / .75), 0 0 24px rgb(0 0 0 / .45)',
  };
  const BGS = { none: 'transparent', light: 'rgb(0 0 0 / .45)', strong: 'rgb(0 0 0 / .8)' };
  const SIZES = { s: 0.8, m: 1, l: 1.25, xl: 1.5 };
  const FONTS = {
    standard: { family: 'var(--font-ui)', weight: 500, remote: false },
    atkinson: { family: "'Atkinson Hyperlegible', var(--font-ui)", weight: 700, remote: true },
    lexend: { family: "'Lexend', var(--font-ui)", weight: 500, remote: true },
    serif: { family: "'Newsreader', Georgia, serif", weight: 600, remote: false },
  };
  const LIFTS = { bottom: 0, raised: 1, high: 2 };

  const PRESETS = [
    { id: 'classic', label: t('Classique'), look: { color: 'white', edge: 'outline', bg: 'none' } },
    { id: 'shadow', label: t('Ombre'), look: { color: 'white', edge: 'shadow', bg: 'none' } },
    { id: 'band', label: t('Bandeau'), look: { color: 'white', edge: 'shadow', bg: 'strong' } },
    { id: 'yellow', label: t('Jaune'), look: { color: 'yellow', edge: 'outline', bg: 'none' } },
  ];
  const DEFAULTS = Object.freeze({ color: 'white', edge: 'outline', bg: 'none', size: 'm', font: 'standard', position: 'bottom' });
  const ALLOWED = { color: COLORS, edge: EDGES, bg: BGS, size: SIZES, font: FONTS, position: LIFTS };

  /** Keeps only known keys with known values; anything else falls back to the default. */
  function sanitize(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    return Object.keys(DEFAULTS).reduce((acc, k) => {
      const v = src[k];
      const ok = typeof v === 'string' && Object.prototype.hasOwnProperty.call(ALLOWED[k], v);
      return { ...acc, [k]: ok ? v : DEFAULTS[k] };
    }, {});
  }

  function load() {
    try { return sanitize(JSON.parse(localStorage.getItem(KEY) || '{}')); } catch { return { ...DEFAULTS }; }
  }
  function save(value) {
    try { localStorage.setItem(KEY, JSON.stringify(value)); } catch { /* storage full or blocked: keep it for this visit */ }
  }

  let current = load();

  function ensureFonts(fontId) {
    if (!FONTS[fontId].remote || document.getElementById(FONT_LINK_ID)) return;
    const link = document.createElement('link');
    link.id = FONT_LINK_ID;
    link.rel = 'stylesheet';
    link.href = FONT_SHEET;
    document.head.appendChild(link);
  }

  /** Writes the CSS custom properties read by player.css. */
  function apply(value) {
    const font = FONTS[value.font];
    const vars = {
      '--sub-scale': String(SIZES[value.size]),
      '--sub-color': COLORS[value.color],
      '--sub-font': font.family,
      '--sub-weight': String(font.weight),
      '--sub-shadow': EDGES[value.edge],
      '--sub-bg': BGS[value.bg],
      '--sub-pad': value.bg === 'none' ? '0' : '.06em .4em',
      '--sub-lift': String(LIFTS[value.position]),
    };
    const root = document.documentElement.style;
    Object.entries(vars).forEach(([name, v]) => root.setProperty(name, v));
    ensureFonts(value.font);
  }

  function commit(next) {
    current = sanitize(next);
    save(current);
    apply(current);
    return { ...current };
  }

  const api = {
    get: () => ({ ...current }),
    set: (patch) => commit({ ...current, ...(patch || {}) }),
    reset: () => commit({ ...DEFAULTS }),
  };
  window.KinoSubtitleStyle = api;
  apply(current);

  // ---------- Réglages section ----------

  const esc = (s) => (window.KinoArt && window.KinoArt.esc ? window.KinoArt.esc(s) : String(s));

  const GROUPS = [
    { id: 'preset', label: t('Style'), hint: t('Le bandeau reste lisible même sur une image très claire.'),
      options: PRESETS.map((p) => ({ value: p.id, label: p.label })) },
    { id: 'size', label: t('Taille'), hint: '',
      options: [['s', t('Petite')], ['m', t('Normale')], ['l', t('Grande')], ['xl', t('Très grande')]].map(([value, label]) => ({ value, label })) },
    { id: 'font', label: t('Police'), hint: t('Atkinson et Lexend aident quand les lettres se mélangent.'),
      options: [['standard', t('Standard')], ['atkinson', 'Atkinson Hyperlegible'], ['lexend', 'Lexend'], ['serif', 'Serif']].map(([value, label]) => ({ value, label })) },
    { id: 'bg', label: t('Fond derrière le texte'), hint: '',
      options: [['none', t('Aucun')], ['light', t('Léger')], ['strong', t('Fort')]].map(([value, label]) => ({ value, label })) },
    { id: 'position', label: t('Position'), hint: t('Plus haut si ta télé coupe le bas de l’image ou si le film a déjà du texte incrusté.'),
      options: [['bottom', t('En bas')], ['raised', t('Plus haut')], ['high', t('Très haut')]].map(([value, label]) => ({ value, label })) },
  ];

  function presetOf(value) {
    const hit = PRESETS.find((p) => Object.entries(p.look).every(([k, v]) => value[k] === v));
    return hit ? hit.id : '';
  }
  function selectedIn(groupId, value) {
    return groupId === 'preset' ? presetOf(value) : value[groupId];
  }

  function groupHtml(group, value) {
    const sel = selectedIn(group.id, value);
    const tabbable = group.options.some((o) => o.value === sel) ? sel : group.options[0].value;
    const radios = group.options.map((o) => `<button class="chip" type="button" role="radio"
        aria-checked="${o.value === sel}" tabindex="${o.value === tabbable ? 0 : -1}"
        data-sub-group="${esc(group.id)}" data-sub-value="${esc(o.value)}">${esc(o.label)}</button>`).join('');
    const labelId = `sub-g-${esc(group.id)}`;
    return `<div class="subset-row">
        <span class="subset-label" id="${labelId}">${esc(group.label)}</span>
        <div class="chips subset-chips" role="radiogroup" aria-labelledby="${labelId}">${radios}</div>
        ${group.hint ? `<p class="small subset-hint">${esc(group.hint)}</p>` : ''}
      </div>`;
  }

  function sectionHtml(value) {
    return `<section class="section subset" aria-labelledby="subs-set">
        <div class="section-head"><h2 id="subs-set">${t('Sous-titres')}</h2></div>
        <p class="muted">${t('Choisis l’aspect et la position des sous-titres dans le lecteur de Kino (web, téléphone et TV).')}</p>
        <div class="subset-layout">
          <div class="subset-preview" aria-hidden="true">
            <div class="subset-preview-subs">
              <p class="player-cue">${t('Voilà à quoi ressembleront')}</p>
              <p class="player-cue">${t('tes sous-titres.')}</p>
            </div>
          </div>
          <div class="subset-controls">
            ${GROUPS.map((g) => groupHtml(g, value)).join('')}
            <button class="btn subset-reset" type="button" data-sub-reset>${t('Réinitialiser')}</button>
          </div>
        </div>
      </section>`;
  }

  /** Repaints the radio states (aria-checked + roving tabindex) after a change. */
  function syncRadios(root, value) {
    GROUPS.forEach((g) => {
      const sel = selectedIn(g.id, value);
      const buttons = [...root.querySelectorAll(`[data-sub-group="${g.id}"]`)];
      const tabbable = buttons.some((b) => b.dataset.subValue === sel) ? sel : buttons[0]?.dataset.subValue;
      buttons.forEach((b) => {
        b.setAttribute('aria-checked', String(b.dataset.subValue === sel));
        b.tabIndex = b.dataset.subValue === tabbable ? 0 : -1;
      });
    });
  }

  function choose(groupId, optionValue) {
    if (groupId === 'preset') {
      const preset = PRESETS.find((p) => p.id === optionValue);
      return preset ? api.set(preset.look) : api.get();
    }
    return api.set({ [groupId]: optionValue });
  }

  // Left / right only: up / down stay free so a TV remote can move between rows.
  const NEXT_KEYS = { ArrowRight: 1, ArrowLeft: -1 };

  /** Arrow keys move and select inside a radiogroup (WAI-ARIA radio pattern, TV-remote friendly). */
  function onKey(e, root) {
    const radio = e.target.closest('[data-sub-group]');
    if (!radio || !(e.key in NEXT_KEYS)) return;
    const group = [...root.querySelectorAll(`[data-sub-group="${radio.dataset.subGroup}"]`)];
    const target = group[(group.indexOf(radio) + NEXT_KEYS[e.key] + group.length) % group.length];
    e.preventDefault();
    e.stopPropagation();
    syncRadios(root, choose(target.dataset.subGroup, target.dataset.subValue));
    target.focus();
  }

  function mount(container) {
    container.insertAdjacentHTML('beforeend', sectionHtml(api.get()));
    const root = container.lastElementChild;
    root.addEventListener('click', (e) => {
      const radio = e.target.closest('[data-sub-group]');
      if (radio) { syncRadios(root, choose(radio.dataset.subGroup, radio.dataset.subValue)); return; }
      if (e.target.closest('[data-sub-reset]')) syncRadios(root, api.reset());
    });
    root.addEventListener('keydown', (e) => onKey(e, root));
  }

  window.KinoSettingsExtras = window.KinoSettingsExtras || [];
  window.KinoSettingsExtras.push({ id: 'subtitles', order: 30, mount });
})();
