/* Kino administration: section "users" (Gestion › Utilisateurs).
   Routes: #/admin/users, #/admin/users/new, #/admin/users/<id>[/<tab>].
   Policy forms and presets live in users-policy.js (window.KinoAdminUsersPolicy), loaded just before. */
(function () {
  'use strict';

  const { t } = window.KinoI18n;
  const NEVER_BEFORE_YEAR = 2000;    // Jellyfin uses 0001-01-01 for "never"
  const enc = encodeURIComponent;

  const ICON = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8"'
    + ' stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="8" r="3.5"/>'
    + '<path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7"/><path d="M18 14.5a6.5 6.5 0 0 1 3.5 5.5"/></svg>';

  const SELF_ACCOUNT_NOTE = t('C’est ton propre profil : tu ne peux ni le désactiver ni le supprimer d’ici, sinon tu perdrais l’accès à l’administration. Connecte-toi avec un autre compte administrateur pour le faire.');

  /* ---------- Helpers ---------- */

  function policyKit() {
    const kit = window.KinoAdminUsersPolicy;
    if (!kit) throw new Error(t('Les réglages des profils n’ont pas pu être chargés. Recharge la page.'));
    return kit;
  }

  function normId(id) {
    return String(id || '').replace(/-/g, '').toLowerCase();
  }

  function isSelf(id) {
    const server = window.KinoServer && typeof window.KinoServer.current === 'function' ? window.KinoServer.current() : null;
    const me = server ? normId(server.userId) : '';
    return me !== '' && me === normId(id);
  }

  function errorText(err) {
    return err && err.message ? err.message : t('Une erreur inattendue est survenue. Réessaie dans un instant.');
  }

  const TIME_UNITS = [['year', 31536000], ['month', 2592000], ['week', 604800], ['day', 86400], ['hour', 3600], ['minute', 60]];

  function relTime(iso) {
    const time = iso ? Date.parse(iso) : NaN;
    if (Number.isNaN(time) || new Date(time).getFullYear() < NEVER_BEFORE_YEAR) return t('Jamais');
    const diff = (time - Date.now()) / 1000;
    const rtf = new Intl.RelativeTimeFormat(window.KinoI18n.lang, { numeric: 'auto' });
    const unit = TIME_UNITS.find(([, s]) => Math.abs(diff) >= s);
    return unit ? rtf.format(Math.round(diff / unit[1]), unit[0]) : t('À l’instant');
  }

  function initial(name) {
    const first = Array.from(String(name || '').trim())[0];
    return first ? first.toLocaleUpperCase(window.KinoI18n.lang) : '?';
  }

  function note(ui, text) {
    return `<p class="adm-users-note">${ui.esc(text)}</p>`;
  }

  /** Fresh wrapper per render, so listeners never stack on the shared view element. */
  function createRoot(view, html) {
    const root = document.createElement('div');
    root.className = 'adm-users';
    root.innerHTML = html;
    view.replaceChildren(root);
    return root;
  }

  function onAction(root, handlers) {
    root.addEventListener('click', (e) => {
      const el = e.target.closest('[data-adm-action]');
      const handler = el && root.contains(el) ? handlers[el.dataset.admAction] : null;
      if (!handler) return;
      e.preventDefault();
      handler(el);
    });
  }

  function syncConditionals(root, ui) {
    const values = ui.formValues(root);
    root.querySelectorAll('[data-users-when]').forEach((el) => {
      const on = values[el.dataset.usersWhen] === true;
      el.hidden = el.dataset.usersIs === 'on' ? !on : on;
    });
  }

  function watchConditionals(root, ui) {
    const sync = () => syncConditionals(root, ui);
    root.addEventListener('change', sync);
    root.addEventListener('click', () => queueMicrotask(sync));
    sync();
  }

  function disableControl(root, id) {
    const el = root.querySelector(`#${CSS.escape(id)}`);
    if (!el) return;
    el.disabled = true;
    el.setAttribute('aria-disabled', 'true');
  }

  /** On the admin's own profile, every control that could lock them out is read-only. */
  function lockSelfControls(form) {
    policyKit().SELF_LOCKED_FIELDS.forEach((id) => disableControl(form, id));
    form.querySelectorAll('[data-adm-field^="u-lib-"]').forEach((el) => disableControl(form, el.id));
  }

  function showError(view, ctx, err) {
    if (ctx.isCurrent()) view.innerHTML = ctx.ui.error(err);
  }

  /* ---------- Server calls ---------- */

  async function loadRefs(ctx) {
    const [folders, ratings] = await Promise.all([
      ctx.api('/Library/MediaFolders'),
      ctx.api('/Localization/ParentalRatings'),
    ]);
    return { folders: (folders && folders.Items) || [], ratings: Array.isArray(ratings) ? ratings : [] };
  }

  /** Read before write: GET the user, change the owned fields, POST the full policy back. */
  async function savePolicy(ctx, id, change) {
    const user = await ctx.api(`/Users/${enc(id)}`);
    const next = change({ ...((user && user.Policy) || {}) });
    const guarded = isSelf(id) ? policyKit().lockSelf(next) : next;
    await ctx.api(`/Users/${enc(id)}/Policy`, { method: 'POST', body: guarded });
    return guarded;
  }

  async function saveName(ctx, id, values) {
    const name = String(values['u-name'] || '').trim();
    if (!name) throw new Error(t('Le nom ne peut pas être vide.'));
    const user = await ctx.api(`/Users/${enc(id)}`);
    await ctx.api('/Users', { method: 'POST', query: { userId: id }, body: { ...user, Name: name } });
  }

  /* ---------- List ---------- */

  function lastDeviceByUser(devices) {
    const time = (d) => Date.parse(d.DateLastActivity || '') || 0;
    return (devices || []).reduce((map, d) => {
      const key = normId(d.LastUserId);
      const prev = key ? map.get(key) : null;
      return key && (!prev || time(d) > time(prev)) ? new Map(map).set(key, d) : map;
    }, new Map());
  }

  function deviceLabel(d) {
    if (!d) return '—';
    const name = d.CustomName || d.Name || t('Appareil inconnu');
    return d.AppName ? `${name} · ${d.AppName}` : name;
  }

  function hasParental(p) {
    return p.MaxParentalRating !== null && p.MaxParentalRating !== undefined
      || (p.BlockedTags || []).length > 0 || (p.AccessSchedules || []).length > 0;
  }

  function userBadges(u, ui) {
    const p = u.Policy || {};
    return [
      p.IsAdministrator && ui.badge(t('Administrateur'), 'good'),
      p.IsDisabled && ui.badge(t('Désactivé|compte'), 'bad'),
      hasParental(p) && ui.badge(t('Contrôle parental'), 'warn'),
      isSelf(u.Id) && ui.badge(t('Toi'), 'neutral'),
    ].filter(Boolean).join(' ');
  }

  function userCell(u, ui) {
    const name = u.Name || t('Sans nom');
    return `<span class="adm-users-who"><span class="adm-avatar" aria-hidden="true">${ui.esc(initial(name))}</span>`
      + `<a href="#/admin/users/${ui.esc(enc(u.Id))}">${ui.esc(name)}</a>`
      + `<span class="adm-users-badges">${userBadges(u, ui)}</span></span>`;
  }

  async function renderList(view, ctx) {
    const { ui } = ctx;
    view.innerHTML = ui.loading(t('Chargement des profils…'));
    // Devices only feed the "Dernier appareil" column: if they fail, the column shows "—".
    const devicesP = ctx.api('/Devices').catch(() => null);
    const [users, devices] = await Promise.all([ctx.api('/Users'), devicesP]);
    if (!ctx.isCurrent()) return;
    const last = lastDeviceByUser(devices && devices.Items);
    const sorted = [...(users || [])].sort((a, b) => String(a.Name).localeCompare(String(b.Name), window.KinoI18n.lang));
    const rows = sorted.map((u) => [userCell(u, ui), ui.esc(relTime(u.LastActivityDate)),
      ui.esc(deviceLabel(last.get(normId(u.Id))))]);
    const root = createRoot(view, ui.header({
      title: t('Utilisateurs'),
      intro: t('Un profil par personne : chacun retrouve ses films, sa progression et ses limites.'),
      actions: ui.button({ label: t('Ajouter un utilisateur'), action: 'users-new', variant: 'primary' }),
    }) + ui.table({
      columns: [{ label: t('Profil') }, { label: t('Dernière activité') }, { label: t('Dernier appareil') }],
      rows, empty: t('Aucun profil pour l’instant. Ajoute-en un pour ta famille ou tes amis.'),
    }));
    onAction(root, { 'users-new': () => ctx.go('#/admin/users/new') });
    const invites = document.createElement('div');
    invites.className = 'adm-users-invites';
    root.append(invites);
    window.KinoAdminInvites?.mountList(invites, ctx);
  }

  /** What the invitation page (users-invites.js) shares with « Ajouter un utilisateur ». */
  function inviteKit() {
    return { createRoot, onAction, watchConditionals, syncConditionals, policyCards, backLink, loadRefs, policyKit };
  }

  /* ---------- Create ---------- */

  function backLink(ui) {
    return `<p class="adm-users-back"><a href="#/admin/users">${ui.esc(t('← Tous les utilisateurs'))}</a></p>`;
  }

  function policyCards(P, policy, data, ui) {
    return P.SECTIONS.map((s) => ui.card({ title: s.title, intro: s.intro, body: s.body(policy, data, ui) })).join('');
  }

  function createHtml(P, data, ui) {
    const identity = ui.field({ id: 'u-name', label: t('Nom'), required: true, placeholder: t('Léa') })
      + ui.field({ id: 'u-password', label: t('Mot de passe'), type: 'password',
        hint: t('Facultatif. Sans mot de passe, toute personne chez toi peut ouvrir ce profil : pratique pour la télé du salon, moins pour un adulte.') })
      + ui.select({ id: 'u-preset', label: t('Modèle'), value: 'adult',
        hint: t('Il pré-remplit les réglages ci-dessous ; tu peux tout ajuster.'),
        options: P.PRESETS.map((p) => ({ value: p.id, label: t('{label} : {hint}', { label: p.label, hint: p.hint }) })) });
    return backLink(ui)
      + ui.header({ title: t('Ajouter un utilisateur'), intro: t('Un nom, un modèle, et c’est prêt.') })
      + ui.card({ title: t('Identité'), body: identity })
      + `<div data-users-policy>${policyCards(P, P.applyPreset({}, 'adult', data.ratings), data, ui)}</div>`
      + `<div class="adm-users-actions">${ui.button({ label: t('Créer le profil'), action: 'users-create', variant: 'primary' })}</div>`;
  }

  async function renderCreate(view, ctx) {
    const { ui } = ctx;
    view.innerHTML = ui.loading(t('Préparation du formulaire…'));
    const data = { ...(await loadRefs(ctx)), self: false };
    if (!ctx.isCurrent()) return;
    const P = policyKit();
    const root = createRoot(view, createHtml(P, data, ui));
    root.addEventListener('change', (e) => {
      if (e.target.id !== 'u-preset') return;
      const box = root.querySelector('[data-users-policy]');
      box.innerHTML = policyCards(P, P.applyPreset({}, e.target.value, data.ratings), data, ui);
      syncConditionals(root, ui);
    });
    watchConditionals(root, ui);
    onAction(root, { 'users-create': (btn) => createUser(root, ctx, data, btn) });
  }

  function validateCreate(root, ctx, data) {
    const { ui } = ctx;
    const values = ui.formValues(root);
    const name = String(values['u-name'] || '').trim();
    if (!name) {
      ui.toast(t('Donne un nom à ce profil.'), 'bad');
      const field = root.querySelector('#u-name');
      if (field) field.focus();
      return null;
    }
    try {
      policyKit().readAll(values, policyKit().defaultPolicy(), data);
    } catch (err) {
      ui.toast(errorText(err), 'bad');
      return null;
    }
    return { values, name };
  }

  async function createUser(root, ctx, data, btn) {
    const { ui } = ctx;
    const checked = validateCreate(root, ctx, data);
    if (!checked) return;
    const { values, name } = checked;
    btn.disabled = true;
    let created;
    try {
      created = await ctx.api('/Users/New', { method: 'POST', body: { Name: name, Password: values['u-password'] || null } });
    } catch (err) {
      btn.disabled = false;
      ui.toast(errorText(err), 'bad');
      return;
    }
    try {
      await savePolicy(ctx, created.Id, (policy) => policyKit().readAll(values, policy, data));
      ui.toast(t('Le profil « {name} » est prêt.', { name }), 'good');
    } catch (err) {
      ui.toast(t('Le profil « {name} » a été créé, mais ses réglages n’ont pas pu être appliqués : {error}', { name, error: errorText(err) }), 'bad');
    }
    ctx.go(`#/admin/users/${enc(created.Id)}`);
  }

  /* ---------- User page ---------- */

  function tabs() {
    const policyTabs = policyKit().SECTIONS.map((s) => ({ id: s.id, label: s.label, render: renderPolicyTab(s) }));
    return [{ id: 'profil', label: t('Profil'), render: renderProfileTab }, ...policyTabs,
      { id: 'compte', label: t('Compte'), render: renderAccountTab }];
  }

  function tabsNav(id, active, list, ui) {
    const links = list.map((tab) => `<a class="adm-tab${tab.id === active ? ' is-active' : ''}"`
      + ` href="#/admin/users/${ui.esc(enc(id))}/${ui.esc(tab.id)}"${tab.id === active ? ' aria-current="page"' : ''}>`
      + `${ui.esc(tab.label)}</a>`).join('');
    return `<nav class="adm-tabs" aria-label="${ui.esc(t('Réglages du profil'))}">${links}</nav>`;
  }

  function userHeader(user, ui) {
    return backLink(ui)
      + ui.header({ title: user.Name || t('Sans nom'), intro: t('Dernière activité : {when}', { when: relTime(user.LastActivityDate) }) })
      + `<p class="adm-users-badges">${userBadges(user, ui)}</p>`;
  }

  async function renderUser(view, ctx, id, tab) {
    const { ui } = ctx;
    view.innerHTML = ui.loading(t('Chargement du profil…'));
    const [user, refs] = await Promise.all([ctx.api(`/Users/${enc(id)}`), loadRefs(ctx)]);
    if (!ctx.isCurrent()) return;
    const list = tabs();
    const active = list.find((entry) => entry.id === tab) || list[0];
    const data = { ...refs, self: isSelf(user.Id) };
    const rerender = () => renderUser(view, ctx, id, active.id).catch((err) => showError(view, ctx, err));
    const root = createRoot(view, userHeader(user, ui) + tabsNav(user.Id, active.id, list, ui)
      + `<section class="adm-users-panel" aria-label="${ui.esc(active.label)}"></section>`);
    active.render(root.querySelector('.adm-users-panel'), ctx, user, data, rerender);
  }

  function renderPolicyTab(section) {
    return (panel, ctx, user, data, rerender) => {
      const { ui } = ctx;
      const policy = data.self ? policyKit().lockSelf(user.Policy || {}) : (user.Policy || {});
      panel.innerHTML = ui.card({ title: section.title, intro: section.intro,
        body: `<div data-users-form>${section.body(policy, data, ui)}</div>` });
      const form = panel.querySelector('[data-users-form]');
      watchConditionals(form, ui);
      if (data.self) lockSelfControls(form);
      ui.saveBar(form, {
        onSave: (values) => savePolicy(ctx, user.Id, (policy) => section.read(values, policy, data)),
        onReset: rerender,
      });
    };
  }

  /* ---------- Profil tab ---------- */

  function renderProfileTab(panel, ctx, user, data, rerender) {
    const { ui } = ctx;
    const intro = user.HasPassword
      ? t('Ce profil est protégé par un mot de passe.')
      : t('Ce profil n’a pas de mot de passe : toute personne chez toi peut l’ouvrir.');
    const buttons = ui.button({ label: user.HasPassword ? t('Changer le mot de passe') : t('Définir un mot de passe'), action: 'users-password' })
      + (user.HasPassword && !data.self ? ui.button({ label: t('Retirer le mot de passe'), action: 'users-password-remove', variant: 'ghost' }) : '');
    panel.innerHTML = ui.card({ title: t('Profil'), intro: t('Le nom affiché sur l’écran de choix des profils.'),
      body: `<div data-users-form>${ui.field({ id: 'u-name', label: t('Nom'), value: user.Name || '', required: true })}</div>` })
      + ui.card({ title: t('Mot de passe'), intro, footer: buttons });
    ui.saveBar(panel.querySelector('[data-users-form]'), { onSave: (values) => saveName(ctx, user.Id, values), onReset: rerender });
    onAction(panel, {
      'users-password': () => changePassword(ctx, user, data, rerender),
      'users-password-remove': () => removePassword(ctx, user, rerender),
    });
  }

  async function askNewPassword(ui) {
    const first = await ui.prompt({ title: t('Nouveau mot de passe'), label: t('Nouveau mot de passe'), type: 'password', value: '' });
    if (first === null) return null;
    if (!first) {
      ui.toast(t('Le mot de passe ne peut pas être vide. Rien n’a été changé.'), 'warn');
      return null;
    }
    const again = await ui.prompt({ title: t('Confirmation'), label: t('Retape le nouveau mot de passe'), type: 'password', value: '' });
    if (again === null) return null;
    if (again !== first) {
      ui.toast(t('Les deux mots de passe ne correspondent pas. Rien n’a été changé.'), 'bad');
      return null;
    }
    return first;
  }

  async function changePassword(ctx, user, data, rerender) {
    const { ui } = ctx;
    let current = null;
    if (data.self && user.HasPassword) {
      current = await ui.prompt({ title: t('Ton mot de passe actuel'), label: t('Mot de passe actuel'), type: 'password', value: '' });
      if (current === null) return;
    }
    const next = await askNewPassword(ui);
    if (next === null) return;
    try {
      await ctx.api('/Users/Password', { method: 'POST', query: { userId: user.Id },
        body: { CurrentPw: current, NewPw: next, ResetPassword: false } });
      ui.toast(t('Mot de passe enregistré.'), 'good');
      rerender();
    } catch (err) {
      ui.toast(errorText(err), 'bad');
    }
  }

  async function removePassword(ctx, user, rerender) {
    const { ui } = ctx;
    const ok = await ui.confirm({ title: t('Retirer le mot de passe ?'), danger: true, confirmLabel: t('Retirer le mot de passe'),
      text: t('Toute personne ayant accès à un appareil connecté à ton serveur pourra ouvrir le profil « {name} » sans rien taper.', { name: user.Name }) });
    if (!ok) return;
    try {
      await ctx.api('/Users/Password', { method: 'POST', query: { userId: user.Id }, body: { ResetPassword: true } });
      ui.toast(t('Mot de passe retiré.'), 'good');
      rerender();
    } catch (err) {
      ui.toast(errorText(err), 'bad');
    }
  }

  /* ---------- Compte tab ---------- */

  function renderAccountTab(panel, ctx, user, data, rerender) {
    const { ui } = ctx;
    const disabled = Boolean(user.Policy && user.Policy.IsDisabled);
    const status = disabled
      ? t('Ce profil est désactivé : il ne peut plus se connecter. Son historique et ses réglages sont conservés.')
      : t('Ce profil est actif.');
    const selfNote = data.self ? note(ui, SELF_ACCOUNT_NOTE) : '';
    panel.innerHTML = ui.card({ title: t('État du compte'), intro: status, body: selfNote,
      footer: data.self ? '' : ui.button({ label: disabled ? t('Réactiver le profil') : t('Désactiver le profil'), action: 'users-toggle-disabled' }) })
      + ui.card({ title: t('Supprimer le profil'), body: selfNote,
        intro: t('Efface définitivement ce profil, son historique et ses réglages. Les films eux-mêmes ne sont pas touchés.'),
        footer: data.self ? '' : ui.button({ label: t('Supprimer le profil'), action: 'users-delete', variant: 'danger' }) });
    onAction(panel, {
      'users-toggle-disabled': () => toggleDisabled(ctx, user, rerender),
      'users-delete': () => deleteUser(ctx, user),
    });
  }

  async function toggleDisabled(ctx, user, rerender) {
    const { ui } = ctx;
    if (isSelf(user.Id)) return;
    const disable = !(user.Policy && user.Policy.IsDisabled);
    if (disable) {
      const ok = await ui.confirm({ title: t('Désactiver « {name} » ?', { name: user.Name }), confirmLabel: t('Désactiver|compte'),
        text: t('Ce profil ne pourra plus se connecter. Rien n’est effacé : tu pourras le réactiver à tout moment.') });
      if (!ok) return;
    }
    try {
      await savePolicy(ctx, user.Id, (policy) => ({ ...policy, IsDisabled: disable }));
      ui.toast(disable ? t('Profil désactivé.') : t('Profil réactivé.'), 'good');
      rerender();
    } catch (err) {
      ui.toast(errorText(err), 'bad');
    }
  }

  async function deleteUser(ctx, user) {
    const { ui } = ctx;
    if (isSelf(user.Id)) return;
    const ok = await ui.confirm({ title: t('Supprimer « {name} » ?', { name: user.Name }), danger: true, confirmLabel: t('Supprimer définitivement'),
      text: t('Son historique, sa progression et ses réglages seront effacés pour toujours. Les films ne sont pas touchés. Cette action est irréversible.') });
    if (!ok) return;
    try {
      await ctx.api(`/Users/${enc(user.Id)}`, { method: 'DELETE' });
      ui.toast(t('Le profil « {name} » a été supprimé.', { name: user.Name }), 'good');
      ctx.go('#/admin/users');
    } catch (err) {
      ui.toast(errorText(err), 'bad');
    }
  }

  /* ---------- Registration ---------- */

  async function render(view, ctx) {
    const [first, tab] = String(ctx.arg || '').split('/');
    try {
      if (!first) return await renderList(view, ctx);
      if (first === 'new') return await renderCreate(view, ctx);
      if (first === 'invite' && window.KinoAdminInvites) return await window.KinoAdminInvites.renderInvite(view, ctx, inviteKit());
      return await renderUser(view, ctx, first, tab || 'profil');   // app.js already decoded the arg
    } catch (err) {
      return showError(view, ctx, err);
    }
  }

  if (window.KinoAdmin && typeof window.KinoAdmin.register === 'function') {
    window.KinoAdmin.register({ id: 'users', group: 'Gestion', label: t('Utilisateurs'), icon: ICON, order: 20, render });
  }
})();
