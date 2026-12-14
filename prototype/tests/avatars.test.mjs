// Tests of Kino's avatar gallery and binary image metadata stripping (avatars.js).
// node --test prototype/tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';

const store = new Map();
globalThis.window = globalThis;
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => { store.set(k, String(v)); },
  removeItem: (k) => { store.delete(k); },
};
globalThis.KinoArt = { esc: (s) => String(s) };
await import('../i18n.js');
await import('../avatars.js');

const A = globalThis.KinoAvatars;

/** Builds a minimal PNG chunk: 4-byte length + 4-byte type + data + 4-byte dummy CRC. */
function pngChunk(type, data) {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : new Uint8Array(data);
  const out = new Uint8Array(12 + bytes.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, bytes.length, false);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(bytes, 8);
  return out;
}

function concat(...arrays) {
  const total = arrays.reduce((s, a) => s + a.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const a of arrays) { out.set(a, offset); offset += a.length; }
  return out;
}

test('PRESETS provides 12 distinct cinephile SVG avatars with French labels', () => {
  assert.equal(A.PRESETS.length, 12);
  const ids = new Set(A.PRESETS.map((p) => p.id));
  assert.equal(ids.size, 12);
  for (const p of A.PRESETS) {
    assert.ok(p.label.length > 0);
    assert.match(p.svg, /width="256"\s+height="256"/, `preset ${p.id} must declare square intrinsic size`);
    assert.match(A.presetUrl(p.id), /^data:image\/svg\+xml;utf8,/);
  }
});

test('stripImageMetadata removes EXIF, XMP, ICC and COM segments from a JPEG while keeping image data', () => {
  const soi = new Uint8Array([0xFF, 0xD8]);
  // APP0 (JFIF): length 6 (2 + 4 bytes)
  const app0 = new Uint8Array([0xFF, 0xE0, 0x00, 0x06, 0x4A, 0x46, 0x49, 0x46]);
  // APP1 (EXIF with GPS secret): length 2 + 11 = 13
  const exifPayload = new TextEncoder().encode('ExifGPS1234');
  const app1 = concat(new Uint8Array([0xFF, 0xE1, 0x00, exifPayload.length + 2]), exifPayload);
  // COM comment
  const comPayload = new TextEncoder().encode('SecretCamera');
  const com = concat(new Uint8Array([0xFF, 0xFE, 0x00, comPayload.length + 2]), comPayload);
  // SOF0 minimal
  const sof0 = new Uint8Array([0xFF, 0xC0, 0x00, 0x04, 0x08, 0x01]);
  // SOS + entropy-coded scan + EOI
  const sos = new Uint8Array([0xFF, 0xDA, 0x00, 0x04, 0x01, 0x00, 0x11, 0x22, 0x33, 0xFF, 0xD9]);

  const dirty = concat(soi, app0, app1, com, sof0, sos);
  const clean = A.stripImageMetadata(dirty);
  const text = new TextDecoder().decode(clean);

  assert.equal(clean[0], 0xFF);
  assert.equal(clean[1], 0xD8);
  assert.equal(clean[clean.length - 2], 0xFF);
  assert.equal(clean[clean.length - 1], 0xD9);
  assert.ok(!text.includes('ExifGPS1234'), 'EXIF APP1 must be stripped');
  assert.ok(!text.includes('SecretCamera'), 'COM comment must be stripped');
  assert.ok(text.includes('JFIF'), 'APP0 JFIF header is preserved');
});

test('stripImageMetadata removes tEXt, iTXt, eXIf and tIME chunks from a PNG while keeping IHDR, IDAT, IEND', () => {
  const sig = new Uint8Array([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]);
  const ihdr = pngChunk('IHDR', new Uint8Array(13));
  const textChunk = pngChunk('tEXt', 'Author\0PrivateName');
  const exifChunk = pngChunk('eXIf', 'GPS_LAT_48_85');
  const timeChunk = pngChunk('tIME', new Uint8Array(7));
  const idat = pngChunk('IDAT', new Uint8Array([1, 2, 3, 4]));
  const iend = pngChunk('IEND', new Uint8Array(0));

  const dirty = concat(sig, ihdr, textChunk, exifChunk, timeChunk, idat, iend);
  const clean = A.stripImageMetadata(dirty);
  const decoded = new TextDecoder().decode(clean);

  assert.ok(decoded.includes('IHDR'));
  assert.ok(decoded.includes('IDAT'));
  assert.ok(decoded.includes('IEND'));
  assert.ok(!decoded.includes('PrivateName'), 'tEXt metadata must be stripped');
  assert.ok(!decoded.includes('GPS_LAT_48_85'), 'eXIf metadata must be stripped');
  assert.ok(!decoded.includes('tIME'), 'tIME chunk must be stripped');
});

test('local avatar store saves, reads and clears per profile id', () => {
  A.setLocal('u1', { kind: 'preset', presetId: 'reel' });
  assert.equal(A.localUrl('u1'), A.presetUrl('reel'));
  A.setLocal('u1', { kind: 'custom', dataUrl: 'data:image/jpeg;base64,AAAA' });
  assert.equal(A.localUrl('u1'), 'data:image/jpeg;base64,AAAA');
  A.clearLocal('u1');
  assert.equal(A.localUrl('u1'), '');
});

test('computeCropRect centres landscape/portrait photos at zoom 1 and clamps pan offsets within bounds', () => {
  // 800x400 landscape photo at zoom 1 -> centered 400x400 square at x=200, y=0
  const land = A.computeCropRect({ imgW: 800, imgH: 400, zoom: 1, offsetX: 0, offsetY: 0 });
  assert.deepEqual(land, { sx: 200, sy: 0, sw: 400, sh: 400, maxOffsetX: 200, maxOffsetY: 0 });

  // Panning far past the right edge clamps cleanly at sx=0 (never negative / empty border)
  const clamped = A.computeCropRect({ imgW: 800, imgH: 400, zoom: 1, offsetX: 999, offsetY: -999 });
  assert.equal(clamped.sx, 0);
  assert.equal(clamped.sy, 0);

  // Portrait 400x800 zoomed 2x -> 200x200 crop window, maxOffsetX=100, maxOffsetY=300
  const port = A.computeCropRect({ imgW: 400, imgH: 800, zoom: 2, offsetX: -50, offsetY: 100 });
  assert.equal(port.sw, 200);
  assert.equal(port.sh, 200);
  assert.equal(port.sx, 150);
  assert.equal(port.sy, 200);
});
