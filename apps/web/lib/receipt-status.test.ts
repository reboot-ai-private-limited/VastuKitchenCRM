import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isPartialReceipt } from '@vastu/contracts';

test('a completed receipt is partial when any line falls short', () => {
  const lines = [{ expected: 100, received: 60 }];
  assert.equal(isPartialReceipt({ status: 'DONE', lines }), true);
  assert.equal(isPartialReceipt({ status: 'READY', lines }), false);
  assert.equal(isPartialReceipt({ status: 'CANCELLED', lines }), false);
  assert.equal(
    isPartialReceipt({
      status: 'DONE',
      lines: [
        { expected: 2, received: 2 },
        { expected: 1, received: 0 },
      ],
    }),
    true,
  );
});

test('decimal noise is ignored while a real shortfall remains visible', () => {
  const partial = (expected: number) =>
    isPartialReceipt({ status: 'DONE', lines: [{ expected, received: 0.3 }] });
  assert.equal(partial(0.3), false);
  assert.equal(partial(0.1 + 0.2), false);
  assert.equal(partial(0.301), true);
});
