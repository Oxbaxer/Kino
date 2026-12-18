// Kino prototype: router and global keyboard / click handling.
(function () {
  'use strict';

  const { t } = window.KinoI18n;
  const S = window.KinoStore;
  const UI = window.KinoUI;
  const P = window.KinoPages;
  const Server = window.KinoServer;
  const { state } = S;

  function forgetShelfPositions() {
    Object.keys(S.shelfMemory).forEach((k) => { delete S.shelfMemory[k]; });
  }

  /** Loads the signed-in server's library and shows it; falls back to the sign-in form. */
  async function startServer() {
    P.renderLoading(t('Chargement de ta bibliothèque…'));
    try {
      // Administrator rights are re-read at every start; a failure there must not block the library.
      const [library] = await Promise.all([
        Server.loadLibrary(),
        // Ratings shown on covers: a small local file; resolves null (never throws) when absent.
        window.KinoRatings ? window.KinoRatings.load() : null,
        Server.refreshMe().catch((e) => { if (e.kind === 'auth') throw e; return null; }),
        // What the owner switched on for everyone (features.js); never throws.
        window.KinoFeatures?.load(),
      ]);
      S.setLibrary(library);
      state.source = 'server';
      window.KinoCastPlus?.startReceiver?.();
      forgetShelfPositions();
      const name = location.hash.replace(/^#\/?/, '').split('/')[0];
      if (!name || ['profiles', 'connect', 'invitation'].includes(name)) S.go('#/home'); else route();
    } catch (e) {
      // No connection, but films kept on this device: Kino opens on them (pages-downloads.js).
      if (e.kind === 'network' && window.KinoDownloads?.list().some((r) => r.status === 'done')) { await startOffline(); return; }
      if (e.kind === 'auth') await Server.signOut();
      await probe;
      P.renderConnect({
        error: e.kind === 'auth' ? t('Ta session a expiré : reconnecte-toi.') : e.message,
        onSignedIn: startServer, attachedUrl,
      });
    }
  }

  /** Without a connection: the library is the films downloaded on this device, with a band to try again. */
  async function startOffline() {
    S.setLibrary(await window.KinoDownloads.loadOfflineLibrary());
    await window.KinoFeatures?.load(); // the copy kept on this device
    state.source = 'server';
    state.offline = true;
    forgetShelfPositions();
    if (location.hash.startsWith('#/downloads')) route(); else S.go('#/downloads');
  }

  async function signOut() {
    window.KinoCastPlus?.stopReceiver?.();
    window.KinoRequests?.forget?.();
    window.KinoTogether?.reset?.();
    window.KinoDownloads?.clearPosterCache?.();
    await Server.signOut();
    state.source = 'demo';
    state.offline = false;
    S.setLibrary(window.KINO_DATA);
    forgetShelfPositions();
    S.go(attachedUrl ? '#/connect' : '#/profiles');
  }

  // ---------- The server next to this page ----------

  const PROBE_TIMEOUT_MS = 4000;
  /** The server served with this page (kino-web, at /server), when it answers; null otherwise (demo). */
  let attachedUrl = null;
  /** That server has never been set up: Kino's first-time setup comes before anything else. */
  let needsSetup = false;

  /** The setup is done and the owner signed in: Kino opens where they chose (setup.js « C'est prêt »). */
  function finishSetup(hash) {
    needsSetup = false;
    history.replaceState(null, '', hash);
    startServer();
  }

  /** Looks for a Kino server at this page's own address: with one, Kino opens on its sign-in, never the demo. */
  async function findAttachedServer() {
    if (!/^https?:$/.test(location.protocol)) return null;
    const url = `${location.origin}/server`;
    const timeout = new AbortController();
    const timer = setTimeout(() => timeout.abort(), PROBE_TIMEOUT_MS);
    try {
      const res = await fetch(`${url}/System/Info/Public`, { signal: timeout.signal, cache: 'no-store' });
      const info = res.ok ? await res.json() : null;
      // A brand-new server (its setup not done yet) gets Kino's own first-time setup (setup.js).
      return info && typeof info.Id === 'string' ? { url, setup: info.StartupWizardCompleted === false } : null;
    } catch {
      return null; // no server here: the demo stays available
    } finally {
      clearTimeout(timer);
    }
  }

  /** Administration (#/admin/<section>/<arg>): server administrators only, never in the demo. */
  function renderAdmin(parts) {
    if (!S.isServer() || !Server.current()?.isAdmin || !window.KinoAdmin) { P.renderNotFound(); return; }
    const decode = (v) => { try { return decodeURIComponent(v); } catch { return v; } };
    window.KinoAdmin.render(decode(parts[1] || ''), decode(parts.slice(2).join('/')));
  }

  // ---------- Scroll memory ----------
  // Every history entry gets an id (kept in history.state). Coming back to a known entry
  // (back / forward) restores its scroll position and focus; a new entry starts at the top.
  const RESTORE_FRAMES = 12;   // pages may grow for a few frames (shelves measure themselves)
  const visits = new Map();    // entry id -> { y, href } of the last time it was left
  let currentEntry = null;
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';

  /** The id of the current history entry; `fresh` when it was just created. */
  function historyEntry() {
    const known = history.state?.kinoEntry;
    if (known) return { id: known, fresh: false };
    const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    try { history.replaceState({ ...(history.state || {}), kinoEntry: id }, ''); } catch { /* keep going */ }
    return { id, fresh: true };
  }

  /** Remembers where the page being left was scrolled, and which link had the focus. */
  function rememberCurrent() {
    if (!currentEntry) return;
    const link = document.activeElement?.closest?.('#main a[href^="#"]');
    visits.set(currentEntry, { y: window.scrollY, href: link?.getAttribute('href') || null });
  }

  /** Scrolls back to `y` once the page is tall enough (a few frames at most), then refocuses. */
  function restoreVisit(visit, entry) {
    let frames = 0;
    const step = () => {
      if (currentEntry !== entry || state.overlay) return;
      window.scrollTo(0, visit.y);
      if (Math.abs(window.scrollY - visit.y) > 1 && ++frames < RESTORE_FRAMES) { requestAnimationFrame(step); return; }
      const link = visit.href && [...document.querySelectorAll('#main a[href^="#"]')].find((a) => a.getAttribute('href') === visit.href);
      link?.focus({ preventScroll: true });
    };
    requestAnimationFrame(step);
  }

  function route() {
    UI.closeOverlay();
    rememberCurrent();
    const { id: entry, fresh } = historyEntry();
    // Same entry rendered again (resize, a filter that re-routes): starts at the top, as before.
    const visit = !fresh && entry !== currentEntry ? visits.get(entry) : undefined;
    currentEntry = entry;
    if (!renderRoute()) return;
    window.scrollTo(0, 0);
    document.getElementById('main')?.focus({ preventScroll: true });
    if (visit) restoreVisit(visit, entry);
  }

  /** Renders the page of the current hash; false when it redirected or handles focus itself. */
  function renderRoute() {
    const parts = location.hash.replace(/^#\/?/, '').split('/');
    const [name, arg] = parts;
    // With a server next to this page, whoever is not signed in sees its sign-in, not the demo.
    if (needsSetup && attachedUrl && !S.isServer() && window.KinoSetup) {
      window.KinoSetup.render({ serverUrl: attachedUrl, done: finishSetup });
      return false;
    }
    // An invitation link (invitation.js): the invited person creates their account, then signs in.
    if (name === 'invitation' && window.KinoInvitation) {
      window.KinoInvitation.render(arg, { serverUrl: attachedUrl || `${location.origin}/server`, signedIn: S.isServer(), onSignedIn: startServer });
      return false;
    }
    if (name === 'connect' || (attachedUrl && !S.isServer())) {
      P.renderConnect({ onSignedIn: startServer, attachedUrl });
      return false;
    }
    if (S.isServer() && name === 'profiles') { S.go('#/home'); return false; }
    if (!S.isServer() && !state.profile && name !== 'profiles') { S.go('#/profiles'); return false; }
    const pages = {
      profiles: P.renderProfiles,
      home: P.renderHome,
      library: () => P.renderLibrary(arg),
      directors: P.renderDirectors,
      director: () => P.renderDirector(arg),
      film: () => P.renderFilm(arg),
      // Lot 2 pages, each in its own file (pages-tonight.js, pages-sagas.js, pages-person.js).
      tonight: () => (window.KinoTonightPage ? window.KinoTonightPage.render() : P.renderNotFound()),
      sagas: () => (window.KinoSagasPage ? window.KinoSagasPage.renderList() : P.renderNotFound()),
      saga: () => (window.KinoSagasPage ? window.KinoSagasPage.renderSaga(arg) : P.renderNotFound()),
      person: () => (window.KinoPersonPage ? window.KinoPersonPage.render(arg) : P.renderNotFound()),
      map: () => (window.KinoMapPage ? window.KinoMapPage.render(arg, parts[2]) : P.renderNotFound()),
      // « Souhaits » and the titles outside the library (pages-requests.js).
      wishlist: () => (window.KinoRequestsPage ? window.KinoRequestsPage.renderList(arg, parts[2]) : P.renderNotFound()),
      decouvrir: () => (window.KinoRequestsPage ? window.KinoRequestsPage.renderTitle(arg, parts[2]) : P.renderNotFound()),
      // « Journal »: the films seen, with statistics (pages-journal.js).
      journal: () => (window.KinoJournalPage ? window.KinoJournalPage.render(arg) : P.renderNotFound()),
      // « Téléchargements »: the films kept on this device (pages-downloads.js).
      downloads: () => (window.KinoDownloadsPage ? window.KinoDownloadsPage.render() : P.renderNotFound()),
      settings: P.renderSettings,
      admin: () => renderAdmin(parts),
    };
    (featureOff(name) ? P.renderHome : pages[name] || P.renderHome)();
    return true;
  }

  /** The feature behind each page (features.js): a page switched off by the owner shows the home page. */
  const PAGE_FEATURE = { tonight: 'tonight', sagas: 'sagas', saga: 'sagas', map: 'map', wishlist: 'requests', decouvrir: 'requests', journal: 'journal', downloads: 'downloads' };

  function featureOff(name) {
    const feature = PAGE_FEATURE[name];
    if (!feature || !window.KinoFeatures || window.KinoFeatures.on(feature)) return false;
    // Films already on the device stay reachable, to watch or delete them.
    return !(feature === 'downloads' && window.KinoDownloads?.list().length);
  }
  S.nav.route = route;

  document.addEventListener('click', (e) => {
    const action = e.target.closest('[data-action]')?.dataset.action;
    if (action === 'search') UI.openSearch();
    if (action === 'reconnect') location.reload();
    if (action === 'back') { if (history.length > 1) history.back(); else S.go('#/home'); }
    if (action === 'profiles') {
      if (S.isServer()) { S.go('#/settings'); return; }
      state.profile = null; S.save(); S.go('#/profiles');
    }
    if (action === 'signout') signOut();
  });

  // Escape goes back, "/" searches.
  document.addEventListener('keydown', (e) => {
    // The real player handles every key itself (Escape included) while it is open.
    if (state.overlay?.ownsKeys) return;
    const target = e.target instanceof Element ? e.target : null;
    const typing = target?.matches('input, textarea');
    if (e.key === 'Escape') {
      if (state.overlay) { e.preventDefault(); UI.closeOverlay(); return; }
      const name = location.hash.replace(/^#\/?/, '').split('/')[0];
      if (name === 'film' || name === 'director') { e.preventDefault(); history.back(); }
      return;
    }
    if (e.key === '/' && !typing && !state.overlay && state.profile) { e.preventDefault(); UI.openSearch(); return; }
    // The other arrows (TV remote) are spatial-nav.js's.
  });

  // Shelves are measured from the window: rebuild the page when its size changes a lot.
  let resizeTimer = 0;
  let lastSize = [window.innerWidth, window.innerHeight];
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      const [w, h] = lastSize;
      if (Math.abs(window.innerWidth - w) < 60 && Math.abs(window.innerHeight - h) < 60) return;
      lastSize = [window.innerWidth, window.innerHeight];
      // Admin pages have no shelves to measure, and re-rendering would drop unsaved form edits.
      if (state.overlay || location.hash.startsWith('#/admin')) return;
      const y = window.scrollY;   // a rotated phone or tablet stays where it was
      route();
      if (y) restoreVisit({ y, href: null }, currentEntry);
    }, 250);
  });

  let probeDone = false;
  window.addEventListener('hashchange', () => { if (probeDone || S.isServer()) route(); });
  S.load();
  S.applyLook();
  // Installable as an app (sw.js). Browsers allow it on https and on localhost only; elsewhere Kino
  // simply stays a web page.
  if ('serviceWorker' in navigator && window.isSecureContext) {
    navigator.serviceWorker.register('sw.js').catch((err) => console.warn('Kino: app install unavailable', err));
  }
  // The probe also runs when signed in: a session that expires then falls back to this server's sign-in.
  const probe = findAttachedServer().then((found) => {
    attachedUrl = found?.url || null;
    needsSetup = Boolean(found?.setup);
    probeDone = true;
  });
  if (Server.loadSession()) startServer();
  else {
    P.renderLoading(t('Connexion à ton serveur…'));
    probe.then(route);
  }
})();
