// Tests of the page an invitation link opens (invitation.js), the parts without a page.
// node --test prototype/tests
import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../i18n.js';
import '../invitation.js';

const { codeOf, checkForm, closedText } = globalThis.KinoInvitation;

test('only a code shaped like the ones Kino makes is sent to the server', () => {
  assert.equal(codeOf('Abc_-0123456789abcdefghijKLMNOPQRSTU'), 'Abc_-0123456789abcdefghijKLMNOPQRSTU');
  assert.equal(codeOf('short'), '');
  assert.equal(codeOf('has space in it and is long enough'), '');
  assert.equal(codeOf(undefined), '');
});

test('the form is checked before anything is sent, in plain French', () => {
  assert.equal(checkForm({ name: ' Léa ', pw: 'secret12', pw2: 'secret12' }), '');
  assert.match(checkForm({ name: '', pw: 'secret12', pw2: 'secret12' }), /prénom/);
  assert.match(checkForm({ name: 'Léa', pw: 'abc', pw2: 'abc' }), /8 caractères/);
  assert.match(checkForm({ name: 'Léa', pw: 'secret12', pw2: 'secret13' }), /pas pareils/);
});

test('a link that can no longer be used says what to do', () => {
  assert.match(closedText('used'), /déjà servi/);
  assert.match(closedText('expired'), /expiré/);
  assert.match(closedText('unknown'), /n’existe pas/);
});
