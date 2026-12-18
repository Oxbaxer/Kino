// Tests of the judgement behind Administration › État du serveur (admin/health-checks.js).
// node --test prototype/tests
import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../i18n.js';
import '../admin/health-checks.js';

const H = globalThis.KinoHealthChecks;
const GB = 1e9;

test('the server: fine, waiting for a restart, or silent', () => {
  assert.equal(H.server({ ProductName: 'Jellyfin Server', Version: '10.11.0' }).state, 'ok');
  assert.equal(H.server({ HasPendingRestart: true }).state, 'warn');
  assert.equal(H.server({ HasUpdateAvailable: true }).state, 'warn');
  assert.equal(H.server(null).state, 'bad');
});

test('libraries: none is a problem, one without a folder is a warning', () => {
  assert.equal(H.libraries([]).state, 'bad');
  assert.equal(H.libraries([{ Name: 'Films', Locations: [] }]).state, 'warn');
  assert.match(H.libraries([{ Name: 'Films', Locations: [] }]).text, /Films/);
  assert.equal(H.libraries([{ Name: 'Films', Locations: ['/media/Film'] }]).state, 'ok');
  assert.equal(H.libraries(null).state, 'unknown');
});

test('disk space: the fullest library folder counts, and the server data too', () => {
  const out = H.storage({
    Libraries: [
      { Name: 'Films', Folders: [{ Path: '/media/Film', FreeSpace: 800 * GB }] },
      { Name: 'Séries', Folders: [{ Path: '/media/serie', FreeSpace: 30 * GB }] },
    ],
    ProgramDataFolder: { FreeSpace: 1 * GB },
  });
  assert.equal(out[0].state, 'warn');
  assert.match(out[0].text, /Séries/);
  assert.equal(out[1].state, 'bad');
  assert.deepEqual(H.storage(null), []);
  assert.equal(H.storage({ Libraries: [{ Name: 'Films', Folders: [{ FreeSpace: 5 * GB }] }] })[0].state, 'bad');
});

test('tasks that failed last time are named', () => {
  const c = H.tasks([{ Name: 'Scan', LastExecutionResult: { Status: 'Failed' } }, { Name: 'Images', LastExecutionResult: { Status: 'Completed' } }]);
  assert.equal(c.state, 'warn');
  assert.match(c.text, /Scan/);
  assert.equal(H.tasks([]).state, 'ok');
});

test('https or this very machine is a secure address', () => {
  assert.equal(H.secure({ protocol: 'https:', hostname: 'kino.example.org' }).state, 'ok');
  assert.equal(H.secure({ protocol: 'http:', hostname: 'localhost' }).state, 'ok');
  assert.equal(H.secure({ protocol: 'http:', hostname: '192.168.1.20' }).state, 'warn');
});

test('only the keys that switched-on features need are asked for', () => {
  const none = { keys: [{ id: 'omdb', source: null }, { id: 'tmdb', source: null }, { id: 'kino', source: null }, { id: 'mdblist', source: null }] };
  assert.deepEqual(H.keys(none, { ratingsOn: false, requestsInstalled: false }).map((c) => c.state), ['ok']);
  assert.deepEqual(H.keys(none, { ratingsOn: true, requestsInstalled: false }).map((c) => c.id), ['key-omdb', 'key-kino']);
  assert.deepEqual(H.keys(none, { ratingsOn: false, requestsInstalled: true }).map((c) => c.id), ['key-tmdb', 'key-kino']);
  assert.equal(H.keys(null, { ratingsOn: true, requestsInstalled: false })[0].state, 'warn');
  assert.equal(H.keys(none, { ratingsOn: true, requestsInstalled: false })[0].action.href, '#/admin/keys');
});

test('ratings follow the collector and the features page', () => {
  assert.equal(H.ratings(null, { ratingsOn: false }).state, 'off');
  assert.equal(H.ratings({ status: 'quota' }, { ratingsOn: true }).state, 'ok');
  assert.equal(H.ratings({ status: 'bad-key', message: 'OMDb a refusé ta clé' }, { ratingsOn: true }).text, 'OMDb a refusé ta clé');
});

test('downloads: off when not installed, then space, Radarr, Sonarr and the VPN', () => {
  assert.equal(H.downloads(null, null)[0].state, 'off');
  const out = H.downloads({ tmdb: true }, {
    freeGb: 20, minFreeGb: 50,
    apps: { radarr: [], sonarr: [{ source: 'DownloadClientCheck', type: 'error', message: 'Unable to communicate' }, { source: 'UpdateCheck', type: 'notice', message: 'New update' }] },
    vpn: 'disconnected',
  });
  const by = Object.fromEntries(out.map((c) => [c.id, c]));
  assert.equal(by['downloads-space'].state, 'warn');
  assert.equal(by.radarr.state, 'ok');
  assert.equal(by.sonarr.state, 'bad');
  assert.match(by.sonarr.text, /qBittorrent/);
  assert.equal(by.vpn.state, 'bad');
  const silent = H.downloads({ tmdb: true }, { freeGb: null, apps: { radarr: null, sonarr: [] }, vpn: null });
  assert.equal(silent.find((c) => c.id === 'radarr').state, 'bad');
  assert.equal(silent.find((c) => c.id === 'vpn').state, 'unknown');
  assert.equal(silent.some((c) => c.id === 'downloads-space'), false);
});

test('an unknown Radarr problem keeps its own words', () => {
  const out = H.downloads({}, { apps: { radarr: [], sonarr: [{ source: 'Other', type: 'warning', message: 'Something odd' }] }, vpn: 'connected' });
  const sonarr = out.find((c) => c.id === 'sonarr');
  assert.equal(sonarr.state, 'warn');
  assert.match(sonarr.text, /Something odd/);
});

test('Kino’s own version: up to date, behind, or not checked', () => {
  assert.equal(H.update({ kind: 'current', installed: '2026.12.06' }).state, 'ok');
  const behind = H.update({ kind: 'behind', latest: '2026.12.20' });
  assert.equal(behind.state, 'warn');
  assert.equal(behind.action.href, '#/admin/update');
  assert.equal(H.update(null).state, 'unknown');
});

test('the dot only lights for points not seen yet, red when one is a problem', () => {
  const list = [{ id: 'secure', state: 'warn' }, { id: 'server', state: 'ok' }, { id: 'radarr', state: 'bad' }, { id: 'remote', state: 'unknown' }];
  assert.deepEqual(H.seenKeys(list), ['secure:warn', 'radarr:bad']);
  assert.deepEqual(H.alertOf(list, []), { level: 'bad', count: 2 });
  assert.deepEqual(H.alertOf(list, ['radarr:bad']), { level: 'warn', count: 1 });
  assert.deepEqual(H.alertOf(list, H.seenKeys(list)), { level: null, count: 0 });
  // A warning that became a problem lights the dot again.
  assert.deepEqual(H.alertOf([{ id: 'secure', state: 'bad' }], ['secure:warn']), { level: 'bad', count: 1 });
});

test('remote access and the summary line', () => {
  assert.equal(H.remote({ remote: { set: false, name: '' } }, null).state, 'off');
  assert.equal(H.remote({ remote: { set: true, name: 'monkino' } }, true).state, 'ok');
  assert.equal(H.remote({ remote: { set: true, name: 'monkino' } }, false).state, 'unknown');
  assert.equal(H.summary([{ state: 'ok' }, { state: 'off' }]).text, 'Tout va bien.');
  assert.equal(H.summary([{ state: 'warn' }, { state: 'ok' }]).state, 'warn');
  assert.match(H.summary([{ state: 'bad' }, { state: 'warn' }, { state: 'warn' }]).text, /1 problème à régler, et 2 points/);
});

test('backups: none or a month old is worth a look, a recent one is fine', () => {
  const now = Date.parse('2026-12-06T12:00:00Z');
  const none = H.backup([], now);
  assert.equal(none.state, 'warn');
  assert.equal(none.action.href, '#/admin/backup');
  assert.equal(H.backup([{ DateCreated: '2026-12-01T10:00:00Z' }], now).state, 'ok');
  const old = H.backup([{ DateCreated: '2026-10-01T10:00:00Z' }, { DateCreated: 'n/a' }], now);
  assert.equal(old.state, 'warn');
  assert.match(old.text, /il y a 66 jours/);
  // The newest counts, whatever the order.
  assert.equal(H.backup([{ DateCreated: '2026-10-01T10:00:00Z' }, { DateCreated: '2026-12-05T10:00:00Z' }], now).state, 'ok');
  assert.equal(H.backup(null, now).state, 'unknown');
});

test('a failed automatic backup is worth a look, a working one is mentioned', () => {
  const now = Date.parse('2026-12-06T12:00:00Z');
  const recent = [{ DateCreated: '2026-12-05T03:00:00Z' }];
  const failing = H.backup(recent, now, { lastError: 'Le serveur Kino ne répondait pas.', settings: { enabled: true } });
  assert.equal(failing.state, 'warn');
  assert.match(failing.text, /automatique a échoué : Le serveur Kino ne répondait pas/);
  assert.match(H.backup(recent, now, { lastError: null, settings: { enabled: true } }).text, /puis automatiquement/);
  assert.equal(H.backup(recent, now, null).state, 'ok');
});

test('the playback files: none, a few, too many, or no cleanup service', () => {
  const none = H.temporary({ bytes: 0, files: 0, streams: 0, idleMinutes: 120, lastSweep: null });
  assert.equal(none.state, 'ok');
  assert.match(none.text, /Aucun fichier/);
  const few = H.temporary({ bytes: 160e6, files: 9, streams: 2, idleMinutes: 120, lastSweep: { at: '2026-12-06T10:00:00Z', bytes: 7.9e9, streams: 3 } });
  assert.equal(few.state, 'ok');
  assert.match(few.text, /^160 Mo pour 2 lectures en cours ou récentes, effacés au plus tard 2 h après\. Dernier ménage : 7,9 Go libérés le 6 décembre 2026\.$/);
  const many = H.temporary({ bytes: 24.5 * GB, files: 900, streams: 1, idleMinutes: 120, lastSweep: null });
  assert.equal(many.state, 'warn');
  assert.match(many.text, /^24,5 Go pour 1 lecture en cours ou récente : c’est beaucoup/);
  assert.equal(H.temporary(null).state, 'unknown');
  assert.equal(H.temporary(null).action.href, '#/admin/update');
});

test('an open Radarr points to the update, other problems keep their sentence only', () => {
  const details = { freeGb: 600, minFreeGb: 50, vpn: 'connected', apps: {
    radarr: [{ source: 'AllowedHostsCheck', type: 'warning', message: 'Allowed Hosts is not configured' }],
    sonarr: [{ source: 'IndexerRssCheck', type: 'warning', message: 'x' }],
  } };
  const [, radarr, sonarr] = H.downloads({ tmdb: true }, details);
  assert.equal(radarr.state, 'warn');
  assert.match(radarr.text, /^Répond à n’importe quelle adresse/);
  assert.deepEqual(radarr.action, { label: 'Voir la mise à jour', href: '#/admin/update' });
  assert.equal(sonarr.action, undefined);
});
