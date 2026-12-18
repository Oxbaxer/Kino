// Kino administration › Utilisateurs: invitations. The administrator chooses what the new profile may do (the same
// cards as « Ajouter un utilisateur »), gets a link and sends it; the person who opens it picks their own name and
// password (invitation.js, services/keys/invites.mjs). A link works once, for 7 days, never for an administrator.
// Used by users.js: mountList (the card under the list of profiles) and renderInvite (#/admin/users/invite).
(function () {
  'use strict';

  const { t } = globalThis.KinoI18n;
  const BASE = '/keys-api';
  const PAGE = '#/admin/users/invite';

  /* ---------- Pure helpers (tested in prototype/tests/admin-invites.test.mjs) ---------- */

  /** The link to send: the public address when remote access is set, else this page's own address. */
  function linkOf(code, publicBase, where = globalThis.location) {
    const base = publicBase ? `${publicBase}/` : `${where.origin}${where.pathname}`;
    return `${base}#/invitation/${code}`;
  }

  function dateText(iso, timeZone) {
    return new Intl.DateTimeFormat(globalThis.KinoI18n.locale, { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone })
      .format(new Date(iso));
  }

  /** { text, tone } of an invitation's state, for its badge. */
  function stateText(invite, timeZone) {
    if (invite.state === 'used') return { text: t('Compte créé : {name}', { name: invite.usedBy || t('sans nom') }), tone: 'good' };
    if (invite.state === 'open') return { text: t('En attente, jusqu’au {date}', { date: dateText(invite.expiresAt, timeZone) }), tone: 'warn' };
    return { text: t('Expirée'), tone: 'neutral' };
  }

  /** The profile types an invitation can give: never « Administrateur ». */
  function invitePresets(presets) {
    return presets.filter((p) => p.id !== 'admin');
  }

  /* ---------- The keys service, which keeps the invitations ---------- */

  async function call(method, path, body) {
    const session = globalThis.KinoServer?.current();
    let res;
    try {
      res = await fetch(`${BASE}${path}`, {
        method,
        headers: { 'X-Kino-Token': session?.token || '', ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch {
      throw new Error(t('Le service des invitations ne répond pas.'));
    }
    const json = await res.json().catch(() => null);
    if (!json) throw new Error(t('Le service des invitations n’est pas encore démarré sur ce serveur : redémarre Kino.'));
    if (!json.ok) throw new Error(json.error || t('La demande a échoué.'));
    return json.data;
  }

  /* ---------- The card under the list of profiles ---------- */

  function rowsOf(data, ui) {
    return data.invites.map((inv) => {
      const state = stateText(inv, undefined);
      const who = inv.note ? `${inv.note} · ${inv.label}` : inv.label;
      const actions = inv.state === 'open'
        ? ui.button({ label: t('Copier le lien'), action: `invite-copy:${inv.id}` })
          + ui.button({ label: t('Annuler'), action: `invite-drop:${inv.id}` })
        : ui.button({ label: t('Retirer de la liste'), action: `invite-drop:${inv.id}` });
      return [ui.esc(who), ui.badge(state.text, state.tone), `<span class="adm-invites-actions">${actions}</span>`];
    });
  }

  function cardHtml(data, ui) {
    const table = data.invites.length
      ? ui.table({ columns: [{ label: t('Pour') }, { label: t('État') }, { label: t('Actions') }], rows: rowsOf(data, ui) }) : '';
    return ui.card({
      title: t('Invitations'),
      intro: t('Envoie un lien à un proche : il choisit lui-même son nom et son mot de passe, avec les limites que tu as choisies. Un lien ne sert qu’une fois, pendant 7 jours.'),
      body: table,
      footer: ui.button({ label: t('Inviter quelqu’un'), action: 'invite-new', variant: 'primary' }),
    });
  }

  async function dropInvite(box, ctx, state, invite, el) {
    const { ui } = ctx;
    if (invite.state === 'open' && !(await ui.confirm({ title: t('Annuler cette invitation ?'),
      text: t('Le lien ne marchera plus. Tu pourras en créer un autre.'), confirmLabel: t('Annuler l’invitation'), danger: true }))) return;
    el.disabled = true;
    try {
      state.data = await call('DELETE', `/invites/${encodeURIComponent(invite.id)}`);
      if (ctx.isCurrent()) box.innerHTML = cardHtml(state.data, ui);
    } catch (err) {
      el.disabled = false;
      ui.toast(err.message, 'bad');
    }
  }

  async function mountList(box, ctx) {
    const { ui } = ctx;
    const state = { data: null };
    try {
      state.data = await call('GET', '/invites');
    } catch (err) {
      if (ctx.isCurrent()) box.innerHTML = ui.card({ title: t('Invitations'), intro: err.message });
      return;
    }
    if (!ctx.isCurrent()) return;
    box.innerHTML = cardHtml(state.data, ui);
    box.addEventListener('click', (e) => {
      const el = e.target.closest('[data-adm-action]');
      if (!el || !box.contains(el)) return;
      const [action, id] = el.dataset.admAction.split(':');
      if (action === 'invite-new') { ctx.go(PAGE); return; }
      const invite = state.data.invites.find((i) => i.id === id);
      if (!invite) return;
      if (action === 'invite-copy') ui.copyText(linkOf(invite.code, state.data.publicBase), t('Lien copié.'));
      if (action === 'invite-drop') dropInvite(box, ctx, state, invite, el);
    });
  }

  /* ---------- #/admin/users/invite ---------- */

  // The server never gives these through a link (services/keys/invites.mjs cleanPolicy): not offered here.
  const NEVER_BY_LINK = ['u-admin', 'u-delete'];

  function hideNeverByLink(root) {
    NEVER_BY_LINK.forEach((id) => root.querySelector(`#${id}`)?.closest('.adm-toggle')?.remove());
  }

  function formHtml(P, data, ui, kit) {
    const who = ui.field({ id: 'i-note', label: t('Pour qui ?'), placeholder: t('Mamie'),
      hint: t('Facultatif. Sa page d’invitation lui dira « Bienvenue, Mamie ! », et tu le retrouves dans la liste. La personne choisira elle-même le nom de son profil.') })
      + ui.select({ id: 'u-preset', label: t('Modèle'), value: 'adult',
        hint: t('Il pré-remplit les réglages ci-dessous ; tu peux tout ajuster.'),
        options: invitePresets(P.PRESETS).map((p) => ({ value: p.id, label: t('{label} : {hint}', { label: p.label, hint: p.hint }) })) });
    return kit.backLink(ui)
      + ui.header({ title: t('Inviter quelqu’un'), intro: t('Choisis ce que son profil pourra faire, puis envoie-lui le lien.') })
      + ui.card({ title: t('Invitation'), body: who })
      + `<div data-users-policy>${kit.policyCards(P, P.applyPreset({}, 'adult', data.ratings), data, ui)}</div>`
      + `<div class="adm-users-actions">${ui.button({ label: t('Créer le lien'), action: 'invite-create', variant: 'primary' })}</div>`;
  }

  function linkHtml(invite, publicBase, ui, kit) {
    const link = linkOf(invite.code, publicBase);
    const share = navigator.share ? ui.button({ label: t('Partager…'), action: 'invite-share' }) : '';
    const reach = publicBase ? ''
      : `<p class="adm-users-note">${t('Ce lien utilise l’adresse de cette page : il ne marche que là où elle s’ouvre (chez toi). Pour inviter quelqu’un qui habite ailleurs, règle d’abord l’accès à distance.')}</p>`;
    return kit.backLink(ui)
      + ui.header({ title: t('Le lien est prêt'), intro: t('Envoie-le par message ou par e-mail à la personne invitée.') })
      + ui.card({
        title: invite.note ? t('Invitation pour {name}', { name: invite.note }) : t('Invitation'),
        intro: t('Profil « {profile} ». Le lien ne sert qu’une fois, jusqu’au {date}.', { profile: invite.label, date: dateText(invite.expiresAt) }),
        body: `<div class="adm-field adm-invite-field"><label class="adm-label" for="invite-link">${t('Lien')}</label>`
          + `<input class="adm-input adm-invite-link" id="invite-link" type="text" readonly spellcheck="false" value="${ui.esc(link)}"></div>${reach}`,
        footer: ui.button({ label: t('Copier le lien'), action: 'invite-copy', variant: 'primary' }) + share
          + ui.button({ label: t('Retour aux utilisateurs'), action: 'invite-back' }),
      });
  }

  function showLink(view, ctx, kit, invite, publicBase) {
    const { ui } = ctx;
    const root = kit.createRoot(view, linkHtml(invite, publicBase, ui, kit));
    const link = linkOf(invite.code, publicBase);
    root.querySelector('.adm-invite-link')?.addEventListener('focus', (e) => e.target.select());
    kit.onAction(root, {
      'invite-copy': () => ui.copyText(link, t('Lien copié.')),
      'invite-share': () => navigator.share({ title: 'Kino', text: t('Je t’invite sur Kino : ouvre ce lien pour créer ton compte.'), url: link })
        .catch(() => {}),   // the person closed the share sheet
      'invite-back': () => ctx.go('#/admin/users'),
    });
    root.querySelector('[data-adm-action="invite-copy"]')?.focus();
  }

  async function createInvite(root, view, ctx, kit, data, btn) {
    const { ui } = ctx;
    const P = kit.policyKit();
    const values = ui.formValues(root);
    let policy;
    try {
      policy = P.readAll(values, P.defaultPolicy(), data);
    } catch (err) {
      ui.toast(err.message, 'bad');
      return;
    }
    btn.disabled = true;
    try {
      const made = await call('POST', '/invites', { note: String(values['i-note'] || ''), preset: values['u-preset'], policy });
      if (ctx.isCurrent()) showLink(view, ctx, kit, made.invite, made.publicBase);
    } catch (err) {
      btn.disabled = false;
      ui.toast(err.message, 'bad');
    }
  }

  async function renderInvite(view, ctx, kit) {
    const { ui } = ctx;
    view.innerHTML = ui.loading(t('Préparation de l’invitation…'));
    const data = { ...(await kit.loadRefs(ctx)), self: false };
    if (!ctx.isCurrent()) return;
    const P = kit.policyKit();
    const root = kit.createRoot(view, formHtml(P, data, ui, kit));
    root.addEventListener('change', (e) => {
      if (e.target.id !== 'u-preset') return;
      root.querySelector('[data-users-policy]').innerHTML = kit.policyCards(P, P.applyPreset({}, e.target.value, data.ratings), data, ui);
      hideNeverByLink(root);
      kit.syncConditionals(root, ui);
    });
    hideNeverByLink(root);
    kit.watchConditionals(root, ui);
    kit.onAction(root, { 'invite-create': (btn) => createInvite(root, view, ctx, kit, data, btn) });
  }

  globalThis.KinoAdminInvites = Object.freeze({ linkOf, stateText, invitePresets, mountList, renderInvite });
})();
