// Tests of « Explorer », the catalogue inside Souhaits (prototype/requests-discover.js).
import '../i18n.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';

globalThis.window = globalThis;
globalThis.KinoArt = {
  esc: (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'),
};
globalThis.KinoRequests = { mineFor: () => null, inLibrary: () => null, statusOf: () => ({ label: '' }) };

await import('../requests-discover.js');
const D = globalThis.KinoRequestsDiscover;
const dune = { kind: 'movie', tmdbId: 438631, title: 'Dune', year: 2021, poster: 'https://image.tmdb.org/p.jpg' };

test('the rows are the lists the requests service knows', () => {
  assert.deepEqual(D.ROWS.map((r) => r.list), ['trending']);
});

test('a title outside the library opens its page to be requested', () => {
  const html = D.cardHTML(dune, null, null);
  assert.match(html, /href="#\/decouvrir\/movie\/438631"/);
  assert.match(html, /Film · 2021/);
  assert.doesNotMatch(html, /req-badge/);
});

test('a title already in the library opens the film page, with a badge', () => {
  const html = D.cardHTML(dune, { id: 'abc 1' }, null);
  assert.match(html, /href="#\/film\/abc%201"/);
  assert.match(html, /Dans ta bibliothèque/);
});

test('a title asked for shows where the request stands, a refused one shows nothing', () => {
  assert.match(D.cardHTML(dune, null, { status: 'pending' }, 'En attente'), /req-badge--pending">En attente/);
  assert.doesNotMatch(D.cardHTML(dune, null, { status: 'refused' }, 'Refusée'), /req-badge/);
});

test('a title from TMDb cannot inject markup', () => {
  const html = D.cardHTML({ ...dune, title: '<img src=x onerror=alert(1)>', poster: '' }, null, null);
  assert.doesNotMatch(html, /<img src=x/);
  assert.match(html, /req-poster-blank/);
});

test('an empty row says so, a full one is a list', () => {
  assert.match(D.rowHTML('Films populaires', []), /Rien à montrer/);
  const row = D.rowHTML('Films populaires', [dune, { ...dune, tmdbId: 2 }]);
  assert.equal((row.match(/role="listitem"/g) || []).length, 2);
});

test('the genre buttons show films or series and the one chosen', () => {
  const genres = { movie: [{ id: 16, name: 'Animation' }, { id: 18, name: 'Drame' }], tv: [{ id: 10765, name: 'Science-Fiction & Fantastique' }] };
  const html = D.genreChipsHTML(genres, 'movie', 18);
  assert.match(html, /data-genre-kind="movie" aria-pressed="true"/);
  assert.match(html, /data-genre="18" aria-pressed="true">Drame/);
  assert.match(html, /data-genre="16" aria-pressed="false"/);
  assert.doesNotMatch(html, /Science-Fiction/, 'only the genres of films while films are chosen');
  assert.match(D.genreChipsHTML(genres, 'tv', null), /Science-Fiction &amp; Fantastique/);
});

test('a row asks for more once its end is within a screen', () => {
  assert.equal(D.nearEnd(0, 800, 3000), false);
  assert.equal(D.nearEnd(1400, 800, 3000), true);
  assert.equal(D.nearEnd(0, 1600, 1500), true, 'a wide screen showing the whole first page');
});

test('titles already in a row are not shown twice', () => {
  const seen = new Set();
  assert.equal(D.onlyNew(seen, [dune, { ...dune, kind: 'tv' }]).length, 2, 'a film and a series may share a number');
  assert.deepEqual(D.onlyNew(seen, [dune, { ...dune, tmdbId: 7 }]).map((r) => r.tmdbId), [7]);
});

test('a row shows ‹ only once moved, and › while there is more to see', () => {
  assert.deepEqual(D.navState(0, 800, 3000, false), { prev: false, next: true });
  assert.deepEqual(D.navState(2200, 800, 3000, false), { prev: true, next: false }, 'at the end of the last page');
  assert.deepEqual(D.navState(2200, 800, 3000, true), { prev: true, next: true }, 'at the end, the next page comes');
  assert.deepEqual(D.navState(0, 1200, 1000, false), { prev: false, next: false }, 'a short row needs no button');
});

test('the row buttons are for the mouse, out of the keyboard order', () => {
  const row = D.rowHTML('Films populaires', [dune]);
  assert.match(row, /data-row-step="-1" tabindex="-1" aria-label="Titres précédents"/);
  assert.match(row, /data-row-step="1" tabindex="-1" aria-label="Titres suivants"/);
});

test('a small mouse move is a click, a longer one drags the row', () => {
  assert.equal(D.isDrag(3), false);
  assert.equal(D.isDrag(-3), false);
  assert.equal(D.isDrag(12), true);
  assert.equal(D.isDrag(-12), true);
});

test('a quick drag glides on, a slow one stops where it was let go', () => {
  assert.equal(D.glideDistance(0.1), 0);
  assert.equal(D.glideDistance(2), 640);
  assert.equal(D.glideDistance(-2), -640, 'towards the start');
  assert.equal(D.glideDistance(50), 1600, 'never flies past a few screens');
  assert.equal(D.glideDistance(NaN), 0);
});

test('switching films / series keeps the genre when both have it, else takes the first', () => {
  const genres = { movie: [{ id: 28, name: 'Action' }, { id: 18, name: 'Drame' }], tv: [{ id: 10759, name: 'Action & Adventure' }, { id: 18, name: 'Drame' }] };
  assert.equal(D.sameGenre(genres, 'movie', 18, 'tv'), 18);
  assert.equal(D.sameGenre(genres, 'movie', 28, 'tv'), 10759, 'no « Action » among series: their first genre');
  assert.equal(D.sameGenre({ movie: genres.movie, tv: [] }, 'movie', 18, 'tv'), null);
});

test('anime gets « Tous » and the series genres that fit it', () => {
  const g = D.withAnime({ movie: [{ id: 18, name: 'Drame' }], tv: [{ id: 16, name: 'Animation' }, { id: 18, name: 'Drame' }, { id: 10762, name: 'Kids' }, { id: 10765, name: 'Science-Fiction & Fantastique' }] });
  assert.deepEqual(g.anime.map((x) => x.id), [0, 18, 10765]);
  assert.equal(g.anime[0].name, 'Tous');
  assert.equal(D.sameGenre(g, 'movie', 18, 'anime'), 18, 'Drame films → Drame anime');
  assert.match(D.genreChipsHTML(g, 'anime', 0), /data-genre-kind="anime" aria-pressed="true">Animés/);
});

test('each kind asks the service for its own list', () => {
  assert.deepEqual(D.genreQuery('anime', 0, 'Tous'), { query: { list: 'anime', genre: '' }, title: 'Animés' });
  assert.deepEqual(D.genreQuery('anime', 18, 'Drame'), { query: { list: 'anime', genre: 18 }, title: 'Animés · Drame' });
  assert.deepEqual(D.genreQuery('tv', 18, 'Drame'), { query: { list: 'genre', kind: 'tv', genre: 18 }, title: 'Séries · Drame' });
  assert.equal(D.genreQuery('movie', 18, 'Drame').title, 'Films · Drame');
});

test('a platform tile shows its logo, name and catalogue size, and opens its page', () => {
  const html = D.platformTileHTML({ key: 'disney', name: 'Disney+', logo: 'https://image.tmdb.org/t/p/w154/d.png', count: 2599 });
  assert.match(html, /href="#\/wishlist\/explorer\/disney"/);
  assert.match(html, /<img src="https:\/\/image.tmdb.org\/t\/p\/w154\/d.png"/);
  assert.match(html, /Disney\+/);
  assert.match(html, /2\D?599 films et séries/);
  assert.match(D.platformTileHTML({ key: 'a', name: 'Arte', logo: null, count: 1 }), /1 film ou série/);
  const odd = D.platformTileHTML({ key: 'x y', name: '<b>', logo: null, count: null });
  assert.doesNotMatch(odd, /<b>|films et séries/);
  assert.match(odd, /explorer\/x%20y/);
});

test("a platform page's filters: films or series, the order and the kind's genres, each with the chosen one pressed", () => {
  const genres = { movie: [{ id: 18, name: 'Drame' }, { id: 28, name: 'Action' }], tv: [{ id: 18, name: 'Drame' }] };
  const html = D.platformFiltersHTML({ kind: 'movie', sort: 'newest', genre: '28' }, genres);
  assert.match(html, /data-platform-kind="movie" aria-pressed="true"/);
  assert.match(html, /data-platform-sort="newest" aria-pressed="true">Plus récents/);
  assert.match(html, /data-platform-sort="popular" aria-pressed="false"/);
  assert.match(html, /data-platform-sort="oldest"/);
  assert.match(html, /data-platform-sort="rated"/);
  assert.match(html, /data-platform-genre="28" aria-pressed="true">Action/);
  assert.match(html, /data-platform-genre="" aria-pressed="false">Tous/);
  assert.match(D.platformFiltersHTML({ kind: 'movie', sort: 'popular', genre: '' }, genres), /data-platform-genre="" aria-pressed="true"/);
  assert.doesNotMatch(D.platformFiltersHTML({ kind: 'tv', sort: 'popular', genre: '' }, genres), /Action/);
  assert.doesNotMatch(D.platformFiltersHTML({ kind: 'movie', sort: 'popular', genre: '' }, null), /platform-genre/, 'no genres yet: no genre row');
});

test('switching films ↔ series on a platform keeps a genre both have, else shows all genres', () => {
  const genres = { movie: [{ id: 28, name: 'Action' }, { id: 18, name: 'Drame' }], tv: [{ id: 10759, name: 'Action & Aventure' }, { id: 18, name: 'Drame' }] };
  assert.equal(D.genreFor(genres, 'movie', '18', 'tv'), '18');
  assert.equal(D.genreFor(genres, 'movie', '28', 'tv'), '', 'no « Action » among series: all genres, not the first one');
  assert.equal(D.genreFor(genres, 'movie', '', 'tv'), '');
  assert.equal(D.genreFor(null, 'movie', '18', 'tv'), '');
});
