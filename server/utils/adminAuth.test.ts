import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createAdminSessionToken,
  isAdminConfigurationValid,
  isAdminPasswordValid,
  isAdminSessionTokenValid
} from './adminAuth.js';

const secret = 'a-test-secret';
const now = 1_800_000_000_000;

test('admin session token is valid until its expiration', () => {
  const token = createAdminSessionToken(secret, now);

  assert.equal(isAdminSessionTokenValid(token, secret, now), true);
  assert.equal(isAdminSessionTokenValid(token, secret, now + 8 * 60 * 60 * 1000), false);
});

test('admin session token rejects tampering and a different secret', () => {
  const token = createAdminSessionToken(secret, now);
  const [expiresAt, signature] = token.split('.');

  assert.equal(isAdminSessionTokenValid(`${expiresAt}.${signature}x`, secret, now), false);
  assert.equal(isAdminSessionTokenValid(token, 'another-secret', now), false);
});

test('admin password comparison accepts only the configured password', () => {
  assert.equal(isAdminPasswordValid('correct password', 'correct password'), true);
  assert.equal(isAdminPasswordValid('incorrect password', 'correct password'), false);
});

test('admin configuration requires a strong password and session secret', () => {
  assert.equal(isAdminConfigurationValid('a-long-enough-admin-password', 'a'.repeat(32)), true);
  assert.equal(isAdminConfigurationValid('short', 'a'.repeat(32)), false);
  assert.equal(isAdminConfigurationValid('a-long-enough-admin-password', 'short'), false);
});
