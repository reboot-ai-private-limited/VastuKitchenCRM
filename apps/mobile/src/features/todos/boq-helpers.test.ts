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

describe('boq cut sizes', () => {
  const cut = { length: '12', width: '', height: '', unit: 'ft' as const };
  it('counts a changed size as a change, and wants whole pieces of a typed size', () => {
    assert.equal(isDirty([row({ cut })], [row({ cut: { ...cut, length: '8' } })]), true);
    assert.equal(badRow(row({ cut, quantity: 1.5 })), true);
    assert.equal(badRow(row({ cut: { ...cut, length: '' }, quantity: 1 })), true);
    assert.equal(badRow(row({ cut, quantity: 1, units: '1.5' })), true);
    assert.equal(badRow(row({ cut, quantity: 1, units: '2' })), false);
    assert.equal(badRow(row({ quantity: 1.5 })), false);
  });
  it('keeps two sizes of one product apart', () => {
    const line = (length: number) => fromLine({ ...row(), cutTo: { length, width: null, height: null, unit: 'ft' }, cutUnits: null } as BoqLineDto);
    assert.notEqual(line(12).key, line(8).key);
  });
});
