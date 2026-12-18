// Tests of the invitations in Administration › Utilisateurs, the parts without a page (admin/users-invites.js).
// node --test prototype/tests
import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../i18n.js';
import '../admin/users-invites.js';

const { linkOf, stateText, invitePresets } = globalThis.KinoAdminInvites;

test('the link uses the public address when remote access is set, else this page’s own address', () => {
  const code = 'A'.repeat(32);
  assert.equal(linkOf(code, 'https://monkino.duckdns.org', { origin: 'http://192.168.1.10:8080', pathname: '/' }),
    `https://monkino.duckdns.org/#/invitation/${code}`);
  assert.equal(linkOf(code, '', { origin: 'http://192.168.1.10:8080', pathname: '/index.html' }),
    `http://192.168.1.10:8080/index.html#/invitation/${code}`);
});

test('each invitation says plainly where it stands', () => {
  const tz = 'Europe/Paris';
  assert.deepEqual(stateText({ state: 'open', expiresAt: '2026-12-21T12:00:00Z' }, tz),
    { text: 'En attente, jusqu’au 21 décembre à 13:00', tone: 'warn' });
  assert.deepEqual(stateText({ state: 'used', usedBy: 'Mamie' }, tz), { text: 'Compte créé : Mamie', tone: 'good' });
  assert.deepEqual(stateText({ state: 'expired' }, tz), { text: 'Expirée', tone: 'neutral' });
});

test('an invitation never offers the administrator profile', () => {
  const presets = [{ id: 'adult' }, { id: 'child' }, { id: 'guest' }, { id: 'admin' }];
  assert.deepEqual(invitePresets(presets).map((p) => p.id), ['adult', 'child', 'guest']);
});
