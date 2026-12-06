// Tests of the remote's arrow choice (spatial-nav.js): node --test prototype/tests
import { test } from 'node:test';
import assert from 'node:assert/strict';

globalThis.window = globalThis;
await import('../spatial-nav.js');
const { pick } = globalThis.KinoSpatial;

const box = (left, top, width = 100, height = 50) => ({ left, top, width, height });

test('right goes to the next button on the same row, not one lower down that is nearer', () => {
  const from = box(0, 0);
  const rects = [box(130, 120), box(300, 0)];
  assert.equal(pick(from, rects, 'right'), 1);
});

test('down goes to the row below, preferring what is straight under', () => {
  const from = box(200, 0);
  const rects = [box(0, 100), box(210, 100), box(420, 100), box(200, 400)];
  assert.equal(pick(from, rects, 'down'), 1);
});

test('up and left look the other way', () => {
  const from = box(300, 300);
  const rects = [box(300, 100), box(100, 300), box(500, 300)];
  assert.equal(pick(from, rects, 'up'), 0);
  assert.equal(pick(from, rects, 'left'), 1);
});

test('nothing in that direction is -1 (focus stays where it is)', () => {
  assert.equal(pick(box(0, 0), [box(0, 200)], 'right'), -1);
  assert.equal(pick(box(0, 0), [box(0, 200)], 'up'), -1);
});

test('a wide element around the focus (the page) is not a target', () => {
  assert.equal(pick(box(100, 100), [box(0, 0, 1000, 800)], 'right'), -1);
});

test("works with the browser's DOMRect, whose sizes live on its prototype", () => {
  class Rect { constructor(l, t, w, h) { this.l = l; this.t = t; this.w = w; this.h = h; }
    get left() { return this.l; } get top() { return this.t; } get width() { return this.w; } get height() { return this.h; } }
  assert.equal(pick(new Rect(0, 0, 400, 48), [new Rect(0, 90, 400, 48)], 'down'), 0);
});

test('down from a wide shelf reaches the button below even off to the side', () => {
  const shelf = box(0, 0, 1200, 300);
  assert.equal(pick(shelf, [box(1000, 340, 120, 40)], 'down'), 0);
});
