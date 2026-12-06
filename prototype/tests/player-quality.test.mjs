// Tests of the player's picture quality choice (player-tracks.js): node --test prototype/tests
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const store = new Map();
globalThis.window = globalThis;
globalThis.localStorage = {
  getItem: (key) => (store.has(key) ? store.get(key) : null),
  setItem: (key, value) => store.set(key, String(value)),
};
await import('../player-tracks.js');

const { QUALITIES, qualityOf, maxBitrate, readPrefs, writePrefs } = globalThis.KinoPlayerTracks;

beforeEach(() => store.clear());

test('Auto comes first and asks for no limit of its own', () => {
  assert.equal(QUALITIES[0].name, 'Auto');
  assert.equal(maxBitrate(0), undefined);
});

test('a chosen quality asks the server for its bit rate in bit/s', () => {
  assert.equal(maxBitrate(10), 10_000_000);
  assert.equal(maxBitrate(1.5), 1_500_000);
});

test('an unknown value falls back to Auto', () => {
  assert.equal(qualityOf(7).name, 'Auto');
  assert.equal(qualityOf(undefined).name, 'Auto');
  assert.equal(maxBitrate(7), undefined);
});

test('the quality is remembered on this device, Auto when nothing is saved', () => {
  assert.equal(readPrefs().quality, 0);
  writePrefs({ quality: 4 });
  assert.equal(readPrefs().quality, 4);
});

test('a damaged saved value reads as Auto', () => {
  store.set('kino-player', JSON.stringify({ quality: 'beaucoup' }));
  assert.equal(readPrefs().quality, 0);
  store.set('kino-player', '{not json');
  assert.equal(readPrefs().quality, 0);
});
