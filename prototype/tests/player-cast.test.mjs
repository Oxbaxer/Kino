// Tests of the cast media (player-cast.js) against a fake Google Cast SDK: node --test prototype/tests
import '../i18n.js';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

// ---------- A fake Google Cast sender SDK ----------

const E = {
  PLAYER_STATE_CHANGED: 'p', CURRENT_TIME_CHANGED: 't', DURATION_CHANGED: 'd', VOLUME_LEVEL_CHANGED: 'v', IS_MUTED_CHANGED: 'm',
};
const PlayerState = { IDLE: 'IDLE', PLAYING: 'PLAYING', PAUSED: 'PAUSED', BUFFERING: 'BUFFERING' };
let fake;

class RemotePlayer {
  constructor() { Object.assign(this, { currentTime: 0, duration: 0, isPaused: true, playerState: PlayerState.IDLE, volumeLevel: 0.7, isMuted: false }); fake.player = this; }
}
class RemotePlayerController {
  constructor(player) { this.player = player; this.handlers = {}; fake.controller = this; this.calls = []; }
  addEventListener(type, fn) { (this.handlers[type] ||= []).push(fn); }
  removeEventListener(type, fn) { this.handlers[type] = (this.handlers[type] || []).filter((f) => f !== fn); }
  fire(type) { (this.handlers[type] || []).forEach((fn) => fn()); }
  seek() { this.calls.push(['seek', this.player.currentTime]); }
  playOrPause() { this.calls.push(['playOrPause']); }
  setVolumeLevel() { this.calls.push(['volume', this.player.volumeLevel]); }
  muteOrUnmute() { this.calls.push(['mute']); }
  stop() { this.calls.push(['stop']); }
}

function setupSdk() {
  fake = { loads: [], edits: [], media: { idleReason: null, editTracksInfo: (req) => fake.edits.push(req.activeTrackIds) } };
  const session = {
    loadMedia: (req) => { fake.loads.push(req); return fake.loadResult ?? Promise.resolve(); },
    getMediaSession: () => fake.media,
    getCastDevice: () => ({ friendlyName: 'Salon' }),
  };
  let castStateListener = null;
  const context = {
    setOptions: () => {},
    addEventListener: (_type, fn) => { castStateListener = fn; },
    getCastState: () => 'CONNECTED',
    getCurrentSession: () => session,
    requestSession: () => Promise.resolve(),
  };
  fake.setCastState = (s) => castStateListener({ castState: s });
  globalThis.cast = {
    framework: {
      CastContext: { getInstance: () => context },
      CastState: { NO_DEVICES_AVAILABLE: 'NO_DEVICES_AVAILABLE', NOT_CONNECTED: 'NOT_CONNECTED', CONNECTING: 'CONNECTING', CONNECTED: 'CONNECTED' },
      CastContextEventType: { CAST_STATE_CHANGED: 'caststatechanged' },
      RemotePlayerEventType: E, RemotePlayer, RemotePlayerController,
    },
  };
  globalThis.chrome = {
    cast: {
      AutoJoinPolicy: { ORIGIN_SCOPED: 'origin' },
      Image: class { constructor(url) { this.url = url; } },
      media: {
        DEFAULT_MEDIA_RECEIVER_APP_ID: 'CC1AD845', PlayerState, IdleReason: { FINISHED: 'FINISHED' },
        StreamType: { BUFFERED: 'BUFFERED' }, TrackType: { TEXT: 'TEXT' }, TextTrackType: { SUBTITLES: 'SUBTITLES' },
        MediaInfo: class { constructor(id, type) { this.contentId = id; this.contentType = type; } },
        MovieMetadata: class {},
        Track: class { constructor(id, type) { this.trackId = id; this.type = type; } },
        LoadRequest: class { constructor(media) { this.media = media; } },
        EditTracksInfoRequest: class { constructor(ids) { this.activeTrackIds = ids; } },
      },
    },
  };
}

// ---------- The browser around it ----------

globalThis.window = globalThis;
globalThis.location = { protocol: 'https:' };
globalThis.isSecureContext = true;
globalThis.KinoServer = { current: () => ({ url: 'https://kino.example/server' }) };
globalThis.document = { head: { appendChild: (script) => { fake.script = script; } }, createElement: () => ({}) };
setupSdk();
await import('../player-cast.js');
const C = globalThis.KinoCast;
C.init();
window.__onGCastApiAvailable(true);

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

/** A RemoteVideo with its events recorded. */
function remote() {
  const video = C.createRemoteVideo();
  const events = [];
  ['loadedmetadata', 'playing', 'pause', 'waiting', 'ended', 'seeked', 'timeupdate', 'error', 'volumechange']
    .forEach((type) => video.addEventListener(type, () => events.push(type)));
  return { video, events };
}

async function loaded({ startAt = 0, play = true } = {}) {
  const r = remote();
  r.video.prepare({ mimeType: 'application/x-mpegURL', startAt, meta: { title: 'Le Samouraï', image: 'https://kino.example/p.jpg' },
    tracks: [{ index: 3, url: 'https://kino.example/s.vtt', lang: 'fre', label: 'Français' }] });
  r.video.src = 'https://kino.example/master.m3u8';
  if (play) r.video.play();
  await tick();
  return r;
}

beforeEach(() => {
  setupSdk();
  window.__onGCastApiAvailable(true);
});

// ---------- Tests ----------

test('is connected once the SDK reports a TV, and names it', () => {
  assert.equal(C.state(), 'connected');
  assert.equal(C.deviceName(), 'Salon');
});

test('loads the stream on the TV once, from the start point, playing, with title, picture and subtitles', async () => {
  const { video, events } = await loaded({ startAt: 754 });
  assert.equal(fake.loads.length, 1);
  const req = fake.loads[0];
  assert.equal(req.media.contentId, 'https://kino.example/master.m3u8');
  assert.equal(req.media.contentType, 'application/x-mpegURL');
  assert.equal(req.currentTime, 754);
  assert.equal(req.autoplay, true);
  assert.equal(req.media.metadata.title, 'Le Samouraï');
  assert.equal(req.media.metadata.images[0].url, 'https://kino.example/p.jpg');
  assert.equal(req.media.tracks[0].trackContentId, 'https://kino.example/s.vtt');
  assert.deepEqual(req.activeTrackIds, []);
  assert.ok(events.includes('loadedmetadata'));
  assert.equal(video.readyState, 4);
});

test('without play() the TV loads paused', async () => {
  await loaded({ play: false });
  assert.equal(fake.loads[0].autoplay, false);
});

test('the position before loading is the start point (the player shows it while the TV opens)', () => {
  const { video } = remote();
  video.prepare({ startAt: 120 });
  assert.equal(video.currentTime, 120);
  assert.equal(video.position, 120);
  assert.equal(video.paused, true);
});

test("the TV's state becomes the media events the player listens to", async () => {
  const { video, events } = await loaded();
  Object.assign(fake.player, { playerState: PlayerState.PLAYING, isPaused: false });
  fake.controller.fire(E.PLAYER_STATE_CHANGED);
  assert.equal(video.paused, false);
  Object.assign(fake.player, { playerState: PlayerState.BUFFERING });
  fake.controller.fire(E.PLAYER_STATE_CHANGED);
  Object.assign(fake.player, { playerState: PlayerState.PAUSED, isPaused: true });
  fake.controller.fire(E.PLAYER_STATE_CHANGED);
  assert.deepEqual(events.filter((e) => ['playing', 'waiting', 'pause'].includes(e)), ['playing', 'waiting', 'pause']);
});

test('the end of the film on the TV is the end for the player, and replaying reloads on IDLE', async () => {
  const { video, events } = await loaded();
  fake.media.idleReason = 'FINISHED';
  Object.assign(fake.player, { playerState: PlayerState.IDLE });
  fake.controller.fire(E.PLAYER_STATE_CHANGED);
  assert.ok(events.includes('ended'));
  assert.equal(video.ended, true);
  const loadsBefore = fake.loads.length;
  video.play();
  assert.equal(fake.loads.length, loadsBefore + 1);
  assert.equal(fake.loads.at(-1).currentTime, 0);
  assert.equal(fake.loads.at(-1).autoplay, true);
});

test('seeking moves the TV and answers with seeked; a seek to where it already is does nothing', async () => {
  const { video, events } = await loaded({ startAt: 100 });
  fake.player.currentTime = 100;
  video.currentTime = 100.4;
  assert.equal(fake.controller.calls.filter(([c]) => c === 'seek').length, 0);
  video.currentTime = 600;
  assert.deepEqual(fake.controller.calls.at(-1), ['seek', 600]);
  fake.controller.fire(E.CURRENT_TIME_CHANGED);
  assert.ok(events.includes('seeked'));
});

test('play and pause toggle the TV only when needed', async () => {
  const { video } = await loaded();
  Object.assign(fake.player, { playerState: PlayerState.PLAYING, isPaused: false });
  video.play();
  assert.equal(fake.controller.calls.filter(([c]) => c === 'playOrPause').length, 0);
  video.pause();
  assert.equal(fake.controller.calls.filter(([c]) => c === 'playOrPause').length, 1);
});

test('volume and mute go to the TV', async () => {
  const { video } = await loaded();
  video.volume = 0.3;
  assert.deepEqual(fake.controller.calls.at(-1), ['volume', 0.3]);
  video.muted = true;
  assert.deepEqual(fake.controller.calls.at(-1), ['mute']);
});

test('subtitles are switched on the TV', async () => {
  const { video } = await loaded();
  video.showText(3);
  video.showText(null);
  assert.deepEqual(fake.edits, [[3], []]);
});

test('a stream the TV refuses is a media error', async () => {
  fake.loadResult = Promise.reject(new Error('LOAD_FAILED'));
  const { video, events } = await loaded();
  assert.ok(events.includes('error'));
  assert.equal(video.error.code, 4);
});

test('release stops the film on the TV and stops listening to it', async () => {
  const { video, events } = await loaded();
  video.release({ stop: true });
  assert.deepEqual(fake.controller.calls.at(-1), ['stop']);
  const before = events.length;
  fake.controller.fire(E.CURRENT_TIME_CHANGED);
  assert.equal(events.length, before);
});

// ---------- AirPlay ----------

/** A Safari <video> as far as AirPlay goes. */
function safariVideo() {
  const target = new EventTarget();
  return Object.assign(target, {
    attrs: {}, picked: 0, webkitCurrentPlaybackTargetIsWireless: false,
    setAttribute(name, value) { this.attrs[name] = value; },
    webkitShowPlaybackTargetPicker() { this.picked += 1; },
    availability(value) { const e = new Event('webkitplaybacktargetavailabilitychanged'); e.availability = value; this.dispatchEvent(e); },
    wireless(on) { this.webkitCurrentPlaybackTargetIsWireless = on; this.dispatchEvent(new Event('webkitcurrentplaybacktargetiswirelesschanged')); },
  });
}

test('AirPlay is offered when an Apple TV is around, and followed while the film plays on it', () => {
  globalThis.WebKitPlaybackTargetAvailabilityEvent = function WebKitPlaybackTargetAvailabilityEvent() {};
  const video = safariVideo();
  const seen = [];
  const stop = C.watchAirPlay(video, (s) => seen.push(s));
  assert.equal(video.attrs['x-webkit-airplay'], 'allow');
  video.availability('available');
  video.wireless(true);
  video.wireless(false);
  assert.deepEqual(seen, [
    { available: true, active: false }, { available: true, active: true }, { available: true, active: false },
  ]);
  C.pickAirPlay(video);
  assert.equal(video.picked, 1);
  stop();
  video.availability('not-available');
  assert.equal(seen.length, 3);
  delete globalThis.WebKitPlaybackTargetAvailabilityEvent;
});

test('without AirPlay (not Safari) nothing is watched', () => {
  const video = safariVideo();
  const seen = [];
  C.watchAirPlay(video, (s) => seen.push(s))();
  video.availability('available');
  assert.equal(seen.length, 0);
  assert.equal(C.airplaySupported(), false);
});

test('a TV that disconnects is no longer offered', () => {
  fake.setCastState('NOT_CONNECTED');
  assert.equal(C.state(), 'available');
  assert.equal(C.createRemoteVideo(), null);
});
