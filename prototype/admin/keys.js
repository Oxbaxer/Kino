// Kino administration: « Clés et services », the keys that link Kino to its online services, set here
// instead of in docker/.env. Talks to the keys service (services/keys, reached at /keys-api/), which
// never sends a key back: the page only knows where each key comes from. A key saved here wins over
// .env and is used at once by the services, without restarting anything.
(function () {
  'use strict';

  const { t } = window.KinoI18n;
  const BASE = '/keys-api';
  const ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M17 6l3 3M14 9l2 2"/></svg>';

  /** What each key is for, in plain words, and where to get one. */
  const ABOUT = {
    omdb: {
      title: t('Notes IMDb (OMDb)'),
      intro: t('Affiche la note IMDb et le Metascore sur les fiches.'),
      where: t('Clé gratuite sur omdbapi.com (1 000 demandes par jour), reçue par e-mail.'),
    },
    mdblist: {
      title: t('Rotten Tomatoes (MDBList)'),
      intro: t('Facultatif : ajoute le pourcentage Rotten Tomatoes sur les fiches.'),
      where: t('Clé gratuite sur mdblist.com, dans Préférences › API.'),
      optional: true,
    },
    tmdb: {
      title: t('Recherche hors bibliothèque (TMDb)'),
      intro: t('Permet de chercher et de demander des films ou des séries qui ne sont pas encore là (module téléchargements).'),
      where: t('Clé gratuite sur themoviedb.org, dans Paramètres › API.'),
    },
    kino: {
      title: t('Clé du serveur Kino'),
      intro: t('Permet aux services de Kino (notes, demandes) de lire ta bibliothèque.'),
      where: t('Kino peut la créer tout seul : bouton « Créer automatiquement ».'),
    },
  };

  const SOURCES = {
    kino: [t('Enregistrée dans Kino'), 'good'],
    env: [t('Dans le fichier .env'), 'good'],
  };

  /** A call to the keys service with the session's token; errors carry a French message. */
  async function call(method, path, body) {
    const session = window.KinoServer.current();
    let res;
    try {
      res = await fetch(`${BASE}${path}`, {
        method,
        headers: { 'X-Kino-Token': session?.token || '', ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch {
      throw failure(t('Le service des clés ne répond pas.'));
    }
    const json = await res.json().catch(() => null);
    if (!json) throw failure(t('Le service des clés n’est pas encore démarré sur ce serveur.'), true);
    if (!json.ok) throw failure(json.error || t('La demande a échoué.'));
    return json.data;
  }

  function failure(message, missing = false) {
    return Object.assign(new Error(message), { kind: 'server', missing });
  }

  function keyCard(ui, key) {
    const about = ABOUT[key.id];
    const [label, tone] = SOURCES[key.source] || [about.optional ? t('Facultative, pas renseignée') : t('Manquante'), about.optional ? 'neutral' : 'warn'];
    const buttons = [
      ui.button({ label: key.source ? t('Remplacer') : t('Ajouter'), action: 'set', variant: key.source ? 'ghost' : 'primary' }),
      key.source ? ui.button({ label: t('Tester'), action: 'test' }) : '',
      key.id === 'kino' ? ui.button({ label: t('Créer automatiquement'), action: 'create', variant: key.source ? 'ghost' : 'primary' }) : '',
      key.source === 'kino' ? ui.button({ label: t('Retirer de Kino'), action: 'remove', variant: 'danger' }) : '',
    ].join('');
    return ui.card({
      title: about.title,
      intro: about.intro,
      body: `<p>${ui.badge(label, tone)}</p><p class="adm-hint">${ui.esc(about.where)}</p>`,
      footer: `<div class="adm-actions" data-key="${ui.esc(key.id)}">${buttons}</div>`,
    });
  }

  function envCard(ui, data) {
    const remote = data.remote.name ? `${data.remote.name}.duckdns.org` : '';
    const rows = [
      [t('Accès à distance (DuckDNS)'), data.remote.set && remote ? ui.badge(remote, 'good') : ui.badge(t('Pas réglé'), 'neutral')],
      [t('VPN des téléchargements'), data.vpn.set ? ui.badge(t('Clé WireGuard renseignée'), 'good') : ui.badge(t('Pas réglé'), 'neutral')],
    ].map(([name, value]) => `<li>${t('<strong>{name}</strong> : {value}', { name: ui.esc(name), value })}</li>`).join('');
    return ui.card({
      title: t('Réglés dans le fichier .env'),
      intro: t('Ces réglages décident comment les conteneurs démarrent : ils ne se lisent qu’au lancement, donc ils restent dans docker/.env.'),
      body: `<ul>${rows}</ul>
        <p class="adm-hint">${t('Pour les changer : modifie <code>docker/.env</code>, puis relance avec la commande habituelle (<code>docker compose … up -d</code>). Le dossier des films, les ports, le fuseau horaire et la version du serveur se règlent au même endroit.')}</p>`,
    });
  }

  function draw(view, ui, data) {
    view.innerHTML = ui.header({
      title: t('Clés et services'),
      intro: t('Les clés qui relient Kino à ses services en ligne. Une clé enregistrée ici remplace celle du fichier .env, sert tout de suite, sans redémarrer, et n’est plus jamais réaffichée.'),
    }) + data.keys.map((k) => keyCard(ui, k)).join('') + envCard(ui, data);
  }

  function missingCard(ui) {
    return ui.header({ title: t('Clés et services') }) + ui.card({
      title: t('Pas encore installé'),
      intro: t('Le petit service qui garde les clés n’est pas encore lancé sur ce serveur.'),
      body: `<p>${t('Dans le dossier <code>docker</code> du serveur, lance <code>docker compose up -d</code> (avec les mêmes fichiers que d’habitude), puis reviens sur cette page.')}</p>`,
    });
  }

  /** Asks for a key, tries it, then saves it (or asks first when the service refused it). */
  async function setKey(ui, id) {
    const value = await ui.prompt({ title: ABOUT[id].title, label: t('Colle la clé ici'), type: 'password' });
    if (!value || !value.trim()) return false;
    const check = await call('POST', `/keys/${id}/test`, { value: value.trim() });
    if (!check.ok) {
      const keep = await ui.confirm({ title: t('Clé refusée'), text: t('{message} L’enregistrer quand même ?', { message: check.message }), confirmLabel: t('Enregistrer quand même') });
      if (!keep) return false;
    }
    await call('PUT', `/keys/${id}`, { value: value.trim() });
    ui.toast(check.ok ? t('{message} Elle est enregistrée.', { message: check.message }) : t('Clé enregistrée.'), check.ok ? 'good' : 'warn');
    return true;
  }

  async function act(ui, id, action) {
    if (action === 'set') return setKey(ui, id);
    if (action === 'test') {
      const check = await call('POST', `/keys/${id}/test`, {});
      ui.toast(check.message, check.ok ? 'good' : 'bad');
      return false;
    }
    if (action === 'create') {
      const done = await call('POST', '/keys/kino/create', {});
      ui.toast(done.message, 'good');
      return true;
    }
    if (action === 'remove') {
      const sure = await ui.confirm({ title: t('Retirer cette clé de Kino ?'), text: t('Kino reprendra la clé du fichier .env s’il y en a une ; sinon la fonction s’arrêtera jusqu’à ce que tu en ajoutes une.'), confirmLabel: t('Retirer'), danger: true });
      if (!sure) return false;
      await call('PUT', `/keys/${id}`, { value: '' });
      ui.toast(t('Clé retirée de Kino.'), 'neutral');
      return true;
    }
    return false;
  }

  async function render(view, ctx) {
    const { ui } = ctx;
    view.innerHTML = ui.loading(t('Chargement…'));
    let data;
    try {
      data = await call('GET', '/keys');
    } catch (err) {
      if (ctx.isCurrent()) view.innerHTML = err.missing ? missingCard(ui) : ui.error(err);
      return;
    }
    if (!ctx.isCurrent()) return;
    // One box per drawing of the section, so its click handler is never added twice.
    view.innerHTML = '<div class="adm-keys"></div>';
    const root = view.firstElementChild;
    draw(root, ui, data);
    root.addEventListener('click', async (e) => {
      const button = e.target.closest('[data-key] [data-adm-action]');
      if (!button || !root.contains(button) || button.disabled) return;
      button.disabled = true;
      try {
        const changed = await act(ui, button.closest('[data-key]').dataset.key, button.dataset.admAction);
        if (changed && ctx.isCurrent()) {
          const fresh = await call('GET', '/keys');
          if (ctx.isCurrent()) draw(root, ui, fresh);
        }
      } catch (err) {
        ui.toast(err.message, 'bad');
      } finally {
        button.disabled = false;
      }
    });
  }

  window.KinoAdmin.register({ id: 'keys', group: 'Serveur', label: t('Clés et services'), order: 18, icon: ICON, render });
})();
