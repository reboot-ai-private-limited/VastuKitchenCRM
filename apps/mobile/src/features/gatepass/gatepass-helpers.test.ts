import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_MATRIX, type GateLineDto } from '@vastu/contracts';
import { allLeft, gateAccess, parsePass, type PassForm } from './gatepass-helpers';

const line = (variantId: string, left: number): GateLineDto => ({
  variantId,
  label: variantId,
  unit: 'pcs',
  total: 10,
  sent: 10 - left,
  waiting: 0,
  left,
});
const lines = [line('a', 6), line('b', 0)];
const form = (over: Partial<PassForm> = {}): PassForm => ({
  now: { 'a::': '2' },
  others: [],
  carrierName: 'Raju',
  carrierPhone: '',
  vehicleNo: '',
  siteAddress: '',
  note: '',
  ...over,
});

test('Factory staff who are not the lead never reach gate passes; the lead edits; Dispatch only views', () => {
  assert.deepEqual(gateAccess({ role: 'FACTORY', isLead: false }, DEFAULT_MATRIX.FACTORY), { view: false, edit: false });
  assert.deepEqual(gateAccess({ role: 'FACTORY', isLead: true }, DEFAULT_MATRIX.FACTORY), { view: true, edit: true });
  assert.deepEqual(gateAccess({ role: 'DISPATCH', isLead: false }, DEFAULT_MATRIX.DISPATCH), { view: true, edit: false });
  assert.deepEqual(gateAccess({ role: 'ADMIN' }, undefined), { view: true, edit: true });
  assert.equal(gateAccess({ role: 'SALES' }, DEFAULT_MATRIX.SALES).view, false);
  assert.equal(gateAccess(null, undefined).view, false);
});

test('a pass needs an item and who takes it', () => {
  assert.equal(parsePass(lines, form({ now: {} })).ok, false);
  assert.equal(parsePass(lines, form({ carrierName: ' ' })).ok, false);
  const r = parsePass(lines, form({ carrierPhone: ' 98300 ', note: '' }));
  assert.ok(r.ok);
  assert.deepEqual(r.body, { items: [{ variantId: 'a', quantity: 2 }], carrierName: 'Raju', carrierPhone: '98300' });
});

test('not more than is left, and hand-typed items count', () => {
  const over = parsePass(lines, form({ now: { 'a::': '7' } }));
  assert.ok(!over.ok && /left/.test(over.problem ?? ''));
  const extra = parsePass(lines, form({ now: {}, others: [{ label: ' Packed box ', quantity: '3' }] }));
  assert.ok(extra.ok);
  assert.deepEqual(extra.body.items, [{ label: 'Packed box', quantity: 3 }]);
});

test('"all that is left" skips finished products', () => {
  assert.deepEqual(allLeft(lines), { 'a::': '6' });
});
