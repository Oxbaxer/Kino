// Kino administration: « Fonctionnalités », what the owner switches on or off for everyone on this server
// (features.js). Each feature is a switch, with its finer choices just under it. Saved in the server's
// branding settings: read the whole object, change only Kino's line in the custom CSS, write it back.
(function () {
  'use strict';

  const { t } = window.KinoI18n;
  const F = window.KinoFeatures;
  const ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/></svg>';
  const BRANDING_READ = '/Branding/Configuration';
  const BRANDING_WRITE = '/System/Configuration/branding';

  const fieldId = (id) => `feat-${id}`;

  /** A feature's switch, then its own choices (shown only while it is on). */
  function featureHTML(ui, feature, values) {
    const options = Object.entries(F.OPTIONS).filter(([, o]) => o.feature === feature.id).map(([id, o]) => (o.kind === 'toggle'
      ? ui.toggle({ id: fieldId(id), label: o.label, hint: o.hint, checked: values[id] })
      : ui.select({ id: fieldId(id), label: o.label, hint: o.hint, value: values[id], options: o.choices.map(([value, label]) => ({ value, label })) })));
    const sub = options.length ? `<div class="adm-feature-options" data-feature-options="${feature.id}"${values[feature.id] ? '' : ' hidden'}>${options.join('')}</div>` : '';
    return `<div class="adm-feature">${ui.toggle({ id: fieldId(feature.id), label: feature.label, hint: feature.hint, checked: values[feature.id] })}${sub}</div>`;
  }

  /** The form's values as features.js settings. */
  function settingsFrom(values) {
    const out = {};
    F.FEATURES.forEach((f) => { out[f.id] = values[fieldId(f.id)] === true; });
    Object.entries(F.OPTIONS).forEach(([id, o]) => {
      // An option set on another page (feature: null) keeps its saved value.
      if (!o.feature) out[id] = F.option(id);
      else out[id] = o.kind === 'toggle' ? values[fieldId(id)] === true : values[fieldId(id)];
    });
    return F.clean(out);
  }

  async function save(api, settings) {
    const branding = (await api(BRANDING_READ)) || {};
    await api(BRANDING_WRITE, { method: 'POST', body: { ...branding, CustomCss: F.writeIntoCss(branding.CustomCss, settings) } });
    F.use(settings);
    // The menu at the top follows at once (the page is drawn again, with what was just saved).
    window.KinoStore.nav.route();
  }

  async function render(view, ctx) {
    const { ui, api } = ctx;
    view.innerHTML = ui.loading(t('Chargement…'));
    let values;
    try {
      values = F.readFromCss((await api(BRANDING_READ))?.CustomCss);
    } catch (err) {
      if (ctx.isCurrent()) view.innerHTML = ui.error(err);
      return;
    }
    if (!ctx.isCurrent()) return;
    view.innerHTML = ui.header({
      title: t('Fonctionnalités'),
      intro: t('Choisis ce que Kino propose à tout le monde sur ce serveur. Ce que tu coupes disparaît des menus et des fiches ; rien n’est effacé, tout revient si tu le rallumes.'),
    }) + `<form class="adm-features" novalidate>${ui.card({
      title: t('Pour tout le monde'),
      intro: t('Les droits de chaque personne (télécharger, séance commune) se règlent aussi dans Utilisateurs.'),
      body: F.FEATURES.map((f) => featureHTML(ui, f, values)).join(''),
    })}</form>`;
    const form = view.querySelector('form');
    // A feature switched off hides its own choices.
    const syncOptions = () => form.querySelectorAll('[data-feature-options]').forEach((box) => {
      box.hidden = !form.querySelector(`#${fieldId(box.dataset.featureOptions)}`)?.checked;
    });
    form.addEventListener('change', syncOptions);
    ui.saveBar(form, { onSave: (v) => save(api, settingsFrom(v)), onReset: syncOptions });
  }

  if (F) window.KinoAdmin.register({ id: 'features', group: 'Serveur', label: t('Fonctionnalités'), order: 15, icon: ICON, render });
})();
