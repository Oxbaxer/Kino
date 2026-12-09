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
