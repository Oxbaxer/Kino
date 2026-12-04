/* Kino administration: user policy forms (presets + the four policy tabs).
   Companion of users.js, loaded just before it. Exposes window.KinoAdminUsersPolicy.
   Each section renders HTML from a UserPolicy and reads form values back into a NEW policy
   object, changing only the fields it owns (read-before-write is done by users.js). */
(function () {
  'use strict';

  const MBIT = 1000000;
  const KID_MAX_SCORE = 12;          // "Enfant" preset: highest rating score allowed
  const GUEST_BITRATE_MBIT = 8;      // "Invité" preset: remote streaming limit
  const GUEST_MAX_SESSIONS = 1;
  const UNRATED_KINDS = ['Movie', 'Series', 'Trailer'];
  const DEFAULT_SCHEDULE = { DayOfWeek: 'Everyday', StartHour: 8, EndHour: 20 };

  const SCHEDULE_DAYS = [
    { value: 'Everyday', label: 'Tous les jours' },
    { value: 'Weekday', label: 'Du lundi au vendredi' },
    { value: 'Weekend', label: 'Le week-end' },
    { value: 'Monday', label: 'Le lundi' },
    { value: 'Tuesday', label: 'Le mardi' },
    { value: 'Wednesday', label: 'Le mercredi' },
    { value: 'Thursday', label: 'Le jeudi' },
    { value: 'Friday', label: 'Le vendredi' },
    { value: 'Saturday', label: 'Le samedi' },
    { value: 'Sunday', label: 'Le dimanche' },
  ];

  const SYNCPLAY_OPTIONS = [
    { value: 'CreateAndJoinGroups', label: 'Peut lancer et rejoindre une séance' },
    { value: 'JoinGroups', label: 'Peut seulement rejoindre une séance' },
    { value: 'None', label: 'Pas de séance commune' },
  ];

  const PRESETS = [
    { id: 'adult', label: 'Adulte', hint: 'Toutes les médiathèques, sans limite d’âge.' },
    { id: 'child', label: 'Enfant', hint: 'Films adaptés à son âge, sans suppression ni téléchargement.' },
    { id: 'guest', label: 'Invité', hint: 'Seulement les médiathèques choisies, sans téléchargement, qualité limitée hors de chez toi.' },
    { id: 'admin', label: 'Administrateur', hint: 'Gère tout le serveur, comme toi.' },
  ];

  const BASE_POLICY = {
    IsAdministrator: false, IsDisabled: false, EnableAllFolders: true, EnabledFolders: [],
    MaxParentalRating: null, MaxParentalSubRating: null, BlockedTags: [], BlockUnratedItems: [],
    AccessSchedules: [], EnableContentDeletion: false, EnableContentDownloading: true,
    EnableCollectionManagement: false, EnableSubtitleManagement: false,
    EnableVideoPlaybackTranscoding: true, EnableAudioPlaybackTranscoding: true,
    EnablePlaybackRemuxing: true, ForceRemoteSourceTranscoding: false,
    RemoteClientBitrateLimit: 0, MaxActiveSessions: 0, EnableRemoteAccess: true,
    SyncPlayAccess: 'CreateAndJoinGroups',
  };

  /* An admin editing their OWN profile can never change these: each one could lock them out
     (lost admin role, disabled account, no allowed hour, no remote access, no free session,
     no library). The form shows these values and disables their controls; users.js enforces them again on save. */
  const SELF_POLICY = Object.freeze({
    IsAdministrator: true, IsDisabled: false, AccessSchedules: [], EnableRemoteAccess: true,
    MaxActiveSessions: 0, EnableAllFolders: true,
  });
  const SELF_LOCKED_FIELDS = Object.freeze(['u-admin', 'u-schedule', 'u-remote', 'u-sessions', 'u-allfolders']);

  /** Returns a new policy with the self-protected fields forced. */
  function lockSelf(policy) {
    return { ...policy, ...SELF_POLICY, AccessSchedules: [] };
  }

  function ratingScore(r) {
    if (r && r.RatingScore && typeof r.RatingScore.score === 'number') return r.RatingScore.score;
    return r && typeof r.Value === 'number' ? r.Value : null;
  }

  function kidRating(ratings) {
    const scores = (ratings || []).map(ratingScore).filter((s) => s !== null && s <= KID_MAX_SCORE);
    return scores.length ? Math.max(...scores) : KID_MAX_SCORE;
  }

  function presetOverrides(presetId, ratings) {
    switch (presetId) {
      case 'child':
        return { MaxParentalRating: kidRating(ratings), BlockUnratedItems: [...UNRATED_KINDS],
          EnableContentDownloading: false, SyncPlayAccess: 'JoinGroups' };
      case 'guest':
        return { EnableAllFolders: false, EnabledFolders: [], EnableContentDownloading: false,
          RemoteClientBitrateLimit: GUEST_BITRATE_MBIT * MBIT, MaxActiveSessions: GUEST_MAX_SESSIONS,
          SyncPlayAccess: 'JoinGroups' };
      case 'admin':
        return { IsAdministrator: true, EnableContentDeletion: true,
          EnableCollectionManagement: true, EnableSubtitleManagement: true };
      default:
        return {};
    }
  }

  /** Returns a new policy: `policy`, then the preset's defaults on top. */
  function applyPreset(policy, presetId, ratings) {
    return { ...policy, ...BASE_POLICY, ...presetOverrides(presetId, ratings) };
  }

  function toNumber(value, fallback) {
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
  }

  function idOf(prefix, raw) {
    return `${prefix}${String(raw).replace(/[^A-Za-z0-9_-]/g, '')}`;
  }

  function group(ui, { legend, when, is, body }) {
    const cond = when ? ` data-users-when="${ui.esc(when)}" data-users-is="${is ? 'on' : 'off'}"` : '';
    return `<fieldset class="adm-users-group"${cond}><legend>${ui.esc(legend)}</legend>${body}</fieldset>`;
  }

  function note(ui, text) {
    return `<p class="adm-users-note">${ui.esc(text)}</p>`;
  }

  /* ---------- Médiathèques ---------- */

  function mediasBody(policy, data, ui) {
    const enabled = new Set((policy.EnabledFolders || []).map((x) => String(x).replace(/-/g, '').toLowerCase()));
    const folders = data.folders || [];
    const list = folders.map((f) => ui.toggle({
      id: idOf('u-lib-', f.Id), label: f.Name || 'Médiathèque sans nom',
      checked: enabled.has(String(f.Id).replace(/-/g, '').toLowerCase()),
    })).join('');
    const selfNote = data.self
      ? note(ui, 'C’est ton propre profil : tu gardes l’accès à toutes les médiathèques, pour ne jamais te couper de ton serveur.') : '';
    return selfNote + ui.toggle({ id: 'u-allfolders', label: 'Toutes les médiathèques',
      hint: 'Y compris celles que tu ajouteras plus tard.', checked: policy.EnableAllFolders !== false })
      + group(ui, { legend: 'Seulement celles-ci', when: 'u-allfolders', is: false,
        body: list || note(ui, 'Aucune médiathèque sur le serveur pour l’instant.') });
  }

  function mediasRead(values, policy, data) {
    const all = values['u-allfolders'] === true;
    const chosen = (data.folders || []).filter((f) => values[idOf('u-lib-', f.Id)] === true).map((f) => f.Id);
    if (!all && chosen.length === 0) {
      throw new Error('Choisis au moins une médiathèque, ou coche « Toutes les médiathèques ».');
    }
    return { ...policy, EnableAllFolders: all, EnabledFolders: all ? [] : chosen };
  }

  /* ---------- Contrôle parental ---------- */

  function ratingKey(score, sub) {
    if (score === null || score === undefined) return '';
    return sub === null || sub === undefined ? String(score) : `${score}:${sub}`;
  }

  function ratingLabel(g) {
    const fr = g.names.filter((n) => /^FR-/i.test(n));
    const examples = (fr.length ? fr : g.names).slice(0, 3).join(', ');
    const base = g.score <= 0 ? 'Tous publics uniquement' : `Jusqu’à ${g.score} ans`;
    const level = g.sub === null ? '' : `, niveau ${g.sub}`;
    return examples ? `${base}${level} (ex. : ${examples})` : `${base}${level}`;
  }

  function ratingOptions(ratings, current) {
    const groups = new Map();
    (ratings || []).forEach((r) => {
      const score = ratingScore(r);
      if (score === null) return;
      const sub = r.RatingScore && typeof r.RatingScore.subScore === 'number' ? r.RatingScore.subScore : null;
      const key = ratingKey(score, sub);
      const prev = groups.get(key) || { key, score, sub, names: [] };
      groups.set(key, { ...prev, names: [...prev.names, String(r.Name || '')] });
    });
    const sorted = [...groups.values()].sort((a, b) => a.score - b.score || (a.sub ?? -1) - (b.sub ?? -1));
    const options = [{ value: '', label: 'Aucune limite' }, ...sorted.map((g) => ({ value: g.key, label: ratingLabel(g) }))];
    if (current && !groups.has(current)) options.push({ value: current, label: 'Limite actuelle (réglée ailleurs)' });
    return options;
  }

  function scheduleBody(policy, data, ui) {
    const schedules = policy.AccessSchedules || [];
    const s = schedules[0] || DEFAULT_SCHEDULE;
    const extra = schedules.length > 1
      ? note(ui, `${schedules.length - 1} autre(s) plage(s) horaire(s) existent déjà : elles sont conservées.`) : '';
    const selfNote = data.self
      ? note(ui, 'Pas d’horaires sur ton propre profil : en dehors de la plage, tu ne pourrais plus te connecter pour la retirer.') : '';
    return selfNote + ui.toggle({ id: 'u-schedule', label: 'Limiter les horaires',
      hint: 'En dehors de la plage choisie, ce profil ne peut pas se connecter.', checked: schedules.length > 0 })
      + group(ui, { legend: 'Plage autorisée', when: 'u-schedule', is: true, body:
        ui.select({ id: 'u-sched-day', label: 'Jours', value: s.DayOfWeek, options: SCHEDULE_DAYS })
        + ui.field({ id: 'u-sched-start', label: 'À partir de (heure)', type: 'number', min: 0, max: 23, value: s.StartHour })
        + ui.field({ id: 'u-sched-end', label: 'Jusqu’à (heure)', type: 'number', min: 1, max: 24, value: s.EndHour })
        + extra });
  }

  function parentalBody(policy, data, ui) {
    const current = ratingKey(policy.MaxParentalRating, policy.MaxParentalSubRating);
    const unrated = (policy.BlockUnratedItems || []).some((k) => UNRATED_KINDS.includes(k));
    return ui.select({ id: 'u-rating', label: 'Âge maximum des films et séries',
      hint: 'Les titres classés au-dessus seront invisibles pour ce profil.',
      value: current, options: ratingOptions(data.ratings, current) })
      + ui.toggle({ id: 'u-unrated', label: 'Masquer les titres sans classification',
        hint: 'Prudent pour un enfant : un film sans âge indiqué reste caché.', checked: unrated })
      + ui.field({ id: 'u-tags', label: 'Étiquettes bloquées', value: (policy.BlockedTags || []).join(', '),
        placeholder: 'horreur, violence',
        hint: 'Mots séparés par des virgules. Les titres portant une de ces étiquettes sont cachés.' })
      + scheduleBody(policy, data, ui);
  }

  function readSchedules(values, policy) {
    const kept = (policy.AccessSchedules || []).slice(1);
    if (values['u-schedule'] !== true) return [];
    const start = toNumber(values['u-sched-start'], NaN);
    const end = toNumber(values['u-sched-end'], NaN);
    if (!(start >= 0 && end <= 24 && start < end)) {
      throw new Error('La plage horaire doit commencer avant de finir, entre 0 h et 24 h.');
    }
    const first = (policy.AccessSchedules || [])[0] || {};
    return [{ ...first, DayOfWeek: values['u-sched-day'] || 'Everyday', StartHour: start, EndHour: end }, ...kept];
  }

  function parentalRead(values, policy) {
    const [score, sub] = String(values['u-rating'] || '').split(':');
    const others = (policy.BlockUnratedItems || []).filter((k) => !UNRATED_KINDS.includes(k));
    const tags = String(values['u-tags'] || '').split(',').map((t) => t.trim()).filter(Boolean);
    return {
      ...policy,
      MaxParentalRating: score === '' || score === undefined ? null : toNumber(score, null),
      MaxParentalSubRating: sub === undefined ? null : toNumber(sub, null),
      BlockUnratedItems: values['u-unrated'] === true ? [...others, ...UNRATED_KINDS] : others,
      BlockedTags: [...new Set(tags)],
      AccessSchedules: readSchedules(values, policy),
    };
  }

  /* ---------- Lecture ---------- */

  function lectureBody(policy, data, ui) {
    const mbit = Math.round((policy.RemoteClientBitrateLimit || 0) / MBIT * 10) / 10;
    return ui.toggle({ id: 'u-transcode', label: 'Autoriser la conversion vidéo',
      hint: 'Le serveur adapte le film quand l’appareil ne sait pas le lire tel quel. Plus gourmand.',
      checked: policy.EnableVideoPlaybackTranscoding !== false })
      + ui.toggle({ id: 'u-remux', label: 'Autoriser le changement d’emballage',
        hint: 'Change seulement le format du fichier, sans toucher à l’image : rapide et sans perte.',
        checked: policy.EnablePlaybackRemuxing !== false })
      + ui.field({ id: 'u-bitrate', label: 'Débit maximum hors de chez toi (Mbit/s)', type: 'number', min: 0,
        value: mbit, hint: '0 = pas de limite. 8 Mbit/s suffisent pour une bonne HD.' })
      + ui.field({ id: 'u-sessions', label: 'Écrans en même temps', type: 'number', min: 0,
        value: policy.MaxActiveSessions || 0, hint: '0 = illimité.' })
      + (data.self ? note(ui, 'Écrans illimités sur ton propre profil : sinon une session oubliée pourrait t’empêcher de te reconnecter.') : '')
      + `<details class="adm-advanced"><summary>${ui.esc('Options avancées')}</summary>`
      + ui.toggle({ id: 'u-audio-transcode', label: 'Autoriser la conversion du son',
        checked: policy.EnableAudioPlaybackTranscoding !== false })
      + ui.toggle({ id: 'u-force-remote', label: 'Toujours convertir les sources distantes',
        hint: 'Pour les chaînes et flux venant d’internet.', checked: policy.ForceRemoteSourceTranscoding === true })
      + '</details>';
  }

  function lectureRead(values, policy) {
    const mbit = Math.max(0, toNumber(values['u-bitrate'], 0));
    return {
      ...policy,
      EnableVideoPlaybackTranscoding: values['u-transcode'] === true,
      EnablePlaybackRemuxing: values['u-remux'] === true,
      EnableAudioPlaybackTranscoding: values['u-audio-transcode'] === true,
      ForceRemoteSourceTranscoding: values['u-force-remote'] === true,
      RemoteClientBitrateLimit: Math.round(mbit * MBIT),
      MaxActiveSessions: Math.max(0, Math.floor(toNumber(values['u-sessions'], 0))),
    };
  }

  /* ---------- Permissions ---------- */

  function permissionsBody(policy, data, ui) {
    const selfNote = data.self
      ? note(ui, 'C’est ton propre profil : tu ne peux pas te retirer le rôle d’administrateur, sinon plus personne ne pourrait gérer le serveur depuis ce compte. Tu gardes aussi l’accès depuis l’extérieur, pour pouvoir gérer le serveur hors de chez toi. Demande à un autre administrateur de le faire.')
      : '';
    const t = (id, label, hint, checked) => ui.toggle({ id, label, hint, checked: checked === true });
    return t('u-admin', 'Administrateur', 'Peut tout gérer : profils, médiathèques, réglages du serveur.', policy.IsAdministrator)
      + selfNote
      + t('u-delete', 'Supprimer des films et séries', 'Efface les fichiers du disque. À réserver aux adultes de confiance.', policy.EnableContentDeletion)
      + t('u-download', 'Télécharger', 'Copier un film sur son appareil pour le regarder hors ligne.', policy.EnableContentDownloading)
      + t('u-collections', 'Gérer les collections', 'Créer et modifier des collections de films.', policy.EnableCollectionManagement)
      + t('u-subtitles', 'Gérer les sous-titres', 'Chercher et ajouter des sous-titres depuis internet.', policy.EnableSubtitleManagement)
      + t('u-remote', 'Accès depuis l’extérieur', 'Regarder hors de ton réseau domestique.', policy.EnableRemoteAccess !== false)
      + ui.select({ id: 'u-syncplay', label: 'Regarder ensemble (SyncPlay)',
        hint: 'Lancer un film en même temps sur plusieurs écrans, chacun chez soi.',
        value: policy.SyncPlayAccess || 'CreateAndJoinGroups', options: SYNCPLAY_OPTIONS });
  }

  function permissionsRead(values, policy, data) {
    return {
      ...policy,
      IsAdministrator: data.self ? true : values['u-admin'] === true,
      EnableContentDeletion: values['u-delete'] === true,
      EnableContentDownloading: values['u-download'] === true,
      EnableCollectionManagement: values['u-collections'] === true,
      EnableSubtitleManagement: values['u-subtitles'] === true,
      EnableRemoteAccess: values['u-remote'] === true,
      SyncPlayAccess: values['u-syncplay'] || 'CreateAndJoinGroups',
    };
  }

  const SECTIONS = [
    { id: 'medias', label: 'Médiathèques', title: 'Accès aux médiathèques',
      intro: 'Ce que ce profil peut voir dans Kino.', body: mediasBody, read: mediasRead },
    { id: 'parental', label: 'Contrôle parental', title: 'Contrôle parental',
      intro: 'Limite d’âge, sujets à éviter et horaires.', body: parentalBody, read: parentalRead },
    { id: 'lecture', label: 'Lecture', title: 'Lecture',
      intro: 'Qualité et nombre d’écrans.', body: lectureBody, read: lectureRead },
    { id: 'permissions', label: 'Permissions', title: 'Permissions',
      intro: 'Ce que ce profil a le droit de faire.', body: permissionsBody, read: permissionsRead },
  ];

  /** Applies every section's form values to `policy`; returns a new policy. Throws Error (French). */
  function readAll(values, policy, data) {
    return SECTIONS.reduce((acc, s) => s.read(values, acc, data), { ...policy });
  }

  window.KinoAdminUsersPolicy = Object.freeze({
    PRESETS, SECTIONS, SELF_LOCKED_FIELDS, applyPreset, readAll, lockSelf, ratingScore,
    defaultPolicy: () => ({ ...BASE_POLICY }),
  });
})();
