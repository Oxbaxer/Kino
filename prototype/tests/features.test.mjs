// Tests of the features the owner switches on or off (features.js): node --test prototype/tests
import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../i18n.js';
import '../i18n.js';
import '../features.js';
import '../downloads.js';

const { FEATURES, defaults, clean, readFromCss, writeIntoCss } = globalThis.KinoFeatures;

test('everything is on until the owner says otherwise', () => {
  const d = defaults();
  FEATURES.forEach((f) => assert.equal(d[f.id], true, f.id));
  assert.equal(d.journalAuto, true);
  assert.equal(d.downloadsMaxQuality, 'high');
});

test('only known settings of the right kind are kept', () => {
  const c = clean({ journal: false, map: 'no', unknown: false, downloadsMaxQuality: 'ultra', journalAuto: false });
  assert.equal(c.journal, false);
  assert.equal(c.map, true);
  assert.equal('unknown' in c, false);
  assert.equal(c.downloadsMaxQuality, 'high');
  assert.equal(c.journalAuto, false);
});

test('the maximum playback quality is the original until the owner lowers it', () => {
  assert.equal(defaults().playMaxQuality, 'original');
  assert.equal(clean({ playMaxQuality: '1080' }).playMaxQuality, '1080');
  assert.equal(clean({ playMaxQuality: '8k' }).playMaxQuality, 'original');
  assert.equal(readFromCss(writeIntoCss('', { playMaxQuality: '720' })).playMaxQuality, '720');
});

test('the settings live in a comment of the custom CSS, the owner’s own CSS kept', () => {
  const own = 'body { color: red; }';
  const once = writeIntoCss(own, { journal: false });
  assert.ok(once.startsWith(own));
  assert.equal(readFromCss(once).journal, false);
  const twice = writeIntoCss(once, { journal: true, cast: false });
  assert.equal((twice.match(/kino-features/g) || []).length, 1);
  assert.equal(readFromCss(twice).journal, true);
  assert.equal(readFromCss(twice).cast, false);
  assert.ok(twice.includes(own));
});

test('a missing or broken line means the defaults', () => {
  assert.deepEqual(readFromCss(''), defaults());
  assert.deepEqual(readFromCss(null), defaults());
  assert.deepEqual(readFromCss('/* kino-features:{broken */'), defaults());
});

test('a download never goes above the highest quality allowed', () => {
  const { capQuality } = globalThis.KinoDownloads;
  assert.equal(capQuality('high', 'good'), 'good');
  assert.equal(capQuality('eco', 'good'), 'eco');
  assert.equal(capQuality('high', undefined), 'high');
  assert.equal(capQuality('nope', 'eco'), 'eco');
});
