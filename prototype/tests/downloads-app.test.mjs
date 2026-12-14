// Tests of the downloads made by the Android app itself (downloads-app.js): node --test prototype/tests
import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../i18n.js';
import '../downloads.js';
import '../downloads-app.js';

const { stateOf, withoutToken, localInfo, fileNames } = globalThis.KinoDownloadsApp;
const { cleanRecord } = globalThis.KinoDownloads;

test('what Android says of a download becomes the state Kino shows', () => {
  assert.deepEqual(stateOf({ state: 'running', bytes: 5e8, total: 0 }), { status: 'downloading', bytes: 5e8, note: '' });
  assert.deepEqual(stateOf({ state: 'pending', bytes: 0 }), { status: 'downloading', bytes: 0, note: '' });
  assert.deepEqual(stateOf({ state: 'paused', bytes: 1e8, reason: 2 }),
    { status: 'downloading', bytes: 1e8, note: 'En attente du réseau : il reprendra tout seul.' });
  assert.deepEqual(stateOf({ state: 'done', bytes: 2e9 }), { status: 'done', bytes: 2e9, note: '' });
  assert.equal(stateOf({ state: 'done', bytes: 900 }).status, 'failed', 'a few bytes are an error page, not a film');
  assert.match(stateOf({ state: 'failed', reason: 1006 }).error, /plus assez de place/i);
  assert.match(stateOf({ state: 'failed', reason: 1008 }).error, /coupée/);
  assert.match(stateOf({ state: 'none' }).error, /annulé/);
  assert.equal(stateOf(null).status, 'failed');
});

test('the address given to Android carries no session token (it goes in a header)', () => {
  assert.equal(withoutToken('https://kino.example/server/Videos/abc/stream.mp4?Static=false&ApiKey=secret123&api_key=x'),
    'https://kino.example/server/Videos/abc/stream.mp4?Static=false');
});

test('a film kept by the app is played from its files, with its subtitles', () => {
  const r = cleanRecord({
    filmId: 'f1', film: { id: 'f1', title: 'Film' }, store: 'app', status: 'done', mediaSourceId: 'm1', durationTicks: 6e10,
    audio: { index: 1, label: 'Français', lang: 'fre' }, preferredSub: 3,
    subtitles: [{ index: 3, label: 'Français', lang: 'fre', file: 'f1.s3.vtt' }, { index: 4, label: 'English', lang: 'eng', file: 'f1.s4.vtt' }],
    chapters: [{ name: 'Début', startTicks: 0 }],
  });
  assert.equal(r.store, 'app');
  assert.deepEqual(fileNames(r), ['f1.mp4', 'f1.s3.vtt', 'f1.s4.vtt']);
  const info = localInfo(r, (name) => `file:///data/kino/f1/${name}`);
  assert.equal(info.mode, 'local');
  assert.equal(info.url, 'file:///data/kino/f1/f1.mp4');
  assert.equal(info.playSessionId, null);
  assert.deepEqual(info.audioTracks, [{ index: 1, label: 'Français', lang: 'fre', codec: 'aac', channels: 2, isDefault: true }]);
  assert.deepEqual(info.subtitleTracks.map((t) => [t.index, t.vttUrl, t.isDefault]),
    [[3, 'file:///data/kino/f1/f1.s3.vtt', true], [4, 'file:///data/kino/f1/f1.s4.vtt', false]]);
  assert.equal(info.durationTicks, 6e10);
  assert.equal(cleanRecord({ filmId: 'f2', film: { id: 'f2' }, store: 'elsewhere' }).store, '');
});
