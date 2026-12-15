// Tests of the native Android / Android TV (Media3 ExoPlayer) playback profile (playback.js).
// node --test prototype/tests/
import '../i18n.js';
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

test('nativeTheme returns Kino player dark-room palette for every theme and defaults to palais', () => {
  assert.deepEqual(T.nativeTheme('palais'), { id: 'palais', accent: '#c9a24a', shade: '#100408' });
  assert.deepEqual(T.nativeTheme('programme'), { id: 'programme', accent: '#9aa8db', shade: '#08090e' });
  assert.deepEqual(T.nativeTheme('console'), { id: 'console', accent: '#f0a830', shade: '#04081a' });
  assert.deepEqual(T.nativeTheme('cabine'), { id: 'cabine', accent: '#e04f3e', shade: '#0a0908' });
  assert.deepEqual(T.nativeTheme('unknown'), { id: 'palais', accent: '#c9a24a', shade: '#100408' });
});

test('nativeEyebrow formats series episodes (object or number) without [object Object] and formats films cleanly', () => {
  // Series episode from series.js toPlayable (episode is an object, original already formatted)
  assert.equal(
    T.nativeEyebrow({ title: 'Pilote', original: '9-1-1 · S1 É1', episode: { id: 'e1', season: 1, number: 1 } }),
    '9-1-1 · S1 É1',
  );
  // Series episode with object episode and no original
  assert.equal(
    T.nativeEyebrow({ title: 'Épisode 5', seriesTitle: '9-1-1', episode: { id: 'e5', season: 2, number: 5 } }),
    '9-1-1 · S2 · É5',
  );
  // Series episode from Cast+ with numeric season & episode
  assert.equal(
    T.nativeEyebrow({ title: 'Épisode 4', seriesTitle: 'Bluey', season: 1, episode: 4 }),
    'Bluey · S1 · É4',
  );
  // Regular movie
  assert.equal(
    T.nativeEyebrow({ title: 'Le Phare', original: 'The Lighthouse', year: 2019 }),
    'The Lighthouse · 2019',
  );
  assert.equal(
    T.nativeEyebrow({ title: 'Dune', original: 'Dune', year: 2021 }),
    '2021',
  );
});

test('formatCueLines cleans WebVTT/ASS tags, keeps safe italics/bold, and splits lines', () => {
  assert.deepEqual(T.formatCueLines('{\\an8}<i>Bonjour</i>\n<b>le monde</b>'), ['<i>Bonjour</i>', '<b>le monde</b>']);
  assert.deepEqual(T.formatCueLines('<script>alert(1)</script>Salut <v Alice>toi'), ['alert(1)Salut toi']);
  assert.deepEqual(T.formatCueLines('2 < 3 et 4 > 1'), ['2 &lt; 3 et 4 &gt; 1']);
  assert.deepEqual(T.formatCueLines('   \n  '), []);
});

test('parseVtt and cuesAt parse WebVTT with BOM, CRLF, settings, multi-line and overlapping cues', () => {
  const vtt = '\uFEFFWEBVTT\r\n\r\nNOTE ignored\r\n\r\n1\r\n00:00:01.000 --> 00:00:03.500 line:95% align:middle\r\n<i>Première phrase</i>\r\nDeuxième ligne\r\n\r\n00:03.000 --> 00:05.000\r\nDeuxième phrase';
  const cues = T.parseVtt(vtt);
  assert.equal(cues.length, 2);
  assert.deepEqual(cues[0], { start: 1, end: 3.5, lines: ['<i>Première phrase</i>', 'Deuxième ligne'] });
  assert.deepEqual(cues[1], { start: 3, end: 5, lines: ['Deuxième phrase'] });
  assert.deepEqual(T.cuesAt(cues, 0.5), []);
  assert.deepEqual(T.cuesAt(cues, 2.0).flatMap((c) => c.lines), ['<i>Première phrase</i>', 'Deuxième ligne']);
  assert.deepEqual(T.cuesAt(cues, 3.2).flatMap((c) => c.lines), ['<i>Première phrase</i>', 'Deuxième ligne', 'Deuxième phrase']);
  assert.deepEqual(T.cuesAt(cues, 4.0).flatMap((c) => c.lines), ['Deuxième phrase']);
  assert.deepEqual(T.cuesAt(cues, 5.5), []);
});

test('normalizeVttUrl resets non-zero Jellyfin startPositionTicks to 0 so resumed streams stay in sync', () => {
  assert.equal(
    PB.normalizeVttUrl('/Videos/abc/def/Subtitles/3/7500000000/Stream.vtt?api_key=k'),
    '/Videos/abc/def/Subtitles/3/0/Stream.vtt?api_key=k',
  );
  assert.equal(
    PB.normalizeVttUrl('/Videos/abc/def/Subtitles/3/0/Stream.vtt'),
    '/Videos/abc/def/Subtitles/3/0/Stream.vtt',
  );
});

// What the TV (or an amplifier) accepts untouched over HDMI, reported by the app as `passthrough`
// (DeviceCapabilities.java). ExoPlayer sends these formats as they are, even without a decoder in the box.
const noDecoder = { tv: true, hevc: true, vp9: true, av1: true, ac3: false, eac3: false, hdr: true, maxAudioChannels: 2 };

test('nativeProfile sends Dolby Digital / Digital+ (Atmos) untouched when the TV accepts them over HDMI, even with no decoder in the box', () => {
  const caps = { ...noDecoder, passthrough: { ac3: true, eac3: true, eac3joc: true, truehd: false, dts: false, dtshd: false, channels: 6 } };
  const p = PB.nativeProfile(120_000_000, 0, { caps });
  const audio = p.DirectPlayProfiles[0].AudioCodec.split(',');
  assert.ok(audio.includes('ac3') && audio.includes('eac3'));
  assert.ok(!audio.includes('truehd') && !audio.includes('dts'), 'what the TV refuses is still converted');
  // A TrueHD or DTS track the TV refuses becomes Dolby Digital(+) 5.1, not AAC stereo.
  assert.deepEqual(p.TranscodingProfiles[0].AudioCodec.split(','), ['aac', 'ac3', 'eac3']);
  assert.equal(p.TranscodingProfiles[0].MaxAudioChannels, '6');
});

test('nativeProfile sends lossless TrueHD and DTS-HD untouched to an amplifier that accepts them, up to 7.1', () => {
  const caps = { ...noDecoder, passthrough: { ac3: true, eac3: true, eac3joc: true, truehd: true, dts: true, dtshd: true, channels: 8 } };
  const p = PB.nativeProfile(120_000_000, 0, { caps });
  const audio = p.DirectPlayProfiles[0].AudioCodec.split(',');
  assert.ok(audio.includes('truehd') && audio.includes('dts'));
  assert.equal(p.TranscodingProfiles[0].MaxAudioChannels, '8');
  assert.ok(!p.CodecProfiles.some((c) => c.Codec === 'dts'), 'DTS-HD accepted: no limit on DTS tracks');
});

test('nativeProfile keeps DTS-HD (lossless) for conversion when the TV only accepts plain DTS', () => {
  const caps = { ...noDecoder, passthrough: { ac3: true, eac3: false, eac3joc: false, truehd: false, dts: true, dtshd: false, channels: 6 } };
  const p = PB.nativeProfile(120_000_000, 0, { caps });
  assert.ok(p.DirectPlayProfiles[0].AudioCodec.split(',').includes('dts'));
  const dts = p.CodecProfiles.find((c) => c.Type === 'VideoAudio' && c.Codec === 'dts');
  assert.ok(dts, 'a condition on DTS tracks');
  // Only the plain DTS variants (any DTS-HD or DTS:X profile is converted, the box would send no sound).
  assert.deepEqual(dts.Conditions, [{ Condition: 'EqualsAny', Property: 'AudioProfile', Value: 'DTS|DTS-ES|DTS 96/24', IsRequired: false }]);
});

test('nativeProfile: an older app without `passthrough`, and the « no sound » rescue, behave as before', () => {
  const before = PB.nativeProfile(120_000_000, 0, { caps: noDecoder });
  assert.deepEqual(before.DirectPlayProfiles[0].AudioCodec.split(',').filter((c) => /ac3|eac3|truehd|dts/.test(c)), []);
  assert.equal(before.TranscodingProfiles[0].MaxAudioChannels, '2');
  const caps = { ...noDecoder, passthrough: { ac3: true, eac3: true, eac3joc: true, truehd: true, dts: true, dtshd: true, channels: 8 } };
  const rescued = PB.nativeProfile(120_000_000, 0, { caps, forceAac: true });
  assert.deepEqual(rescued.DirectPlayProfiles[0].AudioCodec.split(',').filter((c) => /ac3|eac3|truehd|dts/.test(c)), []);
  assert.equal(rescued.TranscodingProfiles[0].AudioCodec, 'aac');
  assert.equal(rescued.TranscodingProfiles[0].MaxAudioChannels, '2');
});

test('a film closed or ended in the app\'s corner window leaves the viewer where they browse', () => {
  assert.deepEqual(T.nativeAfter('closed', { mini: false, hasNext: false }), { stay: false, nextMini: false }, 'full player closed: back to the film page');
  assert.deepEqual(T.nativeAfter('closed', { mini: true, hasNext: true }), { stay: true, nextMini: false }, 'closed in the corner: stay on the page');
  assert.deepEqual(T.nativeAfter('ended', { mini: false, hasNext: true }), { stay: true, nextMini: false }, 'next episode, full size');
  assert.deepEqual(T.nativeAfter('ended', { mini: true, hasNext: true }), { stay: true, nextMini: true }, 'next episode goes on in the corner');
  assert.deepEqual(T.nativeAfter('ended', { mini: true, hasNext: false }), { stay: true, nextMini: false });
  assert.deepEqual(T.nativeAfter('ended', { mini: false, hasNext: false }), { stay: false, nextMini: false });
});
