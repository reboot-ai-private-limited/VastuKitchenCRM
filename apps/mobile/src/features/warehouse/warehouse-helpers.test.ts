import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_MATRIX } from '@vastu/contracts';
import { deliveryState, fullQuantities, parseQuantities, warehouseAccess } from './warehouse-helpers';

const lines = [
  { id: 'a', max: 10 },
  { id: 'b', max: 2.5 },
];

test('everything is filled in to start with', () => {
  assert.deepEqual(fullQuantities(lines), { a: '10', b: '2.5' });
});

test('all of it: not short', () => {
  assert.deepEqual(parseQuantities(lines, { a: '10', b: '2.5' }), {
    ok: true,
    lines: [
      { lineId: 'a', quantity: 10 },
      { lineId: 'b', quantity: 2.5 },
    ],
    short: false,
  });
});

test('less than expected is short, and still allowed', () => {
  const r = parseQuantities(lines, { a: '4', b: '0' });
  assert.ok(r.ok && r.short);
});

test('more than expected, blanks and all zero are refused', () => {
  assert.equal(parseQuantities(lines, { a: '11', b: '1' }).ok, false);
  assert.equal(parseQuantities(lines, { a: '', b: '1' }).ok, false);
  assert.equal(parseQuantities(lines, { a: '0', b: '0' }).ok, false);
});

test('each job opens with its own permission; Stocks opens both', () => {
  assert.deepEqual(warehouseAccess(DEFAULT_MATRIX.FACTORY), { receipts: true, deliveries: false, any: true });
  assert.deepEqual(warehouseAccess(DEFAULT_MATRIX.DISPATCH), { receipts: false, deliveries: true, any: true });
  assert.deepEqual(warehouseAccess(DEFAULT_MATRIX.OFFICE), { receipts: true, deliveries: true, any: true });
  assert.equal(warehouseAccess(DEFAULT_MATRIX.SALES).any, false);
});

test('a delivery says where it stands', () => {
  assert.equal(deliveryState({ status: 'DONE', availability: 'READY' }).label, 'Delivered');
  assert.equal(deliveryState({ status: 'CANCELLED', availability: 'WAITING' }).label, 'Cancelled');
  assert.equal(deliveryState({ status: 'READY', availability: 'READY' }).label, 'Ready to send');
  assert.equal(deliveryState({ status: 'READY', availability: 'PARTIAL' }).label, 'Part ready');
  assert.equal(deliveryState({ status: 'READY', availability: 'WAITING' }).tone, 'warning');
});
