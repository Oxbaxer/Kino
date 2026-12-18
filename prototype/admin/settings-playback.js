// Kino admin: server settings, part 2. Section "playback" (hardware acceleration, HDR, transcoding).
// Uses window.KinoAdminSettings from settings.js (load settings.js first).
(function () {
  'use strict';

  const { t, n } = window.KinoI18n;
  const PATH = '/System/Configuration/encoding';
  const kit = () => window.KinoAdminSettings;

  const ACCELERATIONS = [
    { value: 'none', label: t('Aucune (processeur seul)') },
    { value: 'nvenc', label: 'NVIDIA NVENC' },
    { value: 'qsv', label: 'Intel Quick Sync (QSV)' },
    { value: 'vaapi', label: t('VA-API (Intel ou AMD sous Linux)') },
    { value: 'amf', label: 'AMD AMF' },
    { value: 'videotoolbox', label: 'Apple VideoToolbox' },
    { value: 'rkmpp', label: 'Rockchip RKMPP' },
  ];

  const CODECS = [
    { value: 'h264', label: 'H.264 (AVC)', hint: t('Le format le plus courant : Blu-ray, fichiers web, la plupart des films.') },
    { value: 'hevc', label: 'HEVC (H.265)', hint: t('Les films 4K et les UHD Blu-ray.') },
    { value: 'mpeg2video', label: 'MPEG-2', hint: t('Les DVD et les vieux enregistrements télé.') },
    { value: 'vc1', label: 'VC-1', hint: t('Certains Blu-ray des débuts.') },
    { value: 'mpeg4', label: 'MPEG-4 (DivX, Xvid)', hint: t('Les anciens fichiers des années 2000.') },
    { value: 'vp8', label: 'VP8', hint: t('Vidéos web plus anciennes.') },
    { value: 'vp9', label: 'VP9', hint: t('Vidéos web (YouTube, bandes-annonces).') },
    { value: 'av1', label: 'AV1', hint: t('Format récent et très compact ; seulement sur les cartes récentes.') },
  ];

  const TONEMAP_ALGORITHMS = [
    { value: 'bt2390', label: t('BT.2390 (recommandé)') },
    { value: 'hable', label: t('Hable (contraste façon cinéma)') },
    { value: 'mobius', label: t('Möbius (couleurs fidèles)') },
    { value: 'reinhard', label: t('Reinhard (rendu doux)') },
    { value: 'clip', label: t('Clip (coupe les hautes lumières)') },
    { value: 'linear', label: t('Linéaire') },
    { value: 'gamma', label: 'Gamma' },
    { value: 'none', label: t('Aucun') },
  ];

  const THREADS = [
    { value: '-1', label: t('Automatique (recommandé)') },
    { value: '0', label: t('Maximum') },
    ...[1, 2, 4, 6, 8, 12, 16].map((count) => ({ value: String(count), label: n(count, '{n} cœur', '{n} cœurs') })),
  ];

  function withCurrent(options, value, label) {
    const v = String(value ?? '');
    if (!v || options.some((o) => o.value === v)) return options;
    return [...options, { value: v, label: label || v }];
  }

  function accelerationCard(ui, enc) {
    const options = withCurrent(ACCELERATIONS, enc.HardwareAccelerationType, 'Video4Linux (V4L2)');
    return ui.card({
      title: t('Carte graphique'),
      intro: t('Quand un appareil ne sait pas lire un film tel quel, le serveur le convertit à la volée. Avec une carte NVIDIA dans Docker, choisis NVIDIA NVENC.'),
      body: ui.select({ id: 'hwAccel', label: t('Accélération matérielle'), hint: t('Laisse ta carte graphique convertir les films : beaucoup plus rapide, et le processeur reste libre.'), value: enc.HardwareAccelerationType || 'none', options })
        + ui.toggle({ id: 'hwEncoding', label: t('Encoder aussi avec la carte'), hint: t('La carte fabrique la vidéo convertie, pas seulement la lecture du fichier d’origine.'), checked: !!enc.EnableHardwareEncoding }),
    });
  }

  function decodingCard(ui, enc) {
    const enabled = new Set(enc.HardwareDecodingCodecs || []);
    const codecs = CODECS.map((c) => ui.toggle({ id: `codec-${c.value}`, label: c.label, hint: c.hint, checked: enabled.has(c.value) })).join('');
    const tenBit = ui.toggle({ id: 'dec10Hevc', label: t('HEVC 10 bits'), hint: t('Indispensable pour la 4K HDR. Laisse activé si ta carte a moins de 8 ans.'), checked: !!enc.EnableDecodingColorDepth10Hevc })
      + ui.toggle({ id: 'dec10Vp9', label: t('VP9 10 bits'), hint: t('Vidéos web en HDR.'), checked: !!enc.EnableDecodingColorDepth10Vp9 });
    const rext = ui.toggle({ id: 'dec10HevcRext', label: t('HEVC RExt 10 bits'), hint: t('Variante rare (caméras pro). Seulement sur les cartes très récentes.'), checked: !!enc.EnableDecodingColorDepth10HevcRext })
      + ui.toggle({ id: 'dec12HevcRext', label: t('HEVC RExt 12 bits'), hint: t('Variante encore plus rare. Laisse désactivé en cas de doute.'), checked: !!enc.EnableDecodingColorDepth12HevcRext });
    return `<div data-needs-hw>${ui.card({
      title: t('Formats lus par la carte'),
      intro: t('Coche les formats que ta carte sait décoder. Si un film refuse de se lancer, décoche son format.'),
      body: codecs + tenBit + kit().advanced(rext),
    })}</div>`;
  }

  function encodingCard(ui, enc) {
    return `<div data-needs-hw>${ui.card({
      title: t('Formats produits'),
      intro: t('Le format des films convertis envoyés aux appareils.'),
      body: ui.toggle({ id: 'allowHevc', label: t('Autoriser la conversion en HEVC'), hint: t('Fichiers plus légers à qualité égale, mais certains appareils anciens ne savent pas les lire.'), checked: !!enc.AllowHevcEncoding })
        + ui.toggle({ id: 'allowAv1', label: t('Autoriser la conversion en AV1'), hint: t('Encore plus léger ; demande une carte très récente (NVIDIA RTX 40 ou plus).'), checked: !!enc.AllowAv1Encoding }),
    })}</div>`;
  }

  function hdrCard(ui, enc) {
    const algo = ui.select({ id: 'tonemapAlgorithm', label: t('Méthode de conversion'), hint: t('La recette utilisée pour ramener la lumière du HDR à un écran normal.'), value: enc.TonemappingAlgorithm || 'bt2390', options: withCurrent(TONEMAP_ALGORITHMS, enc.TonemappingAlgorithm) });
    return ui.card({
      title: t('HDR et Dolby Vision'),
      intro: t('Pour les films 4K HDR lus sur un écran qui ne gère pas le HDR.'),
      body: ui.toggle({ id: 'tonemap', label: t('Adapter le HDR aux écrans classiques'), hint: t('Évite une image terne et délavée quand un film HDR est converti pour un écran non HDR.'), checked: !!enc.EnableTonemapping })
        + kit().advanced(algo),
    });
  }

  function transcodingCard(ui, enc, info) {
    const temp = kit().readOnly(ui, [{ label: t('Dossier de conversion'), value: enc.TranscodingTempPath || info?.TranscodingTempPath, hint: t('Où sont écrits les morceaux de film en cours de conversion. Se change dans la configuration Docker.') }]);
    return ui.card({
      title: t('Conversion'),
      intro: t('Comment le serveur gère ses efforts pendant une lecture.'),
      body: ui.toggle({ id: 'throttle', label: t('Ne pas convertir trop d’avance'), hint: t('Le serveur fait une pause quand il a assez d’avance sur la lecture : moins de bruit, moins d’énergie.'), checked: !!enc.EnableThrottling })
        + ui.toggle({ id: 'segmentDeletion', label: t('Effacer les morceaux déjà vus'), hint: t('Libère de la place sur le disque au fil de la lecture.'), checked: !!enc.EnableSegmentDeletion })
        + ui.select({ id: 'threads', label: t('Puissance du processeur pour la conversion'), hint: t('Combien de cœurs le serveur peut utiliser. Automatique convient presque toujours.'), value: String(enc.EncodingThreadCount ?? -1), options: withCurrent(THREADS, enc.EncodingThreadCount) })
        + kit().advanced(temp),
    });
  }

  /** The most any player gets (features.js option playMaxQuality), at home and away. */
  function maxQualityCard(ui) {
    const F = window.KinoFeatures;
    const o = F.OPTIONS.playMaxQuality;
    return ui.card({
      title: t('Qualité maximale de lecture'),
      intro: t('L’image la plus fine que reçoit chaque lecteur (navigateur, téléphone, télé), chez toi comme à l’extérieur. Au-dessus, le serveur réduit l’image pendant la lecture.'),
      body: ui.select({
        id: 'playMaxQuality', label: o.label, value: F.option('playMaxQuality'),
        options: o.choices.map(([value, label]) => ({ value, label })),
        hint: t('1080p soulage la carte graphique et la connexion, et suffit sur un écran qui n’est pas 4K. Le débit hors de la maison se règle dans Général.'),
      }),
    });
  }

  async function loadPlayback(api) {
    const [enc, info] = await Promise.all([api(PATH), api('/System/Info').catch(() => null), window.KinoFeatures.load()]);
    return { enc, info };
  }

  function playbackBody(ui, { enc, info }) {
    return maxQualityCard(ui) + accelerationCard(ui, enc) + decodingCard(ui, enc) + encodingCard(ui, enc)
      + hdrCard(ui, enc) + transcodingCard(ui, enc, info);
  }

  /** Saves the maximum quality with Kino's other settings (the server's branding, features.js). */
  async function saveMaxQuality(api, values) {
    const F = window.KinoFeatures;
    if (values.playMaxQuality === F.option('playMaxQuality')) return;
    const branding = (await api('/Branding/Configuration')) || {};
    const settings = F.clean({ ...F.all(), playMaxQuality: values.playMaxQuality });
    await api('/System/Configuration/branding', { method: 'POST', body: { ...branding, CustomCss: F.writeIntoCss(branding.CustomCss, settings) } });
    F.use(settings);
  }

  // Codecs this form does not know about are kept as they are.
  function mergeCodecs(current, values) {
    const known = new Set(CODECS.map((c) => c.value));
    const others = (current || []).filter((c) => !known.has(c));
    return [...others, ...CODECS.filter((c) => values[`codec-${c.value}`]).map((c) => c.value)];
  }

  function applyPlayback(fresh, values) {
    const threads = Number(values.threads);
    return {
      ...fresh,
      HardwareAccelerationType: values.hwAccel || 'none',
      EnableHardwareEncoding: !!values.hwEncoding,
      HardwareDecodingCodecs: mergeCodecs(fresh.HardwareDecodingCodecs, values),
      EnableDecodingColorDepth10Hevc: !!values.dec10Hevc,
      EnableDecodingColorDepth10Vp9: !!values.dec10Vp9,
      EnableDecodingColorDepth10HevcRext: !!values.dec10HevcRext,
      EnableDecodingColorDepth12HevcRext: !!values.dec12HevcRext,
      AllowHevcEncoding: !!values.allowHevc,
      AllowAv1Encoding: !!values.allowAv1,
      EnableTonemapping: !!values.tonemap,
      TonemappingAlgorithm: values.tonemapAlgorithm || fresh.TonemappingAlgorithm,
      EnableThrottling: !!values.throttle,
      EnableSegmentDeletion: !!values.segmentDeletion,
      EncodingThreadCount: Number.isInteger(threads) ? threads : fresh.EncodingThreadCount,
    };
  }

  // Hardware-only cards are hidden while "Aucune" is selected.
  function syncHardwareCards(form) {
    const select = form.querySelector('#hwAccel');
    if (!select) return;
    const update = () => form.querySelectorAll('[data-needs-hw]').forEach((el) => { el.hidden = select.value === 'none'; });
    select.addEventListener('change', update);
    update();
    return update;
  }

  window.KinoAdmin.register({
    id: 'playback',
    group: 'Lecture',
    label: t('Lecture et conversion'),
    order: 0,
    icon: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="M10 9l5 3-5 3z"/></svg>',
    render: (view, ctx) => kit().mountConfigForm(view, ctx, {
      path: PATH,
      title: t('Lecture et conversion'),
      intro: t('Comment le serveur adapte tes films aux appareils qui ne peuvent pas les lire tels quels.'),
      load: loadPlayback,
      body: playbackBody,
      apply: applyPlayback,
      alsoSave: saveMaxQuality,
      enhance: syncHardwareCards,
    }),
  });
})();
