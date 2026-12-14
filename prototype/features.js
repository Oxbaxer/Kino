// Kino: the features the owner of a Kino server switches on or off for everyone (admin « Fonctionnalités »,
// admin/features.js). Every page asks KinoFeatures.on('journal') before showing a feature.
// Where it lives: in the server's own branding settings (GET /Branding/Configuration, readable by every
// signed-in user; written by an administrator through POST /System/Configuration/branding), as a comment at the
// end of the custom CSS: /* kino-features:{"journal":false} */. A comment changes nothing to how anything
// looks, and no extra service is needed. A copy stays in this browser for the days without a connection.
// The pure part (FEATURES, defaults, clean, readFromCss, writeIntoCss) works without a page, for the tests.
// API: window.KinoFeatures = { FEATURES, OPTIONS, defaults, clean, readFromCss, writeIntoCss, on, option, all, load, use }.
(function (root) {
  'use strict';

  const { t } = root.KinoI18n;

  /** The features, in the order the admin page shows them. Each is on unless the owner switched it off. */
  const FEATURES = [
    { id: 'tonight', label: t('Ce soir'), hint: t('La page qui propose un film à regarder ce soir, selon l’humeur et le temps qu’on a.') },
    { id: 'sagas', label: t('Sagas'), hint: t('Les films regroupés par saga, dans l’ordre.') },
    { id: 'map', label: t('Carte des liens'), hint: t('La carte qui relie un film ou une personne au reste de la collection.') },
    { id: 'journal', label: t('Journal de visionnage'), hint: t('Chacun note les films qu’il a vus, avec ses statistiques de l’année.') },
    { id: 'requests', label: t('Souhaits et demandes'), hint: t('Chacun peut demander un film ou une série absente de la bibliothèque ; tu valides chaque demande.') },
    { id: 'ratings', label: t('Notes des critiques'), hint: t('Les notes (IMDb, Rotten Tomatoes…) sur les jaquettes et les fiches.') },
    { id: 'downloads', label: t('Téléchargements hors-ligne'), hint: t('Garder un film ou une série sur son téléphone ou son ordinateur, pour le regarder sans connexion. Le droit « Télécharger » de chaque utilisateur compte aussi.') },
    { id: 'together', label: t('Séance commune'), hint: t('Regarder le même film en même temps, chacun chez soi. Le droit « Séance commune » de chaque utilisateur compte aussi.') },
    { id: 'cast', label: t('Diffuser sur la télé'), hint: t('Envoyer le film sur une télé (Chromecast, Android TV, Apple TV).') },
    { id: 'screensaver', label: t('Écran de veille'), hint: t('Les images des films défilent quand personne ne touche à rien (sur les télés).') },
  ];

  /** Finer choices, shown under their feature; `feature: null` ones live on another admin page. */
  const OPTIONS = {
    // Admin « Lecture et conversion »: the most any player gets, at home and away (the server converts above it).
    playMaxQuality: {
      feature: null, label: t('Qualité maximale de lecture'), kind: 'select', value: 'original',
      choices: [['original', t('Originale (4K quand le film l’est)')], ['1080', t('1080p au plus')], ['720', t('720p au plus')]],
    },
    journalAuto: { feature: 'journal', label: t('Ajouter tout seul les films vus jusqu’au bout'), hint: t('Sinon, chacun ajoute ses films lui-même depuis la fiche.'), kind: 'toggle', value: true },
    downloadsMaxQuality: {
      feature: 'downloads', label: t('Qualité la plus haute permise'), hint: t('Une qualité plus basse prend moins de place et fait moins travailler le serveur.'),
      kind: 'select', value: 'high', choices: [['eco', t('Économique (720p)')], ['good', t('Bonne (1080p)')], ['high', t('Haute (1080p, plus fidèle)')]],
    },
  };

  const MARK = /\/\*\s*kino-features:(\{[^*]*\})\s*\*\/\n?/;
  const CACHE_KEY = 'kino-features';

  const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

  /** Everything on, the options at their usual value. */
  function defaults() {
    const out = {};
    FEATURES.forEach((f) => { out[f.id] = true; });
    Object.entries(OPTIONS).forEach(([id, o]) => { out[id] = o.value; });
    return out;
  }

  /** Known keys only, with values of the right kind; anything else falls back to the default. */
  function clean(raw) {
    const out = defaults();
    if (!isObject(raw)) return out;
    FEATURES.forEach((f) => { if (typeof raw[f.id] === 'boolean') out[f.id] = raw[f.id]; });
    Object.entries(OPTIONS).forEach(([id, o]) => {
      if (o.kind === 'toggle' && typeof raw[id] === 'boolean') out[id] = raw[id];
      if (o.kind === 'select' && o.choices.some(([v]) => v === raw[id])) out[id] = raw[id];
    });
    return out;
  }

  /** The settings written in the server's custom CSS, or the defaults. */
  function readFromCss(css) {
    const found = String(css || '').match(MARK);
    if (!found) return defaults();
    try { return clean(JSON.parse(found[1])); } catch { return defaults(); }
  }

  /** The custom CSS with these settings in it (replacing the previous ones); the owner's own CSS is kept. */
  function writeIntoCss(css, settings) {
    const line = `/* kino-features:${JSON.stringify(clean(settings))} */\n`;
    const text = String(css || '');
    if (MARK.test(text)) return text.replace(MARK, line);
    return `${text}${text && !text.endsWith('\n') ? '\n' : ''}${line}`;
  }

  // ---------- Browser part ----------

  let current = defaults();

  /** The user's own right, set in the admin's « Utilisateurs » (jellyfin.js rights()), for the features that have one. */
  const USER_RIGHT = { downloads: 'canDownload', together: 'canWatchTogether' };

  /** Can this user use this feature here? Switched on on the server, and allowed to them. */
  function on(id) {
    if (current[id] === false) return false;
    const right = USER_RIGHT[id];
    return !right || root.KinoServer?.current?.()?.[right] !== false;
  }
  const option = (id) => current[id];
  const all = () => ({ ...current });

  const cacheOwner = () => root.KinoServer?.current()?.url || '';

  function readCache() {
    try {
      const all = JSON.parse(localStorage.getItem(CACHE_KEY) || '{}');
      return isObject(all) && isObject(all[cacheOwner()]) ? clean(all[cacheOwner()]) : null;
    } catch { return null; }
  }

  function writeCache(settings) {
    try {
      const all = JSON.parse(localStorage.getItem(CACHE_KEY) || '{}');
      localStorage.setItem(CACHE_KEY, JSON.stringify({ ...(isObject(all) ? all : {}), [cacheOwner()]: settings }));
    } catch { /* private browsing: the copy is only for the offline days */ }
  }

  /** Takes these settings at once (the admin page, after saving). */
  function use(settings) {
    current = clean(settings);
    writeCache(current);
  }

  /** Reads the server's settings (or the copy kept here when the server does not answer). Never throws. */
  async function load() {
    try {
      const branding = await root.KinoServer.api('/Branding/Configuration');
      use(readFromCss(branding?.CustomCss));
    } catch {
      current = readCache() || defaults();
    }
    return all();
  }

  root.KinoFeatures = { FEATURES, OPTIONS, defaults, clean, readFromCss, writeIntoCss, on, option, all, load, use };
})(typeof window !== 'undefined' ? window : globalThis);
