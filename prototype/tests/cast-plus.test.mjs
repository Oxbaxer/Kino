// Tests of Kino Cast+ (sending & receiving remote playback commands via Jellyfin sessions).
// node --test prototype/tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';

globalThis.window = globalThis;
await import('../cast-plus.js');

const CP = globalThis.KinoCastPlus;

test('filterTargets excludes this device, keeps controllable targets, and puts Kino TV first', () => {
  const sessions = [
    { Id: 's-me', DeviceId: 'dev-phone', DeviceName: 'Kino Android', Client: 'Kino', SupportsMediaControl: true },
    { Id: 's-web', DeviceId: 'dev-pc', DeviceName: 'Chrome', Client: 'Jellyfin Web', SupportsMediaControl: true },
    { Id: 's-nocontrol', DeviceId: 'dev-old', DeviceName: 'Old App', Client: 'Kino', SupportsMediaControl: false },
    { Id: 's-tv', DeviceId: 'dev-tv', DeviceName: 'Kino TV', Client: 'Kino', SupportsMediaControl: true, UserName: 'Clem' },
  ];
  const targets = CP.filterTargets(sessions, 'dev-phone');
  assert.equal(targets.length, 2);
  assert.equal(targets[0].sessionId, 's-tv');
  assert.equal(targets[0].isKinoTv, true);
  assert.equal(targets[1].sessionId, 's-web');
  assert.equal(targets[1].isKinoTv, false);
});

test('playPath and commandPath build exact Jellyfin remote session URLs', () => {
  const playUrl = CP.playPath('sess-1', { itemId: 'film-42', startTicks: 1200000000, audioIndex: 2, subtitleIndex: 4 });
  assert.match(playUrl, /^\/Sessions\/sess-1\/Playing\?/);
  assert.match(playUrl, /playCommand=PlayNow/);
  assert.match(playUrl, /itemIds=film-42/);
  assert.match(playUrl, /startPositionTicks=1200000000/);
  assert.match(playUrl, /audioStreamIndex=2/);
  assert.match(playUrl, /subtitleStreamIndex=4/);

  assert.equal(CP.commandPath('sess-1', 'Pause'), '/Sessions/sess-1/Playing/Pause');
  assert.equal(CP.commandPath('sess-1', 'Unpause'), '/Sessions/sess-1/Playing/Unpause');
  assert.equal(CP.commandPath('sess-1', 'Stop'), '/Sessions/sess-1/Playing/Stop');
  assert.equal(CP.commandPath('sess-1', 'Seek', 900000000), '/Sessions/sess-1/Playing/Seek?seekPositionTicks=900000000');
});

test('parseSocketCommand recognizes Play and Playstate messages from Jellyfin WebSocket', () => {
  const play = CP.parseSocketCommand(JSON.stringify({
    MessageType: 'Play',
    Data: { ItemIds: ['ep-9'], StartPositionTicks: 600000000, AudioStreamIndex: 1, SubtitleStreamIndex: -1 },
  }));
  assert.deepEqual(play, {
    type: 'play', itemId: 'ep-9', startTicks: 600000000, audioIndex: 1, subtitleIndex: -1,
  });

  const pause = CP.parseSocketCommand(JSON.stringify({
    MessageType: 'Playstate',
    Data: { Command: 'Pause' },
  }));
  assert.deepEqual(pause, { type: 'playstate', command: 'Pause', seekTicks: 0 });

  const seek = CP.parseSocketCommand(JSON.stringify({
    MessageType: 'Playstate',
    Data: { Command: 'Seek', SeekPositionTicks: 300000000 },
  }));
  assert.deepEqual(seek, { type: 'playstate', command: 'Seek', seekTicks: 300000000 });

  assert.equal(CP.parseSocketCommand('not-json'), null);
  assert.equal(CP.parseSocketCommand(JSON.stringify({ MessageType: 'KeepAlive' })), null);
});
