// Kino: films kept by the Android app itself (window.KinoNative, android-tv NativeDownloads.java). Inside the app,
// Android's own download service fetches the film: it goes on with the screen off or the app closed, shows its
// progress in a notification, and the app's player reads the file. The subtitles and the poster are small: the page
// fetches them and hands them to the app. downloads.js keeps the list and calls this file for records with
// store: 'app'. The pure part (stateOf, withoutToken, localInfo, fileNames) works without a page, for the tests.
(function (root) {
  'use strict';

  const { t } = root.KinoI18n;
  const POLL_MS = 2000;
  const MIN_VIDEO_BYTES = 1_000_000;   // as downloads.js: less is an error page, not a film
  // Android's DownloadManager codes (PAUSED_* and ERROR_*).
  const PAUSED_NOTES = {
    1: t('Petite coupure : il reprend dans un instant.'),
    2: t('En attente du réseau : il reprendra tout seul.'),
    3: t('En attente du Wi-Fi : il reprendra tout seul.'),
  };
  const FAILED = {
    1006: t('Plus assez de place sur le téléphone : libère de la place, puis réessaie.'),
    1007: t('Le téléphone n’a pas pu écrire le fichier : réessaie.'),
    default: t('Le téléchargement s’est arrêté (connexion coupée ?) : réessaie.'),
  };

  /** The state Kino shows for what Android says of a download: { status, bytes, note } or { status, error }. */
  function stateOf(raw) {
    const bytes = Number.isFinite(raw?.bytes) && raw.bytes > 0 ? raw.bytes : 0;
    switch (raw?.state) {
      case 'pending':
      case 'running':
        return { status: 'downloading', bytes, note: '' };
      case 'paused':
        return { status: 'downloading', bytes, note: PAUSED_NOTES[raw.reason] || PAUSED_NOTES[2] };
      case 'done':
        return bytes >= MIN_VIDEO_BYTES ? { status: 'done', bytes, note: '' }
          : { status: 'failed', error: t('Le serveur n’a pas envoyé le film. Réessaie un peu plus tard.') };
      case 'failed':
        return { status: 'failed', error: FAILED[raw.reason] || FAILED.default };
      case 'none':
        return { status: 'failed', error: t('Le téléchargement a été annulé.') };
      default:
        return { status: 'failed', error: FAILED.default };
    }
  }

  /** The address without the session token: Android receives the token in a header, never stored in its list. */
  function withoutToken(url) {
    const u = new URL(url);
    u.searchParams.delete('ApiKey');
    u.searchParams.delete('api_key');
    return u.href;
  }

  const fileNames = (r) => [`${r.filmId}.mp4`, ...r.subtitles.map((t) => t.file)];

  /** What the player needs to read a film kept by the app; fileUrl(name) gives each file's address. */
  function localInfo(r, fileUrl) {
    return {
      itemId: r.filmId, mediaSourceId: r.mediaSourceId, playSessionId: null, liveStreamId: null,
      mode: 'local', url: fileUrl(`${r.filmId}.mp4`), mimeType: 'video/mp4', isHls: false, playMethod: 'DirectPlay',
      audioTracks: r.audio ? [{ index: r.audio.index, label: r.audio.label, lang: r.audio.lang, codec: 'aac', channels: 2, isDefault: true }] : [],
      subtitleTracks: r.subtitles.map((t) => ({
        index: t.index, label: t.label, lang: t.lang, isExternal: true, vttUrl: fileUrl(t.file),
        isDefault: t.index === r.preferredSub, needsBurnIn: false,
      })),
      durationTicks: r.durationTicks, chapters: r.chapters,
    };
  }

  /* ---------- In the app ---------- */

  const app = () => root.KinoNative;
  const available = () => Boolean(app()?.downloadsAvailable?.());

  function toBase64(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ''));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  }

  /**
   * Hands a film to Android: poster and subtitles first (small, fetched here), then the film itself.
   * @param {object} r the record (downloads.js cleanRecord)
   * @param {{ video: string, subtitle: (t: object) => string, token: string }} urls
   */
  async function begin(r, urls) {
    if (r.poster && r.film.poster) {
      try {
        const res = await fetch(r.film.poster);
        if (res.ok) app().downloadSaveBase64(r.filmId, r.poster, await toBase64(await res.blob()));
      } catch { /* no poster: the cover is drawn */ }
    }
    for (const track of r.subtitles) {
      const res = await fetch(urls.subtitle(track)).catch(() => null);
      if (!res?.ok || !app().downloadSaveText(r.filmId, track.file, await res.text())) {
        throw new Error(t('Les sous-titres n’ont pas pu être gardés : réessaie.'));
      }
    }
    const refused = app().downloadStart(r.filmId, withoutToken(urls.video), urls.token, r.film.title || 'Kino');
    if (refused) throw new Error(refused);
  }

  /**
   * Follows a download until it ends. onProgress(bytes, note) on each check; stops (resolves null) once
   * stillWanted() is false (removed meanwhile). Resolves the final state.
   */
  function watch(filmId, { onProgress, stillWanted }) {
    return new Promise((resolve) => {
      const check = () => {
        if (!stillWanted()) { resolve(null); return; }
        let raw = null;
        try { raw = JSON.parse(app().downloadState(filmId) || 'null'); } catch { raw = null; }
        const state = stateOf(raw);
        if (state.status !== 'downloading') { resolve(state); return; }
        onProgress(state.bytes, state.note);
        setTimeout(check, POLL_MS);
      };
      check();
    });
  }

  const remove = (filmId) => { try { app()?.downloadRemove(filmId); } catch { /* already gone */ } };
  const freeBytes = () => { const n = Number(app()?.downloadFreeBytes?.()); return Number.isFinite(n) && n >= 0 ? n : null; };
  const fileUrl = (filmId) => (name) => app()?.downloadFileUrl(filmId, name) || '';
  const posterUrl = (r) => (r.poster ? app()?.downloadDataUrl?.(r.filmId, r.poster) || '' : '');

  root.KinoDownloadsApp = { stateOf, withoutToken, localInfo, fileNames, available, begin, watch, remove, freeBytes, fileUrl, posterUrl };
})(typeof window !== 'undefined' ? window : globalThis);
