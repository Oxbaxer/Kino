// Tests of the update check (admin/update-check.js): versions, what is new, and the state shown.
// node --test prototype/tests
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import '../admin/update-check.js';

const { isNewer, notesSince, state } = globalThis.KinoUpdate;

const remote = {
  version: '2026.12.20',
  history: [
    { version: '2026.12.20', items: ['Nouveauté C'] },
    { version: '2026.12.06.2', items: ['Nouveauté B', 42] },
    { version: '2026.12.06', items: ['Nouveauté A'] },
  ],
};

test('versions compare part by part, a same-day release counts', () => {
  assert.equal(isNewer('2026.12.20', '2026.12.06'), true);
  assert.equal(isNewer('2026.12.06.2', '2026.12.06'), true);
  assert.equal(isNewer('2026.12.06', '2026.12.06'), false);
  assert.equal(isNewer('2026.11.30', '2026.12.06'), false);
  assert.equal(isNewer('2027.01.01', '2026.12.31'), true);
  assert.equal(isNewer('nope', '2026.12.06'), false);
  assert.equal(isNewer('2026.12.06', null), true);
});

test('only what came after the installed copy is listed, text only', () => {
  assert.deepEqual(notesSince(remote, '2026.12.06'), [
    { version: '2026.12.20', items: ['Nouveauté C'] },
    { version: '2026.12.06.2', items: ['Nouveauté B'] },
  ]);
  assert.deepEqual(notesSince(null, '2026.12.06'), []);
});

test('up to date, behind, or unknown when GitHub could not be read', () => {
  assert.equal(state({ version: '2026.12.20' }, remote).kind, 'current');
  const behind = state({ version: '2026.12.06' }, remote);
  assert.equal(behind.kind, 'behind');
  assert.equal(behind.latest, '2026.12.20');
  assert.equal(behind.notes.length, 2);
  assert.equal(state({ version: '2026.12.06' }, null).kind, 'unknown');
  assert.equal(state(null, remote).kind, 'behind');
  assert.equal(state({ version: '2026.12.30' }, remote).kind, 'current');
});

test('this copy’s own version file is well formed, newest first', () => {
  const own = JSON.parse(readFileSync(new URL('../version.json', import.meta.url), 'utf8'));
  assert.match(own.version, /^\d{4}\.\d{2}\.\d{2}(\.\d+)?$/);
  assert.equal(own.history[0].version, own.version);
  own.history.slice(1).forEach((h, i) => assert.ok(isNewer(own.history[i].version, h.version)));
  own.history.forEach((h) => assert.ok(h.items.length && h.items.every((t) => typeof t === 'string')));
});
