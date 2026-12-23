import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_MATRIX } from '@vastu/contracts';
import { deliveryState, fullQuantities, moveProblem, movesAccess, parseQuantities, warehouseAccess, filterCount, parseReturn, queryOf } from './warehouse-helpers';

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

test('who may move stock: Back office and the Factory, not Dispatch or Sales', () => {
  assert.equal(movesAccess(DEFAULT_MATRIX.OFFICE), true);
  assert.equal(movesAccess(DEFAULT_MATRIX.FACTORY), true);
  assert.equal(movesAccess(DEFAULT_MATRIX.DISPATCH), false);
  assert.equal(movesAccess(DEFAULT_MATRIX.SALES), false);
});

test('moveProblem says what is wrong, in order', () => {
  const line = { variantId: 'v', label: 'Hinge', unit: 'pcs', available: 10, quantity: '4' };
  assert.equal(moveProblem(null, 'b', [line]), 'Pick where the stock comes from.');
  assert.equal(moveProblem('a', null, [line]), 'Pick where it goes.');
  assert.equal(moveProblem('a', 'a', [line]), 'Pick two different locations.');
  assert.equal(moveProblem('a', 'b', []), 'Add at least one product.');
  assert.equal(moveProblem('a', 'b', [{ ...line, quantity: '' }]), 'Enter how many of Hinge.');
  assert.equal(moveProblem('a', 'b', [{ ...line, quantity: '0' }]), 'Enter how many of Hinge.');
  assert.equal(moveProblem('a', 'b', [{ ...line, quantity: '11' }]), 'Only 10 of Hinge are free there.');
  assert.equal(moveProblem('a', 'b', [line]), null);
});

test('query leaves out what is not set and encodes the rest', () => {
  assert.equal(queryOf({ search: 'PO/2026/0001', partyId: undefined, page: 2, from: '' }), 'search=PO%2F2026%2F0001&page=2');
  assert.equal(filterCount({ from: '2026-12-01', to: '2026-12-02', partyId: 'a', search: 'x' }), 2);
});

test('a return is checked against what can come back', () => {
  const lines = [{ variantId: 'v', label: 'Hinge', returnable: 5, racks: [{ locationId: 'r', free: 3 }] }];
  const entry = (quantity: string, damaged = '', locationId: string | null = 'r') => ({ v: { quantity, damaged, locationId } });
  assert.equal(parseReturn('CUSTOMER', lines, {}).ok, false);
  assert.equal(parseReturn('CUSTOMER', lines, entry('6')).ok, false);
  assert.equal(parseReturn('CUSTOMER', lines, entry('2', '3')).ok, false);
  assert.equal(parseReturn('CUSTOMER', lines, entry('2', '', null)).ok, false);
  assert.deepEqual(parseReturn('CUSTOMER', lines, entry('2', '2', null)), {
    ok: true,
    lines: [{ variantId: 'v', quantity: 2, damaged: 2, locationId: null }],
  });
  assert.equal(parseReturn('VENDOR', lines, entry('4')).ok, false);
  assert.deepEqual(parseReturn('VENDOR', lines, entry('3', '9')), {
    ok: true,
    lines: [{ variantId: 'v', quantity: 3, damaged: 0, locationId: 'r' }],
  });
});
