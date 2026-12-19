// Tests of the Souhaits page's tabs (prototype/pages-requests.js): « Catalogues » first, then « Mes demandes ».
import '../i18n.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';

globalThis.window = globalThis;
globalThis.KinoStore = {};
globalThis.KinoUI = {};
globalThis.KinoRequests = {};
globalThis.KinoArt = { esc: (s) => String(s ?? '') };

await import('../pages-requests.js');
const P = globalThis.KinoRequestsPage;

test('Souhaits opens on the catalogue; « Mes demandes » and the platforms have their own address', () => {
  assert.deepEqual(P.viewOf(undefined), { view: 'catalogue', platform: '' });
  assert.deepEqual(P.viewOf('demandes'), { view: 'requests', platform: '' });
  assert.deepEqual(P.viewOf('explorer'), { view: 'catalogue', platform: '' }, 'old links still open the catalogue');
  assert.deepEqual(P.viewOf('explorer', 'netflix'), { view: 'catalogue', platform: 'netflix' });
  assert.deepEqual(P.viewOf('nimporte'), { view: 'catalogue', platform: '' });
});

test('the tabs: « Catalogues » first, the one shown marked as the current page', () => {
  const catalogue = P.tabsHTML(true);
  assert.ok(catalogue.indexOf('Catalogues') < catalogue.indexOf('Mes demandes'));
  assert.match(catalogue, /href="#\/wishlist" aria-current="page">Catalogues/);
  assert.match(catalogue, /href="#\/wishlist\/demandes">Mes demandes/);
  assert.match(P.tabsHTML(false), /href="#\/wishlist\/demandes" aria-current="page">Mes demandes/);
  assert.doesNotMatch(catalogue, /Explorer le catalogue/);
});
