// Tests of the versions of one film (versions.js): « 4K » and « 1080p », « Director's Cut »… filed side by side.
// node --test prototype/tests/
import '../i18n.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const store = new Map();
globalThis.window = globalThis;
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
await import('../versions.js');
const V = globalThis.KinoVersions;

const video = (width, range = 'SDR') => ({ Type: 'Video', Width: width, Height: Math.round(width * 9 / 16), Codec: 'hevc', VideoRangeType: range });
const audio = (codec, profile = '', channels = 6, extra = {}) => ({ Type: 'Audio', Codec: codec, Profile: profile, Channels: channels, ...extra });
const source = (id, name, streams, size = 0) => ({ Id: id, Name: name, Size: size, MediaStreams: streams });

test('editionLabel says the usual edition names in French and keeps the owner\'s own words', () => {
  assert.equal(V.editionLabel("Director's Cut"), 'Version du réalisateur');
  assert.equal(V.editionLabel('directors cut'), 'Version du réalisateur');
  assert.equal(V.editionLabel('Extended Edition'), 'Version longue');
  assert.equal(V.editionLabel('Version longue'), 'Version longue');
  assert.equal(V.editionLabel('Theatrical Cut'), 'Version cinéma');
  assert.equal(V.editionLabel('Unrated'), 'Version intégrale');
  assert.equal(V.editionLabel('IMAX'), 'IMAX');
  assert.equal(V.editionLabel('Version restaurée'), 'Version restaurée');
  assert.equal(V.editionLabel('4K'), '', 'only the picture: the details line says it');
  assert.equal(V.editionLabel('1080p'), '');
  assert.equal(V.editionLabel('Blu-ray Remux 2160p'), '');
  assert.equal(V.editionLabel(''), '');
});

test('toVersions lists each version with a French label and what it holds; one file means no choice', () => {
  const item = {
    Id: 'm1', Name: 'Blade Runner',
    MediaSources: [
      source('a', 'Blade Runner - 4K', [video(3840, 'DOVIWithHDR10'), audio('truehd', 'Dolby TrueHD + Dolby Atmos', 8)], 62.4e9),
      source('b', "Director's Cut", [video(1920), audio('dts', 'DTS-HD MA', 6)], 31e9),
    ],
  };
  assert.deepEqual(V.toVersions(item), [
    { id: 'a', label: '4K', details: '4K · Dolby Vision · Dolby Atmos · 62 Go' },
    { id: 'b', label: 'Version du réalisateur', details: 'HD 1080p · DTS-HD MA 5.1 · 31 Go' },
  ]);
  assert.deepEqual(V.toVersions({ Id: 'm2', Name: 'X', MediaSources: [source('m2', 'X', [video(1920)])] }), []);
  assert.deepEqual(V.toVersions({ Id: 'm3', Name: 'X' }), []);
});

test('toVersions names a version by its picture when its file name says nothing else', () => {
  const item = {
    Id: 'm1', Name: 'Dune',
    MediaSources: [
      source('a', 'Dune', [video(1920), audio('eac3', '', 6)]),
      source('b', '', [video(3840, 'HDR10'), audio('eac3', 'Dolby Digital Plus + Dolby Atmos', 6)]),
      source('c', '720p', [video(1280), audio('aac', 'LC', 2)]),
      source('d', '1080p', [video(1920), audio('aac', 'LC', 2)]),
      source('e', 'Dune (2021) - Extended', [video(1920), audio('aac', 'LC', 2)]),
    ],
  };
  assert.deepEqual(V.toVersions(item).map((v) => [v.label, v.details]), [
    ['HD 1080p (1)', 'HD 1080p · Dolby Digital+ 5.1'],
    ['4K', '4K · HDR10 · Dolby Atmos'],
    ['720p', '720p · AAC stéréo'],
    ['HD 1080p (2)', 'HD 1080p · AAC stéréo'],
    ['Version longue', 'HD 1080p · AAC stéréo'],
  ]);
});

test('the version chosen for a film is remembered on this device, and forgotten when it no longer exists', () => {
  assert.equal(V.chosen('m1'), '');
  V.choose('m1', 'b');
  assert.equal(V.chosen('m1'), 'b');
  assert.equal(V.chosen('other'), '');
  assert.equal(V.current('m1', [{ id: 'a' }, { id: 'b' }]), 'b');
  assert.equal(V.current('m1', [{ id: 'a' }, { id: 'c' }]), 'a', 'gone: the first one, and forgotten');
  assert.equal(V.chosen('m1'), '');
  V.choose('m1', '');
  assert.equal(V.chosen('m1'), '');
});
