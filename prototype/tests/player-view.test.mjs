// Tests of player view formatting & markup helpers (prototype/player-view.js).
// node --test prototype/tests/
import '../i18n.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';

globalThis.window = globalThis;
globalThis.KinoArt = {
  esc: (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'),
};

await import('../player-view.js');
const V = globalThis.KinoPlayerView;

test('clock and remaining format seconds cleanly in French style', () => {
  assert.equal(V.clock(0), '0:00');
  assert.equal(V.clock(75), '1:15');
  assert.equal(V.clock(3665), '1:01:05');
  assert.equal(V.remaining(125), '−2:05');
});

test('subtitleName and forcedTrack distinguish forced, SDH and full subtitle tracks', () => {
  const subs = [
    { index: 2, lang: 'fre', label: 'Français · SRT (forcés)' },
    { index: 3, lang: 'fre', label: 'Français · SRT' },
    { index: 4, lang: 'eng', label: 'Anglais · SRT (SME)' },
  ];
  assert.equal(V.subtitleName(subs[0]), 'Français · Forcés');
  assert.equal(V.subtitleName(subs[1]), 'Français');
  assert.equal(V.subtitleName(subs[2]), 'Anglais · Sourds et malentendants');
  assert.equal(V.forcedTrack(subs, 'fra')?.index, 2);
  assert.equal(V.forcedTrack(subs, 'eng'), null);
});

test('chaptersColumn highlights the active chapter for the current playback time', () => {
  const chapters = [
    { name: 'Prologue', startSec: 0 },
    { name: 'Arrivée', startSec: 420 },
    { name: 'Finale', startSec: 3600 },
  ];
  const html = V.chaptersColumn(chapters, 500);
  assert.match(html, /data-kind="chapter" data-index="1"/);
  assert.match(html, /aria-checked="true"\s+data-kind="chapter" data-index="1"/);
  assert.match(html, /aria-checked="false"\s+data-kind="chapter" data-index="0"/);
  assert.match(html, /7:00/);
  assert.match(html, /1:00:00/);
});

test('panelColumns includes live position and offset controls when a text subtitle is active', () => {
  const html = V.panelColumns({
    audio: [{ index: 1, lang: 'fre', label: 'Français · AAC · 5.1' }],
    subtitles: [{ index: 3, lang: 'fre', label: 'Français · SRT', needsBurnIn: false }],
    audioIndex: 1,
    subtitleIndex: 3,
    audioLang: 'fre',
    hasTextSub: true,
    subOffset: -0.5,
    subPos: 'raised',
  });
  assert.match(html, /data-kind="sub-pos" data-index="raised"/);
  assert.match(html, /aria-checked="true" data-kind="sub-pos" data-index="raised"/);
  assert.match(html, /−0,5 s/);
});

test('the small window (picture-in-picture) is offered where the browser has it', () => {
  const video = (more = {}) => ({ disablePictureInPicture: false, ...more });
  assert.equal(V.pipSupport({ pictureInPictureEnabled: true }, video()), 'standard', 'Chrome, Android');
  assert.equal(V.pipSupport({ pictureInPictureEnabled: true }, video({ disablePictureInPicture: true })), '');
  assert.equal(V.pipSupport({}, video({ webkitSupportsPresentationMode: (m) => m === 'picture-in-picture' })), 'webkit', 'Safari on iPhone');
  assert.equal(V.pipSupport({}, video()), '', 'Firefox: no button');
  assert.equal(V.pipSupport({ pictureInPictureEnabled: true }, null), '');
});

test('the player has a hidden « Réduire » button until the browser says it can', () => {
  const html = V.template({ id: 'f1', title: 'Heat', year: 1995 }, { name: 'Michael Mann' });
  assert.match(html, /data-player="pip"[^>]*hidden/);
});
