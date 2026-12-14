// A film downloaded by the Android app, from start to end, against a fake app (downloads.js + downloads-app.js).
// node --test prototype/tests
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import '../i18n.js';

const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};
globalThis.KinoServer = { current: () => ({ url: 'https://kino.example/server', userId: 'u1', token: 'tok123' }) };
globalThis.KinoPlayback = {
  deviceId: () => 'dev1',
  absoluteUrl: (p) => `https://kino.example/server${p}${p.includes('?') ? '&' : '?'}ApiKey=tok123`,
  ticksToSeconds: (t) => t / 1e7,
  stopTranscode: () => Promise.resolve(),
};
globalThis.FileReader = class {
  readAsDataURL() { this.result = 'data:image/jpeg;base64,QUJD'; this.onload(); }
};
globalThis.fetch = async (url) => ({ ok: true, text: async () => `WEBVTT\n\n${url}`, blob: async () => ({}) });

const calls = [];
let states = [];
globalThis.KinoNative = {
  downloadsAvailable: () => true,
  downloadStart: (...args) => { calls.push(['start', ...args]); return ''; },
  downloadSaveText: (id, name) => { calls.push(['text', id, name]); return true; },
  downloadSaveBase64: (id, name, b64) => { calls.push(['poster', id, name, b64]); return true; },
  downloadState: () => JSON.stringify(states.length > 1 ? states.shift() : states[0]),
  downloadRemove: (id) => calls.push(['remove', id]),
  downloadFreeBytes: () => 50e9,
  downloadFileUrl: (id, name) => `file:///kino/${id}/${name}`,
  downloadDataUrl: () => 'data:image/jpeg;base64,QUJD',
};

await import('../downloads-app.js');
await import('../downloads.js');
const D = globalThis.KinoDownloads;

const film = { id: 'f1', title: 'Heat', runtime: 120, poster: 'https://kino.example/server/Items/f1/Images/Primary' };
const info = {
  durationTicks: 72e9, mediaSourceId: 'm1', chapters: [],
  audioTracks: [{ index: 1, label: 'Français', lang: 'fre', isDefault: true }],
  subtitleTracks: [{ index: 3, label: 'Français', lang: 'fre', isExternal: true, vttUrl: 'x', needsBurnIn: false }],
};
const settle = async () => { for (let i = 0; i < 30; i += 1) await Promise.resolve(); };

test('inside the app, Android fetches the film: poster and subtitles first, then the film, its token in a header', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  states = [{ state: 'running', bytes: 4e8 }, { state: 'paused', bytes: 5e8, reason: 2 }, { state: 'done', bytes: 3.5e9 }];
  assert.equal(D.supported(), true);
  assert.equal(D.inApp(), true);
  assert.equal(await D.freeSpace(), 50e9);
  await D.start(film, info, { quality: 'good', audioIndex: 1, subtitleIndex: -1 });
  await settle();
  assert.equal(D.get('f1').store, 'app');
  const start = calls.find((c) => c[0] === 'start');
  assert.ok(start, 'the film was handed to Android');
  assert.ok(!start[2].includes('ApiKey'), 'no token in the address');
  assert.equal(start[3], 'tok123');
  assert.equal(start[4], 'Heat');
  assert.equal(calls.filter((c) => c[0] === 'text').length, D.get('f1').subtitles.length);
  assert.equal(D.list()[0].status, 'downloading');
  assert.equal(D.list()[0].bytes, 4e8);
  mock.timers.tick(2000);
  await settle();
  assert.equal(D.list()[0].note, 'En attente du réseau : il reprendra tout seul.');
  mock.timers.tick(2000);
  await settle();
  const done = D.get('f1');
  assert.equal(done.status, 'done');
  assert.equal(done.bytes, 3.5e9);
  if (done.poster) assert.equal((await D.posterUrls([done])).f1, 'data:image/jpeg;base64,QUJD');
  mock.timers.reset();
});

test('a download Android went on with while Kino was closed is followed again, not marked as interrupted', async () => {
  const all = JSON.parse(store.get('kino-downloads'));
  const key = Object.keys(all)[0];
  all[key].f1 = { ...all[key].f1, status: 'downloading', bytes: 1e8 };
  store.set('kino-downloads', JSON.stringify(all));
  assert.equal(D.get('f1').status, 'downloading', 'not « interrompu »');
  states = [{ state: 'done', bytes: 3.6e9 }];
  calls.length = 0;
  await D.startAll([]);   // any change of the list looks for a download to follow
  await settle();
  assert.equal(D.get('f1').status, 'done');
  assert.equal(calls.filter((c) => c[0] === 'start').length, 0, 'not started a second time');
});

test('removing a film asks Android to drop it with its files', async () => {
  calls.length = 0;
  await D.remove('f1');
  assert.deepEqual(calls.find((c) => c[0] === 'remove'), ['remove', 'f1']);
  assert.equal(D.get('f1'), null);
});

test('a download Android could not finish is shown as failed, with what to do', async () => {
  states = [{ state: 'failed', reason: 1006 }];
  await D.start({ ...film, id: 'f2' }, info, { quality: 'eco', audioIndex: 1, subtitleIndex: -1 });
  await settle();
  const r = D.get('f2');
  assert.equal(r.status, 'failed');
  assert.match(r.error, /place/);
});
