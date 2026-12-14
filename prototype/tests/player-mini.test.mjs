// Tests of the mini bar shown while a film plays on the TV (player-mini.js): node --test prototype/tests
import '../i18n.js';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// ---------- A fake page: just what player-mini.js touches ----------

function fakeEl() {
  const listeners = {};
  return {
    attrs: {}, style: {}, innerHTML: '', textContent: '', className: '', removed: false, focused: false,
    setAttribute(name, value) { this.attrs[name] = String(value); },
    addEventListener(type, fn) { listeners[type] = fn; },
    fire(type, e) { listeners[type]?.(e); },
    contains: () => false,
    focus() { this.focused = true; },
    remove() { this.removed = true; },
  };
}

let page;
function setupPage() {
  const parts = { '[data-mini="toggle"]': fakeEl(), '[data-el="time"]': fakeEl(), '[data-el="progress"]': fakeEl() };
  const bar = { ...fakeEl(), querySelector: (sel) => parts[sel] };
  const classes = new Set();
  page = { bar, parts, classes, appended: [] };
  globalThis.window = { KinoI18n: globalThis.KinoI18n };
  globalThis.document = {
    createElement: () => bar,
    body: { appendChild: (el) => page.appended.push(el) },
    documentElement: { classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c) } },
    activeElement: null,
    getElementById: () => null,
  };
  new Function(readFileSync(new URL('../player-mini.js', import.meta.url), 'utf8'))();
  return window.KinoPlayerMini;
}

/** The TV, as player-cast.js's RemoteVideo shows it: an EventTarget with a position and a state. */
class FakeTv extends EventTarget {
  constructor() { super(); this.currentTime = 0; this.duration = NaN; this.paused = true; }
  play() { this.paused = false; this.dispatchEvent(new Event('playing')); }
  pause() { this.paused = true; this.dispatchEvent(new Event('pause')); }
}

const click = (action) => page.bar.fire('click', { target: { closest: () => ({ dataset: { mini: action } }) } });

let Mini;
let tv;
let calls;
let bar;
beforeEach(() => {
  Mini = setupPage();
  tv = new FakeTv();
  calls = [];
  bar = Mini.show({ video: tv, title: 'Le Mépris', device: 'Salon', onOpen: () => calls.push('open'), onStop: () => calls.push('stop') });
});

test('clock writes minutes, and hours only when needed', () => {
  assert.equal(Mini.clock(0), '0:00');
  assert.equal(Mini.clock(245), '4:05');
  assert.equal(Mini.clock(3729), '1:02:09');
  assert.equal(Mini.clock(NaN), '0:00');
});

test('the bar goes in the page, named after the TV', () => {
  assert.deepEqual(page.appended, [page.bar]);
  assert.ok(page.classes.has('mini-cast-open'));
  assert.equal(page.bar.attrs['aria-label'], 'Lecture sur Salon');
  assert.match(page.bar.innerHTML, /Le Mépris/);
});

test('the time and progress follow the TV', () => {
  assert.equal(page.parts['[data-el="time"]'].textContent, '0:00');
  tv.duration = 600;
  tv.currentTime = 150;
  tv.dispatchEvent(new Event('timeupdate'));
  assert.equal(page.parts['[data-el="time"]'].textContent, '2:30 / 10:00');
  assert.equal(page.parts['[data-el="progress"]'].style.width, '25%');
});

test('the middle button pauses and resumes the TV, and says what it will do', () => {
  const toggle = page.parts['[data-mini="toggle"]'];
  assert.equal(toggle.attrs['aria-label'], 'Reprendre sur la télé');
  click('toggle');
  assert.equal(tv.paused, false);
  assert.equal(toggle.attrs['aria-label'], 'Mettre en pause sur la télé');
  click('toggle');
  assert.equal(tv.paused, true);
});

test('open and stop go back to the player', () => {
  click('open');
  click('stop');
  assert.deepEqual(calls, ['open', 'stop']);
});

test('removing the bar stops listening to the TV', () => {
  bar.remove();
  assert.ok(page.bar.removed);
  assert.ok(!page.classes.has('mini-cast-open'));
  tv.duration = 600;
  tv.currentTime = 300;
  tv.dispatchEvent(new Event('timeupdate'));
  assert.equal(page.parts['[data-el="time"]'].textContent, '0:00');
});
