import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { BoqLineDto } from '@vastu/contracts';
import { badRow, boqText, fromLine, isDirty, nextGroup, parseQty, type BoqRow } from './boq-helpers';

const row = (over: Partial<BoqRow> = {}): BoqRow => ({
  variantId: 'v1',
  code: 'A1',
  label: 'Hinge',
  unit: 'pcs',
  group: 'HARDWARE',
  quantity: 2,
  discountPercent: 0,
  freeQuantity: 0,
  note: null,
  ...over,
});

describe('boq helpers', () => {
  it('cycles groups and wraps', () => {
    assert.equal(nextGroup('MATERIAL'), 'HARDWARE');
    assert.equal(nextGroup('OTHER'), 'MATERIAL');
  });
  it('parses quantities: comma, zero and junk', () => {
    assert.equal(parseQty('2,5'), 2.5);
    assert.equal(parseQty('0'), null);
    assert.equal(parseQty('abc'), null);
    assert.equal(parseQty(''), null);
  });
  it('dirty only when a saved field changes, not stock numbers', () => {
    assert.equal(isDirty([row({ free: 3 })], [row({ free: 9 })]), false);
    assert.equal(isDirty([row({ quantity: 3 })], [row()]), true);
    assert.equal(isDirty([row(), row({ variantId: 'v2' })], [row()]), true);
  });
  it('text has no prices and shows what to buy', () => {
    const line = {
      ...row(),
      productId: 'p',
      cuts: [],
      onHand: 0,
      free: 0,
      incoming: 0,
      status: 'NONE',
      shortfall: 2,
      vendorId: null,
      vendorName: null,
      salePrice: 500,
      costPrice: 300,
    } as BoqLineDto;
    const t = boqText('Rao kitchen', [line]);
    assert.match(t, /1\. Hinge \(A1\) · Hardware · 2 pcs · Not in stock · to buy 2/);
    assert.doesNotMatch(t, /500|300/);
  });
});

describe('boq cuts', () => {
  const cut = { length: '12', width: '', height: '', unit: 'ft', count: '2' };
  it('counts a changed size as a change, and wants each cut fully typed', () => {
    assert.equal(isDirty([row({ cuts: [cut] })], [row({ cuts: [{ ...cut, length: '8' }] })]), true);
    assert.equal(badRow(row({ cuts: [{ ...cut, length: '', width: '2' }] })), true);
    assert.equal(badRow(row({ cuts: [{ ...cut, count: '1.5' }] })), true);
    assert.equal(badRow(row({ cuts: [cut], quantity: 1.5 })), false);
  });
  it('says the cuts in the shared text', () => {
    const line = { ...row(), status: 'AVAILABLE', shortfall: 0, cuts: [{ size: { length: 4, width: 2, height: null, unit: 'ft' }, count: 3 }] } as BoqLineDto;
    assert.match(boqText('Rao', [line]), /2 pcs · cut 4 × 2 ft \(3 nos\)/);
    assert.equal(fromLine(line).cuts![0]!.count, '3');
  });
});
