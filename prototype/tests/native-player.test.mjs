// Tests of the native Android / Android TV (Media3 ExoPlayer) playback profile (playback.js).
// node --test prototype/tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';

globalThis.window = globalThis;
globalThis.location = { protocol: 'https:', origin: 'https://kino.example' };
globalThis.localStorage = { getItem: () => null, setItem: () => {} };
await import('../playback.js');
await import('../player-tracks.js');

const PB = globalThis.KinoPlayback;
const T = globalThis.KinoPlayerTracks;

test('nativeProfile omits AC3/EAC3 on Android phones without Dolby decoders, keeping HEVC video copy + AAC audio', () => {
  const phoneCaps = { tv: false, hevc: true, vp9: true, av1: false, ac3: false, eac3: false, hdr: true, maxAudioChannels: 2 };
  const p = PB.nativeProfile(120_000_000, 0, { caps: phoneCaps });
  const dp = p.DirectPlayProfiles[0];
  assert.match(dp.Container, /\bmkv\b/);
  assert.match(dp.VideoCodec, /\bhevc\b/);
  assert.doesNotMatch(dp.AudioCodec, /\b(ac3|eac3)\b/);
  assert.equal(p.TranscodingProfiles[0].Container, 'mp4');
  assert.equal(p.TranscodingProfiles[0].VideoCodec, 'hevc,h264');
  assert.equal(p.TranscodingProfiles[0].AudioCodec, 'aac');
  assert.equal(p.TranscodingProfiles[0].MaxAudioChannels, '2');
});

test('nativeProfile allows AC3/EAC3 Direct Play on Android TVs with hardware decoders, and forceAac strips them on rescue', () => {
  const tvCaps = { tv: true, hevc: true, vp9: true, av1: true, ac3: true, eac3: true, hdr: true, maxAudioChannels: 6 };
  const tv = PB.nativeProfile(120_000_000, 0, { caps: tvCaps });
  assert.match(tv.DirectPlayProfiles[0].AudioCodec, /\bac3\b/);
  assert.match(tv.DirectPlayProfiles[0].AudioCodec, /\beac3\b/);
  assert.ok(tv.SubtitleProfiles.some((s) => s.Format === 'pgssub' && s.Method === 'Embed'));

  const rescued = PB.nativeProfile(120_000_000, 0, { caps: tvCaps, forceAac: true });
  assert.doesNotMatch(rescued.DirectPlayProfiles[0].AudioCodec, /\b(ac3|eac3)\b/);
  assert.equal(rescued.TranscodingProfiles[0].AudioCodec, 'aac');
  assert.equal(rescued.TranscodingProfiles[0].MaxAudioChannels, '2');
});

test('nativeProfile honours playMaxQuality width limit and supports HLS H.264 fallback mode', () => {
  const capped = PB.nativeProfile(120_000_000, 1920);
  const hevc = capped.CodecProfiles.find((c) => c.Codec === 'hevc');
  assert.ok(hevc.Conditions.some((c) => c.Property === 'Width' && c.Value === '1920'));

  const hlsOnly = PB.nativeProfile(10_000_000, 0, { forceHls: true, forceAac: true });
  assert.deepEqual(hlsOnly.DirectPlayProfiles, []);
  assert.equal(hlsOnly.TranscodingProfiles[0].Protocol, 'hls');
  assert.equal(hlsOnly.TranscodingProfiles[0].Container, 'ts');
  assert.equal(hlsOnly.TranscodingProfiles[0].VideoCodec, 'h264');
  assert.equal(hlsOnly.TranscodingProfiles[0].AudioCodec, 'aac');
  assert.ok(hlsOnly.SubtitleProfiles.some((s) => s.Format === 'pgssub' && s.Method === 'Encode'));
});

test('nativeQualities formats choices for 4K, respects admin maxWidth, and falls back to Auto when remembered choice exceeds source', () => {
  const uhd = T.nativeQualities(3840, 0, 4);
  assert.deepEqual(uhd.items.map((q) => q.mbit), [0, 10, 4, 1.5]);
  assert.equal(uhd.selectedMbit, 4);
  assert.equal(uhd.selectedShort, '720p');
  assert.match(uhd.items[0].label, /Auto · 4K/);

  const capped = T.nativeQualities(3840, 1920, 0);
  assert.deepEqual(capped.items.map((q) => q.mbit), [0, 4, 1.5]);
  assert.equal(capped.selectedMbit, 0);
  assert.equal(capped.selectedShort, 'Auto');
  assert.match(capped.items[0].label, /Auto · 1080p/);

  const hd720 = T.nativeQualities(1280, 0, 10);
  assert.deepEqual(hd720.items.map((q) => q.mbit), [0, 1.5]);
  assert.equal(hd720.selectedMbit, 0);
  assert.equal(hd720.selectedShort, 'Auto');
});
