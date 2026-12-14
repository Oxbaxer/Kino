// Tests of the viewing journal logic (journal.js): node --test prototype/tests
import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../i18n.js';
import '../journal.js';

const { cleanEntry, entryFromFilm, sortEntries, yearsOf, inYear, rewatchIds, stats, monthGroups, importable, today } = globalThis.KinoJournal;

/** A stored entry. */
function entry(id, date, more = {}) {
  return cleanEntry({ id, title: `Film ${id}`, date, where: 'kino', addedAt: `${date}T20:00:00Z`, ...more });
}

test('cleanEntry keeps a valid entry and refuses one without title or date', () => {
  const e = cleanEntry({ id: 'a1', filmId: 'f1', title: '  Le  Mépris ', date: '2026-12-06', year: 1963, runtime: 103, rating: 4, where: 'disc', note: 'Superbe.' });
  assert.equal(e.title, 'Le Mépris');
  assert.equal(e.rating, 4);
  assert.equal(e.where, 'disc');
  assert.equal(cleanEntry({ id: 'a2', title: '', date: '2026-12-06' }), null);
  assert.equal(cleanEntry({ id: 'a3', title: 'X', date: '' }), null);
  assert.equal(cleanEntry('nope'), null);
});

test('cleanEntry refuses impossible dates and repairs odd values', () => {
  assert.equal(cleanEntry({ id: 'a', title: 'X', date: '2026-02-30' }), null);
  assert.equal(cleanEntry({ id: 'a', title: 'X', date: '06/12/2026' }), null);
  const e = cleanEntry({ id: 'a', title: 'X', date: '2026-02-28', rating: 9, where: 'moon', year: 'old', runtime: -5, filmId: '../x' });
  assert.deepEqual([e.rating, e.where, e.year, e.runtime, e.filmId], [0, 'other', null, 0, '']);
});

test('a note keeps its paragraphs but not runs of blank lines, and is cut at 1000 characters', () => {
  const e = cleanEntry({ id: 'a', title: 'X', date: '2026-01-01', note: 'Un.\n\n\n\nDeux.' });
  assert.equal(e.note, 'Un.\n\nDeux.');
  assert.equal(cleanEntry({ id: 'a', title: 'X', date: '2026-01-01', note: 'x'.repeat(1500) }).note.length, 1000);
});

test('entryFromFilm copies the film so the journal keeps it after it leaves the library', () => {
  const e = entryFromFilm({ id: 'f1', title: 'Le Fil', year: 1971, runtime: 95 }, { id: 'solberg', name: 'Ingrid Solberg' }, { rating: 5 });
  assert.equal(e.filmId, 'f1');
  assert.equal(e.dirName, 'Ingrid Solberg');
  assert.equal(e.runtime, 95);
  assert.equal(e.date, today());
  assert.equal(e.rating, 5);
  const unknown = entryFromFilm({ id: 'f2', title: 'Sans auteur' }, { id: '_unknown', name: 'Réalisateur inconnu' });
  assert.equal(unknown.dirName, '');
});

test('today writes the local day', () => {
  assert.equal(today(new Date(2026, 0, 5, 23, 30)), '2026-01-05');
});

test('entries sort newest first, and years and months are read from the dates', () => {
  const list = [entry('a', '2025-03-01'), entry('b', '2026-12-06'), entry('c', '2026-01-15')];
  assert.deepEqual(sortEntries(list).map((e) => e.id), ['b', 'c', 'a']);
  assert.deepEqual(yearsOf(list), [2026, 2025]);
  assert.deepEqual(inYear(list, 2026).map((e) => e.id).sort(), ['b', 'c']);
  assert.equal(inYear(list, null).length, 3);
  const groups = monthGroups(list);
  assert.deepEqual(groups.map((g) => g.label), ['décembre 2026', 'janvier 2026', 'mars 2025']);
});

test('a second viewing of the same film is a rewatch, the first one is not', () => {
  const list = [
    entry('first', '2024-05-01', { filmId: 'f1' }),
    entry('again', '2026-02-01', { filmId: 'f1' }),
    entry('other', '2026-03-01', { filmId: 'f2' }),
    entry('outside1', '2025-01-01', { title: 'Hors collection', year: 1950 }),
    entry('outside2', '2026-01-01', { title: 'hors collection', year: 1950 }),
  ];
  assert.deepEqual([...rewatchIds(list)].sort(), ['again', 'outside2']);
});

test('stats count films, hours, average rating, directors, decades and where', () => {
  const all = [
    entry('a', '2026-01-10', { filmId: 'f1', runtime: 100, rating: 4, year: 1963, dirId: 'd1', dirName: 'Arakawa', where: 'disc' }),
    entry('b', '2026-01-20', { filmId: 'f2', runtime: 90, rating: 5, year: 1968, dirId: 'd1', dirName: 'Arakawa' }),
    entry('c', '2026-03-02', { filmId: 'f1', runtime: 100, year: 1963, dirId: 'd1', dirName: 'Arakawa', where: 'cinema' }),
    entry('d', '2026-03-05', { filmId: 'f3', runtime: 120, rating: 3, year: 1994, dirId: 'd2', dirName: 'Benali' }),
    entry('old', '2025-06-01', { filmId: 'f9', runtime: 80, year: 2001 }),
  ];
  const s = stats(inYear(all, 2026), all, 2026);
  assert.equal(s.count, 4);
  assert.equal(s.rewatches, 1);
  assert.equal(s.minutes, 410);
  assert.equal(s.average, 4);
  assert.equal(s.rated, 3);
  assert.deepEqual(s.directors, [{ id: 'd1', name: 'Arakawa', count: 3 }, { id: 'd2', name: 'Benali', count: 1 }]);
  assert.deepEqual(s.decades, [{ decade: 1960, count: 3 }, { decade: 1990, count: 1 }]);
  assert.deepEqual(s.where, { kino: 2, disc: 1, cinema: 1, other: 0 });
  assert.deepEqual(s.months.slice(0, 3), [2, 0, 2]);
  assert.deepEqual(s.years, []);
});

test('stats over all years count by year, and have no average without ratings', () => {
  const all = [entry('a', '2025-01-01'), entry('b', '2026-01-01'), entry('c', '2026-02-01')];
  const s = stats(all);
  assert.deepEqual(s.years, [{ year: 2025, count: 1 }, { year: 2026, count: 2 }]);
  assert.equal(s.average, null);
});

test('importable offers films seen with a date, not series, not already in the journal', () => {
  const films = [
    { id: 'f1', played: true, lastPlayed: 1_700_000_000_000 },
    { id: 'f2', played: true, lastPlayed: 0 },
    { id: 'f3', played: false, lastPlayed: 1_700_000_000_000 },
    { id: 'f4', played: true, lastPlayed: 1_700_000_000_000, kind: 'serie' },
    { id: 'f5', played: true, lastPlayed: 1_700_000_000_000 },
  ];
  assert.deepEqual(importable(films, [entry('x', '2026-01-01', { filmId: 'f5' })]).map((f) => f.id), ['f1']);
});
