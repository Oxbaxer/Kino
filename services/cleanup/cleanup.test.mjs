// Tests of the conversions cleanup's choice (lib.mjs): a conversion goes only when all its files are old.
// node --test services/
import { test } from "node:test";
import assert from "node:assert/strict";
import { folderView, sizeFR, staleFiles } from "./lib.mjs";

const H = 3_600_000;
const now = 100 * H;
const id1 = "ba793b17266c2eb59ca606652b744aa1";
const id2 = "4f79070c64ceaf68de9bf1e5379c697a";

test("a conversion is removed whole once none of its files changed for 2 hours", () => {
  const files = [
    { name: `${id1}.m3u8`, mtimeMs: now - 20 * H, size: 1 },
    { name: `${id1}0.mp4`, mtimeMs: now - 20 * H, size: 1000 },
    { name: `${id1}3378.mp4`, mtimeMs: now - 19 * H, size: 2000 },
  ];
  assert.deepEqual(staleFiles(files, now, 2 * H), { names: files.map((f) => f.name), bytes: 3001, streams: 1 });
});

test("a conversion still being written stays, even its oldest pieces", () => {
  const files = [
    { name: `${id1}0.mp4`, mtimeMs: now - 3 * H, size: 10 },
    { name: `${id1}900.mp4`, mtimeMs: now - 5 * 60_000, size: 10 },
    { name: `${id2}.m3u8`, mtimeMs: now - 2.5 * H, size: 5 },
  ];
  assert.deepEqual(staleFiles(files, now, 2 * H), { names: [`${id2}.m3u8`], bytes: 5, streams: 1 });
});

test("other files are judged on their own, nothing when the folder is empty", () => {
  assert.deepEqual(staleFiles([{ name: "odd.txt", mtimeMs: now - 3 * H, size: 1 }, { name: "new.txt", mtimeMs: now, size: 1 }], now, 2 * H).names, ["odd.txt"]);
  assert.deepEqual(staleFiles([], now, 2 * H), { names: [], bytes: 0, streams: 0 });
});

test("staleFiles handles a very large conversion without overflowing the call stack", () => {
  const many = Array.from({ length: 150_000 }, (_, i) => ({ name: `${id1}${i}.mp4`, mtimeMs: now - 3 * H, size: 1 }));
  const out = staleFiles(many, now, 2 * H);
  assert.equal(out.streams, 1);
  assert.equal(out.names.length, 150_000);
  assert.equal(out.bytes, 150_000);
});

test("sizes are said the French way", () => {
  assert.equal(sizeFR(7.43e9), "7,4 Go");
  assert.equal(sizeFR(120e6), "120 Mo");
});

test("the folder's view counts the bytes, the files and the conversions", () => {
  const files = [
    { name: `${id1}.m3u8`, mtimeMs: now, size: 1 },
    { name: `${id1}0.mp4`, mtimeMs: now, size: 1000 },
    { name: `${id2}0.mp4`, mtimeMs: now, size: 500 },
  ];
  const last = { at: Date.UTC(2026, 11, 6, 10), bytes: 7e9, streams: 2 };
  assert.deepEqual(folderView(files, 2 * H, last), {
    bytes: 1501, files: 3, streams: 2, idleMinutes: 120,
    lastSweep: { at: "2026-12-06T10:00:00.000Z", bytes: 7e9, streams: 2 },
  });
  assert.deepEqual(folderView([], 2 * H, null), { bytes: 0, files: 0, streams: 0, idleMinutes: 120, lastSweep: null });
});
