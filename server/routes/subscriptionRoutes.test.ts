import assert from 'node:assert/strict';
import test from 'node:test';
import { getTestNotificationResponse } from './subscriptionRoutes.js';

test('test notification reports when there are no subscriptions', () => {
  const response = getTestNotificationResponse({ total: 0, sent: 0, failed: 0 });

  assert.equal(response.statusCode, 404);
  assert.equal(
    response.message,
    'No notification subscriptions found. Enable notifications in this browser first.'
  );
});

test('test notification reports when every delivery fails', () => {
  const response = getTestNotificationResponse({ total: 2, sent: 0, failed: 2 });

  assert.equal(response.statusCode, 502);
  assert.equal(response.failed, 2);
});

test('test notification reports partial delivery accurately', () => {
  const response = getTestNotificationResponse({ total: 2, sent: 1, failed: 1 });

  assert.equal(response.statusCode, 200);
  assert.equal(response.message, 'Test notification sent to 1 of 2 subscriptions; 1 failed.');
});
