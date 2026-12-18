// The requests client (prototype/requests.js) publishes every function its header announces.
// A function written but left out of window.KinoRequests broke « Par plateforme » once (« platforms is not a function »).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../requests.js', import.meta.url), 'utf8');

/** The names inside the first « { … } » after a marker. */
function namesAfter(marker) {
  const start = source.indexOf(marker);
  assert.ok(start >= 0, `${marker} is in requests.js`);
  const open = source.indexOf('{', start);
  const close = source.indexOf('}', open);
  return source.slice(open + 1, close).replace(/\/\/ ?/g, '').split(/[\s,]+/).map((w) => w.replace(/\(.*$/, '')).filter(Boolean);
}

test('every function announced in the header is published', () => {
  const announced = namesAfter('// API: window.KinoRequests =');
  const published = new Set(namesAfter('window.KinoRequests = {\n'));
  const missing = announced.filter((name) => !published.has(name));
  assert.deepEqual(missing, []);
  assert.ok(announced.includes('platforms') && announced.includes('discover'));
});
