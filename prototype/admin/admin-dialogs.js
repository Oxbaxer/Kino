// Kino administration: accessible dialogs of the UI kit (confirm, prompt, pickFolder).
// Adds them to window.KinoAdminUI (see admin-ui.js, loaded just before). Built on <dialog>.showModal():
// focus stays inside, Escape and a click on the backdrop cancel, focus returns to the opener.
(function () {
  'use strict';

  const UI = window.KinoAdminUI;
  if (!UI) return;
  const { esc, ICONS } = UI;
  const { t } = window.KinoI18n;
  const PROMPT_TYPES = ['text', 'password', 'number', 'url'];
  const open = new Set();
  let seq = 0;

  /**
   * Opens a modal dialog with `inner` HTML. finish(value) closes it; Escape, the backdrop and
   * navigation close it with `cancelValue`. done resolves with the value once it is closed.
   */
  function createDialog(inner, cancelValue, className = '') {
    const opener = document.activeElement;
    const titleId = `adm-dialog-title-${++seq}`;
    const dialog = document.createElement('dialog');
    dialog.className = `adm-dialog ${className}`.trim();
    dialog.setAttribute('aria-labelledby', titleId);
    dialog.innerHTML = inner(titleId);
    let result = cancelValue;
    let settle;
    const done = new Promise((resolve) => { settle = resolve; });
    const entry = { finish: (value) => { if (!dialog.open) return; result = value; dialog.close(); }, cancelValue };
    dialog.addEventListener('close', () => {
      open.delete(entry);
      dialog.remove();
      if (opener instanceof HTMLElement && document.contains(opener)) opener.focus();
      settle(result);
    });
    // The page's own shortcuts (search, shelves, Escape → back) must not react behind the dialog.
    dialog.addEventListener('keydown', (e) => e.stopPropagation());
    dialog.addEventListener('click', (e) => { if (e.target === dialog) entry.finish(cancelValue); });
    document.body.appendChild(dialog);
    open.add(entry);
    dialog.showModal();
    return { dialog, finish: entry.finish, done };
  }

  /** Closes every open dialog as cancelled (called by the shell on navigation). */
  function closeDialogs() {
    [...open].forEach((entry) => entry.finish(entry.cancelValue));
  }

  const actionsHTML = (okLabel, okClass, okType = 'button') => `<div class="adm-dialog-actions">
      <button class="btn adm-btn adm-btn--ghost" type="button" data-dlg="cancel">${t('Annuler')}</button>
      <button class="btn adm-btn ${okClass}" type="${okType}" data-dlg="ok">${esc(okLabel)}</button>
    </div>`;

  /** Asks a yes / no question. Resolves true only when the user confirms. */
  function confirm({ title = t('Confirmer ?'), text = '', confirmLabel = t('Confirmer'), danger = false } = {}) {
    const okClass = danger ? 'adm-btn--danger-solid' : 'btn-primary adm-btn--primary';
    const { dialog, finish, done } = createDialog((titleId) => `<div class="adm-dialog-body">
        <h2 class="adm-dialog-title" id="${titleId}">${esc(title)}</h2>
        ${text ? `<p class="adm-dialog-text">${esc(text)}</p>` : ''}
        ${actionsHTML(confirmLabel, okClass)}
      </div>`, false, danger ? 'adm-dialog--danger' : '');
    dialog.addEventListener('click', (e) => {
      const which = e.target.closest('[data-dlg]')?.dataset.dlg;
      if (which) finish(which === 'ok');
    });
    // A dangerous action starts on "Annuler", so a stray Enter cannot confirm it.
    dialog.querySelector(`[data-dlg="${danger ? 'cancel' : 'ok'}"]`).focus();
    return done;
  }

  /** Asks for one value. Resolves the text typed (possibly ''), or null when cancelled. */
  function prompt({ title = '', label = '', value = '', type = 'text' } = {}) {
    const kind = PROMPT_TYPES.includes(type) ? type : 'text';
    const { dialog, finish, done } = createDialog((titleId) => `<form class="adm-dialog-body" novalidate>
        <h2 class="adm-dialog-title" id="${titleId}">${esc(title || label)}</h2>
        <div class="adm-field">
          <label class="adm-label" for="${titleId}-input">${esc(label)}</label>
          <input class="adm-input" id="${titleId}-input" type="${kind}" value="${esc(value)}" autocomplete="${kind === 'password' ? 'new-password' : 'off'}">
        </div>
        ${actionsHTML(t('Valider'), 'btn-primary adm-btn--primary', 'submit')}
      </form>`, null);
    const input = dialog.querySelector('input');
    dialog.querySelector('form').addEventListener('submit', (e) => { e.preventDefault(); finish(input.value); });
    dialog.querySelector('[data-dlg="cancel"]').addEventListener('click', () => finish(null));
    input.focus();
    input.select();
    return done;
  }

  // ---------- Folder picker (the SERVER's folders) ----------

  /** Parent of a server path ("/media/films" → "/media", "D:\\Films" → "D:\\"), or '' for a root (→ drive list). */
  function parentOf(path) {
    const trimmed = String(path).replace(/[\\/]+$/, '');
    if (!trimmed || /^[A-Za-z]:$/.test(trimmed)) return '';
    const i = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'));
    if (i < 0) return '';
    const parent = trimmed.slice(0, i);
    if (parent === '') return '/';
    return /^[A-Za-z]:$/.test(parent) ? `${parent}\\` : parent;
  }

  function pickerHTML(titleId, title) {
    return `<div class="adm-dialog-body adm-picker">
      <h2 class="adm-dialog-title" id="${titleId}">${esc(title)}</h2>
      <p class="adm-hint">${t('Ce sont les dossiers du serveur (la machine ou le conteneur Docker où il tourne), pas ceux de cet appareil.')}</p>
      <div class="adm-picker-bar">
        <button class="btn adm-btn adm-btn--ghost" type="button" data-pick-up>${ICONS.up}<span>${t('Dossier parent')}</span></button>
        <p class="adm-picker-path" aria-live="polite"><span class="adm-sr">${t('Dossier ouvert : ')}</span><span class="adm-mono" data-pick-current></span></p>
      </div>
      <ul class="adm-picker-list" data-pick-list aria-label="${esc(t('Sous-dossiers'))}"></ul>
      <form class="adm-field adm-picker-manual" data-pick-form novalidate>
        <label class="adm-label" for="${titleId}-path">${t('Ou saisis un chemin')}</label>
        <div class="adm-picker-go">
          <input class="adm-input adm-mono" id="${titleId}-path" type="text" spellcheck="false" autocomplete="off" placeholder="/media/films">
          <button class="btn adm-btn adm-btn--ghost" type="submit">${t('Ouvrir')}</button>
        </div>
      </form>
      ${actionsHTML(t('Choisir ce dossier'), 'btn-primary adm-btn--primary')}
    </div>`;
  }

  function entriesHTML(entries, atDrives) {
    if (!entries.length) {
      return `<li class="adm-picker-empty">${atDrives ? t('Le serveur ne signale aucun disque.') : t('Ce dossier ne contient aucun sous-dossier.')}</li>`;
    }
    const icon = atDrives ? ICONS.drive : ICONS.folder;
    return entries.map((e) => `<li><button class="adm-picker-item" type="button" data-pick-path="${esc(e.Path)}">${icon}<span>${esc(e.Name || e.Path)}</span></button></li>`).join('');
  }

  async function fetchEntries(path) {
    const { api } = window.KinoAdmin;
    const list = path
      ? await api('/Environment/DirectoryContents', { query: { path, includeDirectories: true, includeFiles: false } })
      : await api('/Environment/Drives');
    return (Array.isArray(list) ? list : []).filter((e) => e && e.Path && e.Type !== 'File');
  }

  /** Browses the server's folders. Resolves the chosen folder's path, or null when cancelled. */
  function pickFolder({ title = t('Choisir un dossier') } = {}) {
    const { dialog, finish, done } = createDialog((titleId) => pickerHTML(titleId, title), null, 'adm-dialog--wide');
    const el = (sel) => dialog.querySelector(sel);
    const state = { path: '', load: 0 };
    const show = (path) => showFolder(dialog, state, path);
    dialog.addEventListener('click', (e) => {
      const item = e.target.closest('[data-pick-path]');
      if (item) { show(item.dataset.pickPath); return; }
      if (e.target.closest('[data-pick-up]')) { show(parentOf(state.path)); return; }
      if (e.target.closest('[data-pick-retry]')) { show(state.path); return; }
      const which = e.target.closest('[data-dlg]')?.dataset.dlg;
      if (which === 'cancel') finish(null);
      if (which === 'ok' && state.path) finish(state.path);
    });
    el('[data-pick-form]').addEventListener('submit', (e) => {
      e.preventDefault();
      const typed = el('[data-pick-form] input').value.trim();
      if (typed) show(typed);
    });
    el('[data-pick-list]').addEventListener('keydown', (e) => moveInList(e, el('[data-pick-list]')));
    show('');
    el('[data-pick-up]').focus();
    return done;
  }

  async function showFolder(dialog, state, path) {
    const list = dialog.querySelector('[data-pick-list]');
    const hadFocus = list.contains(document.activeElement);
    const load = ++state.load;
    const okBtn = dialog.querySelector('[data-dlg="ok"]');
    state.path = path;
    dialog.querySelector('[data-pick-current]').textContent = path || t('Disques du serveur');
    dialog.querySelector('[data-pick-up]').disabled = !path;
    okBtn.disabled = true;
    list.innerHTML = `<li>${UI.loading(t('Lecture du dossier…'))}</li>`;
    let html;
    let readable = false;
    try {
      html = entriesHTML(await fetchEntries(path), !path);
      readable = Boolean(path);
    } catch (err) {
      const message = err?.kind ? err.message : t('Impossible de lire ce dossier.');
      html = `<li class="adm-picker-error" role="alert"><p>${esc(message)}</p>
        <button class="btn adm-btn adm-btn--ghost" type="button" data-pick-retry>${t('Réessayer')}</button></li>`;
    }
    if (load !== state.load || !dialog.open) return;
    okBtn.disabled = !readable;
    list.innerHTML = html;
    if (hadFocus) (list.querySelector('button') || dialog.querySelector('[data-pick-up]:not(:disabled)') || dialog.querySelector('[data-dlg="cancel"]')).focus();
  }

  /** Up / down arrows (and a TV remote's) move between folders; Home / End jump to the ends. */
  function moveInList(e, list) {
    const keys = ['ArrowDown', 'ArrowUp', 'Home', 'End'];
    if (!keys.includes(e.key)) return;
    const items = [...list.querySelectorAll('button')];
    if (!items.length) return;
    const i = items.indexOf(document.activeElement);
    const next = { ArrowDown: Math.min(i + 1, items.length - 1), ArrowUp: Math.max(i - 1, 0), Home: 0, End: items.length - 1 }[e.key];
    e.preventDefault();
    items[next].focus();
  }

  Object.assign(UI, { confirm, prompt, pickFolder, closeDialogs });
})();
