// Kino admin: "Médiathèques" section. Lists libraries, adds one through a short guided form,
// edits name / folders / options. Contract: docs/design/admin-contract.md.
(function () {
  'use strict';

  const A = window.KinoAdmin;
  if (!A) return;
  const { t, n } = window.KinoI18n;
  const { locale, lang } = window.KinoI18n;
  const formatCount = (count) => count.toLocaleString(locale);

  const BASE = '#/admin/libraries';
  // Image fetchers that read the files themselves (kept when online fetching is turned off).
  const LOCAL_IMAGE_FETCHERS = ['Embedded Image Extractor', 'Image Extractor', 'Screen Grabber'];

  const TYPES = [
    { value: 'movies', label: t('Films'), hint: t('Un dossier de films, un fichier (ou un dossier) par film.'), count: 'Movie', unit: (c) => n(c, '{n} film', '{n} films', { n: formatCount(c) }) },
    { value: 'tvshows', label: t('Séries'), hint: t('Un dossier par série, avec ses saisons et épisodes.'), count: 'Series', unit: (c) => n(c, '{n} série', '{n} séries', { n: formatCount(c) }) },
    { value: 'music', label: t('Musique'), hint: t('Albums et morceaux, rangés par artiste.'), count: 'MusicAlbum', unit: (c) => n(c, '{n} album', '{n} albums', { n: formatCount(c) }) },
    { value: 'musicvideos', label: t('Clips musicaux'), hint: t('Des clips vidéo de musique.'), count: 'MusicVideo', unit: (c) => n(c, '{n} clip', '{n} clips', { n: formatCount(c) }) },
    { value: 'homevideos', label: t('Vidéos et photos perso'), hint: t('Tes propres vidéos et photos, sans recherche en ligne.'), count: 'Video,Photo', unit: (c) => n(c, '{n} élément', '{n} éléments', { n: formatCount(c) }) },
    { value: 'books', label: t('Livres'), hint: t('Livres numériques, BD et livres audio.'), count: 'Book,AudioBook', unit: (c) => n(c, '{n} livre', '{n} livres', { n: formatCount(c) }) },
    { value: 'mixed', label: t('Films et séries mélangés'), hint: t('Un dossier qui contient un peu de tout. À éviter si tu peux trier.'), count: 'Movie,Series,Video', unit: (c) => n(c, '{n} élément', '{n} éléments', { n: formatCount(c) }) },
  ];
  const BOXSETS = { value: 'boxsets', label: t('Collections'), count: 'BoxSet', unit: (c) => n(c, '{n} collection', '{n} collections', { n: formatCount(c) }) };

  const ITEM_TYPE_LABELS = {
    Movie: t('Films'), Series: t('Séries'), Season: t('Saisons'), Episode: t('Épisodes'), MusicAlbum: t('Albums'),
    MusicArtist: t('Artistes'), Audio: t('Morceaux'), MusicVideo: t('Clips'), Video: t('Vidéos'), Book: t('Livres'),
    AudioBook: t('Livres audio'), BoxSet: t('Collections'), Photo: t('Photos'), Trailer: t('Bandes-annonces'), Person: t('Personnes'),
  };

  const ICON = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="4" height="16" rx="1"/><rect x="9" y="4" width="4" height="16" rx="1"/><path d="M15.5 5.2l3.9-1 3 15.6-3.9 1z"/></svg>';

  const typeInfo = (value) => TYPES.find((ty) => ty.value === value)
    || (value === 'boxsets' ? BOXSETS : TYPES.find((ty) => ty.value === 'mixed'));
  const names = (list) => (list || []).map((o) => o.Name);
  const disabledNames = (list) => (list || []).filter((o) => !o.DefaultEnabled).map((o) => o.Name);
  const enabledNames = (list) => (list || []).filter((o) => o.DefaultEnabled).map((o) => o.Name);

  function formatDate(iso) {
    if (!iso) return t('Pas encore');
    const d = new Date(iso);
    if (Number.isNaN(d.getTime()) || d.getFullYear() < 2000) return t('Pas encore');
    return d.toLocaleString(locale, { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  }

  // Runs an async action with the clicked button disabled; errors become a toast.
  async function busy(btn, ui, fn) {
    if (btn) btn.disabled = true;
    try {
      await fn();
    } catch (err) {
      ui.toast((err && err.message) || t('Une erreur est survenue.'), 'bad');
    } finally {
      if (btn && btn.isConnected) btn.disabled = false;
    }
  }

  // ---------- List ----------

  function mountList(root, ctx) {
    root.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-adm-action]');
      if (btn && root.contains(btn)) onListAction(btn, root, ctx);
    });
    return loadList(root, ctx);
  }

  async function loadList(root, ctx) {
    const { ui } = ctx;
    root.innerHTML = ui.loading(t('Chargement des médiathèques…'));
    let libs;
    try {
      libs = (await ctx.api('/Library/VirtualFolders')) || [];
    } catch (err) {
      if (ctx.isCurrent()) root.innerHTML = ui.error(err);
      return;
    }
    if (!ctx.isCurrent()) return;
    const extras = await loadExtras(ctx, libs);
    if (ctx.isCurrent()) root.innerHTML = listHTML(ui, libs, extras);
  }

  // Item counts and last scan dates. A failure here only blanks the figure, never the page.
  async function loadExtras(ctx, libs) {
    const counts = await Promise.all(libs.map((lib) => countItems(ctx, lib).catch(() => null)));
    const ids = libs.map((l) => l.ItemId).filter(Boolean);
    const [items, tasks] = await Promise.all([
      ids.length ? ctx.api('/Items', { query: { Ids: ids.join(','), Fields: 'DateLastRefreshed', EnableImages: false } }).catch(() => null) : null,
      ctx.api('/ScheduledTasks', { query: { isHidden: false } }).catch(() => null),
    ]);
    const refreshed = {};
    ((items && items.Items) || []).forEach((it) => { refreshed[it.Id] = it.DateLastRefreshed; });
    const scanTask = (tasks || []).find((t) => t.Key === 'RefreshLibrary');
    const lastGlobal = scanTask && scanTask.LastExecutionResult && scanTask.LastExecutionResult.EndTimeUtc;
    return libs.map((lib, i) => ({ count: counts[i], scanned: refreshed[lib.ItemId] || lastGlobal || null }));
  }

  async function countItems(ctx, lib) {
    if (!lib.ItemId) return null;
    const res = await ctx.api('/Items', {
      query: {
        ParentId: lib.ItemId, Recursive: true, Limit: 0, EnableTotalRecordCount: true,
        IncludeItemTypes: typeInfo(lib.CollectionType).count,
      },
    });
    return res && typeof res.TotalRecordCount === 'number' ? res.TotalRecordCount : null;
  }

  function listHTML(ui, libs, extras) {
    const actions = ui.button({ label: t('Analyser toutes les médiathèques'), action: 'lib-scan-all', variant: 'ghost' })
      + ui.button({ label: t('Ajouter une médiathèque'), action: 'lib-add', variant: 'primary' });
    const header = ui.header({
      title: t('Médiathèques'),
      intro: t('Les dossiers du serveur où Kino va chercher tes films, séries et musiques.'),
      actions,
    });
    if (!libs.length) {
      return header + ui.empty({ title: t('Aucune médiathèque pour l’instant'), text: t('Ajoute ta première médiathèque : choisis un type, puis le dossier où sont rangés tes fichiers.') });
    }
    return header + `<div class="adm-lib-list">${libs.map((lib, i) => libraryCard(ui, lib, extras[i])).join('')}</div>`;
  }

  function libraryCard(ui, lib, extra) {
    const info = typeInfo(lib.CollectionType);
    const folders = (lib.Locations || []).length
      ? `<ul class="adm-lib-folders">${lib.Locations.map((p) => `<li><code>${ui.esc(p)}</code></li>`).join('')}</ul>`
      : `<span class="adm-muted">${t('Aucun dossier')}</span>`;
    const scanning = lib.RefreshStatus === 'Active'
      ? ui.badge(typeof lib.RefreshProgress === 'number' ? t('Analyse en cours : {pct} %', { pct: Math.round(lib.RefreshProgress) }) : t('Analyse en cours'), 'warn')
      : '';
    const body = `<dl class="adm-lib-facts">
        <dt>${t('Type')}</dt><dd>${ui.esc(info.label)} ${scanning}</dd>
        <dt>${t('Dossiers')}</dt><dd>${folders}</dd>
        <dt>${t('Contenu')}</dt><dd>${extra.count == null ? '—' : ui.esc(info.unit(extra.count))}</dd>
        <dt>${t('Dernière analyse')}</dt><dd>${ui.esc(formatDate(extra.scanned))}</dd>
      </dl>`;
    const footer = ui.button({ label: t('Analyser maintenant'), action: 'lib-scan', variant: 'ghost' })
      + ui.button({ label: t('Modifier'), action: 'lib-edit', variant: 'ghost' })
      + ui.button({ label: t('Supprimer'), action: 'lib-delete', variant: 'danger' });
    return `<div class="adm-lib" data-lib="${ui.esc(lib.ItemId || '')}" data-name="${ui.esc(lib.Name || '')}">
      ${ui.card({ title: lib.Name || t('Sans nom'), body, footer })}</div>`;
  }

  function onListAction(btn, root, ctx) {
    const { ui } = ctx;
    const action = btn.dataset.admAction;
    const holder = btn.closest('[data-lib]');
    const id = holder ? holder.dataset.lib : '';
    const name = holder ? holder.dataset.name : '';
    if (action === 'lib-add') return ctx.go(`${BASE}/new`);
    if (action === 'lib-edit' && id) return ctx.go(`${BASE}/${encodeURIComponent(id)}`);
    if (action === 'lib-scan-all') return busy(btn, ui, () => scanAll(ctx));
    if (action === 'lib-scan' && id) return busy(btn, ui, () => scanOne(ctx, id, name));
    if (action === 'lib-delete' && name) return busy(btn, ui, () => removeLibrary(root, ctx, name));
    return undefined;
  }

  async function scanAll(ctx) {
    await ctx.api('/Library/Refresh', { method: 'POST' });
    ctx.ui.toast(t('Analyse de toutes les médiathèques lancée. Les nouveautés arrivent d’ici quelques minutes.'), 'good');
  }

  async function scanOne(ctx, id, name) {
    await ctx.api(`/Items/${encodeURIComponent(id)}/Refresh`, {
      method: 'POST',
      query: { metadataRefreshMode: 'Default', imageRefreshMode: 'Default', replaceAllMetadata: false, replaceAllImages: false },
    });
    ctx.ui.toast(t('Analyse de « {name} » lancée.', { name }), 'good');
  }

  async function removeLibrary(root, ctx, name) {
    const ok = await ctx.ui.confirm({
      title: t('Supprimer la médiathèque « {name} » ?', { name }),
      text: t('Elle disparaîtra de Kino pour tout le monde, avec ses fiches et ses images. Tes fichiers sur le disque ne sont PAS supprimés : ils restent à leur place et tu pourras recréer la médiathèque plus tard.'),
      confirmLabel: t('Supprimer la médiathèque'),
      danger: true,
    });
    if (!ok) return;
    await ctx.api('/Library/VirtualFolders', { method: 'DELETE', query: { name, refreshLibrary: true } });
    ctx.ui.toast(t('Médiathèque « {name} » supprimée. Tes fichiers n’ont pas été touchés.', { name }), 'good');
    if (ctx.isCurrent()) await loadList(root, ctx);
  }

  // ---------- Shared data for the form ----------

  let localeCache = null;

  function frName(kind, code, fallback) {
    try {
      const label = new Intl.DisplayNames([lang], { type: kind }).of(code);
      return label && label !== code ? label.charAt(0).toUpperCase() + label.slice(1) : fallback || code;
    } catch (err) {
      return fallback || code;
    }
  }

  async function loadLocales(ctx) {
    if (localeCache) return localeCache;
    const [cultures, countries] = await Promise.all([
      ctx.api('/Localization/Cultures').catch(() => null),
      ctx.api('/Localization/Countries').catch(() => null),
    ]);
    const byLabel = (a, b) => a.label.localeCompare(b.label, lang);
    const langs = (cultures || []).filter((c) => c.TwoLetterISOLanguageName)
      .map((c) => ({ value: c.TwoLetterISOLanguageName, label: frName('language', c.TwoLetterISOLanguageName, c.DisplayName) }));
    const regions = (countries || []).filter((c) => c.TwoLetterISORegionName)
      .map((c) => ({ value: c.TwoLetterISORegionName, label: frName('region', c.TwoLetterISORegionName, c.DisplayName) }));
    const result = {
      langs: langs.length ? dedupe(langs).sort(byLabel) : [{ value: 'fr', label: t('Français') }, { value: 'en', label: t('Anglais') }],
      regions: regions.length ? dedupe(regions).sort(byLabel) : [{ value: 'FR', label: t('France') }, { value: 'US', label: t('États-Unis') }],
    };
    if (langs.length && regions.length) localeCache = result;
    return result;
  }

  const dedupe = (list) => list.filter((o, i) => list.findIndex((x) => x.value === o.value) === i);

  function loadAvailable(ctx, type, isNew) {
    const query = { isNewLibrary: isNew };
    if (type !== 'mixed') query.libraryContentType = type;
    return ctx.api('/Libraries/AvailableOptions', { query });
  }

  // One TypeOptions entry per item type the server offers, keeping existing choices.
  function normalizeTypeOptions(existing, avail) {
    return ((avail && avail.TypeOptions) || []).map((def) => {
      const cur = (existing || []).find((t) => t.Type === def.Type);
      if (cur) return { ...cur, MetadataFetchers: cur.MetadataFetchers || [], ImageFetchers: cur.ImageFetchers || [] };
      return {
        Type: def.Type,
        MetadataFetchers: enabledNames(def.MetadataFetchers),
        MetadataFetcherOrder: names(def.MetadataFetchers),
        ImageFetchers: enabledNames(def.ImageFetchers),
        ImageFetcherOrder: names(def.ImageFetchers),
        ImageOptions: def.DefaultImageOptions || [],
      };
    });
  }

  function newLibraryOptions(type, avail) {
    const a = avail || {};
    return {
      Enabled: true, EnablePhotos: true, EnableRealtimeMonitor: true, EnableLUFSScan: type === 'music',
      EnableChapterImageExtraction: true, ExtractChapterImagesDuringLibraryScan: true,
      EnableTrickplayImageExtraction: true, ExtractTrickplayImagesDuringLibraryScan: true,
      SaveLocalMetadata: false, EnableInternetProviders: true, EnableAutomaticSeriesGrouping: true,
      EnableEmbeddedTitles: false, EnableEmbeddedExtrasTitles: false, EnableEmbeddedEpisodeInfos: false,
      AutomaticRefreshIntervalDays: 0, PreferredMetadataLanguage: 'fr', MetadataCountryCode: 'FR',
      SeasonZeroDisplayName: 'Épisodes spéciaux',
      MetadataSavers: enabledNames(a.MetadataSavers),
      DisabledLocalMetadataReaders: disabledNames(a.MetadataReaders), LocalMetadataReaderOrder: names(a.MetadataReaders),
      DisabledSubtitleFetchers: disabledNames(a.SubtitleFetchers), SubtitleFetcherOrder: names(a.SubtitleFetchers),
      DisabledLyricFetchers: disabledNames(a.LyricFetchers), LyricFetcherOrder: names(a.LyricFetchers),
      DisabledMediaSegmentProviders: disabledNames(a.MediaSegmentProviders), MediaSegmentProviderOrder: names(a.MediaSegmentProviders),
      SkipSubtitlesIfEmbeddedSubtitlesPresent: false, SkipSubtitlesIfAudioTrackMatches: false,
      SubtitleDownloadLanguages: [], RequirePerfectSubtitleMatch: true,
      SaveSubtitlesWithMedia: true, SaveLyricsWithMedia: false, SaveTrickplayWithMedia: false,
      AutomaticallyAddToCollection: type === 'movies', AllowEmbeddedSubtitles: 'AllowAll',
      TypeOptions: normalizeTypeOptions([], avail), PathInfos: [],
    };
  }

  function uniqueName(base, taken) {
    const lower = taken.map((n) => n.toLowerCase());
    if (!lower.includes(base.toLowerCase())) return base;
    let i = 2;
    while (lower.includes(`${base} ${i}`.toLowerCase())) i += 1;
    return `${base} ${i}`;
  }

  // ---------- Form: load ----------

  async function mountForm(root, ctx, id) {
    const { ui } = ctx;
    root.innerHTML = ui.loading(id ? t('Chargement de la médiathèque…') : t('Préparation du formulaire…'));
    let state;
    try {
      state = id ? await editState(ctx, id) : await newState(ctx);
    } catch (err) {
      if (ctx.isCurrent()) root.innerHTML = ui.error(err);
      return;
    }
    if (!ctx.isCurrent()) return;
    if (!state) {
      root.innerHTML = ui.empty({ title: t('Médiathèque introuvable'), text: t('Elle a peut-être été supprimée entre-temps.') })
        + ui.button({ label: t('Retour aux médiathèques'), action: 'lib-cancel', variant: 'ghost' });
    } else {
      root.innerHTML = formHTML(ui, state);
    }
    bindForm(root, ctx, state);
  }

  async function newState(ctx) {
    const [libs, locales, avail] = await Promise.all([
      ctx.api('/Library/VirtualFolders'), loadLocales(ctx), loadAvailable(ctx, 'movies', true),
    ]);
    const taken = (libs || []).map((l) => l.Name || '');
    return {
      isNew: true, type: 'movies', name: uniqueName('Films', taken), nameTouched: false, taken,
      folders: [], locales, avail, opts: newLibraryOptions('movies', avail), initialOnline: true, fetchersDirty: false,
    };
  }

  async function editState(ctx, id) {
    const libs = (await ctx.api('/Library/VirtualFolders')) || [];
    const lib = libs.find((l) => l.ItemId === id);
    if (!lib) return null;
    const type = lib.CollectionType || 'mixed';
    const [locales, avail] = await Promise.all([loadLocales(ctx), loadAvailable(ctx, type, false)]);
    const base = lib.LibraryOptions || newLibraryOptions(type, avail);
    const opts = { ...base, TypeOptions: normalizeTypeOptions(base.TypeOptions, avail) };
    return {
      isNew: false, id, type, name: lib.Name || '', originalName: lib.Name || '',
      taken: libs.filter((l) => l !== lib).map((l) => l.Name || ''),
      folders: [...(lib.Locations || [])], originalFolders: [...(lib.Locations || [])],
      locales, avail, opts, initialOnline: hasOnlineFetchers(opts), fetchersDirty: false,
    };
  }

  // ---------- Form: markup ----------

  function formHTML(ui, s) {
    const title = s.isNew ? t('Ajouter une médiathèque') : t('Modifier « {name} »', { name: s.originalName });
    const intro = s.isNew
      ? t('Quelques questions simples. Tu pourras tout changer plus tard.')
      : t('Type : {type}. Le type ne peut pas être changé après la création.', { type: typeInfo(s.type).label });
    const submit = s.isNew ? t('Créer la médiathèque') : t('Enregistrer');
    return ui.header({ title, intro, actions: '' })
      + (s.isNew ? typeCard(ui, s) : '')
      + ui.card({
        title: s.isNew ? t('2. Nom') : t('Nom'),
        body: ui.field({ id: 'lib-name', label: t('Nom de la médiathèque'), hint: t('C’est ce qui s’affiche dans le menu de Kino.'), type: 'text', value: s.name, required: true }),
      })
      + foldersCard(ui, s)
      + `<div id="lib-opts">${optionsHTML(ui, s)}</div>`
      + `<div class="adm-form-actions">${ui.button({ label: t('Annuler'), action: 'lib-cancel', variant: 'ghost' })}${ui.button({ label: submit, action: 'lib-submit', variant: 'primary' })}</div>`;
  }

  function typeCard(ui, s) {
    return ui.card({
      title: t('1. Type de contenu'),
      intro: t('Kino s’en sert pour savoir quelles informations chercher.'),
      body: ui.select({
        id: 'lib-type', label: t('Ce dossier contient'), hint: typeInfo(s.type).hint, value: s.type,
        options: TYPES.map((ty) => ({ value: ty.value, label: ty.label })),
      }),
    });
  }

  function foldersCard(ui, s) {
    return ui.card({
      title: s.isNew ? t('3. Dossiers') : t('Dossiers'),
      intro: t('Où sont rangés tes fichiers sur le serveur. Avec Docker, ils se trouvent sous /media.'),
      body: `<div id="lib-folders">${foldersHTML(ui, s.folders)}</div>`,
      footer: ui.button({ label: t('Ajouter un dossier'), action: 'lib-folder-add', variant: 'ghost' }),
    });
  }

  function foldersHTML(ui, folders) {
    if (!folders.length) return `<p class="adm-muted">${t('Aucun dossier pour l’instant. Ajoutes-en au moins un.')}</p>`;
    return `<ul class="adm-lib-folders">${folders.map((p) => `<li data-path="${ui.esc(p)}"><code>${ui.esc(p)}</code> ${ui.button({ label: t('Retirer'), action: 'lib-folder-remove', variant: 'ghost' })}</li>`).join('')}</ul>`;
  }

  function optionsHTML(ui, s) {
    const o = s.opts;
    return ui.card({
      title: s.isNew ? t('4. Langue des informations') : t('Langue des informations'),
      intro: t('Pour les résumés, titres et affiches récupérés en ligne.'),
      body: ui.select({ id: 'lib-lang', label: t('Langue'), hint: t('Langue des résumés et des titres.'), value: o.PreferredMetadataLanguage || 'fr', options: s.locales.langs })
        + ui.select({ id: 'lib-country', label: t('Pays'), hint: t('Sert pour les titres locaux et les âges conseillés.'), value: o.MetadataCountryCode || 'FR', options: s.locales.regions }),
    }) + ui.card({
      title: s.isNew ? t('5. Options') : t('Options'),
      body: mainToggles(ui, s),
    }) + advancedHTML(ui, s);
  }

  function hasOnlineFetchers(opts) {
    return (opts.TypeOptions || []).some((t) => (t.MetadataFetchers || []).length > 0);
  }

  function mainToggles(ui, s) {
    const o = s.opts;
    const video = !['music', 'books'].includes(s.type);
    return ui.toggle({ id: 'lib-online', label: t('Récupérer les images et résumés en ligne'), hint: t('Affiches, résumés, castings et notes depuis TheMovieDB et d’autres bases.'), checked: hasOnlineFetchers(o) })
      + (video ? ui.toggle({ id: 'lib-chapters', label: t('Extraire les chapitres'), hint: t('Une image par chapitre, pour sauter directement à une scène. Long au premier passage.'), checked: !!o.EnableChapterImageExtraction }) : '')
      + (video ? ui.toggle({ id: 'lib-trickplay', label: t('Créer des aperçus de défilement (trickplay)'), hint: t('Des vignettes s’affichent quand tu fais glisser la barre de lecture. Demande du calcul et de la place.'), checked: !!o.EnableTrickplayImageExtraction }) : '')
      + (['movies', 'mixed'].includes(s.type) ? ui.toggle({ id: 'lib-sagas', label: t('Grouper les films en sagas (collections)'), hint: t('Range ensemble les films d’une même saga, comme Le Parrain ou Alien.'), checked: !!o.AutomaticallyAddToCollection }) : '')
      + ui.toggle({ id: 'lib-realtime', label: t('Surveiller le dossier en temps réel'), hint: t('Les nouveaux fichiers apparaissent tout seuls. Peut mal marcher sur certains partages réseau.'), checked: !!o.EnableRealtimeMonitor });
  }

  function advancedHTML(ui, s) {
    const o = s.opts;
    const days = String(Number(o.AutomaticRefreshIntervalDays) || 0);
    const refresh = [{ value: '0', label: t('Jamais') }, { value: '30', label: t('Tous les mois') }, { value: '60', label: t('Tous les 2 mois') }, { value: '90', label: t('Tous les 3 mois') }];
    // Keep a value set elsewhere (7, 14…) instead of silently resetting it.
    if (!refresh.some((r) => r.value === days)) refresh.splice(1, 0, { value: days, label: t('Tous les {days} jours', { days }) });
    const subs = [{ value: 'AllowAll', label: t('Tous') }, { value: 'AllowText', label: t('Seulement les sous-titres texte') }, { value: 'AllowImage', label: t('Seulement les sous-titres image') }, { value: 'AllowNone', label: t('Aucun') }];
    return `<details class="adm-advanced"><summary>${t('Options avancées')}</summary>
      ${ui.toggle({ id: 'lib-save-local', label: t('Enregistrer images et infos dans tes dossiers'), hint: t('Tout est conservé à côté des fichiers, même si tu réinstalles le serveur.'), checked: !!o.SaveLocalMetadata })}
      ${ui.toggle({ id: 'lib-nfo', label: t('Écrire des fichiers .nfo'), hint: t('Format de fiches lisible par Kodi et d’autres logiciels.'), checked: (o.MetadataSavers || []).includes('Nfo') })}
      ${ui.toggle({ id: 'lib-embedded-titles', label: t('Utiliser le titre inscrit dans le fichier'), hint: t('Si rien n’est trouvé en ligne, prend ce titre plutôt que le nom du fichier.'), checked: !!o.EnableEmbeddedTitles })}
      ${ui.select({ id: 'lib-refresh-days', label: t('Mettre à jour les infos automatiquement'), hint: t('Revérifie les fiches en ligne de temps en temps.'), value: days, options: refresh })}
      ${ui.select({ id: 'lib-subs', label: t('Sous-titres intégrés aux fichiers'), hint: t('Lesquels proposer pendant la lecture.'), value: o.AllowEmbeddedSubtitles || 'AllowAll', options: subs })}
      ${ui.toggle({ id: 'lib-save-subs', label: t('Ranger les sous-titres téléchargés à côté des vidéos'), hint: t('Sinon ils restent dans les données du serveur.'), checked: !!o.SaveSubtitlesWithMedia })}
      ${ui.toggle({ id: 'lib-save-trickplay', label: t('Ranger les aperçus de défilement à côté des vidéos'), hint: t('Sinon ils restent dans les données du serveur.'), checked: !!o.SaveTrickplayWithMedia })}
      ${typeSpecificHTML(ui, s)}
      <div id="lib-fetchers">${fetchersHTML(ui, s)}</div>
    </details>`;
  }

  function typeSpecificHTML(ui, s) {
    const o = s.opts;
    if (s.type === 'tvshows' || s.type === 'mixed') {
      return ui.toggle({ id: 'lib-series-group', label: t('Fusionner une série répartie dans plusieurs dossiers'), hint: t('Utile si une même série est rangée à deux endroits.'), checked: !!o.EnableAutomaticSeriesGrouping })
        + ui.field({ id: 'lib-season-zero', label: t('Nom de la saison 0'), hint: t('Là où sont rangés les épisodes spéciaux et bonus.'), type: 'text', value: o.SeasonZeroDisplayName || '' });
    }
    if (s.type === 'homevideos') {
      return ui.toggle({ id: 'lib-photos', label: t('Inclure les photos'), hint: t('Affiche aussi les images trouvées dans les dossiers.'), checked: o.EnablePhotos !== false });
    }
    return '';
  }

  // Ordered, checkable lists of online sources, per item type.
  function fetchersHTML(ui, s) {
    const blocks = (s.avail && s.avail.TypeOptions || []).map((def) => {
      const cur = s.opts.TypeOptions.find((t) => t.Type === def.Type);
      if (!cur) return '';
      const meta = fetcherList(ui, def.Type, 'meta', orderedNames(cur.MetadataFetcherOrder, def.MetadataFetchers), cur.MetadataFetchers);
      const img = fetcherList(ui, def.Type, 'image', orderedNames(cur.ImageFetcherOrder, def.ImageFetchers), cur.ImageFetchers);
      if (!meta && !img) return '';
      const label = ITEM_TYPE_LABELS[def.Type] || def.Type;
      return `<fieldset class="adm-lib-fetchers"><legend>${ui.esc(label)}</legend>
        ${meta ? `<p class="adm-hint">${t('Sources d’informations, de la plus prioritaire à la moins prioritaire :')}</p>${meta}` : ''}
        ${img ? `<p class="adm-hint">${t('Sources d’images :')}</p>${img}` : ''}</fieldset>`;
    }).join('');
    return blocks ? `<h3 class="adm-subtitle">${t('Sources en ligne')}</h3>${blocks}` : '';
  }

  function orderedNames(order, available) {
    const all = names(available);
    const first = (order || []).filter((n) => all.includes(n));
    return [...first, ...all.filter((n) => !first.includes(n))];
  }

  function fetcherList(ui, type, kind, ordered, enabled) {
    if (!ordered.length) return '';
    return `<ul class="adm-lib-fetch-list">${ordered.map((name, i) => `<li data-ftype="${ui.esc(type)}" data-fkind="${kind}" data-fname="${ui.esc(name)}">
        <label><input type="checkbox" data-lib-fetch ${(enabled || []).includes(name) ? 'checked' : ''}> ${ui.esc(name)}</label>
        ${i > 0 ? ui.button({ label: t('Monter'), action: 'lib-fetch-up', variant: 'ghost' }) : ''}
        ${i < ordered.length - 1 ? ui.button({ label: t('Descendre'), action: 'lib-fetch-down', variant: 'ghost' }) : ''}
      </li>`).join('')}</ul>`;
  }

  // ---------- Form: events ----------

  function bindForm(root, ctx, state) {
    root.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-adm-action]');
      if (btn && root.contains(btn)) onFormAction(btn, root, ctx, state);
    });
    root.addEventListener('change', (e) => {
      if (!state) return;
      if (e.target.id === 'lib-type') onTypeChange(root, ctx, state, e.target.value);
      else if (e.target.matches('[data-lib-fetch]')) onFetcherToggle(state, e.target);
    });
    root.addEventListener('input', (e) => {
      if (state && e.target.id === 'lib-name') state.nameTouched = true;
    });
  }

  function onFormAction(btn, root, ctx, state) {
    const action = btn.dataset.admAction;
    if (action === 'lib-cancel') return ctx.go(BASE);
    if (!state) return undefined;
    if (action === 'lib-folder-add') return busy(btn, ctx.ui, () => addFolder(root, ctx, state));
    if (action === 'lib-folder-remove') return removeFolder(root, ctx, state, btn);
    if (action === 'lib-fetch-up' || action === 'lib-fetch-down') return moveFetcher(root, ctx, state, btn, action);
    if (action === 'lib-submit') return busy(btn, ctx.ui, () => submit(root, ctx, state));
    return undefined;
  }

  async function onTypeChange(root, ctx, state, type) {
    const seq = (state.typeSeq = (state.typeSeq || 0) + 1);
    const nameInput = root.querySelector('#lib-name');
    if (nameInput && !state.nameTouched) {
      state.name = uniqueName(typeInfo(type).label, state.taken);
      nameInput.value = state.name;
    }
    const select = root.querySelector('#lib-type');
    if (select) select.disabled = true;
    try {
      const avail = await loadAvailable(ctx, type, true);
      if (!ctx.isCurrent() || seq !== state.typeSeq) return;
      Object.assign(state, { type, avail, opts: newLibraryOptions(type, avail), initialOnline: true, fetchersDirty: false });
      root.querySelector('#lib-opts').innerHTML = optionsHTML(ctx.ui, state);
      const hint = select && select.closest('.adm-field') && select.closest('.adm-field').querySelector('.adm-hint');
      if (hint) hint.textContent = typeInfo(type).hint;
    } catch (err) {
      if (ctx.isCurrent() && seq === state.typeSeq) ctx.ui.toast((err && err.message) || t('Impossible de charger les options de ce type.'), 'bad');
    } finally {
      if (select && seq === state.typeSeq) select.disabled = false;
    }
  }

  async function addFolder(root, ctx, state) {
    const path = await ctx.ui.pickFolder({ title: t('Choisis un dossier du serveur') });
    if (!path || !ctx.isCurrent()) return;
    if (state.folders.includes(path)) {
      ctx.ui.toast(t('Ce dossier est déjà dans la liste.'), 'warn');
      return;
    }
    state.folders = [...state.folders, path];
    root.querySelector('#lib-folders').innerHTML = foldersHTML(ctx.ui, state.folders);
  }

  function removeFolder(root, ctx, state, btn) {
    const li = btn.closest('[data-path]');
    if (!li) return;
    state.folders = state.folders.filter((p) => p !== li.dataset.path);
    root.querySelector('#lib-folders').innerHTML = foldersHTML(ctx.ui, state.folders);
    const next = root.querySelector('[data-adm-action="lib-folder-add"]');
    if (next) next.focus();
  }

  // Returns state.opts with one TypeOptions entry replaced (immutable update).
  function withTypeOption(opts, type, change) {
    return { ...opts, TypeOptions: opts.TypeOptions.map((t) => (t.Type === type ? { ...t, ...change(t) } : t)) };
  }

  const KIND_KEYS = { meta: ['MetadataFetchers', 'MetadataFetcherOrder', 'MetadataFetchers'], image: ['ImageFetchers', 'ImageFetcherOrder', 'ImageFetchers'] };

  function onFetcherToggle(state, input) {
    const li = input.closest('li[data-fname]');
    const { ftype, fkind, fname } = li.dataset;
    const [enabledKey] = KIND_KEYS[fkind];
    state.fetchersDirty = true;
    state.opts = withTypeOption(state.opts, ftype, (t) => {
      const others = (t[enabledKey] || []).filter((n) => n !== fname);
      return { [enabledKey]: input.checked ? [...others, fname] : others };
    });
  }

  function moveFetcher(root, ctx, state, btn, action) {
    const li = btn.closest('li[data-fname]');
    const { ftype, fkind, fname } = li.dataset;
    const [, orderKey, availKey] = KIND_KEYS[fkind];
    const def = state.avail.TypeOptions.find((t) => t.Type === ftype);
    state.fetchersDirty = true;
    state.opts = withTypeOption(state.opts, ftype, (t) => {
      const order = orderedNames(t[orderKey], def[availKey]);
      const i = order.indexOf(fname);
      const j = action === 'lib-fetch-up' ? i - 1 : i + 1;
      if (i < 0 || j < 0 || j >= order.length) return {};
      const next = [...order];
      [next[i], next[j]] = [next[j], next[i]];
      return { [orderKey]: next };
    });
    root.querySelector('#lib-fetchers').innerHTML = fetchersHTML(ctx.ui, state);
    const moved = [...root.querySelectorAll('li[data-fname]')]
      .find((el) => el.dataset.ftype === ftype && el.dataset.fkind === fkind && el.dataset.fname === fname);
    const focus = moved && (moved.querySelector(`[data-adm-action="${action}"]`) || moved.querySelector('[data-adm-action]'));
    if (focus) focus.focus();
  }

  // ---------- Form: save ----------

  // Applies only the fields this form owns onto a LibraryOptions object; returns a new object.
  // Each switch writes only the field it displays (the scan-time extraction flags are left as they are).
  function applyForm(base, v, state) {
    const has = (key) => Object.prototype.hasOwnProperty.call(v, key);
    const pick = (key, field) => (has(key) ? { [field]: !!v[key] } : {});
    const savers = (base.MetadataSavers || []).filter((n) => n !== 'Nfo');
    const next = {
      ...base,
      PreferredMetadataLanguage: v['lib-lang'] || base.PreferredMetadataLanguage,
      MetadataCountryCode: v['lib-country'] || base.MetadataCountryCode,
      ...pick('lib-chapters', 'EnableChapterImageExtraction'), ...pick('lib-trickplay', 'EnableTrickplayImageExtraction'),
      ...pick('lib-sagas', 'AutomaticallyAddToCollection'), ...pick('lib-realtime', 'EnableRealtimeMonitor'),
      ...pick('lib-save-local', 'SaveLocalMetadata'), ...pick('lib-embedded-titles', 'EnableEmbeddedTitles'),
      ...pick('lib-save-subs', 'SaveSubtitlesWithMedia'), ...pick('lib-save-trickplay', 'SaveTrickplayWithMedia'),
      ...pick('lib-series-group', 'EnableAutomaticSeriesGrouping'), ...pick('lib-photos', 'EnablePhotos'),
      MetadataSavers: v['lib-nfo'] ? [...savers, 'Nfo'] : savers,
      AutomaticRefreshIntervalDays: has('lib-refresh-days') ? Number(v['lib-refresh-days']) || 0 : base.AutomaticRefreshIntervalDays,
      AllowEmbeddedSubtitles: v['lib-subs'] || base.AllowEmbeddedSubtitles || 'AllowAll',
    };
    if (has('lib-season-zero') && String(v['lib-season-zero']).trim()) next.SeasonZeroDisplayName = String(v['lib-season-zero']).trim();
    return { ...next, ...fetcherFields(base, state, !!v['lib-online']) };
  }

  // TypeOptions are only written when the online switch or the source lists changed,
  // and then merged into the base copy (fetcher fields only).
  function fetcherFields(base, state, online) {
    const changed = state.isNew || state.fetchersDirty || online !== state.initialOnline;
    if (!changed) return {};
    return { EnableInternetProviders: online, TypeOptions: mergeTypeOptions(base.TypeOptions, workingTypeOptions(state, online)) };
  }

  // The form's TypeOptions after applying a change of the online switch.
  function workingTypeOptions(state, online) {
    const current = state.opts.TypeOptions;
    if (online === state.initialOnline) return current;
    if (!online) {
      return current.map((t) => ({
        ...t, MetadataFetchers: [], ImageFetchers: (t.ImageFetchers || []).filter((n) => LOCAL_IMAGE_FETCHERS.includes(n)),
      }));
    }
    const defs = (state.avail && state.avail.TypeOptions) || [];
    return current.map((t) => {
      const def = defs.find((d) => d.Type === t.Type) || {};
      const images = [...new Set([...(t.ImageFetchers || []), ...enabledNames(def.ImageFetchers)])];
      const meta = (t.MetadataFetchers || []).length ? t.MetadataFetchers : enabledNames(def.MetadataFetchers);
      return { ...t, MetadataFetchers: meta, ImageFetchers: images };
    });
  }

  const FETCHER_KEYS = ['MetadataFetchers', 'MetadataFetcherOrder', 'ImageFetchers', 'ImageFetcherOrder'];

  function mergeTypeOptions(baseList, working) {
    const fetcherPart = (w) => Object.fromEntries(FETCHER_KEYS.filter((k) => Array.isArray(w[k])).map((k) => [k, w[k]]));
    const base = baseList || [];
    const merged = base.map((t) => {
      const w = working.find((x) => x.Type === t.Type);
      return w ? { ...t, ...fetcherPart(w) } : t;
    });
    return [...merged, ...working.filter((w) => !base.some((t) => t.Type === w.Type))];
  }

  function validate(state, name) {
    if (!name) return t('Donne un nom à la médiathèque.');
    if (state.taken.some((other) => other.toLowerCase() === name.toLowerCase())) return t('Une médiathèque s’appelle déjà « {name} ». Choisis un autre nom.', { name });
    if (!state.folders.length) return t('Ajoute au moins un dossier.');
    return '';
  }

  async function submit(root, ctx, state) {
    const values = ctx.ui.formValues(root);
    const name = String(values['lib-name'] || '').trim();
    const problem = validate(state, name);
    if (problem) {
      ctx.ui.toast(problem, 'warn');
      return;
    }
    if (state.isNew) {
      await createLibrary(ctx, state, name, values);
    } else {
      const done = [];
      try {
        await updateLibrary(ctx, state, name, values, done);
      } catch (err) {
        if (!done.length) throw err;
        reportPartialSave(root, ctx, state, err, done);
        return;
      }
    }
    if (ctx.isCurrent()) ctx.go(BASE);
  }

  // A later step failed after earlier ones were saved: say what is saved, then reload from the server.
  function reportPartialSave(root, ctx, state, err, done) {
    const reason = (err && err.message) || t('Une erreur est survenue.');
    ctx.ui.toast(t('{reason} Déjà enregistré : {done}. Le formulaire a été rechargé depuis le serveur.', { reason, done: done.join(', ') }), 'bad');
    if (!ctx.isCurrent()) return;
    const next = document.createElement('div');
    next.className = root.className;
    root.replaceWith(next);
    mountForm(next, ctx, state.id);
  }

  async function createLibrary(ctx, state, name, values) {
    const query = { name, refreshLibrary: true };
    if (state.type !== 'mixed') query.collectionType = state.type;
    const LibraryOptions = { ...applyForm(state.opts, values, state), PathInfos: state.folders.map((Path) => ({ Path })) };
    await ctx.api('/Library/VirtualFolders', { method: 'POST', query, body: { LibraryOptions } });
    ctx.ui.toast(t('Médiathèque « {name} » créée. Kino commence à analyser tes fichiers.', { name }), 'good');
  }

  // Read before write: options are rebuilt from a fresh copy, then folders, then the name.
  // `done` collects the steps already applied, in plain French, for error reporting.
  async function updateLibrary(ctx, state, name, values, done) {
    const libs = (await ctx.api('/Library/VirtualFolders')) || [];
    const fresh = libs.find((l) => l.ItemId === state.id);
    if (!fresh) throw new Error(t('Cette médiathèque n’existe plus. Elle a peut-être été supprimée entre-temps.'));
    const LibraryOptions = applyForm(fresh.LibraryOptions || state.opts, values, state);
    await ctx.api('/Library/VirtualFolders/LibraryOptions', { method: 'POST', body: { Id: state.id, LibraryOptions } });
    done.push(t('les options'));
    const renamed = name !== fresh.Name;
    await syncFolders(ctx, fresh, state.folders, !renamed, done);
    if (renamed) {
      await ctx.api('/Library/VirtualFolders/Name', { method: 'POST', query: { name: fresh.Name, newName: name, refreshLibrary: true } });
      done.push(t('le nouveau nom'));
    }
    ctx.ui.toast(t('Modifications enregistrées.'), 'good');
  }

  async function syncFolders(ctx, fresh, wanted, refreshAtEnd, done) {
    const current = fresh.Locations || [];
    const ops = [
      ...wanted.filter((p) => !current.includes(p)).map((p) => ({ add: true, path: p })),
      ...current.filter((p) => !wanted.includes(p)).map((p) => ({ add: false, path: p })),
    ];
    for (let i = 0; i < ops.length; i += 1) {
      const refreshLibrary = refreshAtEnd && i === ops.length - 1;
      const { add, path } = ops[i];
      // Sequential on purpose: the server rewrites the same library file for each change.
      if (add) {
        await ctx.api('/Library/VirtualFolders/Paths', { method: 'POST', query: { refreshLibrary }, body: { Name: fresh.Name, PathInfo: { Path: path } } });
        done.push(t('l’ajout du dossier {path}', { path }));
      } else {
        await ctx.api('/Library/VirtualFolders/Paths', { method: 'DELETE', query: { name: fresh.Name, path, refreshLibrary } });
        done.push(t('le retrait du dossier {path}', { path }));
      }
    }
  }

  /**
   * A library for one folder of a download category (admin/categories.js): French metadata and every
   * metadata and image source the server offers turned on. `type`: movies | tvshows.
   */
  async function createForCategory(ctx, { name, type, path }) {
    const avail = await loadAvailable(ctx, type, true);
    const base = newLibraryOptions(type, avail);
    const TypeOptions = base.TypeOptions.map((t) => ({ ...t, MetadataFetchers: [...t.MetadataFetcherOrder], ImageFetchers: [...t.ImageFetcherOrder] }));
    const LibraryOptions = { ...base, TypeOptions, PathInfos: [{ Path: path }] };
    await ctx.api('/Library/VirtualFolders', { method: 'POST', query: { name, collectionType: type, refreshLibrary: true }, body: { LibraryOptions } });
  }

  window.KinoAdminLibraries = { createForCategory };

  // ---------- Registration ----------

  A.register({
    id: 'libraries',
    group: 'Gestion',
    label: t('Médiathèques'),
    icon: ICON,
    order: 10,
    render: async (view, ctx) => {
      const root = document.createElement('div');
      root.className = 'adm-libraries';
      view.replaceChildren(root);
      if (!ctx.arg) return mountList(root, ctx);
      return mountForm(root, ctx, ctx.arg === 'new' ? null : ctx.arg);
    },
  });
})();
