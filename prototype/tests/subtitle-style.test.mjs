// Tests of subtitle appearance & positioning (prototype/subtitle-style.js).
// node --test prototype/tests/
import '../i18n.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const props = new Map();
const store = new Map();
globalThis.window = globalThis;
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => { store.set(k, String(v)); },
};
globalThis.document = {
  documentElement: { style: { setProperty: (k, v) => props.set(k, v) } },
  getElementById: () => null,
  createElement: () => ({}),
  head: { appendChild: () => {} },
};

await import('../subtitle-style.js');
const Sub = globalThis.KinoSubtitleStyle;

test('KinoSubtitleStyle supports bottom, raised, and high positions and sets --sub-lift', () => {
  Sub.reset();
  assert.equal(Sub.get().position, 'bottom');
  assert.equal(props.get('--sub-lift'), '0');

  Sub.set({ position: 'raised' });
  assert.equal(Sub.get().position, 'raised');
  assert.equal(props.get('--sub-lift'), '1');

  Sub.set({ position: 'high' });
  assert.equal(Sub.get().position, 'high');
  assert.equal(props.get('--sub-lift'), '2');

  // Unknown position falls back safely to default ('bottom')
  Sub.set({ position: 'offscreen' });
  assert.equal(Sub.get().position, 'bottom');
  assert.equal(props.get('--sub-lift'), '0');
});
