// Every playback asks the server for the version of the film chosen on the film page (versions.js).
// node --test prototype/tests/
import '../i18n.js';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const store = new Map();
globalThis.window = globalThis;
globalThis.location = { protocol: 'https:', origin: 'https://kino.example' };
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
globalThis.KinoServer = { current: () => ({ url: 'https://kino.example/server', token: 't', userId: 'u1' }) };
await import('../versions.js');
await import('../playback.js');
const PB = globalThis.KinoPlayback;
const V = globalThis.KinoVersions;

let asked = [];
let refuse = '';   // a MediaSourceId the server no longer knows
globalThis.fetch = async (url, options = {}) => {
  if (String(url).includes('/PlaybackInfo')) {
    const body = JSON.parse(options.body);
    asked.push(body.MediaSourceId);
    if (body.MediaSourceId === refuse) return new Response('', { status: 500 });
    const source = { Id: body.MediaSourceId, Container: 'mp4', SupportsDirectPlay: true, MediaStreams: [] };
    return new Response(JSON.stringify({ PlaySessionId: 's', MediaSources: [source] }), { status: 200 });
  }
  return new Response('{}', { status: 200 });
};

beforeEach(() => { asked = []; refuse = ''; store.clear(); });

test('without a chosen version, the server plays its own default (the film\'s id)', async () => {
  const info = await PB.getPlaybackInfo('m1');
  assert.deepEqual(asked, ['m1']);
  assert.equal(info.mediaSourceId, 'm1');
});

test('the version chosen on the film page is the one asked for and streamed', async () => {
  V.choose('m1', 'v4k');
  const info = await PB.getPlaybackInfo('m1');
  assert.deepEqual(asked, ['v4k']);
  assert.equal(info.mediaSourceId, 'v4k');
  assert.match(info.url, /mediaSourceId=v4k/);
});

test('a chosen version the server no longer has: forgotten, and the default plays', async () => {
  V.choose('m1', 'gone');
  refuse = 'gone';
  const info = await PB.getPlaybackInfo('m1');
  assert.deepEqual(asked, ['gone', 'm1']);
  assert.equal(info.mediaSourceId, 'm1');
  assert.equal(V.chosen('m1'), '');
});

test('a version given by the caller (an offline download, a retry) wins over the remembered one', async () => {
  V.choose('m1', 'v4k');
  await PB.getPlaybackInfo('m1', { mediaSourceId: 'v1080' });
  assert.deepEqual(asked, ['v1080']);
});
