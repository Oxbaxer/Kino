// Tests of the shelf's virtual window (shelf.js) and of light mode's Auto detection (light-mode.js).
// node --test prototype/tests/
import '../i18n.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';

globalThis.window = globalThis;
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.localStorage = { getItem: () => null, setItem: () => {} };
globalThis.document = { documentElement: { dataset: {} } };
globalThis.KinoArt = { esc: (s) => String(s), coverHTML: () => '', spineHTML: () => '' };
globalThis.CustomEvent = class { constructor(type, init) { this.type = type; this.detail = init?.detail; } };
globalThis.dispatchEvent = () => true;
globalThis.addEventListener = () => {};
await import('../shelf.js');
await import('../light-mode.js');

const { visibleSlots, flickTarget, markOffscreen } = globalThis.KinoShelf;
const { detectFrom } = globalThis.KinoLight;

test('a looping shelf only builds the boxes around the centre, wrapping round the ends', () => {
  const slots = visibleSlots(0, 2, 30, true);
  assert.deepEqual(slots, [28, 29, 0, 1, 2]);
  assert.deepEqual(visibleSlots(31.4, 1, 30, true), [0, 1, 2]);
});

test('a short shelf that does not loop stops at its first and last box', () => {
  assert.deepEqual(visibleSlots(0, 3, 3, false), [0, 1, 2]);
  assert.deepEqual(visibleSlots(2, 1, 3, false), [1, 2]);
});

test('a 500-title library builds a few dozen boxes, not thousands', () => {
  assert.equal(visibleSlots(750, 14, 1500, true).length, 29);
});

test('shelves far from the screen are marked so their 3D boxes stop being drawn', () => {
  const classes = (on) => { const set = new Set(on); return { set, toggle: (c, f) => (f ? set.add(c) : set.delete(c)) }; };
  const near = { isIntersecting: true, target: { classList: classes(['is-offscreen']) } };
  const far = { isIntersecting: false, target: { classList: classes([]) } };
  markOffscreen([near, far]);
  assert.equal(near.target.classList.set.has('is-offscreen'), false);
  assert.equal(far.target.classList.set.has('is-offscreen'), true);
});

test('light mode Auto: the Kino Android and TV apps count as limited devices', () => {
  assert.equal(detectFrom({ ua: 'Mozilla/5.0 (Linux; Android 17; wv) KinoAndroid/1.0', cores: 8, memory: 8 }), 'app');
  assert.equal(detectFrom({ ua: 'Mozilla/5.0 (Linux; Android 12; wv) KinoTV/1.0', cores: 4, memory: 2 }), 'tv');
  assert.equal(detectFrom({ ua: 'Mozilla/5.0 (Windows NT 10.0) Chrome/140', cores: 8, memory: 8 }), 'none');
  assert.equal(detectFrom({ ua: 'Mozilla/5.0 (Windows NT 10.0) Chrome/140', cores: 2 }), 'cpu');
  assert.equal(detectFrom({ ua: 'Mozilla/5.0 (Windows NT 10.0) Chrome/140', cores: 8, reducedMotion: true }), 'motion');
});

test('flickTarget projects touch swipe momentum cleanly and caps extreme flicks', () => {
  // Slow drag -> snaps to nearest item
  assert.equal(flickTarget(4.2, 0.2), 4);
  assert.equal(flickTarget(4.7, -0.1), 5);
  // Moderate flick right/left -> glides several titles forward/backward
  const fwd = flickTarget(10, 12);
  assert.ok(fwd >= 12 && fwd <= 16, `expected forward glide, got ${fwd}`);
  const back = flickTarget(10, -12);
  assert.ok(back <= 8 && back >= 4, `expected backward glide, got ${back}`);
  // Extreme flick is capped so it never flies across 50 titles
  assert.equal(flickTarget(10, 200), 22);
  assert.equal(flickTarget(10, -200), -2);
});
