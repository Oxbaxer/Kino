// Tests of the native Android / Android TV (Media3 ExoPlayer) playback profile (playback.js).
// node --test prototype/tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';

globalThis.window = globalThis;
globalThis.location = { protocol: 'https:', origin: 'https://kino.example' };
globalThis.localStorage = { getItem: () => null, setItem: () => {} };
await import('../playback.js');

const PB = globalThis.KinoPlayback;

test('nativeProfile allows Direct Play for MKV/MP4 with HEVC, AV1, AC3/EAC3 and embedded PGS/SRT subtitles', () => {
  const p = PB.nativeProfile(120_000_000, 0);
  assert.equal(p.DirectPlayProfiles.length, 1);
  const dp = p.DirectPlayProfiles[0];
  assert.match(dp.Container, /\bmkv\b/);
  assert.match(dp.Container, /\bmp4\b/);
  assert.match(dp.VideoCodec, /\bhevc\b/);
  assert.match(dp.AudioCodec, /\bac3\b/);
  assert.match(dp.AudioCodec, /\beac3\b/);
  assert.ok(p.SubtitleProfiles.some((s) => s.Format === 'pgssub' && s.Method === 'Embed'));
  assert.ok(p.SubtitleProfiles.some((s) => s.Format === 'srt' && s.Method === 'Embed'));
  assert.ok(p.SubtitleProfiles.some((s) => s.Format === 'vtt' && s.Method === 'External'));
});

test('nativeProfile honours playMaxQuality width limit and supports HLS fallback mode', () => {
  const capped = PB.nativeProfile(120_000_000, 1920);
  const hevc = capped.CodecProfiles.find((c) => c.Codec === 'hevc');
  assert.ok(hevc.Conditions.some((c) => c.Property === 'Width' && c.Value === '1920'));

  const hlsOnly = PB.nativeProfile(10_000_000, 0, { forceHls: true });
  assert.deepEqual(hlsOnly.DirectPlayProfiles, []);
  assert.equal(hlsOnly.TranscodingProfiles[0].Protocol, 'hls');
  assert.equal(hlsOnly.TranscodingProfiles[0].VideoCodec, 'h264');
  assert.ok(hlsOnly.SubtitleProfiles.some((s) => s.Format === 'pgssub' && s.Method === 'Encode'));
});
