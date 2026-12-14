// Tests of the first-time setup's choices (setup.js): folder kinds, libraries to create, the account.
// node --test prototype/tests
import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../i18n.js';
import '../setup.js';

const { guessKind, libraryPlan, checkAccount } = globalThis.KinoSetup;

test('folder names suggest films or series; download and system folders are left out', () => {
  assert.equal(guessKind('Film'), 'movies');
  assert.equal(guessKind('films'), 'movies');
  assert.equal(guessKind('Movies'), 'movies');
  assert.equal(guessKind('serie'), 'tvshows');
  assert.equal(guessKind('Séries'), 'tvshows');
  assert.equal(guessKind('TV Shows'), 'tvshows');
  assert.equal(guessKind('Telechargements'), '');
  assert.equal(guessKind('@eaDir'), '');
  assert.equal(guessKind('Concerts'), '');
});

test('one folder per kind is named « Films » / « Séries », several keep their own names', () => {
  assert.deepEqual(libraryPlan([
    { name: 'Film', path: '/media/Film', kind: 'movies' },
    { name: 'serie', path: '/media/serie', kind: 'tvshows' },
    { name: 'Concerts', path: '/media/Concerts', kind: '' },
  ]), [
    { name: 'Films', type: 'movies', path: '/media/Film' },
    { name: 'Séries', type: 'tvshows', path: '/media/serie' },
  ]);
  assert.deepEqual(libraryPlan([
    { name: 'Film', path: '/media/Film', kind: 'movies' },
    { name: 'Classiques', path: '/media/Classiques', kind: 'movies' },
  ]).map((l) => l.name), ['Film', 'Classiques']);
  assert.deepEqual(libraryPlan([]), []);
});

test('the account needs a name, a password long enough, typed twice the same', () => {
  assert.match(checkAccount({ name: ' ', password: 'abcd', again: 'abcd' }), /nom/);
  assert.match(checkAccount({ name: 'Clé<', password: 'abcd', again: 'abcd' }), /ne peut pas/);
  assert.match(checkAccount({ name: 'Camille', password: 'abc', again: 'abc' }), /au moins 4/);
  assert.match(checkAccount({ name: 'Camille', password: 'abcd', again: 'abce' }), /pas pareils/);
  assert.equal(checkAccount({ name: 'Camille', password: 'abcd', again: 'abcd' }), '');
});

test('a new server keeps only a minute of conversion ahead and behind', () => {
  assert.deepEqual({ ...globalThis.KinoSetup.LIGHT_ENCODING }, { EnableThrottling: true, ThrottleDelaySeconds: 60, EnableSegmentDeletion: true, SegmentKeepSeconds: 60 });
});
