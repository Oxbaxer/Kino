// Tests of the offline downloads logic (downloads.js): node --test prototype/tests
import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../i18n.js';
import '../downloads.js';

const { QUALITIES, estimateBytes, formatSize, streamParams, cleanRecord, snapshot, offlineLibrary } = globalThis.KinoDownloads;

function record(filmId, more = {}) {
  return cleanRecord({ filmId, film: { id: filmId, title: `Film ${filmId}`, dir: 'd1', runtime: 100 }, status: 'done', addedAt: '2026-12-06T10:00:00Z', ...more });
}

test('the three qualities go from light to heavy', () => {
  assert.deepEqual(Object.keys(QUALITIES), ['eco', 'good', 'high']);
  const twoHours = (q) => estimateBytes(q, 120);
  assert.ok(twoHours('eco') < twoHours('good') && twoHours('good') < twoHours('high'));
  // A 2-hour film in « Bonne » is about 3.7 GB.
  assert.ok(twoHours('good') > 3.4e9 && twoHours('good') < 4e9, String(twoHours('good')));
  assert.equal(estimateBytes('nope', 60), estimateBytes('good', 60));
});

test('sizes are written the French way', () => {
  assert.equal(formatSize(1_840_000_000), '1,8 Go');
  assert.equal(formatSize(12_000_000_000), '12 Go');
  assert.equal(formatSize(450_000_000), '450 Mo');
  assert.equal(formatSize(10), '1 Mo');
});

test('the conversion asks for H.264 + AAC stereo at the quality, with one audio track', () => {
  const p = streamParams({ quality: 'eco', mediaSourceId: 'm1', audioIndex: 2, deviceId: 'dev', playSessionId: 's1' });
  assert.equal(p.videoCodec, 'h264');
  assert.equal(p.audioCodec, 'aac');
  assert.equal(p.maxAudioChannels, '2');
  assert.equal(p.videoBitRate, '1500000');
  assert.equal(p.maxWidth, '1280');
  assert.equal(p.audioStreamIndex, '2');
  assert.equal(p.static, 'false');
  assert.equal(p.subtitleMethod, undefined);
});

test('an image subtitle is burned in by the server', () => {
  const p = streamParams({ quality: 'good', mediaSourceId: 'm1', audioIndex: 1, burnIndex: 4, deviceId: 'dev', playSessionId: 's1' });
  assert.equal(p.subtitleStreamIndex, '4');
  assert.equal(p.subtitleMethod, 'Encode');
});

test('cleanRecord refuses broken records and repairs odd fields', () => {
  assert.equal(cleanRecord(null), null);
  assert.equal(cleanRecord({ filmId: '../x', film: {} }), null);
  assert.equal(cleanRecord({ filmId: 'f1' }), null);
  const r = cleanRecord({ filmId: 'f1', film: { id: 'f1' }, status: 'weird', quality: 'ultra', bytes: -4, position: 'x',
    subtitles: [{ index: 3, label: 'Français', file: 'f1.s3.vtt' }, { index: 4, file: '../evil' }, 'junk'] });
  assert.equal(r.status, 'failed');
  assert.equal(r.quality, 'good');
  assert.equal(r.bytes, 0);
  assert.equal(r.position, 0);
  assert.deepEqual(r.subtitles.map((t) => t.index), [3]);
});

test('the film snapshot keeps the page fields but not the cast photos', () => {
  const s = snapshot({ id: 'f1', title: 'Le Fil', people: [{ name: 'A', type: 'Actor', image: 'http://x' }, { name: 'B', type: 'Director' }] });
  assert.equal(s.title, 'Le Fil');
  assert.equal(s.owned, true);
  assert.deepEqual(s.people.map((p) => p.name), ['B']);
});

test('the offline library holds the finished downloads only, with their directors and resume points', () => {
  const lib = offlineLibrary([
    record('f1', { director: { id: 'd1', name: 'Ingrid Solberg' }, position: 600 }),
    record('f2', { status: 'downloading' }),
    record('f3'),
  ], { f1: 'blob:poster-1' });
  assert.deepEqual(lib.films.map((f) => f.id), ['f1', 'f3']);
  const f1 = lib.films[0];
  assert.equal(f1.poster, 'blob:poster-1');
  assert.equal(f1.positionTicks, 6_000_000_000);
  assert.equal(f1.progress, 10);
  assert.equal(lib.films[1].dir, '_unknown');
  assert.deepEqual(lib.directors.map((d) => d.id).sort(), ['_unknown', 'd1']);
});

// ---------- Series ----------

const { episodeMeta, grouped, wantedTracks, matchTracks } = globalThis.KinoDownloads;

function episode(id, season, number, more = {}) {
  return record(id, { series: episodeMeta({ id: 'show1', title: 'La Série' }, { season, number, name: `Épisode ${number}` }, `S${season} É${number}`), ...more });
}

test('an episode keeps its series, checked when read back', () => {
  const r = episode('e1', 2, 5);
  assert.deepEqual(r.series, { id: 'show1', title: 'La Série', season: 2, number: 5, label: 'S2 É5', name: 'Épisode 5' });
  assert.equal(record('f1').series, null);
  assert.equal(record('f2', { series: { id: '../bad', title: 'x' } }).series, null);
});

test('episodes stay out of the offline library: the downloads page lists them', () => {
  const lib = offlineLibrary([record('f1'), episode('e1', 1, 1)]);
  assert.deepEqual(lib.films.map((f) => f.id), ['f1']);
});

test('the page groups episodes under their series, in watching order, bonus last', () => {
  const groups = grouped([
    episode('e3', 1, 2, { addedAt: '2026-12-06T10:00:03Z' }),
    record('f1', { addedAt: '2026-12-06T10:00:02Z' }),
    episode('e0', 0, 1, { addedAt: '2026-12-06T10:00:04Z' }),
    episode('e1', 1, 1, { addedAt: '2026-12-06T10:00:01Z' }),
  ]);
  assert.deepEqual(groups.map((g) => g.type), ['series', 'film']);
  assert.deepEqual(groups[0].records.map((r) => r.filmId), ['e1', 'e3', 'e0']);
});

test('a season keeps the language chosen for its first episode', () => {
  const first = {
    audioTracks: [{ index: 1, lang: 'eng', isDefault: true }, { index: 2, lang: 'fre' }],
    subtitleTracks: [{ index: 3, lang: 'fre' }, { index: 4, lang: 'fre', needsBurnIn: true }],
  };
  const wanted = wantedTracks(first, 2, 4);
  assert.deepEqual(wanted, { audioLang: 'fre', subLang: 'fre', subImage: true });
  const other = {
    audioTracks: [{ index: 0, lang: 'fre' }, { index: 5, lang: 'eng', isDefault: true }],
    subtitleTracks: [{ index: 6, lang: 'fre' }, { index: 7, lang: 'fre', needsBurnIn: true }],
  };
  assert.deepEqual(matchTracks(other, wanted), { audioIndex: 0, subtitleIndex: 7 });
  // Missing language: the default audio, and no subtitles rather than another language's.
  const bare = { audioTracks: [{ index: 1, lang: 'jpn' }, { index: 2, lang: 'eng', isDefault: true }], subtitleTracks: [{ index: 3, lang: 'eng' }] };
  assert.deepEqual(matchTracks(bare, wanted), { audioIndex: 2, subtitleIndex: -1 });
  // « Aucun » sous-titre stays none.
  assert.deepEqual(matchTracks(other, wantedTracks(first, 1, -1)), { audioIndex: 5, subtitleIndex: -1 });
});
