// The page an invitation link opens (#/invitation/<code>): the invited person picks their name and password, the keys
// service creates their account with the limits the administrator chose (services/keys/invites.mjs), then Kino signs
// them in. Links are made in Administration › Utilisateurs (admin/users-invites.js).
(function () {
  'use strict';

  const BASE = '/keys-api/invitation';
  const CODE = /^[A-Za-z0-9_-]{16,64}$/;
  const PASSWORD_MIN = 8;

  /* ---------- Pure helpers (tested in prototype/tests/invitation.test.mjs) ---------- */

  function codeOf(arg) {
    return typeof arg === 'string' && CODE.test(arg) ? arg : '';
  }

  /** '' when the form can be sent, else what to fix. */
  function checkForm({ name, pw, pw2 }) {
    if (!String(name || '').trim()) return 'Indique ton prénom (ou le nom que tu veux voir sur ton profil).';
    if (String(pw || '').length < PASSWORD_MIN) return 'Choisis un mot de passe d’au moins 8 caractères.';
    if (pw !== pw2) return 'Les deux mots de passe ne sont pas pareils.';
    return '';
  }

  function closedText(state) {
    if (state === 'used') return 'Ce lien a déjà servi à créer un compte. Si c’est le tien, connecte-toi ; sinon, demande un nouveau lien.';
    if (state === 'expired') return 'Ce lien a expiré : demande-en un nouveau à la personne qui te l’a envoyé.';
    return 'Ce lien d’invitation n’existe pas. Vérifie qu’il est complet, ou demande-en un nouveau.';
  }

  /* ---------- The page ---------- */

  async function ask(code, body) {
    let res;
    try {
      res = await fetch(`${BASE}/${code}`, {
        method: body ? 'POST' : 'GET', cache: 'no-store',
        headers: body ? { 'Content-Type': 'application/json' } : {},
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch {
      throw new Error('Le serveur Kino ne répond pas : vérifie ta connexion, puis réessaie.');
    }
    const json = await res.json().catch(() => null);
    if (!json) throw new Error('Le serveur Kino ne répond pas : réessaie dans un instant.');
    if (!json.ok) throw Object.assign(new Error(json.error || 'La demande a échoué.'), { status: res.status });
    return json.data;
  }

  function page(inner) {
    const { esc } = window.KinoArt;
    document.getElementById('app').innerHTML = `<main class="profiles connect invitation" id="main" tabindex="-1">
      ${window.KinoUI.logo('big')}${inner(esc)}</main>`;
    document.getElementById('main').focus({ preventScroll: true });
  }

  function showMessage(title, text, withSignIn = true) {
    page((esc) => `<h1 class="display">${esc(title)}</h1><p class="invitation-text">${esc(text)}</p>`
      + (withSignIn ? '<a class="btn btn-primary" href="#/connect">Se connecter</a>' : ''));
  }

  function formHtml(esc, invite) {
    const hello = invite.note ? `Bienvenue, ${invite.note} !` : 'Bienvenue !';
    return `<h1 class="display">${esc(hello)}</h1>
      <p class="invitation-text">Tu as reçu une invitation pour ce Kino. Choisis le nom de ton profil et ton mot de passe :
        c’est tout ce qu’il faut pour regarder.</p>
      <form class="connect-form" novalidate>
        <label class="field"><span>Ton prénom</span>
          <input name="name" type="text" autocomplete="username" maxlength="40" spellcheck="false" required></label>
        <label class="field"><span>Mot de passe</span>
          <input name="pw" type="password" autocomplete="new-password" required></label>
        <label class="field"><span>Le même mot de passe, encore une fois</span>
          <input name="pw2" type="password" autocomplete="new-password" required></label>
        <p class="small muted">Au moins 8 caractères. Garde-le pour toi : il ouvre ton profil sur tous tes écrans.</p>
        <p class="form-error" role="alert"></p>
        <button class="btn btn-primary" type="submit">Créer mon compte</button>
      </form>`;
  }

  async function submit(form, code, serverUrl, onSignedIn) {
    const errorEl = form.querySelector('.form-error');
    const btn = form.querySelector('[type=submit]');
    const values = { name: form.name.value.trim(), pw: form.pw.value, pw2: form.pw2.value };
    const problem = checkForm(values);
    errorEl.textContent = problem;
    if (problem) return;
    btn.disabled = true;
    btn.textContent = 'Création du compte…';
    try {
      const made = await ask(code, { name: values.name, password: values.pw });
      btn.textContent = 'Connexion…';
      await window.KinoServer.signIn(serverUrl, made.name || values.name, values.pw);
      await onSignedIn();
    } catch (err) {
      if (err.status === 410 || err.status === 404) { showMessage('Lien inutilisable', err.message); return; }
      errorEl.textContent = err.message || 'La création du compte a échoué.';
      btn.disabled = false;
      btn.textContent = 'Créer mon compte';
    }
  }

  /**
   * @param {string} arg the code in the address
   * @param {{ serverUrl: string, signedIn: boolean, onSignedIn: () => Promise<void> }} options
   */
  async function render(arg, { serverUrl, signedIn, onSignedIn }) {
    if (signedIn) {
      showMessage('Ce lien est pour quelqu’un d’autre',
        'Il sert à créer un nouveau compte : envoie-le à la personne que tu invites. Toi, tu es déjà connecté.', false);
      document.querySelector('#main').insertAdjacentHTML('beforeend', '<a class="btn btn-primary" href="#/home">Accueil</a>');
      return;
    }
    const code = codeOf(arg);
    if (!code) { showMessage('Lien inutilisable', closedText('unknown')); return; }
    page((esc) => `<p class="muted" role="status">${esc('Ouverture de ton invitation…')}</p>`);
    let invite;
    try {
      invite = await ask(code);
    } catch (err) {
      showMessage('Lien inutilisable', err.status === 404 ? closedText('unknown') : err.message, err.status === 404);
      return;
    }
    if (invite.state !== 'open') { showMessage('Lien inutilisable', closedText(invite.state)); return; }
    page((esc) => formHtml(esc, invite));
    const form = document.querySelector('.connect-form');
    form.name.focus();
    form.addEventListener('submit', (e) => { e.preventDefault(); submit(form, code, serverUrl, onSignedIn); });
  }

  globalThis.KinoInvitation = Object.freeze({ codeOf, checkForm, closedText, render });
})();
