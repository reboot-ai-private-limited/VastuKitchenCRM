import assert from 'node:assert/strict';
import { test } from 'node:test';
import { shouldRetryRead } from './retry';

test('retries a timeout or network drop once', () => {
  const timeout = Object.assign(new Error('timed out'), { isTimeout: true });
  assert.equal(shouldRetryRead(0, timeout), true);
  assert.equal(shouldRetryRead(1, timeout), false);
  assert.equal(shouldRetryRead(0, new Error('Cannot reach the server')), true);
});

test('retries a 5xx once but never a 4xx', () => {
  assert.equal(shouldRetryRead(0, Object.assign(new Error('x'), { status: 503 })), true);
  assert.equal(shouldRetryRead(1, Object.assign(new Error('x'), { status: 503 })), false);
  assert.equal(shouldRetryRead(0, Object.assign(new Error('x'), { status: 404 })), false);
  assert.equal(shouldRetryRead(0, Object.assign(new Error('x'), { status: 401 })), false);
});
