import assert from 'node:assert/strict';
import test from 'node:test';
import { getPushErrorDetails, getPushErrorStatus } from './webPush.js';

test('getPushErrorStatus reads web-push and fetch-style errors', () => {
  assert.equal(getPushErrorStatus({ statusCode: 403 }), 403);
  assert.equal(getPushErrorStatus({ status: 410 }), 410);
  assert.equal(getPushErrorStatus(new Error('network')), undefined);
  assert.equal(getPushErrorStatus(null), undefined);
});

test('getPushErrorDetails prefers the push service response body', () => {
  assert.equal(getPushErrorDetails({ body: ' invalid JWT \n' }), 'invalid JWT');
  assert.equal(getPushErrorDetails(new Error('boom')), 'boom');
  assert.equal(getPushErrorDetails('plain'), 'plain');
});
