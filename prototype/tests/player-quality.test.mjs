// Tests of the player's picture quality choice (player-tracks.js): node --test prototype/tests
import '../i18n.js';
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

test('the menu says what Auto gives for this file, and drops choices above it', () => {
  const { qualitiesFor, pictureLabel } = globalThis.KinoPlayerTracks;
  assert.deepEqual([pictureLabel(3840), pictureLabel(0), pictureLabel(1920), pictureLabel(1280), pictureLabel(720)], ['4K', '', '1080p', '720p', 'SD']);
  const uhd = qualitiesFor(3840);
  assert.equal(uhd[0].short, 'Auto · 4K');
  assert.match(uhd[0].detail, /origine \(4K\)/);
  assert.deepEqual(uhd.map((q) => q.mbit), [0, 10, 4, 1.5]);
  assert.deepEqual(qualitiesFor(1920).map((q) => q.mbit), [0, 4, 1.5]);
  assert.deepEqual(qualitiesFor(1280).map((q) => q.mbit), [0, 1.5]);
  assert.equal(qualitiesFor(0)[0].short, 'Auto');
  assert.equal(qualitiesFor(0).length, 4);
});

test('with the owner’s limit, Auto gives at most that and says so', () => {
  const { qualitiesFor } = globalThis.KinoPlayerTracks;
  const capped = qualitiesFor(3840, 1920);
  assert.equal(capped[0].short, 'Auto · 1080p');
  assert.match(capped[0].detail, /limite choisie par l’administrateur/);
  assert.deepEqual(capped.map((q) => q.mbit), [0, 4, 1.5]);
  assert.equal(qualitiesFor(1280, 1920)[0].short, 'Auto · 720p');
  assert.match(qualitiesFor(1280, 1920)[0].detail, /origine/);
  assert.equal(qualitiesFor(0, 1280)[0].short, 'Auto · 720p');
});

test('a damaged saved value reads as Auto', () => {
  store.set('kino-player', JSON.stringify({ quality: 'beaucoup' }));
  assert.equal(readPrefs().quality, 0);
  store.set('kino-player', '{not json');
  assert.equal(readPrefs().quality, 0);
});
