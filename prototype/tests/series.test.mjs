// Tests of the series logic (series.js): node --test prototype/tests
import '../i18n.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../series.js';

const { hasAllEpisodes, toEpisode, normalize, cleanName, seasonsOf, upNext, nextAfter, prevBefore, randomStart, randomNext, randomPrev, shuffled, label, toPlayable, resumeAtOf, resumeBySeries, withSeen, nextUpBySeries } = globalThis.KinoSeries;

const BASE = 'http://server';
const MINUTE = 600_000_000;

/** A server episode: season, number, and what the viewer did with it. */
function item(season, number, { played = false, position = 0, last = '', folder = '', name = '' } = {}) {
  return {
    Id: `e${season}-${number}`, SeriesId: 's1', SeasonId: `season${season}`, Name: name || `Épisode ${number}`,
    SeasonName: folder || (season ? `Season ${season}` : 'Specials'),
    ParentIndexNumber: season ?? undefined, IndexNumber: number ?? undefined, RunTimeTicks: 42 * MINUTE,
    UserData: { Played: played, PlaybackPositionTicks: position, LastPlayedDate: last || undefined },
    ImageTags: { Primary: 'tag' },
  };
}
const episodes = (items) => items.map((it) => toEpisode(it, BASE));

test('toEpisode keeps what the page and the player need', () => {
  const ep = toEpisode(item(2, 3, { position: 10 * MINUTE, last: '2026-12-01T20:00:00Z' }), BASE);
  assert.equal(ep.id, 'e2-3');
  assert.equal(ep.season, 2);
  assert.equal(ep.number, 3);
  assert.equal(ep.runtime, 42);
  assert.equal(ep.positionTicks, 10 * MINUTE);
  assert.equal(ep.lastPlayed, Date.parse('2026-12-01T20:00:00Z'));
  assert.match(ep.image, /^http:\/\/server\/Items\/e2-3\/Images\/Primary\?tag=tag/);
});

test('a watched episode has no resume point', () => {
  const ep = toEpisode(item(1, 1, { played: true, position: 5 * MINUTE }), BASE);
  assert.equal(ep.positionTicks, 0);
  assert.equal(ep.played, true);
});

test('seasonsOf groups in order, bonus last, with the server names', () => {
  const eps = episodes([item(2, 1), item(0, 1), item(1, 2), item(1, 1)]);
  const seasons = seasonsOf(eps, [{ IndexNumber: 1, Name: 'Season 1' }, { IndexNumber: 2, Name: 'Le retour' }]);
  assert.deepEqual(seasons.map((s) => s.name), ['Saison 1', 'Le retour', 'Bonus']);
  assert.deepEqual(seasons[0].episodes.map((e) => e.number), [1, 2]);
});

test('upNext starts a series never watched at its first episode', () => {
  const next = upNext(episodes([item(1, 2), item(1, 1), item(0, 1)]));
  assert.equal(next.mode, 'start');
  assert.equal(next.episode.id, 'e1-1');
});

test('upNext resumes the episode stopped in the middle', () => {
  const next = upNext(episodes([
    item(1, 1, { played: true, last: '2026-12-01T20:00:00Z' }),
    item(1, 2, { position: 12 * MINUTE, last: '2026-12-02T20:00:00Z' }),
    item(1, 3),
  ]));
  assert.equal(next.mode, 'resume');
  assert.equal(next.episode.id, 'e1-2');
});

test('upNext goes to the episode after the last one watched, across seasons', () => {
  const next = upNext(episodes([
    item(1, 1, { played: true, last: '2026-12-01T20:00:00Z' }),
    item(1, 2, { played: true, last: '2026-12-02T20:00:00Z' }),
    item(2, 1),
  ]));
  assert.equal(next.mode, 'next');
  assert.equal(next.episode.id, 'e2-1');
});

test('upNext follows the last episode watched, not an old resume point', () => {
  const next = upNext(episodes([
    item(1, 1, { position: 3 * MINUTE, last: '2026-11-01T20:00:00Z' }),
    item(1, 2, { played: true, last: '2026-12-02T20:00:00Z' }),
    item(1, 3),
  ]));
  assert.equal(next.mode, 'next');
  assert.equal(next.episode.id, 'e1-3');
});

test('upNext offers the series again once every episode is watched', () => {
  const next = upNext(episodes([
    item(1, 1, { played: true, last: '2026-12-01T20:00:00Z' }),
    item(1, 2, { played: true, last: '2026-12-02T20:00:00Z' }),
  ]));
  assert.equal(next.mode, 'again');
  assert.equal(next.episode.id, 'e1-1');
});

test('upNext is null for a series without episodes', () => {
  assert.equal(upNext([]), null);
});

test('nextAfter crosses seasons and leaves bonus episodes aside', () => {
  const eps = episodes([item(1, 1), item(1, 2), item(2, 1), item(0, 1)]);
  assert.equal(nextAfter(eps, 'e1-2').id, 'e2-1');
  assert.equal(nextAfter(eps, 'e2-1'), null);
  assert.equal(nextAfter(eps, 'e0-1'), null);
});

test('label names an episode briefly', () => {
  const [ep, bonus] = episodes([item(3, 7), item(0, 2)]);
  assert.equal(label(ep), 'S3 É7');
  assert.equal(label(bonus), 'Bonus');
});

test('toPlayable gives the player a title that remembers tracks per series', () => {
  const ep = toEpisode(item(1, 4, { position: 6 * MINUTE }), BASE);
  const playable = toPlayable({ id: 's1', title: 'Ma série', color: '#123456' }, ep);
  assert.equal(playable.id, 'e1-4');
  assert.equal(playable.original, 'Ma série · S1 É4');
  assert.equal(playable.trackKey, 'series:s1');
  assert.equal(playable.positionTicks, 6 * MINUTE);
  assert.equal(playable.progress, 6);
});

test('cleanName turns a file name into a title, and keeps real titles', () => {
  assert.equal(cleanName('Kaamelott.S01E001.Heat'), 'Heat');
  assert.equal(cleanName('Kaamelott.S04E01.Tous_les_Matins_du_Monde_1re_partie'), 'Tous les Matins du Monde 1re partie');
  assert.equal(cleanName('Kaamelott.S05E02.La Roche_et_le_Fer'), 'La Roche et le Fer');
  assert.equal(cleanName('Le Duel'), 'Le Duel');
  assert.equal(cleanName('Show.S01E02'), '');
});

test('an untidy library: own folder names, bonus videos without numbers, a stray season', () => {
  const eps = normalize(episodes([
    item(1, 1, { folder: 'Livre I', name: 'Kaamelott.S01E001.Heat' }),
    item(1, 2, { folder: 'Livre I' }),
    item(undefined, undefined, { folder: 'Livre I', name: 'Bêtisier Livre I' }),
    item(2, 1, { folder: 'Livre II' }),
    item(2, 2, { folder: 'Livre II' }),
    item(20, 8, { folder: 'Livre II', name: 'Entretien, juin 2010' }),
    item(undefined, undefined, { folder: 'Supplements', name: 'Générique' }),
  ]));
  const seasons = seasonsOf(eps, [{ IndexNumber: 1, Name: 'Saison 1' }, { IndexNumber: 20, Name: 'Saison 20' }]);
  assert.deepEqual(seasons.map((x) => x.name), ['Livre I', 'Livre II', 'Bonus']);
  assert.equal(seasons[0].episodes[0].name, 'Heat');
  assert.deepEqual(seasons[2].episodes.map((x) => x.name), ['Bêtisier Livre I', 'Entretien, juin 2010', 'Générique']);
  assert.equal(nextAfter(eps, 'e1-2').id, 'e2-1');
  assert.equal(upNext(eps).episode.id, 'e1-1');
});

test('upNext starts again an episode left just after it began', () => {
  const next = upNext(episodes([
    item(1, 1, { played: true, last: '2026-12-01T20:00:00Z' }),
    item(1, 2, { last: '2026-12-02T20:00:00Z' }),
    item(1, 3),
  ]));
  assert.equal(next.mode, 'next');
  assert.equal(next.episode.id, 'e1-2');
});

test('a video in a bonus folder is a bonus named after its file, whatever the server matched', () => {
  const pilot = toEpisode({
    ...item(1, 1, { folder: 'Livre I', name: 'Heat' }),
    Id: 'pilot', Path: '/media/serie/Kaamelott (2005)/Livre I/Bonus/Pilote_01 - Le Duel.mkv',
  }, BASE);
  const real = toEpisode({ ...item(1, 1, { folder: 'Livre I', name: 'Heat' }), Path: '/media/serie/Kaamelott (2005)/Livre I/Kaamelott.S01E001.Heat.mkv' }, BASE);
  assert.equal(pilot.season, 0);
  assert.equal(pilot.name, 'Pilote 01 - Le Duel');
  assert.equal(real.season, 1);
  assert.equal(real.name, 'Heat');
  assert.equal(toEpisode({ ...item(undefined, undefined), Path: 'C:\Series\Show\Suppléments\Générique.mkv' }, BASE).season, 0);
});

test('resumeAtOf tells where a series stopped, and nothing for an episode not in progress', () => {
  const ep = toEpisode(item(2, 6, { position: 30 * MINUTE, last: '2026-12-01T20:00:00Z' }), BASE);
  const at = resumeAtOf(ep);
  assert.equal(at.episodeId, 'e2-6');
  assert.equal(at.label, 'S2 É6');
  assert.equal(at.positionTicks, 30 * MINUTE);
  assert.equal(at.runtimeTicks, 42 * MINUTE);
  assert.equal(resumeAtOf(toEpisode(item(2, 7), BASE)), null);
  assert.equal(resumeAtOf(toEpisode(item(2, 8, { played: true, position: 5 * MINUTE }), BASE)), null);
  assert.equal(resumeAtOf(ep, 0), null);
});

test('resumeBySeries keeps the last episode left in the middle, one per series', () => {
  const other = { ...item(1, 1, { position: 5 * MINUTE, last: '2026-12-03T20:00:00Z' }), Id: 'x1', SeriesId: 's2' };
  const map = resumeBySeries([
    item(1, 2, { position: 5 * MINUTE, last: '2026-11-01T20:00:00Z' }),
    item(2, 6, { position: 30 * MINUTE, last: '2026-12-02T20:00:00Z' }),
    other,
  ], BASE);
  assert.equal(map.size, 2);
  assert.equal(map.get('s1').episodeId, 'e2-6');
  assert.equal(map.get('s2').episodeId, 'x1');
});

test('toPlayable carries the episode, so the player can update the series', () => {
  const ep = toEpisode(item(1, 4), BASE);
  assert.equal(toPlayable({ id: 's1', title: 'Ma série' }, ep).episode, ep);
});

test('withSeen marks episodes seen or not, as new episodes, and upNext follows', () => {
  const eps = episodes([item(1, 1), item(1, 2, { position: 9 * MINUTE, last: '2026-12-01T20:00:00Z' }), item(1, 3)]);
  const seen = withSeen(eps, ['e1-1', 'e1-2'], true, 1000);
  assert.equal(seen[1].played, true);
  assert.equal(seen[1].positionTicks, 0);
  assert.equal(seen[1].lastPlayed, 1000);
  assert.equal(seen[2], eps[2]);
  assert.equal(eps[1].played, false);
  assert.equal(upNext(seen).episode.id, 'e1-3');
  const unseen = withSeen(seen, ['e1-1', 'e1-2'], false);
  assert.equal(unseen[1].played, false);
  assert.equal(unseen[1].lastPlayed, 0);
  assert.equal(upNext(unseen).mode, 'start');
});

test('nextUpBySeries keeps the server order, one episode per series, never a bonus video', () => {
  const bonus = { ...item(1, 1), Id: 'b1', SeriesId: 's3', Path: '/media/serie/Show/Livre I/Bonus/Pilote.mkv' };
  const map = nextUpBySeries([
    item(2, 7),
    { ...item(1, 3), Id: 'x3', SeriesId: 's2' },
    { ...item(1, 4), Id: 'x4', SeriesId: 's2' },
    bonus,
  ], BASE);
  assert.deepEqual([...map.keys()], ['s1', 's2']);
  const next = map.get('s1');
  assert.equal(next.episodeId, 'e2-7');
  assert.equal(next.label, 'S2 É7');
  assert.equal(next.runtime, 42);
  assert.equal(next.rank, 0);
  assert.match(next.image, /Images\/Primary/);
  assert.equal(map.get('s2').episodeId, 'x3');
  assert.equal(map.get('s2').rank, 1);
});

test('shuffled keeps every episode once, in a new order, and leaves the list as it was', () => {
  const list = ['a', 'b', 'c', 'd', 'e'];
  const values = [0.1, 0.7, 0.3, 0.9];
  let i = 0;
  const out = shuffled(list, () => values[i++ % values.length]);
  assert.deepEqual([...out].sort(), list);
  assert.notDeepEqual(out, list);
  assert.deepEqual(list, ['a', 'b', 'c', 'd', 'e']);
  assert.deepEqual(shuffled([]), []);
});

test('prevBefore goes back across seasons and stops at the first episode', () => {
  const eps = episodes([item(1, 1), item(1, 2), item(2, 1), item(0, 1)]);
  assert.equal(prevBefore(eps, 'e2-1').id, 'e1-2');
  assert.equal(prevBefore(eps, 'e1-1'), null);
  assert.equal(prevBefore(eps, 'e0-1'), null);
});

test('random play never comes back to an episode watched in this session', () => {
  let state = randomStart(['a', 'b', 'c']);
  assert.deepEqual(state.history, ['a']);
  state = randomNext(state);
  assert.equal(state.history[state.at], 'b');
  state = randomPrev(state);                       // back to a
  assert.equal(state.history[state.at], 'a');
  state = randomNext(state);                       // suivant: c, not b again
  assert.equal(state.history[state.at], 'c');
  assert.equal(randomNext(state), null);           // all watched: nothing more
  assert.equal(randomPrev(randomStart(['a'])), null);
});

test('a series of the library links to its request page, to ask for more episodes', () => {
  const { askMoreHref } = globalThis.KinoSeries;
  assert.equal(askMoreHref({ tmdbId: '247784' }), '#/decouvrir/tv/247784');
  assert.equal(askMoreHref({ tmdbId: 'x/../1' }), '', 'only a plain TMDb number makes a link');
  assert.equal(askMoreHref({ tmdbId: '' }), '');
  assert.equal(askMoreHref({}), '');
});

test('random play with a single episode has no next', () => {
  assert.equal(randomNext(randomStart(['a'])), null);
  assert.equal(randomStart([]), null);
});

test('a finished series with every episode TMDb knows needs no « Demander d’autres épisodes »', () => {
  const ep = (season, number) => ({ season, number });
  const pulse = { airing: false, seasons: [{ number: 1, episodes: 10 }] };
  const all = Array.from({ length: 10 }, (_, i) => ep(1, i + 1));
  assert.equal(hasAllEpisodes(pulse, all), true);
  assert.equal(hasAllEpisodes(pulse, all.slice(1)), false, 'one missing');
  assert.equal(hasAllEpisodes({ ...pulse, airing: true }, all), false, 'still running: more may come');
  assert.equal(hasAllEpisodes(pulse, [...all.slice(1), ep(1, 2), ep(0, 1)]), false, 'a duplicate or a special does not count twice');
  const two = { airing: false, seasons: [{ number: 1, episodes: 2 }, { number: 2, episodes: 1 }, { number: 3, episodes: 0 }] };
  assert.equal(hasAllEpisodes(two, [ep(1, 1), ep(1, 2), ep(2, 1)]), true, 'a season TMDb lists without episodes is ignored');
  assert.equal(hasAllEpisodes(two, [ep(1, 1), ep(1, 2)]), false, 'a whole season missing');
  assert.equal(hasAllEpisodes({ airing: false, seasons: [] }, all), false, 'nothing known: keep the link');
  assert.equal(hasAllEpisodes(null, all), false);
});

test('a ticked season is what is asked, even with « Toute la série » still selected', () => {
  assert.deepEqual(globalThis.KinoSeries.seasonsAsked('all', []), 'all');
  assert.deepEqual(globalThis.KinoSeries.seasonsAsked('all', [5, 4]), [4, 5], 'ticking seasons 4 and 5 asks for them only');
  assert.deepEqual(globalThis.KinoSeries.seasonsAsked('some', [4, 4, 5]), [4, 5]);
  assert.equal(globalThis.KinoSeries.seasonsAsked('some', []), null, '« Certaines saisons » with none ticked: nothing to send');
});
