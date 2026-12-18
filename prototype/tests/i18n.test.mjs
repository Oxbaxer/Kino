// Tests of the interface's languages (i18n.js) and of the English dictionaries (i18n/en-*.js): node --test prototype/tests
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const proto = join(here, '..');

const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};
await import('../i18n.js');
const I = globalThis.KinoI18n;

test('the language follows the device unless one was chosen', () => {
  assert.equal(I.pick('auto', ['fr-FR', 'en-US']), 'fr');
  assert.equal(I.pick('auto', ['fr-CA']), 'fr');
  assert.equal(I.pick('auto', ['en-GB', 'fr-FR']), 'en');
  assert.equal(I.pick('auto', ['de-DE']), 'en', 'neither French nor English: English is understood by more people');
  assert.equal(I.pick('auto', []), 'fr');
  assert.equal(I.pick('en', ['fr-FR']), 'en');
  assert.equal(I.pick('fr', ['en-US']), 'fr');
  assert.equal(I.pick('klingon', ['en-US']), 'en', 'an unknown choice means « like the device »');
});

test('French text is the key; English comes from the dictionary, French stays when a sentence has none', () => {
  const en = I.translator('en', { 'Reprendre': 'Resume', 'Il reste {size} sur cet appareil.': '{size} left on this device.' });
  assert.equal(en.t('Reprendre'), 'Resume');
  assert.equal(en.t('Il reste {size} sur cet appareil.', { size: '5 Go' }), '5 Go left on this device.');
  assert.equal(en.t('Pas encore traduit'), 'Pas encore traduit');
  assert.equal(en.t('Bonjour {name}', { name: 'Ana' }), 'Bonjour Ana');
  const fr = I.translator('fr', { 'Reprendre': 'Resume' });
  assert.equal(fr.t('Reprendre'), 'Reprendre');
  assert.equal(fr.t('{n} sur {total}', { n: 2, total: 3 }), '2 sur 3');
  assert.equal(fr.t('{a} et {a}', { a: 'x' }), 'x et x');
  assert.equal(fr.t('{inconnu} reste'), '{inconnu} reste', 'a value not given stays visible rather than « undefined »');
});

test('plurals follow each language: 0 and 1 are singular in French, only 1 in English', () => {
  const dict = { '{n} film': '{n} film', '{n} films': '{n} films' };
  const fr = I.translator('fr', dict);
  const en = I.translator('en', dict);
  assert.equal(fr.n(0, '{n} film', '{n} films'), '0 film');
  assert.equal(fr.n(1, '{n} film', '{n} films'), '1 film');
  assert.equal(fr.n(2, '{n} film', '{n} films'), '2 films');
  assert.equal(en.n(0, '{n} film', '{n} films'), '0 films');
  assert.equal(en.n(1, '{n} film', '{n} films'), '1 film');
  assert.equal(en.n(3, '{n} film', '{n} films', { n: '3' }), '3 films');
});

test('dates and numbers use the language of the interface', () => {
  assert.equal(I.translator('fr', {}).locale, 'fr-FR');
  assert.equal(I.translator('en', {}).locale, 'en-GB');
});

test('the chosen language is kept on this device', () => {
  I.choose('en');
  assert.equal(localStorage.getItem('kino.lang'), 'en');
  assert.equal(I.choice(), 'en');
  I.choose('nope');
  assert.equal(I.choice(), 'auto');
});

// ---------- Every sentence marked for translation has its English ----------

function sources(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return ['admin'].includes(e.name) ? sources(p) : [];
    return e.name.endsWith('.js') && !['i18n.js'].includes(e.name) ? [p] : [];
  });
}

const QUOTED = String.raw`'((?:[^'\\\n]|\\.)*)'`;
const unquote = (s) => s.replace(/\\(.)/g, '$1');

function marked(text) {
  const out = [];
  for (const m of text.matchAll(new RegExp(String.raw`\bt\(\s*${QUOTED}`, 'g'))) out.push(unquote(m[1]));
  for (const m of text.matchAll(new RegExp(String.raw`\bn\([^,()]+(?:\([^()]*\))?[^,()]*,\s*${QUOTED}\s*,\s*${QUOTED}`, 'g'))) {
    out.push(unquote(m[1]), unquote(m[2]));
  }
  return out;
}

test('every sentence marked t(…) or n(…) in the interface has its English', async () => {
  const dicts = readdirSync(join(proto, 'i18n')).filter((f) => /^en-.*\.js$/.test(f));
  for (const f of dicts) await import(`../i18n/${f}`);
  const english = I.dictionary('en');
  const missing = new Set();
  for (const file of sources(proto)) {
    if (!/\bKinoI18n\b/.test(readFileSync(file, 'utf8'))) continue;
    marked(readFileSync(file, 'utf8')).forEach((s) => { if (!Object.hasOwn(english, s)) missing.add(`${file.slice(proto.length + 1)}: ${s}`); });
  }
  assert.deepEqual([...missing], []);
});

test('an English sentence keeps the same {values} as its French', async () => {
  const english = I.dictionary('en');
  const names = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');
  const wrong = Object.entries(english).filter(([fr, en]) => names(fr) !== names(en)).map(([fr]) => fr);
  assert.deepEqual(wrong, []);
});

test('a word can carry a context after « | »: French shows the word, each context has its own English', () => {
  const dict = { 'Lecture': 'Play', 'Lecture|réglages': 'Playback' };
  const en = I.translator('en', dict);
  const fr = I.translator('fr', dict);
  assert.equal(en.t('Lecture'), 'Play');
  assert.equal(en.t('Lecture|réglages'), 'Playback');
  assert.equal(fr.t('Lecture|réglages'), 'Lecture');
  assert.equal(en.t('Pas traduit|ici'), 'Pas traduit', 'no English: the French word, without its context');
  assert.equal(fr.n(2, '{n} page|livre', '{n} pages|livre'), '2 pages');
});

test('one French sentence has one English in every dictionary (else the last loaded wins everywhere)', () => {
  const seen = new Map();
  const clashes = [];
  for (const f of readdirSync(join(proto, 'i18n')).filter((x) => /^en-.*\.js$/.test(x))) {
    const text = readFileSync(join(proto, 'i18n', f), 'utf8');
    const entries = {};
    new Function('KinoI18n', text)({ add: (o) => Object.assign(entries, o) });
    for (const [fr, en] of Object.entries(entries)) {
      if (seen.has(fr) && seen.get(fr).en !== en) clashes.push(`${fr}: ${seen.get(fr).file} « ${seen.get(fr).en} » / ${f} « ${en} »`);
      else if (!seen.has(fr)) seen.set(fr, { en, file: f });
    }
  }
  assert.deepEqual(clashes, []);
});
