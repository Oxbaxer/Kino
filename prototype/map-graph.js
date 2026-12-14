// Kino prototype: the links between titles of the collection, for the map (pages-map.js).
// Pure functions, no DOM: a link between two titles is a person they share (with their job on each)
// or a saga they both belong to. Each link has a plain French sentence that says why.
(function (root) {
  'use strict';

  const { t, n } = root.KinoI18n;
  const ACTOR_TYPES = ['Actor', 'GuestStar'];
  const JOBS = {
    Director: { label: t('réalisateur'), same: (name) => t('Même réalisateur : {name}', { name }), weight: 6 },
    Writer: { label: t('scénariste'), same: (name) => t('Même scénariste : {name}', { name }), weight: 4 },
    Composer: { label: t('compositeur'), same: (name) => t('Même compositeur : {name}', { name }), weight: 3 },
    Producer: { label: t('producteur'), same: (name) => t('Même producteur : {name}', { name }), weight: 1 },
    Actor: { label: t('acteur'), same: null, weight: 1 },
  };
  const SAGA_WEIGHT = 5;
  const LEAD_BILLING = 3;     // the first actors credited count more
  const MAIN_BILLING = 10;

  const jobOf = (credit) => (ACTOR_TYPES.includes(credit.type) ? 'Actor' : credit.type);
  const slug = (name) => String(name).normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');

  /**
   * Everyone credited on a title, as { id, name, type, role, image, billing }.
   * Server titles carry `people`; demo titles only have a director and his regular actors.
   */
  function creditsOf(film, dirById) {
    if (Array.isArray(film.people) && film.people.length) {
      let actors = 0;
      return film.people.map((p) => ({
        ...p, billing: ACTOR_TYPES.includes(p.type) ? actors++ : 0,
      }));
    }
    const d = dirById[film.dir];
    if (!d || d.id === '_unknown') return [];
    const cast = film.cast?.length ? film.cast : d.regulars || [];
    return [
      { id: d.id, name: d.name, type: 'Director', role: '', image: null, billing: 0 },
      ...cast.map((name, i) => ({ id: `n-${slug(name)}`, name, type: 'Actor', role: '', image: null, billing: i })),
    ];
  }

  function weightOf(credit) {
    const job = jobOf(credit);
    if (job !== 'Actor') return JOBS[job]?.weight || 1;
    if (credit.billing < LEAD_BILLING) return 3;
    return credit.billing < MAIN_BILLING ? 2 : 1;
  }

  /** The sentence for one person shared by two titles. */
  function personReason(name, a, b) {
    const ja = jobOf(a);
    const jb = jobOf(b);
    if (ja === jb && ja === 'Actor') return t('{name} joue dans les deux', { name });
    if (ja === jb && JOBS[ja]?.same) return JOBS[ja].same(name);
    const la = JOBS[ja]?.label || ja.toLowerCase();
    const lb = JOBS[jb]?.label || jb.toLowerCase();
    return t('{name} : {first} ici, {second} là', { name, first: la, second: lb });
  }

  /** Best credit of a person on a title (a director also credited as writer counts as director). */
  function bestCredit(credits) {
    return [...credits].sort((x, y) => weightOf(y) - weightOf(x))[0];
  }

  function byPerson(credits) {
    const map = new Map();
    credits.forEach((c) => map.set(c.id, [...(map.get(c.id) || []), c]));
    return map;
  }

  /**
   * Titles linked to `center`, strongest first: [{ film, score, reasons: [{ text, weight, personId?, sagaId? }] }].
   * @param {object} center a title
   * @param {object[]} films the titles to look through (the collection)
   * @param {object} dirById directors by id
   * @param {{id: string, name: string, memberIds: string[]}[]} sagas
   */
  function filmLinks(center, films, dirById, sagas = []) {
    const mine = byPerson(creditsOf(center, dirById));
    const mySagas = sagas.filter((s) => s.memberIds.includes(center.id));
    const links = [];
    films.forEach((film) => {
      if (film.id === center.id) return;
      const reasons = [];
      byPerson(creditsOf(film, dirById)).forEach((theirs, personId) => {
        const ours = mine.get(personId);
        if (!ours) return;
        const a = bestCredit(ours);
        const b = bestCredit(theirs);
        reasons.push({ text: personReason(a.name, a, b), weight: Math.max(weightOf(a), weightOf(b)), personId });
      });
      mySagas.filter((s) => s.memberIds.includes(film.id)).forEach((s) => {
        reasons.push({ text: t('Même saga : {name}', { name: s.name }), weight: SAGA_WEIGHT, sagaId: s.id });
      });
      if (!reasons.length) return;
      reasons.sort((x, y) => y.weight - x.weight || x.text.localeCompare(y.text, root.KinoI18n.locale));
      links.push({ film, score: reasons.reduce((sum, r) => sum + r.weight, 0), reasons });
    });
    return links.sort((x, y) => y.score - x.score || (x.film.year || 0) - (y.film.year || 0));
  }

  const JOB_TITLES = {
    Director: t('Réalisation'), Writer: t('Scénario'), Composer: t('Musique'), Producer: t('Production'),
  };

  /** How a person took part in a title: « Joue Cooper », « Réalisation · Scénario »… */
  function roleLine(credits) {
    const actor = credits.find((c) => jobOf(c) === 'Actor');
    const jobs = [...new Set(credits.filter((c) => jobOf(c) !== 'Actor').map((c) => JOB_TITLES[c.type] || c.type))];
    const acting = actor ? (actor.role ? t('Joue {role}', { role: actor.role }) : t('Acteur')) : '';
    return [...jobs, acting].filter(Boolean).join(' · ');
  }

  /**
   * A person's titles in the collection and the people they often worked with there.
   * Resolves { person, films: [{ film, line }], partners: [{ person, count, line }] } or null.
   */
  function personLinks(personId, films, dirById, minShared = 2) {
    const entries = [];
    let person = null;
    films.forEach((film) => {
      const credits = creditsOf(film, dirById);
      const own = credits.filter((c) => c.id === personId);
      if (!own.length) return;
      person = person || own[0];
      entries.push({ film, line: roleLine(own), others: byPerson(credits.filter((c) => c.id !== personId)) });
    });
    if (!person) return null;
    const together = new Map();
    entries.forEach(({ others }) => others.forEach((credits, id) => {
      const known = together.get(id) || { person: credits[0], count: 0 };
      together.set(id, { ...known, count: known.count + 1 });
    }));
    const partners = [...together.values()]
      .filter((p) => p.count >= minShared)
      .sort((a, b) => b.count - a.count || a.person.name.localeCompare(b.person.name, root.KinoI18n.locale))
      .map((p) => ({ ...p, line: n(p.count, 'Ensemble dans {n} titre', 'Ensemble dans {n} titres') }));
    return {
      person,
      films: entries.sort((a, b) => (a.film.year || 0) - (b.film.year || 0)).map(({ film, line }) => ({ film, line })),
      partners,
    };
  }

  root.KinoMapGraph = { creditsOf, filmLinks, personLinks, personReason };
})(typeof window !== 'undefined' ? window : globalThis);
