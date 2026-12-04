// Kino prototype: router and global keyboard / click handling.
(function () {
  'use strict';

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
    P.renderLoading('Chargement de ta bibliothèque…');
    try {
      S.setLibrary(await Server.loadLibrary());
      state.source = 'server';
      forgetShelfPositions();
      const name = location.hash.replace(/^#\/?/, '').split('/')[0];
      if (!name || name === 'profiles' || name === 'connect') S.go('#/home'); else route();
    } catch (e) {
      if (e.kind === 'auth') await Server.signOut();
      P.renderConnect({
        error: e.kind === 'auth' ? 'Ta session a expiré : reconnecte-toi.' : e.message,
        onSignedIn: startServer,
      });
    }
  }

  async function signOut() {
    await Server.signOut();
    state.source = 'demo';
    S.setLibrary(window.KINO_DATA);
    forgetShelfPositions();
    S.go('#/profiles');
  }

  function route() {
    UI.closeOverlay();
    const [name, arg] = location.hash.replace(/^#\/?/, '').split('/');
    if (name === 'connect') { P.renderConnect({ onSignedIn: startServer }); return; }
    if (S.isServer() && name === 'profiles') { S.go('#/home'); return; }
    if (!S.isServer() && !state.profile && name !== 'profiles') { S.go('#/profiles'); return; }
    const pages = {
      profiles: P.renderProfiles,
      home: P.renderHome,
      library: () => P.renderLibrary(arg),
      directors: P.renderDirectors,
      director: () => P.renderDirector(arg),
      film: () => P.renderFilm(arg),
      settings: P.renderSettings,
    };
    (pages[name] || P.renderHome)();
    window.scrollTo(0, 0);
    document.getElementById('main')?.focus({ preventScroll: true });
  }
  S.nav.route = route;

  document.addEventListener('click', (e) => {
    const action = e.target.closest('[data-action]')?.dataset.action;
    if (action === 'search') UI.openSearch();
    if (action === 'back') { if (history.length > 1) history.back(); else S.go('#/home'); }
    if (action === 'profiles') {
      if (S.isServer()) { S.go('#/settings'); return; }
      state.profile = null; S.save(); S.go('#/profiles');
    }
    if (action === 'signout') signOut();
  });

  // Up / down arrows move between shelves (TV remote), Escape goes back, "/" searches.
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
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && target?.classList.contains('shelf-viewport')) {
      const all = [...document.querySelectorAll('.shelf-viewport')];
      const next = all[all.indexOf(target) + (e.key === 'ArrowDown' ? 1 : -1)];
      if (next) {
        e.preventDefault();
        next.focus({ preventScroll: true });
        next.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      }
    }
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
      if (!state.overlay) route();
    }, 250);
  });

  window.addEventListener('hashchange', route);
  S.load();
  S.applyLook();
  if (Server.loadSession()) startServer(); else route();
})();
