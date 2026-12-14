// Kino: films downloaded to the device, to watch without a connection (train, plane).
// The server converts the film to a light MP4 (H.264 + AAC, stereo) at the quality chosen; download-worker.js
// writes it into the browser's private storage with the text subtitles and the poster. The list lives in this
// browser (localStorage "kino-downloads"), per server and user; the files in the folder "kino-downloads".
// Without a connection, app.js opens Kino on these films only (offlineLibrary).
// The pure part (QUALITIES, estimateBytes, formatSize, streamParams, cleanRecord, offlineLibrary…) works
// without a page, for the tests.
(function (root) {
  'use strict';

  const { t } = root.KinoI18n;
  const FOLDER = 'kino-downloads';
  const INDEX_KEY = 'kino-downloads';
  /** What each quality asks of the server: width, video and audio bit rates (bits per second). */
  const QUALITIES = {
    eco: { label: t('Économique'), detail: '720p', maxWidth: 1280, video: 1_500_000, audio: 128_000 },
    good: { label: t('Bonne'), detail: '1080p', maxWidth: 1920, video: 4_000_000, audio: 192_000 },
    high: { label: t('Haute'), detail: '1080p', maxWidth: 1920, video: 8_000_000, audio: 256_000 },
  };
  const DEFAULT_QUALITY = 'good';
  const STATUSES = ['queued', 'downloading', 'done', 'failed'];
  const MIN_VIDEO_BYTES = 1_000_000; // less than this is an error page, not a film
  const CONTAINER_OVERHEAD = 1.03;
  const ID = /^[\w-]{1,64}$/;

  const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  const count = (v) => (Number.isFinite(v) && v >= 0 ? Math.round(v) : 0);
  const text = (v, max = 200) => (typeof v === 'string' ? v.slice(0, max) : '');

  /** The size of a film of `minutes` at this quality, in bytes (an estimate: the server decides). */
  function estimateBytes(quality, minutes) {
    const q = QUALITIES[quality] || QUALITIES[DEFAULT_QUALITY];
    return Math.round(((q.video + q.audio) / 8) * (minutes || 0) * 60 * CONTAINER_OVERHEAD);
  }

  const decimal = new Intl.NumberFormat(root.KinoI18n.locale, { maximumFractionDigits: 1 });
  /** « 1,8 Go », « 450 Mo » (« 1.8 GB », « 450 MB »). */
  function formatSize(bytes) {
    if (bytes >= 1e9) return t('{size} Go', { size: decimal.format(Math.round(bytes / 1e8) / 10) });
    return t('{size} Mo', { size: Math.max(1, Math.round(bytes / 1e6)) });
  }

  /** `quality`, or the highest the owner allows when it is above it (features.js downloadsMaxQuality). */
  function capQuality(quality, max) {
    const keys = Object.keys(QUALITIES);
    const at = keys.indexOf(Object.hasOwn(QUALITIES, quality) ? quality : DEFAULT_QUALITY);
    const top = keys.indexOf(max);
    return keys[top >= 0 ? Math.min(at, top) : at];
  }

  /**
   * The query of the server's conversion (GET /Videos/{id}/stream.mp4): H.264 + AAC stereo at the quality's
   * bit rates, one audio track, and an image subtitle burned in when asked.
   */
  function streamParams({ quality, mediaSourceId, audioIndex, burnIndex = -1, deviceId, playSessionId }) {
    const q = QUALITIES[quality] || QUALITIES[DEFAULT_QUALITY];
    const params = {
      static: 'false', mediaSourceId, deviceId, playSessionId,
      videoCodec: 'h264', audioCodec: 'aac', 'h264-profile': 'high', 'h264-level': '41',
      videoBitRate: String(q.video), audioBitRate: String(q.audio), maxWidth: String(q.maxWidth),
      maxAudioChannels: '2', audioChannels: '2', copyTimestamps: 'false',
    };
    if (audioIndex != null) params.audioStreamIndex = String(audioIndex);
    if (burnIndex >= 0) { params.subtitleStreamIndex = String(burnIndex); params.subtitleMethod = 'Encode'; }
    return params;
  }

  function cleanTrack(raw) {
    if (!isObject(raw) || !Number.isInteger(raw.index)) return null;
    return { index: raw.index, label: text(raw.label), lang: text(raw.lang, 12), file: typeof raw.file === 'string' && /^[\w.-]{1,120}$/.test(raw.file) ? raw.file : '' };
  }

  const whole = (v) => (Number.isInteger(v) && v >= 0 ? v : 0);

  /** The series an episode belongs to, as kept with its download: { id, title, season, number, label, name }, or null. */
  function cleanSeries(raw) {
    if (!isObject(raw) || typeof raw.id !== 'string' || !ID.test(raw.id)) return null;
    return { id: raw.id, title: text(raw.title), season: whole(raw.season), number: whole(raw.number), label: text(raw.label, 20), name: text(raw.name) };
  }

  /** What a download needs to know of an episode's series (series.js episode, Kino series title). */
  function episodeMeta(series, ep, label) {
    return cleanSeries({ id: series.id, title: series.title, season: ep.season, number: ep.number, label, name: ep.name });
  }

  /** A valid download record, or null. Everything read back from storage is checked. */
  function cleanRecord(raw) {
    if (!isObject(raw) || typeof raw.filmId !== 'string' || !ID.test(raw.filmId) || !isObject(raw.film)) return null;
    const status = STATUSES.includes(raw.status) ? raw.status : 'failed';
    return {
      filmId: raw.filmId,
      film: raw.film,
      series: cleanSeries(raw.series),
      director: isObject(raw.director) ? raw.director : null,
      quality: Object.hasOwn(QUALITIES, raw.quality) ? raw.quality : DEFAULT_QUALITY,
      audio: cleanTrack(raw.audio),
      burned: cleanTrack(raw.burned),
      subtitles: Array.isArray(raw.subtitles) ? raw.subtitles.map(cleanTrack).filter((t) => t && t.file) : [],
      preferredSub: Number.isInteger(raw.preferredSub) ? raw.preferredSub : -1,
      poster: typeof raw.poster === 'string' && /^[\w.-]{1,120}$/.test(raw.poster) ? raw.poster : '',
      mediaSourceId: text(raw.mediaSourceId, 64),
      playSessionId: text(raw.playSessionId, 64),
      durationTicks: count(raw.durationTicks),
      chapters: Array.isArray(raw.chapters) ? raw.chapters.filter((c) => isObject(c) && Number.isFinite(c.startTicks)).slice(0, 200) : [],
      status,
      bytes: count(raw.bytes),
      expected: count(raw.expected),
      error: text(raw.error, 300),
      position: Number.isFinite(raw.position) && raw.position > 0 ? raw.position : 0,
      addedAt: text(raw.addedAt, 40),
      doneAt: text(raw.doneAt, 40),
      // 'app': kept by the Android app itself (downloads-app.js); '': in this browser's private storage.
      store: raw.store === 'app' ? 'app' : '',
      note: text(raw.note, 120),
    };
  }

  /** The film as the offline pages need it: a copy, without what only the server can serve. */
  function snapshot(film) {
    const { people, ...rest } = film;
    return JSON.parse(JSON.stringify({ ...rest, owned: true, people: (people || []).filter((p) => p.type === 'Director') }));
  }

  const UNKNOWN_DIRECTOR = { id: '_unknown', name: t('Réalisateur inconnu'), country: '', original: '', born: null, died: null, bio: '', regulars: [] };

  /**
   * The library Kino shows without a connection: the downloaded films and their directors.
   * @param {object[]} records download records; only the finished ones count
   * @param {Record<string, string>} posters filmId -> picture URL (object URLs of the stored posters)
   */
  function offlineLibrary(records, posters = {}) {
    // Episodes stay out of the library (no series page without the server): « Téléchargements » lists them.
    const done = records.filter((r) => r.status === 'done' && !r.series);
    const directors = new Map([[UNKNOWN_DIRECTOR.id, UNKNOWN_DIRECTOR]]);
    const films = done.map((r) => {
      const dir = r.director && typeof r.director.id === 'string' ? r.director : null;
      if (dir) directors.set(dir.id, { ...UNKNOWN_DIRECTOR, ...dir });
      return {
        ...r.film, owned: true, dir: dir ? dir.id : UNKNOWN_DIRECTOR.id,
        poster: posters[r.filmId] || null, backdrop: null,
        positionTicks: Math.round(r.position * 1e7), progress: Math.round(r.position / 60), resumeAt: null,
      };
    });
    return { directors: [...directors.values()], films };
  }

  const byNewest = (a, b) => (b.addedAt || '').localeCompare(a.addedAt || '');

  /** Episodes in watching order: seasons in order, the bonus videos (season 0) last. */
  function byEpisode(a, b) {
    const sa = a.series.season || Infinity;
    const sb = b.series.season || Infinity;
    return sa - sb || a.series.number - b.series.number || a.series.name.localeCompare(b.series.name, root.KinoI18n.locale, { numeric: true });
  }

  /**
   * The downloads as the page shows them: films and series, newest first; a series holds its episodes in
   * watching order. [{ type: 'film', record } | { type: 'series', series, records }].
   */
  function grouped(records) {
    const out = [];
    const bySeries = new Map();
    [...records].sort(byNewest).forEach((r) => {
      if (!r.series) { out.push({ type: 'film', record: r }); return; }
      let group = bySeries.get(r.series.id);
      if (!group) { group = { type: 'series', series: r.series, records: [] }; bySeries.set(r.series.id, group); out.push(group); }
      group.records.push(r);
    });
    bySeries.forEach((group) => group.records.sort(byEpisode));
    return out;
  }

  /** The language choices made for one episode, to apply to the others of a season. */
  function wantedTracks(info, audioIndex, subtitleIndex) {
    const audio = info.audioTracks.find((t) => t.index === audioIndex);
    const sub = info.subtitleTracks.find((t) => t.index === subtitleIndex);
    return { audioLang: audio?.lang || '', subLang: sub ? sub.lang || '' : null, subImage: Boolean(sub?.needsBurnIn) };
  }

  /**
   * The tracks of another episode closest to `wanted` (wantedTracks): the same audio language, else the
   * default; the same subtitle language (of the same kind when there is a choice), else none.
   */
  function matchTracks(info, wanted) {
    const audio = info.audioTracks.find((t) => wanted.audioLang && t.lang === wanted.audioLang)
      || info.audioTracks.find((t) => t.isDefault) || info.audioTracks[0] || null;
    let subtitleIndex = -1;
    if (wanted.subLang != null) {
      const same = info.subtitleTracks.filter((t) => (t.lang || '') === wanted.subLang);
      subtitleIndex = (same.find((t) => Boolean(t.needsBurnIn) === wanted.subImage) || same[0])?.index ?? -1;
    }
    return { audioIndex: audio ? audio.index : null, subtitleIndex };
  }

  // ---------- Browser part ----------

  const listeners = new Set();
  let worker = null;
  let active = null;        // { filmId, playSessionId } of the download under way
  let wakeLock = null;
  const live = {};          // filmId -> bytes received, between two saves
  const liveNote = {};      // filmId -> what Android says while it waits (no network…)

  const PB = () => root.KinoPlayback;
  /** The Android app's own downloads (downloads-app.js), when Kino runs inside the app. */
  const APP = () => (root.KinoDownloadsApp?.available() ? root.KinoDownloadsApp : null);
  const owner = () => { const s = root.KinoServer?.current(); return s ? `${s.url}|${s.userId}` : ''; };

  function readAll() {
    try { const all = JSON.parse(localStorage.getItem(INDEX_KEY) || '{}'); return isObject(all) ? all : {}; } catch { return {}; }
  }

  /** This user's downloads by film id. A download cut by a closed page is marked as failed. */
  function readMine() {
    const mine = readAll()[owner()];
    const records = {};
    Object.values(isObject(mine) ? mine : {}).map(cleanRecord).filter(Boolean).forEach((r) => {
      // The app's downloads go on without the page (pump() follows them again); the browser's stop with it.
      const interrupted = r.status === 'downloading' && r.store !== 'app' && active?.filmId !== r.filmId;
      records[r.filmId] = interrupted ? { ...r, status: 'failed', error: t('Le téléchargement a été interrompu (Kino fermé ou appareil en veille).') } : r;
    });
    return records;
  }

  function writeMine(records) {
    const all = readAll();
    try {
      localStorage.setItem(INDEX_KEY, JSON.stringify({ ...all, [owner()]: records }));
    } catch {
      throw new Error(t('Ce navigateur refuse d’enregistrer la liste des téléchargements.'));
    }
    listeners.forEach((fn) => fn());
  }

  function patch(filmId, changes) {
    const records = readMine();
    if (!records[filmId]) return null;
    records[filmId] = { ...records[filmId], ...changes };
    writeMine(records);
    return records[filmId];
  }

  /** Every download of this user, newest first, with the bytes received so far for the one under way. */
  function list() {
    return Object.values(readMine()).map((r) => (live[r.filmId] != null && r.status === 'downloading'
      ? { ...r, bytes: live[r.filmId], note: liveNote[r.filmId] || '' } : r)).sort(byNewest);
  }

  const get = (filmId) => readMine()[filmId] || null;
  const readyFor = (filmId) => { const r = get(filmId); return r && r.status === 'done' ? r : null; };
  const supported = () => Boolean(APP()) || (typeof navigator !== 'undefined' && !!navigator.storage?.getDirectory && typeof Worker === 'function');

  /** Calls fn on every change (a new download, progress, the end); returns the function that stops it. */
  function onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }

  async function folder() {
    const rootDir = await navigator.storage.getDirectory();
    return rootDir.getDirectoryHandle(FOLDER, { create: true });
  }

  const filesOf = (r) => [`${r.filmId}.mp4`, r.poster, ...r.subtitles.map((t) => t.file)].filter(Boolean);

  async function removeFiles(r) {
    if (r.store === 'app') { root.KinoDownloadsApp?.remove(r.filmId); return; }
    const dir = await folder().catch(() => null);
    if (dir) await Promise.all(filesOf(r).map((name) => dir.removeEntry(name).catch(() => {})));
  }

  // ---------- The worker ----------

  // The worker has no translation of its own: it writes French, shown here in the interface's language.
  const WORKER_STATUS = /^Le serveur a répondu par une erreur \((\d+)\)\.$/;
  function workerMessage(message) {
    const status = WORKER_STATUS.exec(message);
    if (status) return t('Le serveur a répondu par une erreur ({status}).', { status: status[1] });
    const known = {
      'Le serveur a refusé le téléchargement : reconnecte-toi.': t('Le serveur a refusé le téléchargement : reconnecte-toi.'),
      'Ce compte n’a pas le droit de télécharger ce titre.': t('Ce compte n’a pas le droit de télécharger ce titre.'),
      'Plus assez de place sur cet appareil.': t('Plus assez de place sur cet appareil.'),
      'La connexion au serveur a été perdue pendant le téléchargement.': t('La connexion au serveur a été perdue pendant le téléchargement.'),
      'Cet appareil ne peut pas enregistrer de film (stockage indisponible).': t('Cet appareil ne peut pas enregistrer de film (stockage indisponible).'),
    };
    return Object.hasOwn(known, message) ? known[message] : message;
  }

  const pendingJobs = new Map(); // job id -> { resolve, reject, onProgress }
  const cancelWaiters = new Map(); // job id -> resolve() once the worker closed its file handle

  function ensureWorker() {
    if (worker) return worker;
    worker = new Worker('download-worker.js');
    worker.addEventListener('message', (event) => {
      const { type, id, bytes, message } = event.data || {};
      if (type === 'cancelled') {
        cancelWaiters.get(id)?.();
        cancelWaiters.delete(id);
      }
      const job = pendingJobs.get(id);
      if (!job) return;
      if (type === 'progress') job.onProgress?.(bytes);
      if (type === 'done') { pendingJobs.delete(id); cancelWaiters.get(id)?.(); cancelWaiters.delete(id); job.resolve(bytes); }
      if (type === 'error') { pendingJobs.delete(id); cancelWaiters.get(id)?.(); cancelWaiters.delete(id); job.reject(new Error(workerMessage(message))); }
      if (type === 'cancelled') { pendingJobs.delete(id); job.reject(new Error('cancelled')); }
    });
    return worker;
  }

  function cancelJob(id) {
    if (!id || !worker) return Promise.resolve();
    const settled = new Promise((resolve) => {
      const done = () => { clearTimeout(timer); cancelWaiters.delete(id); resolve(); };
      const timer = setTimeout(done, 4000);
      cancelWaiters.set(id, done);
    });
    worker.postMessage({ type: 'cancel', id });
    return settled;
  }

  let jobSeq = 0;
  /** Downloads `url` into the file `file`. Resolves the number of bytes written. */
  function fetchToFile(url, file, onProgress) {
    const id = `job-${++jobSeq}`;
    return {
      id,
      done: new Promise((resolve, reject) => {
        pendingJobs.set(id, { resolve, reject, onProgress });
        ensureWorker().postMessage({ type: 'start', id, url, file });
      }),
    };
  }

  // ---------- Running the queue (one download at a time) ----------

  async function holdScreen() {
    try { if (!wakeLock && navigator.wakeLock && document.visibilityState === 'visible') wakeLock = await navigator.wakeLock.request('screen'); } catch { /* not allowed: fine */ }
  }
  function releaseScreen() { wakeLock?.release().catch(() => {}); wakeLock = null; }
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => { if (active && document.visibilityState === 'visible') holdScreen(); });
  }

  function videoUrl(r) {
    const params = new URLSearchParams(streamParams({
      quality: r.quality, mediaSourceId: r.mediaSourceId, audioIndex: r.audio?.index,
      burnIndex: r.burned ? r.burned.index : -1, deviceId: PB().deviceId(), playSessionId: r.playSessionId,
    }));
    return PB().absoluteUrl(`/Videos/${encodeURIComponent(r.filmId)}/stream.mp4?${params}`);
  }

  /** A text subtitle as WebVTT (the server's own address for it, rebuilt rather than stored: it carries the token). */
  function subtitleUrl(r, t) {
    const id = encodeURIComponent(r.filmId);
    return PB().absoluteUrl(`/Videos/${id}/${encodeURIComponent(r.mediaSourceId)}/Subtitles/${t.index}/0/Stream.vtt`);
  }

  /** A film fetched by Android: handed over (unless it already was), then followed until it ends. */
  async function runInApp(r, { resume = false } = {}) {
    active = { filmId: r.filmId, playSessionId: r.playSessionId, job: null };
    if (!resume) patch(r.filmId, { status: 'downloading', bytes: 0, error: '', note: '' });
    const still = () => active?.filmId === r.filmId;
    try {
      if (!resume) {
        await APP().begin(r, { video: videoUrl(r), subtitle: (t) => subtitleUrl(r, t), token: root.KinoServer?.current()?.token || '' });
      }
      const end = await APP().watch(r.filmId, {
        stillWanted: still,
        onProgress: (bytes, note) => { live[r.filmId] = bytes; liveNote[r.filmId] = note; listeners.forEach((fn) => fn()); },
      });
      if (!end || !still()) return;
      if (end.status !== 'done') throw new Error(end.error);
      patch(r.filmId, { status: 'done', bytes: end.bytes, note: '', doneAt: new Date().toISOString() });
    } catch (err) {
      if (still()) {
        await removeFiles(get(r.filmId) || r);
        patch(r.filmId, { status: 'failed', note: '', error: err.message || t('Le téléchargement a échoué.') });
      }
    } finally {
      delete live[r.filmId];
      delete liveNote[r.filmId];
      if (still()) active = null;
      pump();
    }
  }

  async function run(r) {
    if (r.store === 'app') { runInApp(r); return; }
    active = { filmId: r.filmId, playSessionId: r.playSessionId, job: null };
    patch(r.filmId, { status: 'downloading', bytes: 0, error: '' });
    holdScreen();
    try {
      if (r.poster && r.film.poster) {
        const posterJob = fetchToFile(r.film.poster, r.poster);
        active.job = posterJob.id;
        await posterJob.done.catch(() => { if (active?.filmId === r.filmId) patch(r.filmId, { poster: '' }); });
      }
      for (const t of r.subtitles) {
        if (active?.filmId !== r.filmId) return;
        const subJob = fetchToFile(subtitleUrl(r, t), t.file);
        active.job = subJob.id;
        await subJob.done;
      }
      if (active?.filmId !== r.filmId) return;
      const job = fetchToFile(videoUrl(r), `${r.filmId}.mp4`, (bytes) => { live[r.filmId] = bytes; listeners.forEach((fn) => fn()); });
      active.job = job.id;
      const bytes = await job.done;
      if (bytes < MIN_VIDEO_BYTES) throw new Error(t('Le serveur n’a pas envoyé le film. Réessaie un peu plus tard.'));
      patch(r.filmId, { status: 'done', bytes, doneAt: new Date().toISOString() });
    } catch (err) {
      if (active?.filmId === r.filmId) {
        await removeFiles(get(r.filmId) || r);
        patch(r.filmId, { status: 'failed', error: err.message || t('Le téléchargement a échoué.') });
      }
    } finally {
      delete live[r.filmId];
      if (active?.filmId === r.filmId) active = null;
      if (!active) releaseScreen();
      pump();
    }
  }

  function pump() {
    if (active) return;
    const records = Object.values(readMine());
    // A download Android went on with while Kino was closed: follow it again.
    const going = APP() && records.find((r) => r.store === 'app' && r.status === 'downloading');
    if (going) { runInApp(going, { resume: true }); return; }
    const next = records.filter((r) => r.status === 'queued').sort((a, b) => -byNewest(a, b))[0];
    if (next) run(next);
  }

  /** Room left for Kino on this device, in bytes (null when the browser does not say). */
  async function freeSpace() {
    if (APP()) return APP().freeBytes();
    try { const { quota, usage } = await navigator.storage.estimate(); return Math.max(0, quota - usage); } catch { return null; }
  }

  /** Refuses (with the sizes) when the device lacks room for `expected` bytes, with a margin. */
  async function checkSpace(expected) {
    const free = await freeSpace();
    if (free != null && free < expected * 1.1) throw new Error(t('Pas assez de place : il faut environ {need}, il reste {free}.', { need: formatSize(expected), free: formatSize(free) }));
    if (!APP()) navigator.storage.persist?.().catch(() => {});
  }

  /**
   * The record of a new download, queued.
   * @param {object} film the Kino title (an episode: series.js toPlayable, with the series' poster)
   * @param {object} info its KinoPlayback.getPlaybackInfo() result
   * @param {{quality: string, audioIndex: number|null, subtitleIndex: number}} choice subtitleIndex -1: none
   * @param {{series?: object, addedAt?: string}} extra series: episodeMeta() for an episode
   */
  function buildRecord(film, info, { quality: asked, audioIndex, subtitleIndex }, { series = null, addedAt = new Date().toISOString() } = {}) {
    const quality = capQuality(asked, root.KinoFeatures?.option('downloadsMaxQuality'));
    const expected = estimateBytes(quality, film.runtime || Math.round(PB().ticksToSeconds(info.durationTicks) / 60));
    const audio = info.audioTracks.find((t) => t.index === audioIndex) || info.audioTracks.find((t) => t.isDefault) || info.audioTracks[0] || null;
    const chosen = info.subtitleTracks.find((t) => t.index === subtitleIndex) || null;
    const texts = info.subtitleTracks.filter((t) => t.isExternal && t.vttUrl && !t.needsBurnIn);
    return cleanRecord({
      filmId: film.id, film: snapshot(film), series, director: series ? null : root.KinoStore?.dirById[film.dir] || null,
      quality, audio: audio && { index: audio.index, label: audio.label, lang: audio.lang },
      burned: chosen && chosen.needsBurnIn ? { index: chosen.index, label: chosen.label, lang: chosen.lang } : null,
      subtitles: texts.map((t) => ({ index: t.index, label: t.label, lang: t.lang, file: `${film.id}.s${t.index}.vtt` })),
      preferredSub: chosen && !chosen.needsBurnIn ? chosen.index : -1,
      poster: film.poster ? `${film.id}.jpg` : '',
      mediaSourceId: info.mediaSourceId, playSessionId: `kino-dl-${Date.now().toString(36)}`,
      durationTicks: info.durationTicks, chapters: info.chapters,
      status: 'queued', bytes: 0, expected, addedAt, store: APP() ? 'app' : '',
    });
  }

  function enqueue(records) {
    const mine = readMine();
    records.forEach((r) => { mine[r.filmId] = r; });
    writeMine(mine);
    pump();
  }

  /** Adds a film (or one episode) to the downloads; it starts when it is its turn. */
  async function start(film, info, choice, extra = {}) {
    if (!supported()) throw new Error(t('Ce navigateur ne sait pas garder de films sur l’appareil.'));
    const record = buildRecord(film, info, choice, extra);
    await checkSpace(record.expected);
    enqueue([record]);
    return get(film.id);
  }

  /**
   * Adds several episodes at once (a season), downloaded one after the other in this order.
   * @param {{film: object, info: object, choice: object, series: object}[]} entries
   * @returns {number} how many were added
   */
  async function startAll(entries) {
    if (!supported()) throw new Error(t('Ce navigateur ne sait pas garder de films sur l’appareil.'));
    const base = Date.now();
    const records = entries.map((e, i) => buildRecord(e.film, e.info, e.choice, { series: e.series, addedAt: new Date(base + i).toISOString() }));
    await checkSpace(records.reduce((sum, r) => sum + r.expected, 0));
    enqueue(records);
    return records.length;
  }

  /** Stops a download under way, or removes a downloaded film from the device. */
  async function remove(filmId) {
    const r = get(filmId);
    if (!r) return;
    let waitCancel = Promise.resolve();
    if (active?.filmId === filmId) {
      const jobId = active.job;
      active = null;
      if (jobId) {
        waitCancel = cancelJob(jobId);
        pendingJobs.get(jobId)?.reject(new Error('cancelled'));
        pendingJobs.delete(jobId);
      }
      PB()?.stopTranscode(r.playSessionId)?.catch(() => {});
      releaseScreen();
    }
    if (posterCache[filmId]) {
      URL.revokeObjectURL(posterCache[filmId]);
      delete posterCache[filmId];
    }
    const records = readMine();
    delete records[filmId];
    writeMine(records);
    await waitCancel;
    await removeFiles(r);
    pump();
  }

  /** Starts a failed download again, from the beginning (a conversion cannot be resumed halfway). */
  async function retry(filmId, film, info) {
    const r = get(filmId);
    if (!r) return null;
    await remove(filmId);
    return start(film, info, { quality: r.quality, audioIndex: r.audio?.index ?? null, subtitleIndex: r.burned ? r.burned.index : r.preferredSub }, { series: r.series });
  }

  /** A kept film that no longer plays: shown as failed in Téléchargements, with what to do. */
  function markBroken(filmId, message) {
    if (get(filmId)) patch(filmId, { status: 'failed', error: message });
  }

  /** Where the viewer stopped in a downloaded film, for « Reprendre » without a connection. */
  function savePosition(filmId, seconds) {
    if (get(filmId)) patch(filmId, { position: seconds });
  }

  /** The stored film and its subtitles as addresses the player can read; call revoke() when done. */
  async function openLocal(r) {
    const dir = await folder();
    const urls = [];
    const urlOf = async (name) => { const url = URL.createObjectURL(await (await dir.getFileHandle(name)).getFile()); urls.push(url); return url; };
    const video = await urlOf(`${r.filmId}.mp4`);
    const subtitles = [];
    for (const t of r.subtitles) {
      try { subtitles.push({ ...t, url: await urlOf(t.file) }); } catch { /* a missing subtitle file: play without it */ }
    }
    return { url: video, subtitles, revoke: () => urls.forEach((u) => URL.revokeObjectURL(u)) };
  }

  const posterCache = {}; // filmId -> object URL, made once per page load

  /** filmId -> picture address of the stored posters, for the pages shown without a connection. */
  async function posterUrls(records) {
    const inBrowser = records.some((r) => r.store !== 'app');
    const dir = inBrowser ? await folder().catch(() => null) : null;
    const out = {};
    await Promise.all(records.filter((r) => r.poster && r.status === 'done').map(async (r) => {
      if (r.store === 'app') {
        const url = root.KinoDownloadsApp?.posterUrl(r);
        if (url) out[r.filmId] = url;
        return;
      }
      if (!dir) return;
      try {
        posterCache[r.filmId] ||= URL.createObjectURL(await (await dir.getFileHandle(r.poster)).getFile());
        out[r.filmId] = posterCache[r.filmId];
      } catch { /* no poster: the cover is drawn */ }
    }));
    return out;
  }

  /** The library of downloaded films, for a start without a connection. */
  async function loadOfflineLibrary() {
    const records = list().filter((r) => r.status === 'done');
    return offlineLibrary(records, await posterUrls(records));
  }

  function clearPosterCache() {
    Object.keys(posterCache).forEach((k) => { URL.revokeObjectURL(posterCache[k]); delete posterCache[k]; });
  }

  // Inside the Android app, a download Android went on with while Kino was closed is followed again at start.
  if (typeof window !== 'undefined') setTimeout(() => { if (APP()) pump(); }, 0);

  root.KinoDownloads = {
    QUALITIES, DEFAULT_QUALITY, estimateBytes, formatSize, streamParams, cleanRecord, snapshot, offlineLibrary,
    episodeMeta, grouped, wantedTracks, matchTracks, capQuality,
    supported, list, get, readyFor, onChange, start, startAll, remove, retry, savePosition, markBroken, inApp: () => Boolean(APP()), openLocal, freeSpace, loadOfflineLibrary,
    posterUrls, clearPosterCache,
  };
})(typeof window !== 'undefined' ? window : globalThis);
