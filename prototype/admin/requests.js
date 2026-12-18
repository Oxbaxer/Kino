// Kino admin: section "requests" (Demandes). The queue of download requests: for each, who asked,
// the best source Kino found (quality, language, seeders), « Valider », « Voir les autres sources »,
// « Refuser » with an optional reason; the minimum free disk space; the legal reminder.
// Talks to the requests service through window.KinoRequests (docs/design/requests-contract.md).
// #/admin/requests/<id> opens the sources of that request at once (an administrator's own request).
(function () {
  'use strict';

  const R = window.KinoRequests;
  const { t, n } = window.KinoI18n;
  const ICON = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/></svg>';
  const INTRO = t('Les films et séries que les profils ont demandés. Kino propose la meilleure source trouvée : tu valides, tu en choisis une autre, ou tu refuses.');
  const LEGAL = t('Télécharger une œuvre sans en avoir les droits est interdit dans de nombreux pays. C’est la personne qui gère ce serveur qui en est responsable : ne valide que ce que tu as le droit de télécharger.');
  const RECENT_MAX = 20;
  const dateFR = new Intl.DateTimeFormat(window.KinoI18n.locale, { day: 'numeric', month: 'long' });

  let state = null;   // { items, settings, categories, open: Map(id → panel) }

  const ui = () => window.KinoAdmin.ui;
  const asError = (err) => ({ message: err?.message || t('Le service des demandes ne répond pas.'), kind: 'requests' });
  const fallback = (r) => (r.kind === 'movie' ? 'films' : 'series');

  /** The category of a request, changeable in one click while it is pending. */
  function categoryHTML(r) {
    const u = ui();
    const fits = (state.categories || []).filter((c) => c.kinds.includes(r.kind));
    const current = fits.some((c) => c.id === r.category) ? r.category : fallback(r);
    if (fits.length < 2) return `<p class="small">${t('Catégorie : {badge}', { badge: u.badge(fits[0]?.name || (r.kind === 'movie' ? t('Films') : t('Séries'))) })}</p>`;
    const options = fits.map((c) => `<option value="${u.esc(c.id)}"${c.id === current ? ' selected' : ''}>${u.esc(c.name)}</option>`).join('');
    return `<label class="small req-adm-category">${t('Catégorie {select}', { select: `<select class="adm-input adm-select" data-category>${options}</select>` })}</label>`;
  }
  const AUTO_PICK = '__auto__';
  const blankPanel = () => ({
    sources: new Map(),
    picks: new Map(),
    warnings: new Map(),
    skipped: new Set(),
    seasonInfo: null,
    allOnDisk: false,   // every requested season is already on disk (no search was made)
    notAired: null,     // a series not out yet: the date of its first episode ('' when unknown)
    approveError: '',   // why the last « Valider » failed, kept in the panel (a toast is easy to miss)
    force: false,       // « Retélécharger quand même »
    seasons: null,
    season: null,
    packs: null,
    packsLoading: false,
    selectedPacks: new Set(),
    packExcluded: new Set(),
    showAllPacks: false,
    epMode: new Set(),
    epPicks: new Map(),
    loading: false,
    loadingSeason: null,
    searchingAll: false,
    cancelSearchAll: false,
    searchProgress: '',
    packsOnly: false,
    showAll: false,
    error: '',
    busy: false,
    refusing: false,
  });

  function seasonsText(r) {
    if (r.kind !== 'tv') return '';
    if (r.seasons === 'all') return r.airing ? t('Toute la série, et les prochains épisodes') : t('Toute la série');
    return r.seasons.length === 1 ? t('Saison {number}', { number: r.seasons[0] }) : t('Saisons {list}', { list: r.seasons.join(', ') });
  }

  const askersText = (r) => t('Demandé par {names}, le {date}', { names: r.requesters.map((x) => x.name).join(', '), date: dateFR.format(new Date(r.createdAt)) });

  // ---------- Sources panel ----------

  /** Groups non-full-season releases by episode number, preserving best-first ranking inside each episode. */
  function episodeGroups(list) {
    const byEp = new Map();
    for (const s of (list || [])) {
      if (s.fullSeason) continue;
      const eps = Array.isArray(s.episodes) && s.episodes.length ? s.episodes : [];
      if (!eps.length) continue;
      for (const ep of eps) {
        if (!byEp.has(ep)) byEp.set(ep, []);
        byEp.get(ep).push(s);
      }
    }
    return [...byEp.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([ep, sources]) => ({ ep, sources }));
  }

  /**
   * The source(s) chosen for a season (or film).
   * - In episode-by-episode mode: returns every checked episode's torrent (deduplicated by guid).
   * - In normal season mode: if no full-season pack exists on a TV season and the user did not
   *   explicitly pick a torrent, defaults to Auto ([]) instead of silently grabbing 1 single episode!
   */
  function chosenList(panel, season, isTv = season !== null) {
    const list = panel.sources.get(season) || [];
    if (!list.length) return [];
    if (isTv && panel.epMode.has(season)) {
      const epMap = panel.epPicks.get(season);
      if (!epMap || !epMap.size) return [];
      const seen = new Set();
      const out = [];
      for (const guid of epMap.values()) {
        if (seen.has(guid)) continue;
        const hit = list.find((s) => s.guid === guid);
        if (hit) { seen.add(guid); out.push(hit); }
      }
      return out;
    }
    if (panel.picks.get(season) === AUTO_PICK) return [];
    if (panel.picks.has(season)) {
      const hit = list.find((s) => s.guid === panel.picks.get(season));
      return hit ? [hit] : [];
    }
    if (isTv) {
      const firstPack = list.find((s) => s.fullSeason);
      return firstPack ? [firstPack] : [];
    }
    return [list[0]];
  }

  /** Single chosen source for a season (or the film), or null when Auto / episode-mode. */
  function chosen(panel, season, isTv = season !== null) {
    const arr = chosenList(panel, season, isTv);
    return arr[0] || null;
  }

  function infoFor(panel, season) {
    return (panel.seasonInfo || []).find((s) => s.number === season) || null;
  }

  function selectedPackObjs(panel) {
    return (panel.packs || []).filter((p) => panel.selectedPacks.has(p.guid));
  }

  function rawPackCovering(panel, season) {
    return selectedPackObjs(panel).find((p) => p.seasons.includes(season)) || null;
  }

  function packCovering(panel, season) {
    if (panel.packExcluded.has(season)) return null;
    return rawPackCovering(panel, season);
  }

  function packsBlockHTML(r, panel) {
    const u = ui();
    if (r.kind !== 'tv' || !panel.seasons || panel.seasons.length < 2) return '';
    if (panel.packsLoading && panel.packs === null) {
      return `<p class="small muted req-packs-loading">${t('Recherche de packs multi-saisons / intégrales…')}</p>`;
    }
    const list = panel.packs || [];
    if (!list.length) return '';
    const shown = panel.showAllPacks ? list : list.slice(0, 3);
    const chosenPacks = selectedPackObjs(panel);
    const totalGb = chosenPacks.reduce((s, p) => s + (p.size || 0), 0) / 1e9;
    const freeGb = state.settings?.freeGb;
    const minFree = state.settings?.minFreeGb ?? 50;
    const lowSpace = chosenPacks.length > 0 && Number.isFinite(freeGb) && (freeGb - totalGb) < minFree;
    const rows = shown.map((p) => {
      const checked = panel.selectedPacks.has(p.guid);
      const exactHint = !p.exact ? ` · ${t('Vérifie dans le titre quelles saisons sont incluses.')}` : '';
      return `<label class="req-adm-source req-adm-source--pack${checked ? ' is-chosen' : ''}">
        <input type="checkbox" value="${u.esc(p.guid)}" data-pack-pick${checked ? ' checked' : ''}>
        <span><strong>${u.esc(p.why)}</strong><span class="adm-hint">${u.esc(p.title)} · ${u.esc(p.indexer)}${u.esc(exactHint)}</span></span>
      </label>`;
    }).join('');
    return `<div class="req-packs-wrap">
      <div class="req-seasons-head">
        <span class="eyebrow">${t('Packs multi-saisons / Intégrales ({count})', { count: list.length })}</span>
      </div>
      <p class="adm-hint">${t('Cocher un pack couvre automatiquement ses saisons (sans doublon). Les autres saisons restent choisies individuellement.')}</p>
      <div class="req-adm-sources">${rows}</div>
      ${!panel.showAllPacks && list.length > 3 ? `<button class="btn btn-ghost" type="button" data-adm-action="all-packs">${t('Voir les autres packs ({count})', { count: list.length - 3 })}</button>` : ''}
      ${lowSpace ? `<p class="req-approve-summary req-approve-summary--warn">${t('Attention : les packs cochés représentent ~{size} Go (il reste {free} Go libres, seuil min. {min} Go).', { size: Math.round(totalGb), free: freeGb, min: minFree })}</p>` : ''}
    </div>`;
  }

  function diskText(info) {
    if (!info || !info.episodeCount) return '';
    if (info.episodeFileCount >= info.episodeCount) return t('{files}/{total} sur disque (complète)', { files: info.episodeFileCount, total: info.episodeCount });
    if (info.episodeFileCount > 0) return t('{files}/{total} sur disque', { files: info.episodeFileCount, total: info.episodeCount });
    return n(info.episodeCount, '{n} épisode', '{n} épisodes');
  }

  function sourceRow(s, checked, name) {
    const u = ui();
    const warn = s.rejected ? ` · ${u.esc(s.rejections[0] || t('ne correspond pas au profil de qualité'))}` : '';
    return `<label class="req-adm-source${checked ? ' is-chosen' : ''}">
      <input type="radio" name="${u.esc(name)}" value="${u.esc(s.guid)}" data-pick${checked ? ' checked' : ''}>
      <span><strong>${u.esc(s.why)}</strong><span class="adm-hint">${u.esc(s.title)} · ${u.esc(s.indexer)}${warn}</span></span>
    </label>`;
  }

  function autoRow(r, checked, name) {
    const u = ui();
    const app = r.kind === 'movie' ? 'Radarr' : 'Sonarr';
    return `<label class="req-adm-source req-adm-source--auto${checked ? ' is-chosen' : ''}">
      <input type="radio" name="${u.esc(name)}" value="${AUTO_PICK}" data-pick${checked ? ' checked' : ''}>
      <span><strong>${t('Laisser {app} chercher automatiquement', { app })}</strong><span class="adm-hint">${t('Ne force aucun torrent précis : {app} téléchargera les meilleurs épisodes ou packs disponibles.', { app })}</span></span>
    </label>`;
  }

  function seasonBarHTML(panel) {
    const u = ui();
    if (!panel.seasons || panel.seasons.length < 2) return '';
    const pills = panel.seasons.map((num) => {
      const active = num === panel.season;
      const skipped = panel.skipped.has(num);
      const packed = !skipped && Boolean(packCovering(panel, num));
      const loading = panel.loadingSeason === num || (panel.loading && active);
      const searched = panel.sources.has(num);
      const warned = Boolean(panel.warnings.get(num));
      const inEpMode = !skipped && !packed && panel.epMode.has(num);
      const epCount = inEpMode ? (panel.epPicks.get(num)?.size || 0) : 0;
      const picked = !skipped && !packed && !inEpMode && searched && chosenList(panel, num, true).length > 0;
      const empty = !skipped && !packed && searched && !(panel.sources.get(num) || []).length;
      const info = infoFor(panel, num);
      const disk = info && info.episodeCount ? `${info.episodeFileCount}/${info.episodeCount}` : '';
      let stateLabel = t('Auto');
      let tone = 'neutral';
      if (loading) { stateLabel = '…'; tone = 'neutral'; }
      else if (skipped) { stateLabel = t('Ignorée'); tone = 'muted'; }
      else if (packed) { stateLabel = t('Pack'); tone = 'pack'; }
      else if (inEpMode && epCount > 0) { stateLabel = t('✓ {count} ép.', { count: epCount }); tone = 'good'; }
      else if (picked) { stateLabel = t('✓ Choisie'); tone = 'good'; }
      else if (warned) { stateLabel = t('Pause'); tone = 'warn'; }
      else if (empty) { stateLabel = t('0 source'); tone = 'warn'; }
      else if (searched) { stateLabel = t('Auto'); tone = 'neutral'; }
      return `<button type="button" class="req-season-pill req-season-pill--${tone}${active ? ' is-active' : ''}${skipped ? ' is-skipped' : ''}" data-adm-action="select-season" data-season-num="${num}" aria-pressed="${active}">
        <span class="req-season-pill-top"><strong>S${num}</strong><span class="req-season-pill-state">${u.esc(stateLabel)}</span></span>
        ${disk ? `<span class="req-season-pill-disk">${u.esc(disk)}</span>` : ''}
      </button>`;
    }).join('');
    const unsearched = panel.seasons.filter((num) => !panel.skipped.has(num) && !packCovering(panel, num) && (!panel.sources.has(num) || panel.warnings.get(num))).length;
    const searchAllBtn = panel.searchingAll
      ? `<span class="req-search-all-live"><span class="small muted">${u.esc(panel.searchProgress || t('Recherche en cours…'))}</span><button type="button" class="adm-btn adm-btn--sm" data-adm-action="stop-search-all">${t('Arrêter')}</button></span>`
      : unsearched > 0
        ? `<button type="button" class="adm-btn" data-adm-action="search-all" title="${u.esc(t('Kino espace automatiquement les recherches pour éviter le blocage temporaire du site'))}"${panel.loading ? ' disabled' : ''}>${t('Tout rechercher ({count})', { count: unsearched })}</button>`
        : '';
    return `<div class="req-seasons-wrap">
      <div class="req-seasons-head">
        <span class="eyebrow">${t('Saisons ({count})', { count: panel.seasons.length })}</span>
        ${skipAllBtns(panel)}
        ${searchAllBtn}
      </div>
      <div class="req-seasons-bar" role="group" aria-label="${u.esc(t('Choisir une saison'))}">${pills}</div>
    </div>`;
  }

  function seasonControlsHTML(r, panel) {
    const u = ui();
    if (r.kind !== 'tv' || panel.season === null) return '';
    const info = infoFor(panel, panel.season);
    const disk = diskText(info);
    const skipped = panel.skipped.has(panel.season);
    const excludedFromPack = !skipped && panel.packExcluded.has(panel.season) && Boolean(rawPackCovering(panel, panel.season));
    const multi = panel.seasons && panel.seasons.length > 1;
    return `<div class="req-season-controls">
      <div class="req-season-meta">
        <strong>${t('Saison {number}', { number: panel.season })}</strong>
        ${disk ? `<span class="small muted">${u.esc(disk)}</span>` : ''}
      </div>
      <div class="req-season-btns">
        ${excludedFromPack ? `<button type="button" class="adm-btn adm-btn--sm" data-adm-action="include-in-pack">${t('Remettre dans le pack')}</button>` : ''}
        ${multi ? `<button type="button" class="adm-btn adm-btn--sm" data-adm-action="toggle-skip">${skipped ? t('Inclure cette saison') : t('Ignorer cette saison')}</button>` : ''}
      </div>
    </div>`;
  }

  function sourcesBlock(r, panel) {
    const u = ui();
    const season = panel.season;
    if (r.kind === 'tv' && season !== null && panel.skipped.has(season)) {
      return `<p class="adm-hint">${t('Cette saison est ignorée : Sonarr ne la surveillera pas et ne la téléchargera pas.')}</p>`;
    }
    const coveredBy = r.kind === 'tv' && season !== null ? packCovering(panel, season) : null;
    if (coveredBy) {
      return `<div class="req-pack-covered">
        <strong>${t('Couverte par le pack sélectionné ({range})', { range: u.esc(coveredBy.rangeLabel) })}</strong>
        <span class="adm-hint">${t('{title} — Sonarr importera automatiquement les épisodes de cette saison sans recherche en double.', { title: u.esc(coveredBy.title) })}</span>
        <div class="req-adm-actions">
          <button type="button" class="adm-btn adm-btn--sm" data-adm-action="exclude-from-pack">${t('Pas dans ce pack (choisir une autre source)')}</button>
        </div>
      </div>`;
    }
    const list = panel.sources.get(season);
    const warning = panel.warnings.get(season);
    if (panel.loading && !list) return u.loading(season !== null ? t('Recherche des sources pour la saison {number}…', { number: season }) : t('Recherche des sources sur tes sites… (jusqu’à deux minutes)'));
    if (panel.error) return `<p class="req-adm-error" role="alert">${u.esc(panel.error)}</p><div class="req-adm-actions">${u.button({ label: t('Réessayer'), action: 'retry-season' })}</div>`;
    if (!list) return '';
    if (!list.length) {
      if (warning) {
        return `<div class="req-adm-warn" role="alert">
          <p>${u.esc(warning)}</p>
          <div class="req-adm-actions">${u.button({ label: t('Réessayer'), action: 'retry-season' })}</div>
        </div>`;
      }
      return `<p>${season !== null ? t('Aucune source trouvée pour la saison {number}.', { number: season }) : t('Aucune source trouvée.')}</p>
        <p class="adm-hint">${t('Tu peux réessayer ou valider quand même : {app} cherchera de lui-même et téléchargera dès qu’une source apparaîtra.', { app: r.kind === 'movie' ? 'Radarr' : 'Sonarr' })}</p>
        <div class="req-adm-actions">${u.button({ label: t('Réessayer la recherche'), action: 'retry-season' })}</div>`;
    }
    const packs = r.kind === 'tv' ? list.filter((s) => s.fullSeason) : [];
    const epGroups = r.kind === 'tv' ? episodeGroups(list) : [];
    const inEpMode = r.kind === 'tv' && panel.epMode.has(season);

    if (inEpMode && epGroups.length) {
      const epMap = panel.epPicks.get(season) || new Map();
      const epRows = epGroups.map(({ ep, sources }) => {
        const checked = epMap.has(ep);
        const pickedGuid = epMap.get(ep) || sources[0].guid;
        const activeSrc = sources.find((s) => s.guid === pickedGuid) || sources[0];
        const selector = sources.length > 1
          ? `<select class="adm-input adm-select req-ep-select" data-ep-select="${ep}"${checked ? '' : ' disabled'}>${sources.map((s) => `<option value="${u.esc(s.guid)}"${s.guid === activeSrc.guid ? ' selected' : ''}>${u.esc(s.why)} — ${u.esc(s.indexer)}</option>`).join('')}</select>`
          : `<span class="req-ep-single"><strong>${u.esc(activeSrc.why)}</strong></span>`;
        return `<div class="req-ep-row${checked ? ' is-chosen' : ''}">
          <label class="req-ep-check"><input type="checkbox" data-ep-toggle="${ep}"${checked ? ' checked' : ''}><span>${t('Épisode {number}', { number: ep })}</span></label>
          <div class="req-ep-detail">${selector}<span class="adm-hint">${u.esc(activeSrc.title)} · ${u.esc(activeSrc.indexer)}</span></div>
        </div>`;
      }).join('');
      const allChecked = epGroups.every(({ ep }) => epMap.has(ep));
      return `<div class="req-ep-wrap">
        <div class="req-seasons-head">
          <span class="eyebrow">${n(epMap.size, 'Épisode par épisode ({picked}/{total} choisi)', 'Épisode par épisode ({picked}/{total} choisis)', { picked: epMap.size, total: epGroups.length })}</span>
          <div class="req-season-btns">
            <button type="button" class="adm-btn adm-btn--sm" data-adm-action="${allChecked ? 'ep-none' : 'ep-all'}">${allChecked ? t('Tout décocher') : t('Tout cocher')}</button>
            <button type="button" class="adm-btn adm-btn--sm" data-adm-action="ep-mode-off">${t('Mode saison / Auto')}</button>
          </div>
        </div>
        <p class="adm-hint">${t('Les épisodes cochés seront téléchargés immédiatement ; Sonarr continuera aussi de surveiller les épisodes suivants dès leur sortie.')}</p>
        <div class="req-ep-list">${epRows}</div>
      </div>`;
    }

    const hasFilter = r.kind === 'tv' && packs.length > 0 && packs.length < list.length;
    const visible = hasFilter && panel.packsOnly ? packs : list;
    const best = chosen(panel, season, r.kind === 'tv');
    const isAuto = r.kind === 'tv' && best === null;
    const noFullPack = r.kind === 'tv' && packs.length === 0;
    const name = `src-${r.id}-${season ?? 'film'}`;
    const epBtn = r.kind === 'tv' && epGroups.length > 0
      ? `<button type="button" class="dl-chip" data-adm-action="ep-mode-on">${t('Choisir épisode par épisode ({count})', { count: epGroups.length })}</button>`
      : '';
    const filterHTML = (hasFilter || epBtn)
      ? `<div class="req-packs-filter" role="group" aria-label="${u.esc(t('Filtrer les sources'))}">
          ${hasFilter ? `<button type="button" class="dl-chip" data-adm-action="packs-off" aria-pressed="${!panel.packsOnly}">${t('Tout ({count})', { count: list.length })}</button>
          <button type="button" class="dl-chip" data-adm-action="packs-on" aria-pressed="${panel.packsOnly}">${t('Saisons complètes ({count})', { count: packs.length })}</button>` : ''}
          ${epBtn}
        </div>`
      : '';
    const partialNotice = noFullPack && isAuto
      ? `<p class="adm-hint req-partial-hint">${n(epGroups.length || list.length, 'Saison en cours ou sans pack complet ({n} épisode trouvé) : Sonarr téléchargera automatiquement tous les épisodes disponibles et les suivants à leur sortie, ou clique sur « Choisir épisode par épisode ».', 'Saison en cours ou sans pack complet ({n} épisodes trouvés) : Sonarr téléchargera automatiquement tous les épisodes disponibles et les suivants à leur sortie, ou clique sur « Choisir épisode par épisode ».')}</p>`
      : '';
    const topPick = best && visible.some((s) => s.guid === best.guid) ? best : visible[0];
    const rows = panel.showAll
      ? `<div class="req-adm-sources">${visible.map((s) => sourceRow(s, !isAuto && best && s.guid === best.guid, name)).join('')}${r.kind === 'tv' ? autoRow(r, isAuto, name) : ''}</div>`
      : noFullPack && isAuto
        ? `<div class="req-adm-sources">${autoRow(r, true, name)}</div>
          ${visible.length ? `<button class="btn btn-ghost" type="button" data-adm-action="all">${t('Voir les sources individuelles ({count})', { count: visible.length })}</button>` : ''}`
        : `<div class="req-adm-sources">${sourceRow(topPick, !isAuto && best && topPick.guid === best.guid, name)}${r.kind === 'tv' ? autoRow(r, isAuto, name) : ''}</div>
          ${visible.length > 1 ? `<button class="btn btn-ghost" type="button" data-adm-action="all">${t('Voir les autres sources ({count})', { count: visible.length - 1 })}</button>` : ''}`;
    const heading = isAuto ? t('Recherche automatique') : best === list[0] ? t('Meilleure source') : t('Source choisie');
    return `${filterHTML}${partialNotice}<p class="eyebrow">${heading}</p>${rows}`;
  }

  function approveSummaryHTML(r, panel) {
    const u = ui();
    if (r.kind !== 'tv' || !panel.seasons || panel.seasons.length < 2) return '';
    const active = panel.seasons.filter((num) => !panel.skipped.has(num));
    if (!active.length) {
      return `<p class="req-approve-summary req-approve-summary--warn">${t('Aucune saison sélectionnée : inclus au moins une saison pour valider.')}</p>`;
    }
    const chosenPacks = selectedPackObjs(panel);
    const packed = active.filter((num) => Boolean(packCovering(panel, num)));
    const epSeasons = active.filter((num) => !packed.includes(num) && panel.epMode.has(num) && chosenList(panel, num, true).length > 0);
    const epTotal = epSeasons.reduce((sum, num) => sum + (panel.epPicks.get(num)?.size || 0), 0);
    const picked = active.filter((num) => !packed.includes(num) && !epSeasons.includes(num) && panel.sources.has(num) && chosenList(panel, num, true).length > 0);
    const auto = active.filter((num) => !packed.includes(num) && !epSeasons.includes(num) && !picked.includes(num));
    const skipped = panel.seasons.filter((num) => panel.skipped.has(num));
    const fmt = (arr) => arr.map((num) => `S${num}`).join(', ');
    const parts = [];
    if (chosenPacks.length) parts.push(n(chosenPacks.length, '{n} pack ({range})', '{n} packs ({range})', { range: chosenPacks.map((p) => p.rangeLabel).join(', ') }));
    if (picked.length) parts.push(t('{count} avec source choisie ({list})', { count: picked.length, list: fmt(picked) }));
    if (epSeasons.length) parts.push(n(epTotal, '{n} épisode choisi ({list})', '{n} épisodes choisis ({list})', { list: fmt(epSeasons) }));
    if (auto.length) parts.push(t('{count} en recherche auto ({list})', { count: auto.length, list: fmt(auto) }));
    if (skipped.length) parts.push(n(skipped.length, '{n} ignorée ({list})', '{n} ignorées ({list})', { list: fmt(skipped) }));
    return `<p class="req-approve-summary"><strong>${t('À valider :')}</strong> ${u.esc(parts.join(' · '))}</p>`;
  }

  function refuseForm(r) {
    const u = ui();
    const who = r.requesters.length > 1 ? t('les demandeurs') : r.requesters[0]?.name || t('le demandeur');
    return `<div class="req-adm-panel">
      <label class="adm-label" for="why-${u.esc(r.id)}">${t('Raison du refus (facultatif, visible par {who})', { who: u.esc(who) })}</label>
      <textarea class="adm-input" id="why-${u.esc(r.id)}" rows="2" maxlength="300"></textarea>
      <div class="req-adm-actions">
        ${u.button({ label: t('Confirmer le refus'), action: 'refuse-yes', variant: 'danger' })}
        ${u.button({ label: t('Annuler'), action: 'refuse-no' })}
      </div>
    </div>`;
  }

  /** Everything asked for is already on disk: say so, and offer to close the request rather than download it again. */
  function allOnDiskHTML(r, panel) {
    const u = ui();
    const info = panel.seasonInfo || [];
    const episodes = info.reduce((sum, s) => sum + s.episodeFileCount, 0);
    const seasons = info.length === 1 ? t('sa saison') : t('ses {count} saisons', { count: info.length });
    return `<div class="req-adm-panel">
      <p role="status">${n(episodes, '<strong>La série {title} est déjà complète sur le disque</strong> : {seasons}, {n} épisode, rien ne manque. Il n’y a rien à télécharger.', '<strong>La série {title} est déjà complète sur le disque</strong> : {seasons}, {n} épisodes, rien ne manque. Il n’y a rien à télécharger.', { title: u.esc(r.title), seasons: u.esc(seasons) })}</p>
      <p class="adm-hint">${t('« Clore » la marque comme disponible pour {names} sans rien télécharger. Si les fichiers ont un problème (mauvaise qualité, abîmés), « Retélécharger quand même » montre les sources.', { names: u.esc(r.requesters.map((x) => x.name).join(', ')) })}</p>
      <div class="req-adm-actions">
        ${panel.busy ? `<span class="muted">${t('Un instant…')}</span>` : `${u.button({ label: t('Clore : déjà disponible'), action: 'close', variant: 'primary' })}${u.button({ label: t('Retélécharger quand même'), action: 'force' })}${u.button({ label: t('Refuser'), action: 'refuse' })}`}
      </div>
    </div>`;
  }

  /** A series not out yet: what the sites find is something else (often the films), so say what to do. */
  function notAiredHTML(panel) {
    if (panel.notAired === null || panel.notAired === undefined) return '';
    const when = panel.notAired ? t('Cette série n’est pas encore sortie : premier épisode le {date}.', { date: dateFR.format(new Date(panel.notAired)) })
      : t('Cette série n’est pas encore sortie.');
    return `<div class="req-adm-warn" role="note"><p><strong>${ui().esc(when)}</strong> ${ui().esc(t('Les sources trouvées sont sans doute autre chose (les films, une autre série). Choisis « Laisser Sonarr chercher automatiquement » : il prendra les épisodes à leur sortie.'))}</p></div>`;
  }

  function panelHTML(r, panel) {
    const u = ui();
    if (panel.refusing) return refuseForm(r);
    if (panel.allOnDisk && !panel.force) return allOnDiskHTML(r, panel);
    const activeSeasons = panel.seasons ? panel.seasons.filter((num) => !panel.skipped.has(num)) : null;
    const noneActive = Boolean(activeSeasons && !activeSeasons.length);
    const withSource = selectedPackObjs(panel).length > 0 || (activeSeasons
      ? activeSeasons.some((num) => panel.sources.has(num) && chosenList(panel, num, true).length > 0)
      : [...panel.sources.values()].some((list) => list.length));
    const label = panel.busy ? t('Validation…') : withSource ? t('Valider et télécharger') : t('Valider : chercher automatiquement');
    return `<div class="req-adm-panel">
      ${notAiredHTML(panel)}
      ${packsBlockHTML(r, panel)}
      ${seasonBarHTML(panel)}
      ${seasonControlsHTML(r, panel)}
      ${sourcesBlock(r, panel)}
      ${approveSummaryHTML(r, panel)}
      ${panel.approveError ? `<p class="req-adm-error" role="alert">${u.esc(panel.approveError)}</p>` : ''}
      <div class="req-adm-actions">
        ${panel.loading || panel.busy || panel.searchingAll ? '' : u.button({ label, action: 'approve', variant: 'primary', disabled: noneActive })}
        ${panel.busy ? `<span class="muted">${label}</span>` : u.button({ label: t('Refuser'), action: 'refuse' })}
      </div>
    </div>`;
  }

  // ---------- Queue ----------

  function itemHTML(r) {
    const u = ui();
    const panel = state.open.get(r.id);
    const poster = r.poster ? `<img class="req-item-poster" src="${u.esc(r.poster)}" alt="" loading="lazy">`
      : `<span class="req-poster-blank" aria-hidden="true">${u.esc(r.title.slice(0, 1))}</span>`;
    const meta = [r.kind === 'movie' ? t('Film') : t('Série'), r.year, seasonsText(r)].filter(Boolean).join(' · ');
    const actions = panel ? '' : `<div class="req-adm-actions">${u.button({ label: t('Choisir la source'), action: 'open', variant: 'primary' })}${u.button({ label: t('Refuser'), action: 'refuse' })}</div>`;
    return `<li class="req-adm-item" data-id="${u.esc(r.id)}">
      <div class="req-adm-head">
        <span class="req-item-cover">${poster}</span>
        <div class="req-adm-main">
          <h3 class="req-adm-title">${u.esc(r.title)}</h3>
          <p class="small muted">${u.esc(meta)}</p>
          <p class="small">${u.esc(askersText(r))}</p>
          ${categoryHTML(r)}
        </div>
        ${actions}
      </div>
      ${panel ? panelHTML(r, panel) : ''}
    </li>`;
  }

  function recentHTML(items) {
    const u = ui();
    const done = items.filter((r) => r.status !== 'pending').slice(0, RECENT_MAX);
    const tone = { approved: 'good', downloading: 'good', incomplete: 'warn', available: 'good', refused: 'bad' };
    const shown = (r) => ['downloading', 'incomplete'].includes(r.status) && r.progress ? ` · ${Math.round(r.progress)} %` : '';
    // Nothing downloads any more and something is missing: asked again, it comes back to « Choisir la source ».
    const reask = (r) => (r.status === 'incomplete'
      ? `<span class="adm-hint">${t('Plus rien ne se télécharge.')}</span><span data-reask-id="${u.esc(r.id)}">${u.button({ label: t('Redemander'), action: 'reask' })}</span>` : '');
    return u.card({
      title: t('Déjà traitées'),
      body: u.table({
        columns: [{ label: t('Titre') }, { label: t('Demandé par') }, { label: t('État') }],
        rows: done.map((r) => [
          u.esc(r.title) + (r.reason ? `<span class="adm-hint">${t('« {name} »', { name: u.esc(r.reason) })}</span>` : ''),
          u.esc(r.requesters.map((x) => x.name).join(', ')),
          u.badge(R.statusOf(r).label + shown(r), r.problem ? 'warn' : tone[r.status] || 'neutral')
            + (r.problem ? `<span class="adm-hint">${t('{problem} (voir Radarr / Sonarr, Activité)', { problem: u.esc(r.problem) })}</span>` : '') + reask(r),
        ]),
        empty: t('Aucune demande traitée pour l’instant.'),
      }),
    });
  }

  function settingsHTML() {
    const u = ui();
    const s = state.settings;
    const free = s && Number.isInteger(s.freeGb) ? ` ${t('Aujourd’hui : {size} Go libres.', { size: s.freeGb.toLocaleString(window.KinoI18n.locale) })}` : '';
    return u.card({
      title: t('Espace disque'),
      body: `${u.field({ id: 'minFreeGb', label: t('Garder au moins (Go libres)'), type: 'number', min: 0, value: s?.minFreeGb ?? 50,
        hint: `${t('Un téléchargement qui ferait passer le disque sous ce seuil est refusé.')}${free}` })}
        <div class="req-adm-actions">${u.button({ label: t('Enregistrer'), action: 'save-space' })}</div>`,
    });
  }

  const RESOLUTIONS = [
    { value: 720, label: t('720p : léger') },
    { value: 1080, label: t('1080p : le bon équilibre (conseillé)') },
    { value: 2160, label: t('4K quand elle existe, sinon 1080p') },
  ];
  const MAX_SIZES = [10, 20, 40, 60, 100, 0].map((gb) => ({ value: gb, label: gb ? t('{size} Go', { size: gb }) : t('Pas de limite') }));

  /** The wanted quality: it orders the sources Kino proposes, and is what Sonarr looks for by itself. */
  function qualityHTML() {
    const u = ui();
    const s = state.settings;
    if (!s?.quality) return '';
    return u.card({
      title: t('Qualité voulue'),
      intro: t('Kino propose d’abord les sources de cette qualité. Pour une série, c’est aussi celle que Sonarr cherche tout seul pour les épisodes suivants. Les titres déjà ajoutés gardent leur qualité.'),
      body: `${u.select({ id: 'quality-movie', label: t('Films'), value: s.quality.movie, options: RESOLUTIONS,
          hint: t('Pour un film, compte environ 2 à 4 Go en 720p, 5 à 15 Go en 1080p, 15 à 60 Go en 4K.') })}
        ${u.select({ id: 'quality-tv', label: t('Séries'), value: s.quality.tv, options: RESOLUTIONS })}
        ${u.select({ id: 'max-movie-gb', label: t('Taille maximale d’un film'), value: s.maxMovieGb, options: MAX_SIZES,
          hint: t('Un film plus gros est proposé en dernier : tu peux toujours le choisir toi-même.') })}
        <div class="req-adm-actions">${u.button({ label: t('Enregistrer'), action: 'save-quality' })}</div>`,
    });
  }

  function draw(view) {
    const u = ui();
    const waiting = state.items.filter((r) => r.status === 'pending');
    view.innerHTML = u.header({ title: t('Demandes'), intro: INTRO })
      + `<p class="req-adm-legal" role="note">${u.esc(LEGAL)}</p>`
      + u.card({
        title: waiting.length ? t('En attente ({count})', { count: waiting.length }) : t('En attente'),
        body: waiting.length ? `<ul class="req-adm-list">${waiting.map(itemHTML).join('')}</ul>`
          : u.empty({ title: t('Aucune demande en attente'), text: t('Quand un profil demande un film ou une série, la demande arrive ici.') }),
      })
      + recentHTML(state.items) + qualityHTML() + settingsHTML();
  }

  function redraw(view, id) {
    const r = state.items.find((x) => x.id === id);
    const li = view.querySelector(`.req-adm-item[data-id="${CSS.escape(id)}"]`);
    if (r && li) li.outerHTML = itemHTML(r);
    else draw(view);
  }

  const setPanel = (view, id, change) => {
    state.open.set(id, { ...(state.open.get(id) || blankPanel()), ...change });
    redraw(view, id);
  };

  // ---------- Actions ----------

  /** « Tout ignorer » / « Tout inclure » for a series of 3 seasons or more (2: the per-season button is enough). */
  function skipAllBtns(panel) {
    if (panel.seasons.length < 3) return '';
    const all = panel.seasons.every((num) => panel.skipped.has(num));
    const none = panel.seasons.every((num) => !panel.skipped.has(num));
    return `<span class="req-skip-all">${all ? '' : `<button type="button" class="adm-btn adm-btn--sm" data-adm-action="skip-all" title="${u.esc(t('Puis « Inclure cette saison » sur celles que tu veux'))}">${t('Tout ignorer')}</button>`}${none ? '' : `<button type="button" class="adm-btn adm-btn--sm" data-adm-action="include-all">${t('Tout inclure')}</button>`}</span>`;
  }

  function initSkipped(panel, seasonInfo) {
    if (panel.seasonInfo || !Array.isArray(seasonInfo) || seasonInfo.length < 2) return panel.skipped;
    const complete = seasonInfo.filter((s) => s.episodeCount > 0 && s.episodeFileCount >= s.episodeCount).map((s) => s.number);
    // Auto-skip seasons already 100% on disk, unless every requested season is already complete.
    if (!complete.length || complete.length >= seasonInfo.length) return panel.skipped;
    return new Set(complete);
  }

  async function load(view, id, season, { refresh = false } = {}) {
    const prev = state.open.get(id);
    if (refresh && prev) {
      const sources = new Map(prev.sources);
      sources.delete(season);
      const warnings = new Map(prev.warnings);
      warnings.delete(season);
      setPanel(view, id, { sources, warnings, loading: true, loadingSeason: season, error: '', showAll: false, packsOnly: false });
    } else {
      setPanel(view, id, { loading: true, loadingSeason: season, error: '', showAll: false, packsOnly: false });
    }
    try {
      const out = await R.sources(id, season, { refresh, force: Boolean(prev?.force) });
      const current = state.open.get(id);
      if (!current) return;
      const sources = new Map(current.sources).set(out.season, out.sources);
      const warnings = new Map(current.warnings);
      if (out.indexerWarning) warnings.set(out.season, out.indexerWarning);
      else warnings.delete(out.season);
      const skipped = initSkipped(current, out.seasonInfo);
      setPanel(view, id, {
        loading: false,
        loadingSeason: null,
        seasons: out.seasons,
        seasonInfo: out.seasonInfo || current.seasonInfo,
        allOnDisk: Boolean(out.allOnDisk),
        notAired: out.notAired ?? null,
        season: out.season,
        sources,
        warnings,
        skipped,
      });
      if (!out.allOnDisk && out.seasons && out.seasons.length >= 2 && current.packs === null && !current.packsLoading) {
        loadPacks(view, id);
      }
    } catch (err) {
      if (state.open.has(id)) setPanel(view, id, { loading: false, loadingSeason: null, error: err.message });
    }
  }

  async function loadPacks(view, id, { refresh = false } = {}) {
    if (!state.open.has(id)) return;
    setPanel(view, id, { packsLoading: true });
    try {
      const out = await R.packs(id, { refresh });
      if (!view.isConnected || !state.open.has(id)) return;
      setPanel(view, id, { packsLoading: false, packs: out.packs || [] });
    } catch {
      if (view.isConnected && state.open.has(id)) setPanel(view, id, { packsLoading: false, packs: [] });
    }
  }

  async function searchAll(view, id) {
    const start = state.open.get(id);
    if (!start || !start.seasons || start.searchingAll) return;
    const todo = start.seasons.filter((num) => !start.skipped.has(num) && !packCovering(start, num) && (!start.sources.has(num) || start.warnings.get(num)));
    if (!todo.length) return;
    setPanel(view, id, { searchingAll: true, cancelSearchAll: false, searchProgress: `0 / ${todo.length}`, error: '' });
    let done = 0;
    for (const num of todo) {
      const curBefore = state.open.get(id);
      if (!view.isConnected || !curBefore || curBefore.cancelSearchAll) break;
      done += 1;
      setPanel(view, id, { loadingSeason: num, searchProgress: `S${num} (${done}/${todo.length})…` });
      try {
        const out = await R.sources(id, num, { refresh: Boolean(curBefore.warnings.get(num)) });
        const cur = state.open.get(id);
        if (!cur) return;
        const sources = new Map(cur.sources).set(out.season, out.sources);
        const warnings = new Map(cur.warnings);
        if (out.indexerWarning) warnings.set(out.season, out.indexerWarning);
        else warnings.delete(out.season);
        setPanel(view, id, { sources, warnings, seasonInfo: out.seasonInfo || cur.seasonInfo });
        if (out.rateLimited) {
          ui().toast(t('Recherche mise en pause : le site limite le nombre de requêtes rapprochées.'), 'bad');
          break;
        }
      } catch (err) {
        if (state.open.has(id)) setPanel(view, id, { error: t('Saison {number} : {error}', { number: num, error: err.message }) });
      }
    }
    if (view.isConnected && state.open.has(id)) {
      setPanel(view, id, { searchingAll: false, cancelSearchAll: false, loadingSeason: null, searchProgress: '' });
    }
  }

  async function approve(view, id) {
    const r = state.items.find((x) => x.id === id);
    const panel = state.open.get(id) || blankPanel();
    const activeSeasons = r?.kind === 'tv' && panel.seasons
      ? panel.seasons.filter((num) => !panel.skipped.has(num))
      : null;
    if (activeSeasons && !activeSeasons.length) {
      ui().toast(t('Inclus au moins une saison avant de valider.'), 'bad');
      return;
    }
    const activeSet = activeSeasons ? new Set(activeSeasons) : null;
    const packsPayload = selectedPackObjs(panel)
      .map((p) => ({
        guid: p.guid,
        indexerId: p.indexerId,
        seasons: p.seasons.filter((num) => (!activeSet || activeSet.has(num)) && !panel.packExcluded.has(num)),
      }))
      .filter((p) => p.seasons.length >= 2);
    const coveredByPacks = new Set(packsPayload.flatMap((p) => p.seasons));
    const keys = (activeSeasons || [...panel.sources.keys()]).filter((k) => !coveredByPacks.has(k));
    const picks = keys.filter((k) => panel.sources.has(k))
      .flatMap((season) => chosenList(panel, season, r?.kind === 'tv'))
      .map((s) => ({ guid: s.guid, indexerId: s.indexerId, season: s.season }));
    setPanel(view, id, { busy: true, approveError: '' });
    try {
      const updated = await R.approve(id, picks, activeSeasons || undefined, packsPayload);
      state.items = state.items.map((x) => (x.id === id ? updated : x));
      state.open.delete(id);
      ui().toast(t('« {title} » est validé : le téléchargement commence.', { title: updated.title }), 'good');
      draw(view);
      R.paintAdminBadge({ fresh: true }).catch(() => {});
    } catch (err) {
      setPanel(view, id, { busy: false, approveError: err.message });
      ui().toast(err.message, 'bad');
    }
  }

  async function refuse(view, id, reason) {
    try {
      const updated = await R.refuse(id, reason);
      state.items = state.items.map((r) => (r.id === id ? updated : r));
      state.open.delete(id);
      ui().toast(t('La demande « {title} » est refusée.', { title: updated.title }), 'neutral');
      draw(view);
      R.paintAdminBadge({ fresh: true }).catch(() => {});
    } catch (err) {
      ui().toast(err.message, 'bad');
    }
  }

  async function close(view, id) {
    setPanel(view, id, { busy: true });
    try {
      const updated = await R.close(id);
      state.items = state.items.map((r) => (r.id === id ? updated : r));
      state.open.delete(id);
      ui().toast(t('« {title} » est marquée disponible : rien n’a été téléchargé.', { title: updated.title }), 'good');
      draw(view);
      R.paintAdminBadge({ fresh: true }).catch(() => {});
    } catch (err) {
      if (state.open.has(id)) setPanel(view, id, { busy: false });
      ui().toast(err.message, 'bad');
    }
  }

  async function saveSpace(view) {
    const raw = (view.querySelector('#minFreeGb')?.value ?? '').trim();
    const value = Number(raw);
    if (!raw || !Number.isFinite(value) || value < 0) {
      ui().toast(t('Indique un nombre de Go libres (0 ou plus).'), 'bad');
      return;
    }
    try {
      state.settings = await R.saveSettings({ minFreeGb: Math.round(value) });
      if (!view.isConnected) return;
      ui().toast(t('Seuil d’espace disque enregistré.'), 'good');
      draw(view);
    } catch (err) {
      if (view.isConnected) ui().toast(err.message, 'bad');
    }
  }

  async function saveQuality(view) {
    const pick = (id) => Number(view.querySelector(`#${id}`)?.value);
    try {
      state.settings = await R.saveSettings({ quality: { movie: pick('quality-movie'), tv: pick('quality-tv') }, maxMovieGb: pick('max-movie-gb') });
      // Sources already shown were ranked with the old choice.
      state.open = new Map();
      ui().toast(t('Qualité voulue enregistrée.'), 'good');
      draw(view);
    } catch (err) {
      ui().toast(err.message, 'bad');
    }
  }

  function onClick(view, e) {
    const btn = e.target.closest('[data-adm-action]');
    if (!btn) return;
    const action = btn.dataset.admAction;
    if (action === 'save-space') return saveSpace(view);
    if (action === 'save-quality') return saveQuality(view);
    if (action === 'reask') return reask(view, btn.closest('[data-reask-id]')?.dataset.reaskId);
    const id = btn.closest('.req-adm-item')?.dataset.id;
    if (!id) return;
    const panel = state.open.get(id) || blankPanel();
    if (action === 'open') return load(view, id, null);
    if (action === 'approve') return approve(view, id);
    if (action === 'close') return close(view, id);
    if (action === 'force') {
      setPanel(view, id, { force: true, allOnDisk: false, skipped: new Set() });
      return load(view, id, panel.season);
    }
    if (action === 'all') return setPanel(view, id, { showAll: true });
    if (action === 'all-packs') return setPanel(view, id, { showAllPacks: true });
    if (action === 'packs-on') return setPanel(view, id, { packsOnly: true });
    if (action === 'packs-off') return setPanel(view, id, { packsOnly: false });
    if (action === 'search-all') return searchAll(view, id);
    if (action === 'stop-search-all') return setPanel(view, id, { cancelSearchAll: true });
    if (action === 'retry-season') return load(view, id, panel.season, { refresh: true });
    if (action === 'select-season') {
      const season = Number(btn.dataset.seasonNum);
      if (!Number.isInteger(season)) return;
      if (panel.sources.has(season) || panel.skipped.has(season) || packCovering(panel, season)) {
        return setPanel(view, id, { season, showAll: false, packsOnly: false, error: '' });
      }
      return load(view, id, season);
    }
    // « Tout ignorer » then « Inclure cette saison » on the few wanted: quicker than ignoring 20 seasons one by one.
    if (action === 'skip-all') return setPanel(view, id, { skipped: new Set(panel.seasons) });
    if (action === 'include-all') {
      setPanel(view, id, { skipped: new Set() });
      if (panel.season !== null && !panel.sources.has(panel.season)) return load(view, id, panel.season);
      return;
    }
    if (action === 'toggle-skip') {
      if (panel.season === null) return;
      const skipped = new Set(panel.skipped);
      const willInclude = skipped.has(panel.season);
      if (willInclude) skipped.delete(panel.season);
      else skipped.add(panel.season);
      setPanel(view, id, { skipped });
      if (willInclude && !panel.sources.has(panel.season)) return load(view, id, panel.season);
      return;
    }
    if (action === 'exclude-from-pack') {
      if (panel.season === null) return;
      const packExcluded = new Set(panel.packExcluded).add(panel.season);
      setPanel(view, id, { packExcluded });
      if (!panel.sources.has(panel.season)) return load(view, id, panel.season);
      return;
    }
    if (action === 'include-in-pack') {
      if (panel.season === null) return;
      const packExcluded = new Set(panel.packExcluded);
      packExcluded.delete(panel.season);
      return setPanel(view, id, { packExcluded });
    }
    if (action === 'ep-mode-on') {
      if (panel.season === null) return;
      const epMode = new Set(panel.epMode).add(panel.season);
      const epPicks = new Map(panel.epPicks);
      if (!epPicks.has(panel.season)) {
        const init = new Map();
        for (const g of episodeGroups(panel.sources.get(panel.season) || [])) init.set(g.ep, g.sources[0].guid);
        epPicks.set(panel.season, init);
      }
      return setPanel(view, id, { epMode, epPicks });
    }
    if (action === 'ep-mode-off') {
      if (panel.season === null) return;
      const epMode = new Set(panel.epMode);
      epMode.delete(panel.season);
      return setPanel(view, id, { epMode });
    }
    if (action === 'ep-all' || action === 'ep-none') {
      if (panel.season === null) return;
      const epPicks = new Map(panel.epPicks);
      const next = new Map();
      if (action === 'ep-all') {
        const prev = epPicks.get(panel.season) || new Map();
        for (const g of episodeGroups(panel.sources.get(panel.season) || [])) {
          next.set(g.ep, prev.get(g.ep) || g.sources[0].guid);
        }
      }
      epPicks.set(panel.season, next);
      return setPanel(view, id, { epPicks });
    }
    if (action === 'refuse') {
      setPanel(view, id, { refusing: true });
      return view.querySelector(`#why-${CSS.escape(id)}`)?.focus();
    }
    if (action === 'refuse-no') {
      if (!panel.sources.size && !panel.loading) { state.open.delete(id); return redraw(view, id); }
      return setPanel(view, id, { refusing: false });
    }
    if (action === 'refuse-yes') return refuse(view, id, view.querySelector(`#why-${CSS.escape(id)}`)?.value || '');
  }

  /** An incomplete request asked again: back among those to approve, its sources opened. */
  async function reask(view, id) {
    const r = state.items.find((x) => x.id === id);
    if (!r) return;
    try {
      const { request } = await R.ask(r.kind, r.tmdbId, r.kind === 'tv' ? r.seasons : null);
      state.items = state.items.map((x) => (x.id === request.id ? request : x));
      draw(view);
      ui().toast(t('« {title} » est redemandé : choisis une source.', { title: request.title }), 'good');
      if (request.status === 'pending') {
        load(view, request.id, null);
        view.querySelector(`.req-adm-item[data-id="${CSS.escape(request.id)}"]`)?.scrollIntoView({ block: 'start' });
      }
    } catch (err) {
      ui().toast(err.message, 'bad');
    }
  }

  async function recategorize(view, id, category) {
    try {
      const updated = await R.setCategory(id, category);
      state.items = state.items.map((r) => (r.id === id ? updated : r));
      const name = state.categories.find((c) => c.id === category)?.name || category;
      ui().toast(t('« {title} » ira dans {name}.', { title: updated.title, name }), 'good');
    } catch (err) {
      ui().toast(err.message, 'bad');
    }
    redraw(view, id);
  }

  function onChange(view, e) {
    const id = e.target.closest('.req-adm-item')?.dataset.id;
    if (id && e.target.matches('[data-category]')) return recategorize(view, id, e.target.value);
    const panel = id && state.open.get(id);
    if (!panel) return;
    if (e.target.matches('[data-season]')) {
      const season = Number(e.target.value);
      if (panel.sources.has(season)) setPanel(view, id, { season });
      else load(view, id, season);
    } else if (e.target.matches('[data-pick]')) {
      setPanel(view, id, { picks: new Map(panel.picks).set(panel.season, e.target.value) });
    } else if (e.target.matches('[data-pack-pick]')) {
      const selectedPacks = new Set(panel.selectedPacks);
      if (e.target.checked) selectedPacks.add(e.target.value);
      else selectedPacks.delete(e.target.value);
      setPanel(view, id, { selectedPacks, packExcluded: selectedPacks.size ? panel.packExcluded : new Set() });
    } else if (e.target.matches('[data-ep-toggle]')) {
      const ep = Number(e.target.dataset.epToggle);
      if (!Number.isInteger(ep) || panel.season === null) return;
      const epPicks = new Map(panel.epPicks);
      const cur = new Map(epPicks.get(panel.season) || []);
      if (e.target.checked) {
        const group = episodeGroups(panel.sources.get(panel.season) || []).find((g) => g.ep === ep);
        if (group?.sources[0]) cur.set(ep, group.sources[0].guid);
      } else {
        cur.delete(ep);
      }
      epPicks.set(panel.season, cur);
      setPanel(view, id, { epPicks });
    } else if (e.target.matches('[data-ep-select]')) {
      const ep = Number(e.target.dataset.epSelect);
      if (!Number.isInteger(ep) || panel.season === null) return;
      const epPicks = new Map(panel.epPicks);
      const cur = new Map(epPicks.get(panel.season) || []);
      cur.set(ep, e.target.value);
      epPicks.set(panel.season, cur);
      setPanel(view, id, { epPicks });
    }
  }

  async function render(view, ctx) {
    const u = ctx.ui;
    view.innerHTML = u.loading(t('Chargement des demandes…'));
    if (!(await R.available())) {
      if (!ctx.isCurrent()) return;
      view.innerHTML = u.header({ title: t('Demandes'), intro: INTRO }) + u.empty({
        title: t('Les demandes ne sont pas activées'),
        text: t('Le service des demandes ne répond pas, ou il manque la clé TMDb. Voir docker/README.md, « Requests and downloads ».'),
      });
      return;
    }
    try {
      const [items, settings, cats] = await Promise.all([
        R.list({ all: true }), R.settings().catch(() => null), R.categories().catch(() => null),
      ]);
      if (!ctx.isCurrent()) return;
      state = { items, settings, categories: cats?.categories || [], open: new Map() };
    } catch (err) {
      if (ctx.isCurrent()) view.innerHTML = u.error(asError(err));
      return;
    }
    draw(view);
    view.addEventListener('click', (e) => onClick(view, e));
    view.addEventListener('change', (e) => onChange(view, e));
    R.paintAdminBadge({ fresh: true }).catch(() => {});
    const target = state.items.find((r) => r.id === ctx.arg && r.status === 'pending');
    if (target) {
      load(view, target.id, null);
      view.querySelector(`.req-adm-item[data-id="${CSS.escape(target.id)}"]`)?.scrollIntoView({ block: 'start' });
    }
  }

  window.KinoAdmin.register({ id: 'requests', group: 'Gestion', label: t('Demandes'), order: 15, icon: ICON, render });
})();
