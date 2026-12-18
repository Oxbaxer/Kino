// Kino administration: the UI kit shared by every admin section (window.KinoAdminUI, exposed as KinoAdmin.ui).
// Markup helpers return HTML strings with every value escaped; saveBar, toast and the dialogs are DOM helpers.
// Contract: docs/design/admin-contract.md. Loaded before admin.js.
(function () {
  'use strict';

  const { t } = window.KinoI18n;
  const TOAST_MS = 4500;
  const TOAST_ERROR_MS = 8000;
  const TONES = ['neutral', 'good', 'warn', 'bad'];
  const VARIANTS = { primary: 'btn-primary adm-btn--primary', ghost: 'adm-btn--ghost', danger: 'adm-btn--danger' };
  const FIELD_TYPES = ['text', 'number', 'password', 'url'];

  const stroke = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const ICONS = {
    folder: stroke('<path d="M3 6.5A1.5 1.5 0 0 1 4.5 5h4.2l2 2.2h8.8A1.5 1.5 0 0 1 21 8.7v9.8a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5z"/>'),
    drive: stroke('<rect x="3" y="13" width="18" height="7" rx="1.5"/><path d="M5 13l2.5-8h9L19 13M16.5 16.5h.01"/>'),
    up: stroke('<path d="M12 19V5M6 11l6-6 6 6"/>'),
    alert: stroke('<path d="M12 3.5l9.5 16.5h-19z"/><path d="M12 10v4.5M12 17.5h.01"/>'),
  };

  // ---------- Escaping and small markup helpers ----------

  function esc(value) {
    return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[ch]));
  }
  const attr = (name, value) => (value === undefined || value === null || value === '' ? '' : ` ${name}="${esc(value)}"`);
  const hintId = (id) => `${id}-hint`;
  const hintHTML = (id, hint) => (hint ? `<p class="adm-hint" id="${esc(hintId(id))}">${esc(hint)}</p>` : '');
  const describedBy = (id, hint) => (hint ? ` aria-describedby="${esc(hintId(id))}"` : '');

  function header({ title = '', intro = '', actions = '' } = {}) {
    return `<header class="adm-header">
      <div class="adm-header-text"><h2 class="adm-title">${esc(title)}</h2>${intro ? `<p class="adm-intro">${esc(intro)}</p>` : ''}</div>
      ${actions ? `<div class="adm-header-actions">${actions}</div>` : ''}
    </header>`;
  }

  function card({ title = '', intro = '', body = '', footer = '' } = {}) {
    return `<section class="adm-card">
      ${title ? `<h3 class="adm-card-title">${esc(title)}</h3>` : ''}${intro ? `<p class="adm-card-intro">${esc(intro)}</p>` : ''}
      <div class="adm-card-body">${body}</div>
      ${footer ? `<footer class="adm-card-footer">${footer}</footer>` : ''}
    </section>`;
  }

  function field({ id, label = '', hint = '', type = 'text', value = '', min, max, placeholder, required } = {}) {
    const kind = FIELD_TYPES.includes(type) ? type : 'text';
    const extra = attr('min', min) + attr('max', max) + attr('placeholder', placeholder) + (required ? ' required' : '')
      + (kind === 'number' ? ' inputmode="decimal" step="any"' : '') + (kind === 'password' ? ' autocomplete="new-password"' : '')
      + (kind === 'url' ? ' inputmode="url" spellcheck="false"' : '');
    return `<div class="adm-field">
      <label class="adm-label" for="${esc(id)}">${esc(label)}${required ? '<span class="adm-required" aria-hidden="true"> *</span>' : ''}</label>
      <input class="adm-input" id="${esc(id)}" name="${esc(id)}" data-adm-field="${esc(id)}" type="${kind}" value="${esc(value)}"${extra}${describedBy(id, hint)}>
      ${hintHTML(id, hint)}
    </div>`;
  }

  function toggle({ id, label = '', hint = '', checked = false } = {}) {
    return `<div class="adm-toggle">
      <label class="adm-toggle-label" for="${esc(id)}">
        <span class="adm-toggle-text"><span class="adm-toggle-name">${esc(label)}</span>${hintHTML(id, hint)}</span>
        <input class="adm-switch-input" type="checkbox" role="switch" id="${esc(id)}" name="${esc(id)}" data-adm-field="${esc(id)}"${checked ? ' checked' : ''}${describedBy(id, hint)}>
        <span class="adm-switch" aria-hidden="true"></span>
      </label>
    </div>`;
  }

  function select({ id, label = '', hint = '', value = '', options = [] } = {}) {
    const opts = options.map((o) => `<option value="${esc(o.value)}"${String(o.value) === String(value) ? ' selected' : ''}>${esc(o.label)}</option>`).join('');
    return `<div class="adm-field">
      <label class="adm-label" for="${esc(id)}">${esc(label)}</label>
      <select class="adm-input adm-select" id="${esc(id)}" name="${esc(id)}" data-adm-field="${esc(id)}"${describedBy(id, hint)}>${opts}</select>
      ${hintHTML(id, hint)}
    </div>`;
  }

  /** A button; `icon` is trusted SVG markup. Clicks are handled by the section via data-adm-action. */
  function button({ label = '', action = '', variant = 'ghost', icon = '' } = {}) {
    const cls = VARIANTS[variant] || VARIANTS.ghost;
    return `<button class="btn adm-btn ${cls}" type="button" data-adm-action="${esc(action)}">${icon || ''}<span>${esc(label)}</span></button>`;
  }

  function table({ columns = [], rows = [], empty: emptyText = t('Rien à afficher pour l’instant.') } = {}) {
    if (!rows.length) return `<p class="adm-table-empty">${esc(emptyText)}</p>`;
    const cls = (c) => (c?.className ? ` class="${esc(c.className)}"` : '');
    const head = columns.map((c) => `<th scope="col"${cls(c)}>${esc(c.label)}</th>`).join('');
    const body = rows.map((row) => `<tr>${row.map((cell, i) => `<td${cls(columns[i])} data-label="${esc(columns[i]?.label || '')}">${cell ?? ''}</td>`).join('')}</tr>`).join('');
    return `<div class="adm-table-wrap"><table class="adm-table"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
  }

  function badge(text, tone = 'neutral') {
    return `<span class="adm-badge adm-badge--${TONES.includes(tone) ? tone : 'neutral'}">${esc(text)}</span>`;
  }

  function empty({ title = '', text = '' } = {}) {
    return `<div class="adm-empty">${title ? `<p class="adm-empty-title">${esc(title)}</p>` : ''}${text ? `<p class="adm-empty-text">${esc(text)}</p>` : ''}</div>`;
  }

  function loading(text = t('Chargement…')) {
    return `<div class="adm-loading" role="status" aria-live="polite"><span class="adm-spinner" aria-hidden="true"></span><span>${esc(text)}</span></div>`;
  }

  /** Friendly error block. Its "Réessayer" button (data-adm-action="retry") re-renders the section. */
  function error(err) {
    const known = err && typeof err.message === 'string' && (err.kind || err.name === 'ApiError');
    const message = known ? err.message : t('Une erreur inattendue est survenue. Réessaie dans un instant.');
    const reconnect = err?.kind === 'auth' ? `<a class="btn adm-btn adm-btn--ghost" href="#/connect">${esc(t('Se reconnecter'))}</a>` : '';
    return `<div class="adm-error" role="alert">
      <span class="adm-error-icon">${ICONS.alert}</span>
      <div class="adm-error-text"><p class="adm-error-title">${esc(t('Ça n’a pas fonctionné'))}</p><p>${esc(message)}</p>
        <div class="adm-error-actions">${button({ label: t('Réessayer'), action: 'retry', variant: 'ghost' })}${reconnect}</div></div>
    </div>`;
  }

  // ---------- Form values ----------

  function readField(el) {
    if (el.type === 'checkbox') return el.checked;
    if (el.type === 'number') {
      const raw = el.value.trim();
      return raw === '' ? null : Number(raw);   // an empty number field reads as null, never 0
    }
    return el.value;
  }

  /** DOM → { id: value } for every kit field under rootEl (toggles → boolean, numbers → Number). */
  function formValues(rootEl) {
    const out = {};
    rootEl.querySelectorAll('[data-adm-field]').forEach((el) => { out[el.dataset.admField] = readField(el); });
    return out;
  }

  function writeFields(rootEl, values) {
    rootEl.querySelectorAll('[data-adm-field]').forEach((el) => {
      const v = values[el.dataset.admField];
      if (el.type === 'checkbox') el.checked = Boolean(v); else el.value = v ?? '';
    });
  }

  // ---------- Toasts ----------

  function toastRoot() {
    let root = document.getElementById('adm-toasts');
    if (!root) {
      root = document.createElement('div');
      root.id = 'adm-toasts';
      root.className = 'adm-toasts';
      root.setAttribute('role', 'status');
      root.setAttribute('aria-live', 'polite');
      document.body.appendChild(root);
    }
    return root;
  }

  /** Shows a short message at the bottom of the screen; errors stay longer. Click to dismiss. */
  function toast(message, tone = 'neutral') {
    const item = document.createElement('div');
    const kind = TONES.includes(tone) ? tone : 'neutral';
    item.className = `adm-toast adm-toast--${kind}`;
    item.textContent = String(message ?? '');
    const remove = () => { item.classList.add('is-leaving'); setTimeout(() => item.remove(), 250); };
    item.addEventListener('click', remove);
    toastRoot().appendChild(item);
    setTimeout(remove, kind === 'bad' ? TOAST_ERROR_MS : TOAST_MS);
  }

  // ---------- Commands to copy ----------

  /** A command the owner runs on the Kino machine, with its « Copier » button (data-copy: call copyText on click). */
  function command(text) {
    return `<div class="adm-update-command"><code class="adm-mono">${esc(text)}</code><button class="btn adm-btn adm-btn--ghost" type="button" data-copy="${esc(text)}">${esc(t('Copier'))}</button></div>`;
  }

  /** The old way to copy, for plain http addresses at home where the clipboard API does not exist. */
  function copyOldWay(text) {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.cssText = 'position:fixed;opacity:0;pointer-events:none';
    document.body.appendChild(area);
    area.select();
    const done = document.execCommand('copy');
    area.remove();
    return done;
  }

  async function copyText(text, copied = t('Commande copiée.')) {
    let done = false;
    try {
      await navigator.clipboard.writeText(text);
      done = true;
    } catch {
      done = copyOldWay(text);
    }
    toast(done ? copied : t('Copie impossible ici : sélectionne le texte à la souris.'), done ? 'good' : 'warn');
  }

  // ---------- Save bar ----------

  function saveBarElement() {
    const bar = document.createElement('div');
    bar.className = 'adm-savebar';
    bar.hidden = true;
    bar.setAttribute('role', 'region');
    bar.setAttribute('aria-label', t('Modifications non enregistrées'));
    bar.innerHTML = `<p class="adm-savebar-text">${esc(t('Tu as des modifications non enregistrées.'))}</p>
      <div class="adm-savebar-actions">
        <button class="btn adm-btn adm-btn--ghost" type="button" data-adm-save="reset">${esc(t('Annuler'))}</button>
        <button class="btn btn-primary adm-btn adm-btn--primary" type="button" data-adm-save="save">${esc(t('Enregistrer'))}</button>
      </div>`;
    return bar;
  }

  /** Checks the browser constraints (required, min, max) of every kit field; focuses the first invalid one. */
  function validFields(rootEl) {
    const bad = [...rootEl.querySelectorAll('[data-adm-field]')].find((el) => el.willValidate && !el.checkValidity());
    if (!bad) return true;
    bad.reportValidity();
    bad.focus();
    return false;
  }

  function setBusy(bar, busy) {
    bar.querySelectorAll('button').forEach((b) => { b.disabled = busy; });
    bar.setAttribute('aria-busy', String(busy));
    bar.querySelector('[data-adm-save="save"]').lastChild.textContent = busy ? t('Enregistrement…') : t('Enregistrer');
  }

  /**
   * Sticky "Annuler / Enregistrer" bar shown once a field under rootEl changes.
   * onSave(values) may throw: the error is shown in a toast and the edits are kept.
   * Returns { check, rebase }: check() re-reads the fields after a programmatic change,
   * rebase() makes the current values the new saved state.
   */
  function saveBar(rootEl, { onSave, onReset } = {}) {
    const bar = saveBarElement();
    rootEl.appendChild(bar);
    let saved = JSON.stringify(formValues(rootEl));
    const check = () => { bar.hidden = JSON.stringify(formValues(rootEl)) === saved; };
    const rebase = () => { saved = JSON.stringify(formValues(rootEl)); check(); };
    rootEl.addEventListener('input', check);
    rootEl.addEventListener('change', check);
    // Enter in a field submits its <form>: save instead of reloading the page.
    rootEl.addEventListener('submit', (e) => {
      e.preventDefault();
      if (!bar.hidden) bar.querySelector('[data-adm-save="save"]').click();
    });
    bar.addEventListener('click', async (e) => {
      const which = e.target.closest('[data-adm-save]')?.dataset.admSave;
      if (which === 'reset') {
        writeFields(rootEl, JSON.parse(saved));
        check();
        if (onReset) onReset();
        return;
      }
      if (which !== 'save' || !validFields(rootEl)) return;
      await runSave(rootEl, bar, onSave, rebase);
    });
    return { check, rebase };
  }

  async function runSave(rootEl, bar, onSave, rebase) {
    setBusy(bar, true);
    try {
      if (onSave) await onSave(formValues(rootEl));
      rebase();
      toast(t('Modifications enregistrées'), 'good');
    } catch (err) {
      toast(err?.message || t('L’enregistrement a échoué.'), 'bad');
    } finally {
      if (bar.isConnected) setBusy(bar, false);
    }
  }

  window.KinoAdminUI = {
    ICONS, esc, header, card, field, toggle, select, button, table, badge, empty, loading, error,
    formValues, saveBar, toast, command, copyText,
  };
})();
