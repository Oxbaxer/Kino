// Tests of Administration › Programmes, the parts without a page (admin/programs.js): node --test prototype/tests
import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../i18n.js';
import '../admin/programs.js';

const { targetOf, savedLabel, runMessage, freshness, newerCount } = globalThis.KinoPrograms;
const PROGRAMS = [{ key: 'radarr', label: 'Radarr', version: '7.0.3.10918' }, { key: 'node', label: 'Node.js', version: '24.24.0' }];

test('a run says which program it changes, and only a program run does', () => {
  assert.deepEqual(targetOf({ target: 'program:radarr:rollback' }), { key: 'radarr', action: 'rollback' });
  assert.equal(targetOf({ target: 'programs' }), null);
  assert.equal(targetOf({ target: 'latest' }), null);
  assert.equal(targetOf(null), null);
});

test('a version kept aside reads as its version and when it was kept (server time is UTC)', () => {
  const text = savedLabel({ version: '6.9.0', savedAt: '2026-12-14T11:45:27' }, 'Europe/Paris');
  assert.match(text, /^6\.9\.0 · gardée le 14 décembre 2026 à 12:45$/);
  assert.match(savedLabel({ version: '', savedAt: '2026-12-01T09:00:00' }, 'Europe/Paris'), /^Version gardée le 1 décembre 2026 à 10:00$/);
});

test('the run message follows the program and its step, in plain French', () => {
  const running = runMessage({ state: 'running', step: 'save', target: 'program:radarr:update' }, PROGRAMS);
  assert.equal(running.tone, 'busy');
  assert.match(running.text, /^Radarr : /);
  assert.match(running.text, /de côté/);
  const same = runMessage({ state: 'done', same: true, target: 'program:radarr:update' }, PROGRAMS);
  assert.deepEqual([same.tone, same.text], ['good', 'Radarr avait déjà sa dernière version : rien n’a changé.']);
  const back = runMessage({ state: 'done', target: 'program:radarr:rollback' }, PROGRAMS);
  assert.match(back.text, /^Radarr est revenu à la version gardée de côté \(7\.0\.3\.10918\)/);
  const failed = runMessage({ state: 'failed', reason: 'pull', target: 'program:node:update' }, PROGRAMS);
  assert.equal(failed.tone, 'bad');
  assert.match(failed.text, /^Node\.js : /);
  assert.match(runMessage({ state: 'failed', reason: 'weird', target: 'program:radarr:update' }, PROGRAMS).text, /arrêtée avant la fin/);
  assert.equal(runMessage({ state: 'running', target: 'latest' }, PROGRAMS).tone, 'busy', 'any other run blocks the buttons too');
  assert.equal(runMessage({ state: 'done', target: 'latest' }, PROGRAMS), null);
  assert.equal(runMessage({ state: 'idle' }, PROGRAMS), null);
});

test('each program says whether a newer version is out, from the last check', () => {
  assert.deepEqual(freshness({ newer: true, version: '7.0.3.10918', newVersion: '7.1.0.11000' }), { tone: 'warn', text: 'Nouvelle version : 7.1.0.11000' });
  assert.deepEqual(freshness({ newer: true, version: '7.0.3.10918', newVersion: '' }), { tone: 'warn', text: 'Mise à jour disponible' }, 'number unknown');
  assert.deepEqual(freshness({ newer: true, version: '7.0.3.10918', newVersion: '7.0.3.10918' }), { tone: 'warn', text: 'Mise à jour disponible' }, 'same program, rebuilt package (security fixes)');
  assert.deepEqual(freshness({ newer: false }), { tone: 'good', text: 'À jour' });
  assert.equal(freshness({ newer: null }), null, 'not checked yet, or the registry did not answer');
  assert.equal(freshness({ key: 'jellyfin', newer: null }), null);
});

test('the page counts the programs with a newer version', () => {
  assert.equal(newerCount([{ newer: true }, { newer: false }, { newer: null }, { newer: true }]), 2);
  assert.equal(newerCount([]), 0);
  assert.equal(newerCount(undefined), 0);
});
