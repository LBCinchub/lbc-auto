import { test } from 'node:test';
import assert from 'node:assert/strict';
import { safeFromUrl, validateEmail, validatePassword, authErrorMessage } from '../src/lib/lbcAuth.js';

test('post-login destination stays on the LBC Auto domain', () => {
  assert.equal(safeFromUrl('/Dashboard'), '/Dashboard');
  assert.equal(safeFromUrl('https://evil.example/phish'), '/Dashboard');
  assert.equal(safeFromUrl('//evil.example/phish'), '/Dashboard');
  assert.equal(safeFromUrl('/SignIn'), '/Dashboard');
  assert.equal(safeFromUrl(''), '/Dashboard');
});

test('validation and error wording', () => {
  assert.match(validateEmail('nope'), /complete/i);
  assert.equal(validateEmail('a@b.co'), null);
  assert.match(validatePassword('short', { registering: true }), /8 characters/i);
  assert.match(authErrorMessage({ status: 401 }, 'login'), /not accepted/i);
});
