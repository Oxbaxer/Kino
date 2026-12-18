// Kino admin: section "categories" (Catégories). Where downloads are filed: Films and Séries are built in;
// the administrator adds others (Manga, Documentaires…). Each has its own folder, split on disk into
// Films and Series halves, and one server library per half with every metadata source on. Rules
// propose the category of a request (first match wins); the administrator can always change it.
// Talks to the requests service through window.KinoRequests; libraries via KinoAdminLibraries.
(function () {
  'use strict';

  const R = window.KinoRequests;
  const { t } = window.KinoI18n;
  const ICON = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M8 13h8"/></svg>';
  const INTRO = t('Chaque catégorie a son dossier dans ta bibliothèque. Kino y range films et séries à part (par exemple {films} et {series}) et crée une médiathèque pour chacun. Les règles proposent la catégorie d’une demande ; tu peux toujours la changer dans Demandes.', { films: 'Manga\\Films', series: 'Manga\\Series' });
  const COUNTRIES = ['JP', 'KR', 'CN', 'HK', 'TW', 'IN', 'US', 'GB', 'FR', 'BE', 'CH', 'CA', 'ES', 'IT', 'DE', 'SE', 'DK', 'NO', 'MX', 'BR', 'AR', 'AU'];
  const LANGUAGES = ['ja', 'ko', 'zh', 'cn', 'hi', 'en', 'fr', 'es', 'it', 'de', 'pt', 'sv', 'da', 'no', 'ru'];
  const KIND_LABEL = { movie: t('Films'), tv: t('Séries') };
  const KIND_NAME = { movie: 'Films', tv: 'Séries' };   // part of the names of the server's libraries: data, stays French
  const LIB_TYPE = { movie: 'movies', tv: 'tvshows' };

  const regionFR = new Intl.DisplayNames([window.KinoI18n.locale], { type: 'region' });
  const languageFR = new Intl.DisplayNames([window.KinoI18n.locale], { type: 'language' });
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const countryName = (c) => (c ? cap(regionFR.of(c) || c) : '');
  const languageName = (l) => (l === 'cn' ? t('Cantonais') : l ? cap(languageFR.of(l) || l) : '');

  let state = null;   // { categories, genres, editing: id | null }

  const ui = () => window.KinoAdmin.ui;
  const folderText = (root) => root.replace(/^\/media\//, '').replace(/\//g, '\\');

  function rulesText(c) {
    if (c.builtIn) return c.id === 'films' ? t('Tout film qu’aucune autre catégorie ne prend.') : t('Toute série qu’aucune autre catégorie ne prend.');
    const parts = [c.rules.genres.join(` ${t('ou')} `), countryName(c.rules.country), c.rules.language ? t('en {language}', { language: languageName(c.rules.language).toLowerCase() }) : ''].filter(Boolean);
    return parts.length ? t('Règle : {rules}', { rules: parts.join(' · ') }) : t('Aucune règle : seulement quand tu la choisis toi-même.');
  }

  // ---------- Form (new category, or rules of an existing one) ----------

  function options(list, value, label) {
    return `<option value="">${t('Peu importe')}</option>${list.map((v) => `<option value="${v}"${v === value ? ' selected' : ''}>${ui().esc(label(v))}</option>`).join('')}`;
  }

  function formHTML(c) {
    const u = ui();
    const editing = Boolean(c);
    const rules = c?.rules || { genres: [], country: '', language: '' };
    const kinds = c?.kinds || ['movie', 'tv'];
    const kindBox = (k) => `<label class="cat-check"><input type="checkbox" name="kind" value="${k}"${kinds.includes(k) ? ' checked' : ''}${editing && kinds.includes(k) ? ' disabled' : ''}> ${KIND_LABEL[k]}</label>`;
    const genreBoxes = state.genres.map((g) => `<label class="cat-check"><input type="checkbox" name="genre" value="${u.esc(g)}"${rules.genres.includes(g) ? ' checked' : ''}> ${u.esc(g)}</label>`).join('');
    return `<form class="cat-form" data-cat-form="${u.esc(c?.id || '')}">
      ${editing ? '' : u.field({ id: 'cat-name', label: t('Nom'), placeholder: t('Manga, Documentaires…'), required: true, hint: t('C’est aussi le nom du dossier.') })}
      <fieldset class="cat-fieldset"><legend>${t('Contient')}</legend><div class="cat-row">${kindBox('movie')}${kindBox('tv')}</div></fieldset>
      <fieldset class="cat-fieldset"><legend>${t('Règle (facultative)')}</legend>
        <p class="adm-hint">${t('Une demande entre dans cette catégorie quand elle remplit tout ce qui est choisi ici. Sans rien de choisi, la catégorie n’est jamais proposée d’elle-même.')}</p>
        <p class="cat-sub">${t('Genres (l’un d’eux suffit)')}</p>
        <div class="cat-genres">${genreBoxes || `<p class="adm-hint">${t('La liste des genres n’a pas pu être chargée.')}</p>`}</div>
        <div class="cat-row">
          <label class="adm-field">${t('Pays d’origine')} <select class="adm-input adm-select" name="country">${options(COUNTRIES, rules.country, countryName)}</select></label>
          <label class="adm-field">${t('Langue d’origine')} <select class="adm-input adm-select" name="language">${options(LANGUAGES, rules.language, languageName)}</select></label>
        </div>
      </fieldset>
      <div class="req-adm-actions">
        ${u.button({ label: editing ? t('Enregistrer') : t('Créer la catégorie'), action: editing ? 'save' : 'create', variant: 'primary' })}
        ${editing ? u.button({ label: t('Annuler'), action: 'cancel' }) : ''}
      </div>
    </form>`;
  }

  function readForm(form) {
    const checked = (name) => [...form.querySelectorAll(`[name="${name}"]:checked`)].map((i) => i.value);
    return {
      name: form.querySelector('#cat-name')?.value || '',
      kinds: checked('kind'),
      rules: { genres: checked('genre'), country: form.querySelector('[name="country"]').value, language: form.querySelector('[name="language"]').value },
    };
  }

  // ---------- List ----------

  function itemHTML(c, custom) {
    const u = ui();
    const folders = Object.values(c.roots).map(folderText).join(' · ');
    const pos = custom.indexOf(c);
    const actions = c.builtIn ? u.badge(t('Fixe')) : `<div class="req-adm-actions">
        ${pos > 0 ? u.button({ label: t('Monter'), action: 'up' }) : ''}
        ${pos < custom.length - 1 ? u.button({ label: t('Descendre'), action: 'down' }) : ''}
        ${u.button({ label: t('Modifier'), action: 'edit' })}
        ${u.button({ label: t('Supprimer'), action: 'delete', variant: 'danger' })}
      </div>`;
    return `<li class="req-adm-item" data-id="${u.esc(c.id)}">
      <div class="cat-head">
        <div>
          <h3 class="req-adm-title">${u.esc(c.name)}</h3>
          <p class="small muted">${t('Dossier : {path}', { path: `${u.esc(t('Bibliothèque'))}\\${u.esc(folders)}` })}</p>
          <p class="small">${u.esc(rulesText(c))}</p>
        </div>
        ${actions}
      </div>
      ${state.editing === c.id ? `<div class="req-adm-panel">${formHTML(c)}</div>` : ''}
    </li>`;
  }

  function draw(view) {
    const u = ui();
    const custom = state.categories.filter((c) => !c.builtIn);
    const builtIn = state.categories.filter((c) => c.builtIn);
    view.innerHTML = u.header({ title: t('Catégories'), intro: INTRO })
      + u.card({
        title: t('Tes catégories'),
        intro: custom.length > 1 ? t('Kino essaie les règles dans cet ordre : la première qui convient l’emporte.') : '',
        body: `<ul class="req-adm-list">${[...custom, ...builtIn].map((c) => itemHTML(c, custom)).join('')}</ul>`,
      })
      + u.card({ title: t('Nouvelle catégorie'), body: formHTML(null) });
  }

  // ---------- Actions ----------

  /** The server libraries of new category halves; a failure is said, the category stays. */
  async function createLibraries(ctx, category, kinds) {
    const made = [];
    for (const kind of kinds) {
      const name = `${category.name} — ${KIND_NAME[kind]}`;
      try {
        await window.KinoAdminLibraries.createForCategory(ctx, { name, type: LIB_TYPE[kind], path: category.roots[kind] });
        made.push(t('« {name} »', { name }));
      } catch (err) {
        ui().toast(t('La médiathèque « {name} » n’a pas pu être créée ({error}). Crée-la dans Médiathèques avec le dossier {folder}.', { name, error: err.message, folder: category.roots[kind] }), 'bad');
      }
    }
    return made;
  }

  async function create(view, ctx, form, btn) {
    if (btn) btn.disabled = true;
    try {
      const made = await R.createCategory(readForm(form));
      const libs = await createLibraries(ctx, made, made.kinds);
      if (!ctx.isCurrent()) return;
      state.categories = [...state.categories.filter((c) => !c.builtIn), made, ...state.categories.filter((c) => c.builtIn)];
      ui().toast(libs.length
        ? t('Catégorie « {name} » créée, avec les médiathèques {libraries}.', { name: made.name, libraries: libs.join(` ${t('et')} `) })
        : t('Catégorie « {name} » créée.', { name: made.name }), 'good');
      draw(view);
    } catch (err) {
      if (ctx.isCurrent()) ui().toast(err.message, 'bad');
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  async function save(view, ctx, id, form, btn) {
    const before = state.categories.find((c) => c.id === id);
    if (!before) return;
    if (btn) btn.disabled = true;
    const { kinds, rules } = readForm(form);
    try {
      const changed = await R.updateCategory(id, { kinds: [...new Set([...before.kinds, ...kinds])], rules });
      await createLibraries(ctx, changed, changed.kinds.filter((k) => !before.kinds.includes(k)));
      if (!ctx.isCurrent()) return;
      state.categories = state.categories.map((c) => (c.id === id ? changed : c));
      state.editing = null;
      ui().toast(t('Catégorie enregistrée.'), 'good');
      draw(view);
    } catch (err) {
      if (ctx.isCurrent()) ui().toast(err.message, 'bad');
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  async function move(view, ctx, id, step, btn) {
    const ids = state.categories.filter((c) => !c.builtIn).map((c) => c.id);
    const from = ids.indexOf(id);
    const to = from + step;
    if (from < 0 || to < 0 || to >= ids.length) return;
    [ids[from], ids[to]] = [ids[to], ids[from]];
    if (btn) btn.disabled = true;
    try {
      state.categories = await R.orderCategories(ids);
      if (ctx.isCurrent()) draw(view);
    } catch (err) {
      if (ctx.isCurrent()) ui().toast(err.message, 'bad');
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  async function remove(view, ctx, id, btn) {
    const c = state.categories.find((x) => x.id === id);
    if (!c) return;
    const ok = await ui().confirm({
      title: t('Supprimer la catégorie « {name} » ?', { name: c.name }), danger: true, confirmLabel: t('Supprimer la catégorie'),
      text: t('Kino ne la proposera plus, et les demandes qui l’avaient iront dans Films ou Séries. Les dossiers, les fichiers et les médiathèques restent : supprime les médiathèques dans Médiathèques si tu n’en veux plus.'),
    });
    if (!ok || !ctx.isCurrent()) return;
    if (btn) btn.disabled = true;
    try {
      await R.deleteCategory(id);
      if (!ctx.isCurrent()) return;
      state.categories = state.categories.filter((x) => x.id !== id);
      ui().toast(t('Catégorie « {name} » supprimée.', { name: c.name }), 'neutral');
      draw(view);
    } catch (err) {
      if (ctx.isCurrent()) ui().toast(err.message, 'bad');
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  function onClick(view, ctx, e) {
    const btn = e.target.closest('[data-adm-action]');
    if (!btn || btn.disabled) return;
    const action = btn.dataset.admAction;
    const form = btn.closest('form');
    const id = btn.closest('.req-adm-item')?.dataset.id;
    if (action === 'create') return create(view, ctx, form, btn);
    if (action === 'save') return save(view, ctx, id, form, btn);
    if (action === 'cancel') { state.editing = null; return draw(view); }
    if (action === 'edit') { state.editing = id; return draw(view); }
    if (action === 'up') return move(view, ctx, id, -1, btn);
    if (action === 'down') return move(view, ctx, id, 1, btn);
    if (action === 'delete') return remove(view, ctx, id, btn);
  }

  async function render(view, ctx) {
    const u = ctx.ui;
    view.innerHTML = u.loading(t('Chargement des catégories…'));
    if (!(await R.available())) {
      if (ctx.isCurrent()) view.innerHTML = u.header({ title: t('Catégories'), intro: INTRO }) + u.empty({ title: t('Les demandes ne sont pas activées'), text: t('Le service des demandes ne répond pas. Voir docker/README.md, « Requests and downloads ».') });
      return;
    }
    try {
      const out = await R.categories();
      if (!ctx.isCurrent()) return;
      state = { categories: out.categories, genres: out.genres, editing: null };
    } catch (err) {
      if (ctx.isCurrent()) view.innerHTML = u.error({ message: err.message, kind: 'requests' });
      return;
    }
    draw(view);
    view.addEventListener('click', (e) => onClick(view, ctx, e));
    view.addEventListener('submit', (e) => e.preventDefault());
  }

  window.KinoAdmin.register({ id: 'categories', group: 'Gestion', label: t('Catégories'), order: 16, icon: ICON, render });
})();
