// Kino administration: overview, activity log, scheduled tasks and server logs.
// Registers the sections `overview`, `activity`, `tasks` and `logs` with window.KinoAdmin.
(function () {
  'use strict';

  const { t, n } = window.KinoI18n;
  const A = window.KinoAdmin;
  if (!A) return;

  const TICKS_PER_SECOND = 10000000;
  const ACTIVE_WITHIN_SECONDS = 960;
  const RECENT_ACTIVITY = 8;
  const ACTIVITY_PAGE_SIZE = 25;
  const TASKS_REFRESH_MS = 5000;
  const SESSIONS_REFRESH_MS = 10000;
  const LOG_MAX_LINES = 5000;

  const ICONS = {
    overview: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/></svg>',
    activity: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 12h-4l-3 9L9 3l-3 9H2"/></svg>',
    tasks: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 3"/></svg>',
    logs: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M8 13h8M8 17h5"/></svg>',
    restart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/></svg>',
    power: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2v10"/><path d="M18.4 6.6a9 9 0 1 1-12.8 0"/></svg>',
    download: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12M7 10l5 5 5-5M5 21h14"/></svg>',
  };

  const TRANSCODE_REASONS = {
    ContainerNotSupported: t('format de fichier non lu par l’appareil'),
    VideoCodecNotSupported: t('format vidéo non lu par l’appareil'),
    AudioCodecNotSupported: t('format audio non lu par l’appareil'),
    SubtitleCodecNotSupported: t('sous-titres à incruster dans l’image'),
    AudioIsExternal: t('piste audio dans un fichier séparé'),
    SecondaryAudioNotSupported: t('piste audio secondaire non gérée'),
    VideoProfileNotSupported: t('profil vidéo non géré'),
    VideoLevelNotSupported: t('niveau vidéo trop élevé pour l’appareil'),
    VideoResolutionNotSupported: t('résolution trop élevée pour l’appareil'),
    VideoBitDepthNotSupported: t('profondeur de couleur non gérée (10 bits)'),
    VideoFramerateNotSupported: t('nombre d’images par seconde non géré'),
    RefFramesNotSupported: t('encodage vidéo trop complexe pour l’appareil'),
    AnamorphicVideoNotSupported: t('vidéo anamorphique non gérée'),
    InterlacedVideoNotSupported: t('vidéo entrelacée non gérée'),
    AudioChannelsNotSupported: t('trop de canaux audio pour l’appareil'),
    AudioProfileNotSupported: t('profil audio non géré'),
    AudioSampleRateNotSupported: t('fréquence audio non gérée'),
    AudioBitDepthNotSupported: t('résolution audio non gérée'),
    ContainerBitrateExceedsLimit: t('débit trop élevé pour la connexion ou la limite fixée'),
    VideoBitrateNotSupported: t('débit vidéo trop élevé'),
    AudioBitrateNotSupported: t('débit audio trop élevé'),
    UnknownVideoStreamInfo: t('informations vidéo inconnues'),
    UnknownAudioStreamInfo: t('informations audio inconnues'),
    DirectPlayError: t('la lecture directe a échoué'),
    VideoRangeTypeNotSupported: t('HDR ou Dolby Vision non géré par l’appareil'),
    VideoCodecTagNotSupported: t('variante du format vidéo non gérée'),
    StreamCountExceedsLimit: t('trop de pistes dans le fichier'),
    VideoRotationNotSupported: t('vidéo pivotée non gérée'),
  };

  const HW_ACCEL = {
    nvenc: t('carte graphique NVIDIA'), qsv: 'Intel Quick Sync', vaapi: 'VA-API', amf: t('carte graphique AMD'),
    videotoolbox: 'VideoToolbox', v4l2m2m: 'V4L2', rkmpp: 'Rockchip',
  };

  const SEVERITY = {
    Trace: [t('Détail'), 'neutral'], Debug: [t('Détail'), 'neutral'], Information: [t('Info'), 'neutral'],
    Warning: [t('Attention'), 'warn'], Error: [t('Erreur'), 'bad'], Critical: [t('Critique'), 'bad'], None: [t('Info'), 'neutral'],
  };

  const TASK_STATUS = {
    Completed: [t('Réussie'), 'good'], Failed: [t('Échec'), 'bad'], Cancelled: [t('Arrêtée'), 'warn'], Aborted: [t('Interrompue'), 'bad'],
  };

  const CATEGORIES = {
    Library: t('Bibliothèque'), Maintenance: t('Entretien'), Application: t('Application'), 'Live TV': t('Télévision en direct'),
    Trickplay: t('Aperçus de navigation'), Subtitles: t('Sous-titres'), Metadata: t('Métadonnées'), Plugins: t('Extensions'),
  };

  // ---------- Formatting ----------

  const locale = () => window.KinoI18n.locale;
  const nf = { format: (value) => new Intl.NumberFormat(locale()).format(value) };
  const rtf = { format: (value, unit) => new Intl.RelativeTimeFormat(locale(), { numeric: 'auto' }).format(value, unit) };
  const dtf = { format: (date) => new Intl.DateTimeFormat(locale(), { dateStyle: 'medium', timeStyle: 'short' }).format(date) };
  const RELATIVE_STEPS = [[60, 'second'], [60, 'minute'], [24, 'hour'], [7, 'day'], [4.35, 'week'], [12, 'month'], [Infinity, 'year']];

  function toDate(iso) {
    const d = iso ? new Date(iso) : null;
    return d && !Number.isNaN(d.getTime()) && d.getFullYear() > 1 ? d : null;
  }

  /** "il y a 5 minutes", "hier", "il y a 3 semaines". */
  function relative(iso) {
    const d = toDate(iso);
    if (!d) return t('jamais');
    let value = (d.getTime() - Date.now()) / 1000;
    if (Math.abs(value) < 45) return t('à l’instant');
    for (const [size, unit] of RELATIVE_STEPS) {
      if (Math.abs(value) < size) return rtf.format(Math.round(value), unit);
      value /= size;
    }
    return dtf.format(d);
  }

  const fullDate = (iso) => { const d = toDate(iso); return d ? dtf.format(d) : ''; };

  function duration(ms) {
    if (!Number.isFinite(ms) || ms < 0) return '';
    const s = Math.round(ms / 1000);
    if (s < 1) return t('moins d’une seconde');
    if (s < 60) return `${s} s`;
    const m = Math.floor(s / 60);
    if (m < 60) return `${m} min ${String(s % 60).padStart(2, '0')} s`;
    return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`;
  }

  function clock(ticks) {
    const total = Math.max(0, Math.floor((ticks || 0) / TICKS_PER_SECOND));
    const h = Math.floor(total / 3600);
    const mm = String(Math.floor((total % 3600) / 60)).padStart(h ? 2 : 1, '0');
    const ss = String(total % 60).padStart(2, '0');
    return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
  }

  function fileSize(bytes) {
    const size = Number(bytes) || 0;
    if (size < 1024) return `${nf.format(size)} ${t('o')}`;
    const units = [t('Ko'), t('Mo'), t('Go')];
    let v = size / 1024;
    let i = 0;
    while (v >= 1024 && i < units.length - 1) { v /= 1024; i += 1; }
    return `${v.toLocaleString(locale(), { maximumFractionDigits: 1 })} ${units[i]}`;
  }

  function safeDecode(value) {
    try { return decodeURIComponent(value); } catch { return value; }
  }

  // ---------- Shared helpers ----------

  /** Wraps a section in a fresh element so click listeners never pile up across renders. */
  function mount(view, html) {
    view.innerHTML = `<div class="adm-section">${html}</div>`;
    return view.firstElementChild;
  }

  /** Routes clicks on [data-adm-action] ("name" or "name:arg") to handlers[name](arg, button). */
  function onActions(root, handlers) {
    root.addEventListener('click', (event) => {
      const button = event.target.closest('[data-adm-action]');
      if (!button || !root.contains(button)) return;
      const raw = button.getAttribute('data-adm-action') || '';
      const at = raw.indexOf(':');
      const name = at < 0 ? raw : raw.slice(0, at);
      const handler = handlers[name];
      if (!handler) return;
      event.preventDefault();
      handler(at < 0 ? '' : raw.slice(at + 1), button);
    });
  }

  /** Runs `fn` every `ms` while the section is on screen and `fn` returns true. */
  function poll(ctx, ms, fn) {
    const tick = async () => {
      if (!ctx.isCurrent()) return;
      let again = false;
      try { again = await fn(); } catch { again = true; }
      if (again && ctx.isCurrent()) setTimeout(tick, ms);
    };
    setTimeout(tick, ms);
  }

  /** Disables a button while an async action runs. */
  async function busy(button, work) {
    if (button) button.disabled = true;
    try { return await work(); } finally { if (button && button.isConnected) button.disabled = false; }
  }

  function errorMessage(err) {
    return (err && err.message) || t('Une erreur inattendue est survenue.');
  }

  // ---------- Overview ----------

  function serverCard(ui, info, folders) {
    const lines = [
      [t('Nom'), info.ServerName || t('Sans nom')],
      [t('Version'), info.Version ? `${info.ProductName || t('Serveur')} ${info.Version}` : t('Inconnue')],
      [t('Système'), [info.OperatingSystemDisplayName || info.OperatingSystem, info.SystemArchitecture].filter(Boolean).join(' · ') || t('Inconnu')],
    ];
    if (Array.isArray(folders)) lines.push([t('Bibliothèques'), n(folders.length, '{n} bibliothèque', '{n} bibliothèques', { n: nf.format(folders.length) })]);
    const notes = [];
    if (info.HasPendingRestart) notes.push(ui.badge(t('Redémarrage nécessaire pour appliquer des changements'), 'warn'));
    if (info.HasUpdateAvailable) notes.push(ui.badge(t('Mise à jour disponible'), 'good'));
    const body = `<dl class="adm-facts">${lines.map(([k, v]) => `<dt>${ui.esc(k)}</dt><dd>${ui.esc(v)}</dd>`).join('')}</dl>`
      + (notes.length ? `<p>${notes.join(' ')}</p>` : '');
    return ui.card({ title: t('Le serveur'), intro: t('Son nom, sa version et la machine sur laquelle il tourne.'), body });
  }

  function countsCard(ui, counts) {
    const items = [
      [t('Films'), counts.MovieCount], [t('Séries'), counts.SeriesCount], [t('Épisodes'), counts.EpisodeCount],
    ];
    const body = `<dl class="adm-stats">${items.map(([k, v]) => `<div><dt>${ui.esc(k)}</dt><dd>${ui.esc(nf.format(v || 0))}</dd></div>`).join('')}</dl>`;
    return ui.card({ title: t('Ta collection'), intro: t('Ce que le serveur a trouvé dans tes bibliothèques.'), body });
  }

  function sessionTitle(item) {
    if (!item) return '';
    if (item.Type === 'Episode') {
      const code = item.ParentIndexNumber != null && item.IndexNumber != null
        ? ` · S${String(item.ParentIndexNumber).padStart(2, '0')}E${String(item.IndexNumber).padStart(2, '0')}` : '';
      return `${item.SeriesName || t('Série')}${code} · ${item.Name || ''}`;
    }
    return item.ProductionYear ? `${item.Name} (${item.ProductionYear})` : item.Name || t('Titre inconnu');
  }

  function playMethodCell(ui, s) {
    const method = s.PlayState && s.PlayState.PlayMethod;
    const tc = s.TranscodingInfo;
    const transcoding = method === 'Transcode' || (tc && (tc.IsVideoDirect === false || tc.IsAudioDirect === false));
    if (!transcoding) {
      return method === 'DirectStream'
        ? `${ui.badge(t('Lecture directe'), 'good')}<div class="adm-hint">${t('Seule l’enveloppe du fichier est adaptée, l’image reste intacte.')}</div>`
        : `${ui.badge(t('Lecture directe'), 'good')}<div class="adm-hint">${t('Le fichier est lu tel quel, sans effort pour le serveur.')}</div>`;
    }
    const reasons = ((tc && tc.TranscodeReasons) || []).map((r) => TRANSCODE_REASONS[r] || r);
    const accel = tc && HW_ACCEL[tc.HardwareAccelerationType];
    const why = reasons.length ? t('Pourquoi : {reasons}.', { reasons: reasons.join(', ') }) : t('Le serveur convertit la vidéo pour cet appareil.');
    return `${ui.badge(t('Conversion'), 'warn')}<div class="adm-hint">${ui.esc(why)}${accel ? ` ${ui.esc(t('Accélérée par : {accel}.', { accel }))}` : ` ${t('Faite par le processeur.')}`}</div>`;
  }

  function progressCell(ui, s) {
    const pos = (s.PlayState && s.PlayState.PositionTicks) || 0;
    const total = (s.NowPlayingItem && s.NowPlayingItem.RunTimeTicks) || 0;
    const pct = total ? Math.min(100, Math.round((pos / total) * 100)) : 0;
    const paused = s.PlayState && s.PlayState.IsPaused ? ` · ${t('en pause')}` : '';
    const label = total ? t('{current} sur {total} ({pct} %){paused}', { current: clock(pos), total: clock(total), pct, paused }) : `${clock(pos)}${paused}`;
    return `<progress max="100" value="${pct}" aria-label="${ui.esc(label)}"></progress><div class="adm-hint">${ui.esc(label)}</div>`;
  }

  function sessionsBody(ui, sessions) {
    const watching = (sessions || []).filter((s) => s.NowPlayingItem);
    if (!watching.length) {
      const connected = (sessions || []).length;
      return ui.empty({
        title: t('Personne ne regarde en ce moment'),
        text: connected ? t('{devices}, mais aucune lecture en cours.', { devices: n(connected, '{n} appareil connecté', '{n} appareils connectés', { n: nf.format(connected) }) }) : t('Aucun appareil connecté récemment.'),
      });
    }
    return ui.table({
      columns: [{ label: t('Titre') }, { label: t('Qui') }, { label: t('Progression') }, { label: t('Lecture|réglages') }],
      rows: watching.map((s) => [
        ui.esc(sessionTitle(s.NowPlayingItem)),
        `${ui.esc(s.UserName || t('Inconnu'))}<div class="adm-hint">${ui.esc([s.DeviceName, s.Client].filter(Boolean).join(' · '))}</div>`,
        progressCell(ui, s),
        playMethodCell(ui, s),
      ]),
    });
  }

  function sessionsCard(ui, sessionsResult) {
    const body = sessionsResult.status === 'fulfilled' ? sessionsBody(ui, sessionsResult.value) : ui.error(sessionsResult.reason);
    return ui.card({
      title: t('En train de regarder'),
      intro: t('Les lectures en cours, mises à jour toutes les 10 secondes. « Conversion » veut dire que le serveur adapte la vidéo pour l’appareil.'),
      body: `<div data-ov-sessions aria-live="polite">${body}</div>`,
    });
  }

  function activityRows(ui, entries) {
    return entries.map((e) => {
      const [label, tone] = SEVERITY[e.Severity] || SEVERITY.Information;
      const detail = e.ShortOverview || e.Overview || '';
      return [
        `<time datetime="${ui.esc(e.Date || '')}" title="${ui.esc(fullDate(e.Date))}">${ui.esc(relative(e.Date))}</time>`,
        `${ui.esc(e.Name || '')}${detail ? `<div class="adm-hint">${ui.esc(detail)}</div>` : ''}`,
        ui.badge(label, tone),
      ];
    });
  }

  function activityTable(ui, entries) {
    return ui.table({
      columns: [{ label: t('Quand') }, { label: t('Événement') }, { label: t('Gravité') }],
      rows: activityRows(ui, entries || []),
      empty: t('Rien ne s’est passé pour l’instant.'),
    });
  }

  function recentActivityCard(ui, result) {
    const body = result.status === 'fulfilled'
      ? activityTable(ui, (result.value && result.value.Items) || []) : ui.error(result.reason);
    return ui.card({
      title: t('Activité récente'),
      intro: t('Les derniers événements : connexions, lectures, ajouts à la collection.'),
      body,
      footer: `<a class="adm-link" href="#/admin/activity">${t('Voir tout le journal')}</a>`,
    });
  }

  function powerCard(ui, info) {
    const restartHint = info.CanSelfRestart === false
      ? t('Ton installation ne sait peut-être pas redémarrer seule : il faudra peut-être relancer le serveur à la main.')
      : t('Utile après un changement de réglage ou si quelque chose semble bloqué.');
    const body = `<p class="adm-hint">${ui.esc(restartHint)}</p><div class="adm-actions">`
      + ui.button({ label: t('Redémarrer le serveur'), action: 'restart', variant: 'ghost', icon: ICONS.restart })
      + ui.button({ label: t('Éteindre le serveur'), action: 'shutdown', variant: 'danger', icon: ICONS.power })
      + '</div>';
    return ui.card({ title: t('Marche et arrêt'), intro: t('Ces boutons coupent les lectures en cours.'), body });
  }

  async function confirmPower(ctx, kind) {
    const restart = kind === 'restart';
    const ok = await ctx.ui.confirm({
      title: restart ? t('Redémarrer le serveur ?') : t('Éteindre le serveur ?'),
      text: restart
        ? t('Le serveur s’arrête puis se relance tout seul, en général en moins d’une minute. Les lectures en cours sont coupées et personne ne peut regarder pendant ce temps.')
        : t('Le serveur s’arrête complètement. Plus personne ne pourra rien regarder, ni ici ni sur ses autres appareils, tant que tu ne l’auras pas relancé toi-même sur la machine ou le conteneur Docker. Les lectures en cours sont coupées.'),
      confirmLabel: restart ? t('Redémarrer') : t('Éteindre'),
      danger: true,
    });
    if (!ok) return;
    try {
      await ctx.api(restart ? '/System/Restart' : '/System/Shutdown', { method: 'POST' });
      ctx.ui.toast(restart ? t('Redémarrage demandé. Le serveur revient dans un instant.') : t('Arrêt demandé. Le serveur va s’éteindre.'), 'good');
    } catch (err) {
      ctx.ui.toast(errorMessage(err), 'bad');
    }
  }

  function overviewHeader(ui) {
    return ui.header({
      title: t('Vue d’ensemble'),
      intro: t('L’état de ton serveur en un coup d’œil : ce qu’il contient, qui regarde quoi et ce qui s’est passé.'),
    });
  }

  function loadOverview(api) {
    return Promise.allSettled([
      api('/System/Info'),
      api('/Items/Counts'),
      api('/Sessions', { query: { activeWithinSeconds: ACTIVE_WITHIN_SECONDS } }),
      api('/System/ActivityLog/Entries', { query: { startIndex: 0, limit: RECENT_ACTIVITY } }),
      api('/Library/VirtualFolders'),
    ]);
  }

  async function renderOverview(view, ctx) {
    const { ui, api } = ctx;
    mount(view, overviewHeader(ui) + ui.loading(t('Lecture de l’état du serveur…')));
    const [info, counts, sessions, activity, folders] = await loadOverview(api);
    if (!ctx.isCurrent()) return;
    if (info.status === 'rejected') { mount(view, overviewHeader(ui) + ui.error(info.reason)); return; }
    const root = mount(view, overviewHeader(ui)
      + serverCard(ui, info.value || {}, folders.status === 'fulfilled' ? folders.value : null)
      + (counts.status === 'fulfilled' ? countsCard(ui, counts.value || {}) : ui.card({ title: t('Ta collection'), body: ui.error(counts.reason) }))
      + sessionsCard(ui, sessions)
      + recentActivityCard(ui, activity)
      + powerCard(ui, info.value || {}));
    onActions(root, {
      restart: (arg, button) => busy(button, () => confirmPower(ctx, 'restart')),
      shutdown: (arg, button) => busy(button, () => confirmPower(ctx, 'shutdown')),
    });
    poll(ctx, SESSIONS_REFRESH_MS, async () => {
      const list = await api('/Sessions', { query: { activeWithinSeconds: ACTIVE_WITHIN_SECONDS } });
      const slot = root.querySelector('[data-ov-sessions]');
      if (slot && ctx.isCurrent()) slot.innerHTML = sessionsBody(ui, list);
      return true;
    });
  }

  // ---------- Activity log ----------

  function activityHeader(ui) {
    return ui.header({
      title: t('Journal d’activité'),
      intro: t('Tout ce qui s’est passé sur le serveur, du plus récent au plus ancien : connexions, lectures, erreurs.'),
    });
  }

  function pager(ui, page, pages) {
    if (pages <= 1) return '';
    return `<nav class="adm-pager" aria-label="${ui.esc(t('Pages du journal'))}">`
      + (page > 1 ? ui.button({ label: t('Plus récents'), action: `page:${page - 1}`, variant: 'ghost' }) : '')
      + `<span class="adm-hint">${t('Page {page} sur {pages}', { page: ui.esc(nf.format(page)), pages: ui.esc(nf.format(pages)) })}</span>`
      + (page < pages ? ui.button({ label: t('Plus anciens'), action: `page:${page + 1}`, variant: 'ghost' }) : '')
      + '</nav>';
  }

  async function renderActivity(view, ctx) {
    const { ui, api } = ctx;
    const page = Math.max(1, parseInt(ctx.arg, 10) || 1);
    mount(view, activityHeader(ui) + ui.loading(t('Lecture du journal…')));
    let result;
    try {
      result = await api('/System/ActivityLog/Entries', {
        query: { startIndex: (page - 1) * ACTIVITY_PAGE_SIZE, limit: ACTIVITY_PAGE_SIZE },
      });
    } catch (err) {
      if (ctx.isCurrent()) mount(view, activityHeader(ui) + ui.error(err));
      return;
    }
    if (!ctx.isCurrent()) return;
    const total = (result && result.TotalRecordCount) || 0;
    const pages = Math.max(1, Math.ceil(total / ACTIVITY_PAGE_SIZE));
    const root = mount(view, activityHeader(ui)
      + ui.card({
        title: n(total, '{n} événement', '{n} événements', { n: nf.format(total) }),
        intro: t('Survole une date pour voir l’heure exacte. « Attention » et « Erreur » méritent un coup d’œil.'),
        body: activityTable(ui, (result && result.Items) || []),
        footer: pager(ui, page, pages),
      }));
    onActions(root, { page: (arg) => ctx.go(`#/admin/activity/${encodeURIComponent(arg)}`) });
  }

  // ---------- Scheduled tasks ----------

  const isRunning = (task) => task.State === 'Running' || task.State === 'Cancelling';

  function lastRunCell(ui, task) {
    const r = task.LastExecutionResult;
    if (!r) return `<span class="adm-hint">${t('Jamais lancée')}</span>`;
    const [label, tone] = TASK_STATUS[r.Status] || [t('Inconnu'), 'neutral'];
    const start = toDate(r.StartTimeUtc);
    const end = toDate(r.EndTimeUtc);
    const took = start && end ? duration(end - start) : '';
    const meta = [relative(r.EndTimeUtc || r.StartTimeUtc), took && t('durée {duration}', { duration: took })].filter(Boolean).join(' · ');
    const error = r.ErrorMessage ? `<div class="adm-hint">${ui.esc(r.ErrorMessage)}</div>` : '';
    return `${ui.badge(label, tone)}<div class="adm-hint" title="${ui.esc(fullDate(r.EndTimeUtc))}">${ui.esc(meta)}</div>${error}`;
  }

  function stateCell(ui, task) {
    if (task.State === 'Cancelling') return ui.badge(t('Arrêt en cours…'), 'warn');
    if (task.State !== 'Running') return `<span class="adm-hint">${t('En attente')}</span>`;
    const pct = Math.round(task.CurrentProgressPercentage || 0);
    return `<progress max="100" value="${pct}" aria-label="${ui.esc(t('{name} : {pct} %', { name: task.Name, pct }))}"></progress>`
      + `<div class="adm-hint">${t('En cours · {pct} %', { pct: ui.esc(pct) })}</div>`;
  }

  function taskAction(ui, task) {
    if (task.State === 'Running') {
      return ui.button({ label: t('Arrêter'), action: `stop:${task.Id}`, variant: 'ghost' });
    }
    if (task.State === 'Cancelling') return '';
    return ui.button({ label: t('Lancer'), action: `start:${task.Id}`, variant: 'ghost' });
  }

  function groupTasks(tasks) {
    const groups = new Map();
    tasks.filter((task) => !task.IsHidden).forEach((task) => {
      const key = task.Category || '';
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(task);
    });
    return [...groups.entries()]
      .map(([key, list]) => [CATEGORIES[key] || key || t('Autres'), [...list].sort((a, b) => a.Name.localeCompare(b.Name, locale()))])
      .sort((a, b) => a[0].localeCompare(b[0], locale()));
  }

  function tasksBody(ui, tasks) {
    const groups = groupTasks(tasks || []);
    if (!groups.length) return ui.empty({ title: t('Aucune tâche'), text: t('Le serveur n’a aucune tâche planifiée visible.') });
    return groups.map(([category, list]) => ui.card({
      title: category,
      body: ui.table({
        columns: [{ label: t('Tâche') }, { label: t('Dernière fois') }, { label: t('Maintenant') }, { label: t('Action'), className: 'adm-col-action' }],
        rows: list.map((task) => [
          `${ui.esc(task.Name)}${task.Description ? `<div class="adm-hint">${ui.esc(task.Description)}</div>` : ''}`,
          lastRunCell(ui, task),
          stateCell(ui, task),
          taskAction(ui, task),
        ]),
      }),
    })).join('');
  }

  function tasksHeader(ui) {
    return ui.header({
      title: t('Tâches planifiées'),
      intro: t('Le travail que le serveur fait tout seul en arrière-plan (analyse des fichiers, nettoyage…). Tu peux en lancer une sans attendre.'),
    });
  }

  /** Redraws the task list, keeping keyboard focus on the same button when it still exists. */
  function paintTasks(slot, ui, tasks) {
    const focused = slot.contains(document.activeElement) ? document.activeElement.getAttribute('data-adm-action') : null;
    const focusedId = focused ? focused.slice(focused.indexOf(':') + 1) : null;
    slot.innerHTML = tasksBody(ui, tasks);
    if (!focusedId) return;
    const again = [...slot.querySelectorAll('[data-adm-action]')]
      .find((b) => b.getAttribute('data-adm-action').endsWith(`:${focusedId}`));
    if (again) again.focus();
  }

  async function runTaskAction(ctx, kind, id, refresh) {
    try {
      await ctx.api(`/ScheduledTasks/Running/${encodeURIComponent(id)}`, { method: kind === 'start' ? 'POST' : 'DELETE' });
      ctx.ui.toast(kind === 'start' ? t('Tâche lancée.') : t('Arrêt de la tâche demandé.'), 'good');
    } catch (err) {
      ctx.ui.toast(errorMessage(err), 'bad');
    }
    await refresh();
  }

  async function renderTasks(view, ctx) {
    const { ui, api } = ctx;
    mount(view, tasksHeader(ui) + ui.loading(t('Lecture des tâches…')));
    let tasks;
    try { tasks = await api('/ScheduledTasks', { query: { isHidden: false } }); } catch (err) {
      if (ctx.isCurrent()) mount(view, tasksHeader(ui) + ui.error(err));
      return;
    }
    if (!ctx.isCurrent()) return;
    const root = mount(view, `${tasksHeader(ui)}<div data-ov-tasks aria-live="polite"></div>`);
    const slot = root.querySelector('[data-ov-tasks]');
    let polling = false;
    const startPolling = () => {
      if (polling) return;
      polling = true;
      poll(ctx, TASKS_REFRESH_MS, async () => {
        const again = await refresh();
        polling = again;
        return again;
      });
    };
    const refresh = async () => {
      tasks = (await api('/ScheduledTasks', { query: { isHidden: false } })) || [];
      if (ctx.isCurrent()) paintTasks(slot, ui, tasks);
      return tasks.some(isRunning);
    };
    paintTasks(slot, ui, tasks || []);
    if ((tasks || []).some(isRunning)) startPolling();
    const act = (kind) => (id, button) => busy(button, async () => {
      await runTaskAction(ctx, kind, id, async () => { try { await refresh(); } catch { /* next poll retries */ } });
      startPolling();
    });
    onActions(root, { start: act('start'), stop: act('stop') });
  }

  // ---------- Logs ----------

  function logsHeader(ui, actions) {
    return ui.header({
      title: t('Journaux'),
      intro: t('Les fichiers où le serveur note tout ce qu’il fait. Utiles pour comprendre un problème ou le signaler.'),
      actions,
    });
  }

  function logsTable(ui, files) {
    const sorted = [...(files || [])].sort((a, b) => String(b.DateModified).localeCompare(String(a.DateModified)));
    return ui.table({
      columns: [{ label: t('Fichier') }, { label: t('Taille') }, { label: t('Modifié') }, { label: t('Action'), className: 'adm-col-action' }],
      rows: sorted.map((f) => [
        `<span class="adm-mono">${ui.esc(f.Name)}</span>`,
        ui.esc(fileSize(f.Size)),
        `<span title="${ui.esc(fullDate(f.DateModified))}">${ui.esc(relative(f.DateModified))}</span>`,
        `<a class="adm-link" href="#/admin/logs/${ui.esc(encodeURIComponent(f.Name))}">${t('Ouvrir')}<span class="adm-sr"> ${ui.esc(f.Name)}</span></a>`,
      ]),
      empty: t('Aucun fichier journal pour l’instant.'),
    });
  }

  async function renderLogList(view, ctx) {
    const { ui, api } = ctx;
    mount(view, logsHeader(ui) + ui.loading(t('Lecture de la liste des journaux…')));
    let files;
    try { files = await api('/System/Logs'); } catch (err) {
      if (ctx.isCurrent()) mount(view, logsHeader(ui) + ui.error(err));
      return;
    }
    if (!ctx.isCurrent()) return;
    mount(view, logsHeader(ui) + ui.card({
      title: n((files || []).length, '{n} fichier', '{n} fichiers', { n: nf.format((files || []).length) }),
      intro: t('Un nouveau fichier est créé chaque jour. Le plus récent est en haut.'),
      body: logsTable(ui, files),
    }));
  }

  /** Log files are plain text: the kit's JSON helper may not read them, so fall back to a direct request. */
  async function fetchLog(api, name) {
    try {
      const text = await api('/System/Logs/Log', { query: { name } });
      if (typeof text === 'string') return text;
    } catch (err) {
      if (A.ApiError && err instanceof A.ApiError && err.kind !== 'server') throw err;
    }
    const s = window.KinoServer && window.KinoServer.current();
    if (!s) throw new Error(t('Session expirée : reconnecte-toi au serveur.'));
    let res;
    try {
      res = await fetch(`${s.url}/System/Logs/Log?name=${encodeURIComponent(name)}`, {
        headers: { Authorization: `MediaBrowser Token="${s.token}"` },
      });
    } catch {
      throw new Error(t('Impossible de joindre le serveur. Vérifie qu’il est bien démarré.'));
    }
    if (!res.ok) throw new Error(res.status === 404 ? t('Ce fichier journal n’existe plus.') : t('Le serveur a répondu par une erreur ({status}).', { status: res.status }));
    return res.text();
  }

  function downloadText(name, text) {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function logViewer(ui, name, text) {
    const lines = text.split('\n');
    const cut = lines.length > LOG_MAX_LINES;
    const shown = cut ? lines.slice(-LOG_MAX_LINES).join('\n') : text;
    const note = cut
      ? t('Le fichier compte {total} lignes : seules les {shown} dernières sont affichées. Télécharge-le pour tout voir.', { total: nf.format(lines.length), shown: nf.format(LOG_MAX_LINES) })
      : t('Les lignes les plus récentes sont en bas.');
    return ui.card({
      title: name,
      intro: note,
      body: `<pre class="adm-log" tabindex="0" aria-label="${ui.esc(t('Contenu de {name}', { name }))}" style="font-family:ui-monospace,Consolas,monospace;white-space:pre;overflow:auto;max-height:70vh">${ui.esc(shown || t('(fichier vide)'))}</pre>`,
    });
  }

  async function renderLogFile(view, ctx, name) {
    const { ui, api } = ctx;
    const actions = `<a class="adm-link" href="#/admin/logs">${t('Tous les journaux')}</a>`
      + ui.button({ label: t('Télécharger'), action: 'download', variant: 'primary', icon: ICONS.download });
    mount(view, logsHeader(ui, actions) + ui.loading(t('Ouverture du fichier…')));
    let text;
    try { text = await fetchLog(api, name); } catch (err) {
      if (ctx.isCurrent()) mount(view, logsHeader(ui, `<a class="adm-link" href="#/admin/logs">${t('Tous les journaux')}</a>`) + ui.error(err));
      return;
    }
    if (!ctx.isCurrent()) return;
    const root = mount(view, logsHeader(ui, actions) + logViewer(ui, name, String(text)));
    const pre = root.querySelector('.adm-log');
    if (pre) pre.scrollTop = pre.scrollHeight;
    onActions(root, {
      download: () => { downloadText(name, String(text)); ui.toast(t('Téléchargement lancé.'), 'good'); },
    });
  }

  function renderLogs(view, ctx) {
    const name = ctx.arg ? safeDecode(ctx.arg) : '';
    return name ? renderLogFile(view, ctx, name) : renderLogList(view, ctx);
  }

  // ---------- Registration ----------

  A.register({ id: 'overview', group: 'Serveur', label: t('Vue d’ensemble'), icon: ICONS.overview, order: 0, render: renderOverview });
  A.register({ id: 'activity', group: 'Avancé', label: t('Journal d’activité'), icon: ICONS.activity, order: 10, render: renderActivity });
  A.register({ id: 'tasks', group: 'Avancé', label: t('Tâches planifiées'), icon: ICONS.tasks, order: 20, render: renderTasks });
  A.register({ id: 'logs', group: 'Avancé', label: t('Journaux'), icon: ICONS.logs, order: 30, render: renderLogs });
})();
